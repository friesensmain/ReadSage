"""GitHub REST API client using httpx.

Supports public (unauthenticated) access and authenticated access with either
a Personal Access Token or an OAuth device-flow user token. The underlying
``httpx.AsyncClient`` is created once per ``GitHubClient`` instance, transient
failures are retried with backoff, and paginated endpoints follow ``Link``
headers (or full pages) until the last page.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import re
from collections.abc import Awaitable, Callable
from types import TracebackType
from typing import Any
from urllib.parse import quote, unquote

import httpx

from app.core.errors import GitHubError
from app.github import oauth

API_BASE = "https://api.github.com"
API_VERSION = "2022-11-28"
RETRYABLE_STATUS = {429, 500, 502, 503, 504}
MAX_RETRY_AFTER_SECONDS = 30.0


def _clean_path(url: str) -> str:
    """Strip query string and fragment from a URL."""
    for marker in ("?", "#"):
        index = url.find(marker)
        if index != -1:
            url = url[:index]
    return url


def parse_github_url(url: str) -> tuple[str, str, str | None]:
    """Parse a GitHub repository URL (or ``owner/repo`` shorthand).

    Supports repository root URLs, ``/tree/<branch>`` URLs (including branch
    names containing ``/``), ``/blob/<branch>/<path>`` URLs, ``.git`` suffixes
    and ``git@github.com:owner/repo.git`` remotes. Returns ``(owner, repo, branch)``.
    """
    raw = _clean_path((url or "").strip())
    if not raw:
        raise GitHubError("Invalid GitHub repository URL. Use https://github.com/owner/repo.")

    web = re.match(
        r"^https?://(?:www\.)?github\.com/([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+?)(?:\.git)?(?:/(.*))?$",
        raw,
        re.IGNORECASE,
    )
    ssh = re.match(r"^git@github\.com:([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+?)(?:\.git)?/?$", raw)
    short = re.match(r"^([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+)$", raw)
    branch: str | None = None
    if web:
        owner, repo, rest = web.group(1), web.group(2), (web.group(3) or "").rstrip("/")
        if rest:
            if rest.startswith("tree/"):
                branch = unquote(rest[len("tree/") :].strip("/")) or None
            elif rest.startswith("blob/"):
                remainder = rest[len("blob/") :].strip("/")
                # The first path segment is the ref; the rest is the file path.
                branch = unquote(remainder.split("/", 1)[0]) or None
            else:
                raise GitHubError("Invalid GitHub repository URL. Use https://github.com/owner/repo.")
    elif ssh:
        owner, repo = ssh.group(1), ssh.group(2)
    elif short:
        owner, repo = short.group(1), short.group(2)
    else:
        raise GitHubError("Invalid GitHub repository URL. Use https://github.com/owner/repo.")
    repo = repo.removesuffix(".git")
    if owner and repo:
        return owner, repo, branch
    raise GitHubError("Invalid GitHub repository URL. Use https://github.com/owner/repo.")


class GitHubClient:
    def __init__(
        self,
        token: str | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        max_retries: int = 3,
        retry_base_delay: float = 0.5,
        sleep: Callable[[float], Awaitable[None]] | None = None,
    ) -> None:
        self.token = (token or "").strip() or None
        self._transport = transport
        self.max_retries = max(0, max_retries)
        self.retry_base_delay = retry_base_delay
        self._sleep = sleep or asyncio.sleep
        self._http: httpx.AsyncClient | None = None

    @property
    def authenticated(self) -> bool:
        return bool(self.token)

    async def __aenter__(self) -> GitHubClient:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()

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
        """Return the shared HTTP client, creating it once per instance."""
        if self._http is None or self._http.is_closed:
            self._http = httpx.AsyncClient(
                timeout=httpx.Timeout(30.0, connect=15.0),
                follow_redirects=True,
                transport=self._transport,
            )
        return self._http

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
            raise GitHubError(
                "GitHub authentication failed. Check your token or reconnect your account.",
                details={"status": status},
            )
        if status == 403:
            remaining = response.headers.get("x-ratelimit-remaining")
            if remaining == "0" or "rate limit" in detail.lower():
                reset = response.headers.get("x-ratelimit-reset", "")
                raise GitHubError(
                    "GitHub API rate limit reached. "
                    + ("Authenticate with a token to raise the limit. " if not self.authenticated else "")
                    + (f"Resets at epoch {reset}." if reset else ""),
                    details={"status": status, "rate_limited": True},
                )
            raise GitHubError(
                f"GitHub refused the request (HTTP 403): {detail or 'forbidden'}", details={"status": status}
            )
        if status == 404:
            raise GitHubError(
                "GitHub repository or resource not found. Private repositories require a connected account with access.",
                details={"status": status},
            )
        if status == 422:
            raise GitHubError(
                f"GitHub rejected the request: {detail or 'validation failed'}", details={"status": status}
            )
        if status == 429:
            raise GitHubError(
                "GitHub API rate limit reached. Wait a moment and try again.",
                details={"status": status, "rate_limited": True},
            )
        raise GitHubError(
            f"GitHub API error (HTTP {status}): {detail or 'unexpected response'}", details={"status": status}
        )

    @staticmethod
    def _is_retryable(response: httpx.Response) -> bool:
        return response.status_code in RETRYABLE_STATUS

    def _retry_delay(self, attempt: int, response: httpx.Response | None) -> float:
        if response is not None:
            retry_after = response.headers.get("retry-after")
            if retry_after:
                try:
                    return max(0.0, min(float(retry_after), MAX_RETRY_AFTER_SECONDS))
                except ValueError:
                    pass
        return min(self.retry_base_delay * (2**attempt), 8.0)

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        accept: str | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> httpx.Response:
        url = path if path.startswith(("http://", "https://")) else f"{API_BASE}{path}"
        headers = self._headers(accept or "application/vnd.github+json")
        attempts = self.max_retries + 1
        for attempt in range(attempts):
            try:
                response = await self._client().request(
                    method, url, headers=headers, params=params, json=json_body
                )
            except httpx.HTTPError as exc:
                if attempt + 1 < attempts:
                    await self._sleep(self._retry_delay(attempt, None))
                    continue
                raise GitHubError(f"Could not reach GitHub: {type(exc).__name__}") from exc
            if self._is_retryable(response) and attempt + 1 < attempts:
                await self._sleep(self._retry_delay(attempt, response))
                continue
            return response
        raise GitHubError("GitHub request failed after retries.")

    async def _get(
        self,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        accept: str | None = None,
    ) -> httpx.Response:
        response = await self._request("GET", path, params=params, accept=accept)
        self._raise_for_status(response)
        return response

    async def _paginate(
        self, path: str, *, params: dict[str, Any] | None = None, max_pages: int = 20
    ) -> list[dict[str, Any]]:
        base_params = dict(params or {})
        per_page = int(base_params.get("per_page") or 100)
        page = int(base_params.get("page") or 1)
        items: list[dict[str, Any]] = []
        for _ in range(max_pages):
            response = await self._get(path, params={**base_params, "page": page})
            payload = response.json()
            if not isinstance(payload, list):
                break
            items.extend(entry for entry in payload if isinstance(entry, dict))
            link = response.headers.get("link")
            if link is not None:
                if 'rel="next"' not in link:
                    break
            elif len(payload) < per_page:
                break
            page += 1
        return items

    # ------------------------------------------------------------- account
    async def get_user(self) -> dict[str, Any]:
        response = await self._get("/user")
        data = response.json()
        return {"login": data.get("login"), "avatar_url": data.get("avatar_url"), "name": data.get("name")}

    async def list_user_repos(self, *, per_page: int = 100, page: int = 1) -> list[dict[str, Any]]:
        raw = await self._paginate(
            "/user/repos",
            params={
                "per_page": per_page,
                "page": page,
                "sort": "updated",
                "affiliation": "owner,collaborator,organization_member",
            },
        )
        return [self._repo_summary(r) for r in raw]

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
        response = await self._get(f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}")
        return self._repo_summary(response.json())

    async def list_branches(self, owner: str, repo: str) -> list[dict[str, Any]]:
        raw = await self._paginate(
            f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}/branches",
            params={"per_page": 100},
        )
        return [
            {"name": b.get("name"), "sha": (b.get("commit") or {}).get("sha"), "protected": bool(b.get("protected"))}
            for b in raw
        ]

    async def get_tree(self, owner: str, repo: str, branch: str) -> tuple[list[dict[str, Any]], bool]:
        base = f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}"
        branch_resp = await self._get(f"{base}/branches/{quote(branch, safe='')}")
        commit_sha = ((branch_resp.json().get("commit") or {}).get("commit") or {}).get("tree", {}).get("sha")
        if not commit_sha:
            raise GitHubError(f"Could not resolve branch '{branch}'.")
        response = await self._get(f"{base}/git/trees/{commit_sha}", params={"recursive": "1"})
        data = response.json()
        return list(data.get("tree") or []), bool(data.get("truncated"))

    async def get_blob(self, owner: str, repo: str, sha: str) -> bytes:
        response = await self._get(
            f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}/git/blobs/{quote(sha, safe='')}",
            accept="application/vnd.github.raw+json",
        )
        return response.content

    async def download_zipball(self, owner: str, repo: str, ref: str, *, max_bytes: int) -> bytes:
        """Download a repository snapshot archive for *ref* as ZIP bytes."""
        url = (
            f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}"
            f"/zipball/{quote(ref, safe='')}"
        )
        response = await self._request("GET", url)
        self._raise_for_status(response)
        data = response.content
        if len(data) > max_bytes:
            raise GitHubError(
                "GitHub repository archive exceeds the configured import size limit.",
                details={"code": "archive_too_large"},
            )
        return data

    async def get_file(self, owner: str, repo: str, path: str, ref: str) -> dict[str, Any] | None:
        """Return {content, sha, html_url, path, branch} for a text file, or None if missing.

        Uses a single contents-API request for regular files (the response
        contains base64 content plus sha/html_url). Files too large for the JSON
        representation fall back to one raw-content request.
        """
        contents_url = (
            f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}/contents/{quote(path, safe='/')}"
        )
        response = await self._request("GET", contents_url, params={"ref": ref})
        if response.status_code == 404:
            return None
        self._raise_for_status(response)
        data = response.json()
        if isinstance(data, list):
            raise GitHubError(f"'{path}' is a directory, not a file.")
        if not isinstance(data, dict):
            raise GitHubError(f"GitHub returned an unexpected response for '{path}'.")
        sha = data.get("sha")
        html_url = data.get("html_url")
        encoding = data.get("encoding")
        raw_content = data.get("content")
        if encoding == "base64" and isinstance(raw_content, str):
            try:
                content = base64.b64decode(raw_content).decode("utf-8", errors="replace")
            except (binascii.Error, ValueError) as exc:
                raise GitHubError(f"GitHub returned invalid file content for '{path}'.") from exc
        else:
            raw_resp = await self._request(
                "GET", contents_url, params={"ref": ref}, accept="application/vnd.github.raw+json"
            )
            if raw_resp.status_code == 404:
                return None
            self._raise_for_status(raw_resp)
            content = raw_resp.content.decode("utf-8", errors="replace")
        return {
            "path": path,
            "content": content,
            "sha": sha,
            "html_url": html_url,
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
        url = f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}/contents/{quote(path, safe='/')}"
        response = await self._request("PUT", url, json_body=body)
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
