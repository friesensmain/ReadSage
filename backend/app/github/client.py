"""Minimal GitHub REST API client using httpx.

Supports public (unauthenticated) access and authenticated access with either
a Personal Access Token or an OAuth device-flow user token.
"""

from __future__ import annotations

import base64
import re
from typing import Any

import httpx

from app.core.errors import GitHubError
from app.github import oauth

API_BASE = "https://api.github.com"
API_VERSION = "2022-11-28"


def parse_github_url(url: str) -> tuple[str, str, str | None]:
    """Parse a GitHub repository URL (or ``owner/repo`` shorthand)."""
    raw = (url or "").strip()
    patterns = [
        re.compile(r"^https?://(www\.)?github\.com/([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+?)(?:\.git)?/?(?:/tree/([^/?#]+))?/?$"),
        re.compile(r"^git@github\.com:([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+?)(?:\.git)?/?$"),
        re.compile(r"^([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+)$"),
    ]
    for idx, pattern in enumerate(patterns):
        m = pattern.match(raw)
        if m:
            if idx == 0:
                owner, repo, branch = m.group(2), m.group(3), m.group(4)
            elif idx == 1:
                owner, repo, branch = m.group(1), m.group(2), None
            else:
                owner, repo, branch = m.group(1), m.group(2), None
            repo = repo.removesuffix(".git")
            if owner and repo:
                return owner, repo, branch
    raise GitHubError("Invalid GitHub repository URL. Use https://github.com/owner/repo.")


class GitHubClient:
    def __init__(self, token: str | None = None) -> None:
        self.token = (token or "").strip() or None

    @property
    def authenticated(self) -> bool:
        return bool(self.token)

    def _headers(self, accept: str = "application/vnd.github+json") -> dict[str, str]:
        headers = {
            "Accept": accept,
            "X-GitHub-Api-Version": API_VERSION,
            "User-Agent": "ReadSage",
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        return headers

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=15.0), follow_redirects=True)

    def _raise_for_status(self, response: httpx.Response) -> None:
        if response.status_code < 400:
            return
        status = response.status_code
        detail = ""
        try:
            payload = response.json()
            if isinstance(payload, dict):
                detail = str(payload.get("message") or "")
        except ValueError:
            detail = ""
        if status == 401:
            raise GitHubError("GitHub authentication failed. Check your token or reconnect your account.", details={"status": status})
        if status == 403:
            remaining = response.headers.get("x-ratelimit-remaining")
            if remaining == "0":
                reset = response.headers.get("x-ratelimit-reset", "")
                raise GitHubError(
                    "GitHub API rate limit reached. "
                    + ("Authenticate with a token to raise the limit. " if not self.authenticated else "")
                    + (f"Resets at epoch {reset}." if reset else ""),
                    details={"status": status, "rate_limited": True},
                )
            raise GitHubError(f"GitHub refused the request (HTTP 403): {detail or 'forbidden'}", details={"status": status})
        if status == 404:
            raise GitHubError(
                "GitHub repository or resource not found. Private repositories require a connected account with access.",
                details={"status": status},
            )
        if status == 422:
            raise GitHubError(f"GitHub rejected the request: {detail or 'validation failed'}", details={"status": status})
        raise GitHubError(f"GitHub API error (HTTP {status}): {detail or 'unexpected response'}", details={"status": status})

    async def _get(self, path: str, *, params: dict[str, Any] | None = None, accept: str | None = None) -> httpx.Response:
        async with self._client() as client:
            try:
                response = await client.get(
                    f"{API_BASE}{path}", headers=self._headers(accept or "application/vnd.github+json"), params=params
                )
            except httpx.HTTPError as exc:
                raise GitHubError(f"Could not reach GitHub: {type(exc).__name__}") from exc
        self._raise_for_status(response)
        return response

    # ------------------------------------------------------------- account
    async def get_user(self) -> dict[str, Any]:
        response = await self._get("/user")
        data = response.json()
        return {"login": data.get("login"), "avatar_url": data.get("avatar_url"), "name": data.get("name")}

    async def list_user_repos(self, *, per_page: int = 100, page: int = 1) -> list[dict[str, Any]]:
        response = await self._get(
            "/user/repos",
            params={"per_page": per_page, "page": page, "sort": "updated", "affiliation": "owner,collaborator,organization_member"},
        )
        items = response.json()
        return [self._repo_summary(r) for r in items if isinstance(r, dict)]

    # -------------------------------------------------------------- repos
    @staticmethod
    def _repo_summary(data: dict[str, Any]) -> dict[str, Any]:
        return {
            "full_name": data.get("full_name"),
            "name": data.get("name"),
            "owner": (data.get("owner") or {}).get("login"),
            "description": data.get("description"),
            "private": bool(data.get("private")),
            "default_branch": data.get("default_branch") or "main",
            "language": data.get("language"),
            "stars": data.get("stargazers_count"),
            "updated_at": data.get("updated_at"),
            "html_url": data.get("html_url"),
            "size_kb": data.get("size"),
        }

    async def get_repo(self, owner: str, repo: str) -> dict[str, Any]:
        response = await self._get(f"/repos/{owner}/{repo}")
        return self._repo_summary(response.json())

    async def list_branches(self, owner: str, repo: str) -> list[dict[str, Any]]:
        response = await self._get(f"/repos/{owner}/{repo}/branches", params={"per_page": 100})
        return [{"name": b.get("name"), "sha": (b.get("commit") or {}).get("sha")} for b in response.json() if isinstance(b, dict)]

    async def get_tree(self, owner: str, repo: str, branch: str) -> tuple[list[dict[str, Any]], bool]:
        branch_resp = await self._get(f"/repos/{owner}/{repo}/branches/{branch}")
        commit_sha = ((branch_resp.json().get("commit") or {}).get("commit") or {}).get("tree", {}).get("sha")
        if not commit_sha:
            raise GitHubError(f"Could not resolve branch '{branch}'.")
        response = await self._get(f"/repos/{owner}/{repo}/git/trees/{commit_sha}", params={"recursive": "1"})
        data = response.json()
        return list(data.get("tree") or []), bool(data.get("truncated"))

    async def get_blob(self, owner: str, repo: str, sha: str) -> bytes:
        response = await self._get(f"/repos/{owner}/{repo}/git/blobs/{sha}", accept="application/vnd.github.raw+json")
        return response.content

    async def get_file(self, owner: str, repo: str, path: str, ref: str) -> dict[str, Any] | None:
        """Return {content, sha, html_url} for a text file, or None if it does not exist."""
        async with self._client() as client:
            try:
                response = await client.get(
                    f"{API_BASE}/repos/{owner}/{repo}/contents/{path}",
                    headers=self._headers("application/vnd.github.raw+json"),
                    params={"ref": ref},
                )
            except httpx.HTTPError as exc:
                raise GitHubError(f"Could not reach GitHub: {type(exc).__name__}") from exc
            if response.status_code == 404:
                return None
            self._raise_for_status(response)
            meta_resp = await client.get(
                f"{API_BASE}/repos/{owner}/{repo}/contents/{path}",
                headers=self._headers(),
                params={"ref": ref},
            )
            self._raise_for_status(meta_resp)
            meta = meta_resp.json()
            return {
                "path": path,
                "content": response.text,
                "sha": meta.get("sha"),
                "html_url": meta.get("html_url"),
                "branch": ref,
            }

    async def put_file(
        self,
        owner: str,
        repo: str,
        path: str,
        content: str,
        message: str,
        branch: str,
        sha: str | None = None,
    ) -> dict[str, Any]:
        if not self.token:
            raise GitHubError("A connected GitHub account is required to create or update files.")
        body: dict[str, Any] = {
            "message": message,
            "content": base64.b64encode(content.encode("utf-8")).decode("ascii"),
            "branch": branch,
        }
        if sha:
            body["sha"] = sha
        async with self._client() as client:
            try:
                response = await client.put(
                    f"{API_BASE}/repos/{owner}/{repo}/contents/{path}", headers=self._headers(), json=body
                )
            except httpx.HTTPError as exc:
                raise GitHubError(f"Could not reach GitHub: {type(exc).__name__}") from exc
        if response.status_code == 409:
            raise GitHubError("GitHub reported a conflict: the file changed remotely. Reload and try again.")
        self._raise_for_status(response)
        data = response.json()
        return {
            "path": (data.get("content") or {}).get("path"),
            "sha": (data.get("content") or {}).get("sha"),
            "commit": (data.get("commit") or {}).get("sha"),
            "html_url": (data.get("content") or {}).get("html_url"),
            "message": (data.get("commit") or {}).get("message"),
        }


__all__ = ["GitHubClient", "parse_github_url", "oauth"]
