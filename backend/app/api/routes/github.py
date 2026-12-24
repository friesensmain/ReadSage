"""GitHub integration endpoints. Remote writes always require an explicit confirmed diff."""

from __future__ import annotations

import difflib
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, GitHubError, NotFoundError, ValidationError
from app.database.session import get_db
from app.github import service as github_service
from app.models import Document, Project
from app.schemas.requests import (
    GithubConnectRequest,
    GithubDevicePollRequest,
    GithubPushPreviewRequest,
    GithubPushRequest,
)

router = APIRouter(prefix="/github", tags=["github"])

MAX_DIFF_CHARS = 120_000


@router.get("/status", summary="GitHub connection status and setup requirements")
def github_status(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"status": github_service.github_connection_state(db)}


@router.post("/connect", summary="Connect a GitHub account with a Personal Access Token")
async def github_connect(payload: GithubConnectRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    state = await github_service.connect_with_token(db, payload.token, auth_type="pat")
    return {"status": state}


@router.post("/device/start", summary="Start GitHub OAuth Device Flow (requires your own OAuth App client ID)")
async def github_device_start() -> dict[str, Any]:
    flow = await github_service.start_device_flow()
    return {"flow": flow}


@router.post("/device/poll", summary="Poll GitHub Device Flow until the user authorises")
async def github_device_poll(payload: GithubDevicePollRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    result = await github_service.poll_device_flow(db, payload.device_code)
    return {"poll": result}


@router.post("/disconnect", summary="Disconnect the GitHub account and delete the stored token")
def github_disconnect(db: Session = Depends(get_db)) -> dict[str, Any]:
    github_service.disconnect(db)
    return {"status": github_service.github_connection_state(db)}


@router.get("/repositories", summary="List repositories visible to the connected GitHub account")
async def github_repositories(db: Session = Depends(get_db)) -> dict[str, Any]:
    repos = await github_service.list_account_repos(db)
    return {"repositories": repos, "count": len(repos)}


@router.get("/repos/{owner}/{repo}", summary="Fetch metadata for a GitHub repository (public or authorised private)")
async def github_repo(owner: str, repo: str) -> dict[str, Any]:
    meta = await github_service.get_repo_metadata(owner, repo)
    return {"repository": meta}


@router.get("/repos/{owner}/{repo}/branches", summary="List branches of a GitHub repository")
async def github_branches(owner: str, repo: str) -> dict[str, Any]:
    branches = await github_service.get_repo_branches(owner, repo)
    return {"branches": branches}


def _project_for_push(db: Session, project_id: str) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise NotFoundError("Project not found.")
    if project.source_type != "github" or not project.source_url:
        raise ConflictError("Only projects imported from GitHub can be updated on GitHub.")
    return project


@router.post("/push-preview", summary="Prepare a diff between the local document and the remote GitHub file")
async def github_push_preview(payload: GithubPushPreviewRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    project = _project_for_push(db, payload.project_id)
    if not github_service.get_github_token():
        raise GitHubError("Connect a GitHub account before preparing a remote update.")
    doc: Document | None = None
    if payload.document_id:
        doc = db.get(Document, payload.document_id)
        if doc is None or doc.project_id != project.id:
            raise NotFoundError("Document not found in this project.")
    filename = (doc.filename if doc else payload.filename) or ""
    if not filename or "/" in filename or "\\" in filename or filename.startswith("."):
        raise ValidationError("A top-level documentation filename is required (for example README.md).")
    local_content = payload.content if payload.content is not None else (doc.content if doc else None)
    if local_content is None:
        raise ValidationError("No local content was provided to compare.")
    branch = payload.branch or project.source_branch or "main"
    owner, repo = github_service.resolve_push_target(project, owner=payload.owner, repo=payload.repo)
    remote = await github_service.get_remote_document(
        db, project, filename, owner=owner, repo=repo, branch=branch
    )
    remote_content = remote["content"] if remote else None
    if remote_content is None:
        diff_lines = list(difflib.unified_diff([], local_content.splitlines(keepends=True), fromfile=f"a/{filename} (remote: not found)", tofile=f"b/{filename} (local)", lineterm="\n"))
        status = "create"
    else:
        diff_lines = list(difflib.unified_diff(remote_content.splitlines(keepends=True), local_content.splitlines(keepends=True), fromfile=f"a/{filename} (remote)", tofile=f"b/{filename} (local)", lineterm="\n"))
        status = "update" if remote_content != local_content else "unchanged"
    diff = "".join(line if line.endswith("\n") else line + "\n" for line in diff_lines)
    if len(diff) > MAX_DIFF_CHARS:
        diff = diff[:MAX_DIFF_CHARS] + "\n... [diff truncated]\n"
    return {
        "owner": owner,
        "repo": repo,
        "branch": branch,
        "filename": filename,
        "remote_exists": remote is not None,
        "remote_sha": remote.get("sha") if remote else None,
        "remote_html_url": remote.get("html_url") if remote else None,
        "remote_content": remote_content,
        "local_content": local_content,
        "diff": diff,
        "status": status,
        "additions": sum(1 for line in diff.splitlines() if line.startswith("+") and not line.startswith("+++")),
        "deletions": sum(1 for line in diff.splitlines() if line.startswith("-") and not line.startswith("---")),
        "confirm_required": "Review the diff and confirm to create a commit on GitHub. ReadSage never pushes without your explicit confirmation.",
    }


@router.post("/push", summary="Create or update a documentation file on GitHub after explicit confirmation")
async def github_push(payload: GithubPushRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    if not payload.confirm:
        raise ValidationError("Remote changes require explicit confirmation (confirm=true) after reviewing the diff.")
    project = _project_for_push(db, payload.project_id)
    doc: Document | None = None
    if payload.document_id:
        doc = db.get(Document, payload.document_id)
        if doc is None or doc.project_id != project.id:
            raise NotFoundError("Document not found in this project.")
    filename = (doc.filename if doc else payload.filename) or ""
    if not filename or "/" in filename or "\\" in filename or filename.startswith("."):
        raise ValidationError("A top-level documentation filename is required.")
    if doc is None:
        raise ValidationError("Save the document locally before pushing it to GitHub.")
    target_owner, target_repo = github_service.resolve_push_target(
        project, owner=payload.owner, repo=payload.repo
    )
    result = await github_service.push_document(
        db,
        project,
        filename=filename,
        content=doc.content,
        message=payload.message,
        branch=payload.branch or project.source_branch,
        expected_remote_sha=payload.expected_remote_sha,
        owner=target_owner,
        repo=target_repo,
    )
    return {"pushed": True, "result": result, "note": "A commit was created on the selected branch. No pull request was opened."}
