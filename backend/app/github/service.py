"""GitHub account management and repository import."""

from __future__ import annotations

import asyncio
import logging
import re
import shutil
import time
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import GitHubError, ImportError_, SecurityError, ValidationError
from app.core.security import sanitize_relative_path
from app.core.time import to_iso_utc
from app.github import oauth
from app.github.client import GitHubClient, parse_github_url
from app.models import GitHubAccount, Project
from app.repository.archive import extract_zip_bytes
from app.repository.constants import EXCLUDED_EXTENSIONS, EXCLUDED_FILES, should_exclude_dir
from app.services.credentials import get_credential_store

logger = logging.getLogger(__name__)

TOKEN_ACCOUNT = "github:token"
MAX_REMOTE_FILE_BYTES = 1_000_000
REPO_PART_PATTERN = re.compile(r"^[A-Za-z0-9_.\-]+$")

_pending_flows: dict[str, dict[str, Any]] = {}


def get_github_token() -> str | None:
    return get_credential_store().get(TOKEN_ACCOUNT)


def client_for_token(token: str | None) -> GitHubClient:
    return GitHubClient(token)


def get_connected_account(db: Session) -> GitHubAccount | None:
    if not get_github_token():
        return None
    return db.scalar(select(GitHubAccount).order_by(GitHubAccount.connected_at.desc()))


def github_connection_state(db: Session) -> dict[str, Any]:
    account = get_connected_account(db)
    return {
        "connected": account is not None,
        "account": {
            "login": account.login,
            "auth_type": account.auth_type,
            "scopes": account.scopes,
            "avatar_url": account.avatar_url,
            "connected_at": to_iso_utc(account.connected_at),
        }
        if account
        else None,
        "device_flow_enabled": oauth.device_flow_enabled(),
        "setup_hint": (
            "Device Flow is configured. Click Connect to receive a one-time code."
            if oauth.device_flow_enabled()
            else "Device Flow needs your own GitHub OAuth App client ID in READSAGE_GITHUB_CLIENT_ID. You can still connect with a Personal Access Token."
        ),
        "required_scopes": ["repo", "read:user"],
        "device_flow_docs": "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow",
    }


async def connect_with_token(db: Session, token: str, *, auth_type: str = "pat", scopes: str | None = None) -> dict[str, Any]:
    token = (token or "").strip()
    if not token:
        raise GitHubError("A GitHub token is required.")
    async with GitHubClient(token) as client:
        user = await client.get_user()
    login = user.get("login")
    if not login:
        raise GitHubError("GitHub did not return an account for this token.")
    get_credential_store().set(TOKEN_ACCOUNT, token)
    db.execute(delete(GitHubAccount))
    account = GitHubAccount(
        login=str(login), auth_type=auth_type, scopes=scopes, avatar_url=user.get("avatar_url")
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    return github_connection_state(db)


def disconnect(db: Session) -> None:
    get_credential_store().delete(TOKEN_ACCOUNT)
    db.execute(delete(GitHubAccount))
    db.commit()
    _pending_flows.clear()


async def start_device_flow() -> dict[str, Any]:
    flow = await oauth.start_device_flow()
    _pending_flows[flow["device_code"]] = {"started_at": time.time(), "expires_in": flow["expires_in"]}
    return {
        "device_code": flow["device_code"],
        "user_code": flow["user_code"],
        "verification_uri": flow["verification_uri"],
        "expires_in": flow["expires_in"],
        "interval": flow["interval"],
    }


async def poll_device_flow(db: Session, device_code: str) -> dict[str, Any]:
    if device_code not in _pending_flows:
        raise GitHubError("Unknown or expired device code. Start the connection again.")
    result = await oauth.poll_device_flow(device_code)
    if result["status"] == "authorized":
        state = await connect_with_token(db, result["access_token"], auth_type="oauth", scopes=result.get("scope"))
        _pending_flows.pop(device_code, None)
        return {"status": "authorized", **state}
    if result["status"] in {"expired", "denied"}:
        _pending_flows.pop(device_code, None)
    return result


async def list_account_repos(db: Session) -> list[dict[str, Any]]:
    token = get_github_token()
    if not token:
        raise GitHubError("Connect a GitHub account to browse your repositories.")
    async with GitHubClient(token) as client:
        return await client.list_user_repos()


async def get_repo_branches(owner: str, repo: str) -> list[dict[str, Any]]:
    async with GitHubClient(get_github_token()) as client:
        return await client.list_branches(owner, repo)


async def get_repo_metadata(owner: str, repo: str) -> dict[str, Any]:
    async with GitHubClient(get_github_token()) as client:
        return await client.get_repo(owner, repo)


def _should_skip(entry: dict[str, Any]) -> bool:
    path = str(entry.get("path") or "")
    parts = path.split("/")
    if any(should_exclude_dir(part) for part in parts[:-1]):
        return True
    name = parts[-1]
    if name in EXCLUDED_FILES:
        return True
    lower = name.lower()
    return any(lower.endswith(ext) for ext in EXCLUDED_EXTENSIONS)


def _base_result(meta: dict[str, Any], *, owner: str, repo: str, chosen_branch: str) -> dict[str, Any]:
    return {
        "owner": owner,
        "repo": repo,
        "name": meta.get("name") or repo,
        "description": meta.get("description"),
        "default_branch": meta.get("default_branch") or "main",
        "branch": chosen_branch,
        "private": meta.get("private"),
        "html_url": meta.get("html_url"),
    }


async def _import_via_zipball(
    client: GitHubClient,
    *,
    owner: str,
    repo: str,
    branch: str,
    destination: Path,
) -> dict[str, Any]:
    settings = get_settings()
    archive = await client.download_zipball(owner, repo, branch, max_bytes=settings.max_upload_bytes)
    files_dir = destination
    if files_dir.exists():
        shutil.rmtree(files_dir, ignore_errors=True)
    files_dir.mkdir(parents=True, exist_ok=True)
    extracted = extract_zip_bytes(
        archive,
        files_dir,
        max_extracted_bytes=settings.max_extracted_bytes,
        max_file_count=settings.max_file_count,
        max_single_file_bytes=MAX_REMOTE_FILE_BYTES,
    )
    return {
        "files": len(extracted.extracted),
        "bytes": extracted.total_bytes,
        "skipped": len(extracted.skipped),
        "truncated": False,
        "failures": [],
        "failure_count": 0,
        "import_method": "zipball",
        "fallback_reason": None,
    }


async def _import_via_blobs(
    client: GitHubClient,
    *,
    owner: str,
    repo: str,
    branch: str,
    destination: Path,
    fallback_reason: str | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    tree, tree_truncated = await client.get_tree(owner, repo, branch)

    blobs = [e for e in tree if e.get("type") == "blob" and e.get("sha") and e.get("path")]
    selected: list[dict[str, Any]] = []
    skipped = 0
    total_declared = 0
    for entry in sorted(blobs, key=lambda e: str(e.get("path"))):
        path = str(entry["path"])
        if _should_skip(entry):
            skipped += 1
            continue
        size = int(entry.get("size") or 0)
        if size > MAX_REMOTE_FILE_BYTES:
            skipped += 1
            continue
        if len(selected) >= settings.max_file_count or total_declared + size > settings.max_extracted_bytes:
            skipped += 1
            tree_truncated = True
            continue
        try:
            safe = sanitize_relative_path(path)
        except SecurityError:
            skipped += 1
            continue
        selected.append({"path": safe, "sha": entry["sha"], "size": size})
        total_declared += size

    if not selected:
        raise GitHubError("No importable source files were found in this repository and branch.")

    destination.mkdir(parents=True, exist_ok=True)
    semaphore = asyncio.Semaphore(8)
    failures: list[str] = []

    async def fetch_and_write(item: dict[str, Any]) -> tuple[bool, int]:
        async with semaphore:
            try:
                data = await client.get_blob(owner, repo, item["sha"])
            except GitHubError as exc:
                failures.append(f"{item['path']}: {exc.message}")
                return False, 0
        target = (destination / item["path"]).resolve()
        if destination.resolve() not in target.parents:
            failures.append(f"{item['path']}: path escaped destination")
            return False, 0
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return True, len(data)

    outcomes = await asyncio.gather(*(fetch_and_write(item) for item in selected))
    files_written = sum(1 for ok, _ in outcomes if ok)
    written = sum(size for _, size in outcomes)
    if files_written == 0:
        raise GitHubError("All file downloads from GitHub failed. " + (failures[0] if failures else ""))

    return {
        "files": files_written,
        "bytes": written,
        "skipped": skipped,
        "truncated": tree_truncated,
        "failures": failures[:10],
        "failure_count": len(failures),
        "import_method": "blobs",
        "fallback_reason": fallback_reason,
    }


async def import_repository(
    db: Session,
    *,
    owner: str,
    repo: str,
    branch: str | None,
    destination: Path,
) -> dict[str, Any]:
    """Download a GitHub repository snapshot into *destination*.

    Downloads the branch archive (zipball) in a single request first and
    extracts it with the same safety guards as uploaded ZIP files. If the
    archive cannot be fetched or extracted safely, falls back to walking the
    git tree and downloading blobs individually. Uses the connected account's
    token when present (private repositories), otherwise anonymous access.
    """
    token = get_github_token()
    async with GitHubClient(token) as client:
        meta = await client.get_repo(owner, repo)
        chosen_branch = branch or meta.get("default_branch") or "main"
        result = _base_result(meta, owner=owner, repo=repo, chosen_branch=chosen_branch)

        fallback_reason: str | None = None
        try:
            stats = await _import_via_zipball(
                client, owner=owner, repo=repo, branch=chosen_branch, destination=destination
            )
        except (GitHubError, ImportError_, SecurityError) as exc:
            fallback_reason = str(getattr(exc, "message", exc))[:200]
            logger.info("GitHub zipball import for %s/%s failed, falling back to blob API: %s", owner, repo, fallback_reason)
            if destination.exists():
                shutil.rmtree(destination, ignore_errors=True)
            stats = await _import_via_blobs(
                client,
                owner=owner,
                repo=repo,
                branch=chosen_branch,
                destination=destination,
                fallback_reason=fallback_reason,
            )
        result.update(stats)
        result["partial"] = bool(result["failure_count"] or result["truncated"])
        return result


def split_project_source(project: Project) -> tuple[str, str]:
    """Return (owner, repo) for a GitHub-sourced project."""
    if project.source_type != "github" or not project.source_url:
        raise GitHubError("This project was not imported from GitHub.")
    owner, repo, _ = parse_github_url(project.source_url)
    return owner, repo


def resolve_push_target(
    project: Project, *, owner: str | None = None, repo: str | None = None
) -> tuple[str, str]:
    """Resolve and validate the owner/repo a push should target."""
    default_owner, default_repo = split_project_source(project)
    target_owner = (owner or default_owner).strip()
    target_repo = (repo or default_repo).strip()
    if target_repo.endswith(".git"):
        target_repo = target_repo[:-4]
    for part, label in ((target_owner, "owner"), (target_repo, "repository")):
        if not part or part in {".", ".."} or not REPO_PART_PATTERN.match(part):
            raise ValidationError(f"Invalid GitHub {label} name.")
    return target_owner, target_repo


async def get_remote_document(
    db: Session,
    project: Project,
    filename: str,
    *,
    owner: str | None = None,
    repo: str | None = None,
    branch: str | None = None,
) -> dict[str, Any] | None:
    target_owner, target_repo = resolve_push_target(project, owner=owner, repo=repo)
    target_branch = branch or project.source_branch or "main"
    async with GitHubClient(get_github_token()) as client:
        return await client.get_file(target_owner, target_repo, filename, target_branch)


async def push_document(
    db: Session,
    project: Project,
    *,
    filename: str,
    content: str,
    message: str,
    branch: str | None = None,
    expected_remote_sha: str | None,
    owner: str | None = None,
    repo: str | None = None,
) -> dict[str, Any]:
    """Create or update a documentation file on GitHub after explicit confirmation."""
    if not get_github_token():
        raise GitHubError("Connect a GitHub account before pushing documentation.")
    target_owner, target_repo = resolve_push_target(project, owner=owner, repo=repo)
    target_branch = branch or project.source_branch or "main"
    async with GitHubClient(get_github_token()) as client:
        remote = await client.get_file(target_owner, target_repo, filename, target_branch)
        if remote is not None and expected_remote_sha and remote.get("sha") != expected_remote_sha:
            raise GitHubError(
                "The remote file changed since the diff was prepared. Refresh the diff and confirm again.",
                details={"code": "remote_changed"},
            )
        if remote is None and expected_remote_sha:
            raise GitHubError(
                "The remote file no longer exists. Refresh the diff and confirm again.",
                details={"code": "remote_changed"},
            )
        return await client.put_file(
            target_owner,
            target_repo,
            filename,
            content,
            message=message or f"docs: update {filename} with ReadSage",
            branch=target_branch,
            sha=remote.get("sha") if remote else None,
        )
