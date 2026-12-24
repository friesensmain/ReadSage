"""Project import, analysis, skill planning, generation, audit and verification."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from contextlib import suppress
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import enforce_default_limit, enforce_generation_limit, get_project
from app.auditor.auditor import audit_document
from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, ReadSageError, ValidationError
from app.core.ratelimit import generation_limiter
from app.core.time import to_iso_utc
from app.database.session import SessionLocal, get_db
from app.documentation.generator import plan_for_project, require_analysis, run_generation
from app.documentation.sections import DOC_TYPES, SECTION_ORDER
from app.documentation.templates import get_template
from app.models import AuditRun, Document, Project, ProviderConfig
from app.repository.evidence import collect_evidence
from app.repository.importer import (
    build_tree,
    get_project_file_rows,
    project_files_dir,
    read_repository_file,
)
from app.schemas.requests import (
    AuditRequest,
    GenerateRequest,
    GithubImportRequest,
    ImproveRequest,
    PlanRequest,
    ProjectUpdateRequest,
    SectionRequest,
    VerifyRequest,
)
from app.services import projects as project_service
from app.services.app_settings import get_app_settings, is_path_excluded
from app.services.credentials import get_credential_store
from app.services.providers import resolve_default
from app.verification.verifier import verify_document

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/projects", tags=["projects"])


# ---------------------------------------------------------------------------
# Import
# ---------------------------------------------------------------------------


def _read_upload_limited(upload: UploadFile, limit: int) -> bytes:
    data = upload.file.read(limit + 1)
    if len(data) > limit:
        raise ValidationError(f"Upload exceeds the {limit // (1024 * 1024)} MiB limit.")
    return data


@router.post("/import", status_code=201, summary="Import a project from a ZIP archive, folder upload or individual files")
async def import_project(
    request: Request,
    source_type: str = Form("files"),
    name: str = Form(""),
    paths: list[str] = Form(default=[]),
    files: list[UploadFile] = File(default=[]),
    archive: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    enforce_default_limit(request)
    settings = get_settings()
    clean_name = name.strip()[:200] or None

    if source_type == "zip" or (archive is not None and not files):
        if archive is None:
            raise ValidationError("Upload a .zip archive in the 'archive' field.")
        filename = archive.filename or "repository.zip"
        if not filename.lower().endswith(".zip"):
            raise ValidationError("Only .zip archives are supported. Use folder or file upload for other formats.")
        data = await asyncio.to_thread(_read_upload_limited, archive, settings.max_upload_bytes)
        project = await asyncio.to_thread(
            project_service.create_project_from_zip, db, archive_name=filename, data=data, name=clean_name
        )
        return {"project": project_service.project_detail(db, project)}

    if not files:
        raise ValidationError("No files were uploaded.")

    uploads: list[tuple[str, bytes]] = []
    total = 0
    for idx, upload in enumerate(files):
        rel = paths[idx] if idx < len(paths) and paths[idx] else (upload.filename or f"file_{idx}")
        data = await upload.read(settings.max_file_bytes_for_ai * 4 + 1)
        if len(data) > settings.max_file_bytes_for_ai * 4:
            raise ValidationError(f"File '{rel}' exceeds the per-file import limit.")
        total += len(data)
        if total > settings.max_extracted_bytes:
            raise ValidationError("Upload exceeds the maximum configured import size.")
        uploads.append((rel, data))

    kind = source_type if source_type in {"files", "folder"} else "files"
    project = await asyncio.to_thread(
        project_service.create_project_from_uploads, db, files=uploads, source_type=kind, name=clean_name
    )
    return {"project": project_service.project_detail(db, project)}


@router.post("/github", status_code=201, summary="Import a repository from GitHub (public, or private when connected)")
async def import_github(payload: GithubImportRequest, request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    enforce_default_limit(request)
    project = await project_service.create_project_from_github(db, url=payload.url, branch=payload.branch)
    return {"project": project_service.project_detail(db, project)}


# ---------------------------------------------------------------------------
# CRUD
# ---------------------------------------------------------------------------


@router.get("", summary="List imported projects")
def list_projects(db: Session = Depends(get_db)) -> dict[str, Any]:
    projects = list(db.scalars(select(Project).order_by(Project.updated_at.desc())).all())
    return {"projects": [project_service.project_summary(db, p) for p in projects]}


@router.get("/{project_id}", summary="Project workspace detail")
def get_project_detail(project: Project = Depends(get_project), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"project": project_service.project_detail(db, project)}


@router.patch("/{project_id}", summary="Update project name or default provider/model")
def update_project(
    payload: ProjectUpdateRequest, project: Project = Depends(get_project), db: Session = Depends(get_db)
) -> dict[str, Any]:
    if payload.name is not None:
        project.name = payload.name.strip()[:200]
    if payload.default_provider is not None:
        if payload.default_provider == "":
            project.default_provider = None
            project.default_model = None
        else:
            config = db.scalar(select(ProviderConfig).where(ProviderConfig.provider == payload.default_provider))
            if config is None:
                raise ValidationError(f"Provider '{payload.default_provider}' is not configured.")
            project.default_provider = payload.default_provider
            if payload.default_model is not None:
                project.default_model = payload.default_model or None
    elif payload.default_model is not None:
        project.default_model = payload.default_model or None
    db.commit()
    db.refresh(project)
    return {"project": project_service.project_detail(db, project)}


@router.delete("/{project_id}", summary="Delete a project and its local files, documents and history")
def delete_project(project: Project = Depends(get_project), db: Session = Depends(get_db)) -> dict[str, Any]:
    project_service.delete_project(db, project)
    return {"deleted": True, "id": project.id}


# ---------------------------------------------------------------------------
# Tree & files
# ---------------------------------------------------------------------------


@router.get("/{project_id}/tree", summary="Repository file tree (nested, or flat and paginated)")
def get_tree(
    limit: int = Query(default=5000, ge=1, le=20_000),
    offset: int = Query(default=0, ge=0),
    flat: bool = Query(default=False),
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = get_project_file_rows(db, project.id)
    if flat:
        page = rows[offset : offset + limit]
        return {
            "flat": True,
            "total": len(rows),
            "offset": offset,
            "limit": limit,
            "files": [
                {"path": r.path, "size": r.size, "language": r.language, "is_binary": r.is_binary} for r in page
            ],
        }
    tree = build_tree(rows, limit=limit)
    return {"flat": False, "total": len(rows), "truncated": len(rows) > limit, "tree": tree}


@router.get("/{project_id}/file", summary="Read a text file from the repository snapshot")
def get_file(
    path: str = Query(min_length=1, max_length=500),
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    content = read_repository_file(project.id, path)
    rows = get_project_file_rows(db, project.id)
    meta = next((r for r in rows if r.path == path), None)
    return {
        "path": path,
        "content": content,
        "size": meta.size if meta else len(content.encode("utf-8")),
        "language": meta.language if meta else None,
    }


# ---------------------------------------------------------------------------
# Analysis
# ---------------------------------------------------------------------------


@router.post("/{project_id}/analyze", summary="Run static repository analysis")
async def analyze_project(project: Project = Depends(get_project), db: Session = Depends(get_db)) -> dict[str, Any]:
    analysis = await asyncio.to_thread(project_service.run_analysis, db, project)
    return {"analysis": analysis.data, "summary": analysis.summary, "created_at": to_iso_utc(analysis.created_at)}


@router.get("/{project_id}/analysis", summary="Latest repository analysis and history")
def get_analysis(project: Project = Depends(get_project), db: Session = Depends(get_db)) -> dict[str, Any]:
    from app.models import Analysis

    latest = project_service.latest_analysis_row(db, project.id)
    history = list(
        db.scalars(select(Analysis).where(Analysis.project_id == project.id).order_by(Analysis.created_at.desc()).limit(10)).all()
    )
    return {
        "analysis": latest.data if latest else None,
        "summary": latest.summary if latest else None,
        "created_at": to_iso_utc(latest.created_at) if latest else None,
        "history": [
            {"id": a.id, "created_at": to_iso_utc(a.created_at), "summary": a.summary}
            for a in history
        ],
    }


# ---------------------------------------------------------------------------
# Skill plan
# ---------------------------------------------------------------------------


@router.post("/{project_id}/skills/plan", summary="Build the dynamic specialist plan without calling an AI provider")
def skill_plan(payload: PlanRequest, project: Project = Depends(get_project), db: Session = Depends(get_db)) -> dict[str, Any]:
    plan = plan_for_project(
        db,
        project,
        doc_type=payload.doc_type,
        template=payload.template or project_service.default_template_for(db),
        task=payload.task,
        section=payload.section,
        provider=payload.provider,
        model=payload.model,
        language=payload.language,
    )
    return {"plan": plan, "doc_types": DOC_TYPES, "section_order": SECTION_ORDER}


# ---------------------------------------------------------------------------
# Transmission preview
# ---------------------------------------------------------------------------


@router.post("/{project_id}/generate/preview", summary="Show which provider and repository content would be sent before generation")
def preview_transmission(
    payload: GenerateRequest, project: Project = Depends(get_project), db: Session = Depends(get_db)
) -> dict[str, Any]:
    analysis = require_analysis(db, project.id)
    template_id = payload.template or (project_service.default_template_for(db) if payload.doc_type == "readme" else None)
    plan = plan_for_project(
        db,
        project,
        doc_type=payload.doc_type,
        template=template_id,
        task="generate",
        provider=payload.provider or project.default_provider,
        model=payload.model,
        language=payload.language,
    )
    chosen_provider = payload.provider or project.default_provider
    chosen_model = payload.model or (project.default_model if chosen_provider == project.default_provider else None)
    resolved = resolve_default(db) if not chosen_provider else None
    if chosen_provider:
        config = db.scalar(select(ProviderConfig).where(ProviderConfig.provider == chosen_provider))
        if config is None or not get_credential_store().has(f"provider:{chosen_provider}"):
            raise ConflictError(f"{chosen_provider} is not configured with an API key. Add one under AI Providers.")
        provider_key = chosen_provider
        model = chosen_model or config.default_model
        if not model:
            raise ConflictError(f"No model is selected for {config.label}. Choose a model under AI Providers.")
        provider_label = config.label
    elif resolved is not None:
        config, _adapter, model = resolved
        provider_key = config.provider
        provider_label = config.label
    else:
        raise ConflictError(
            "No AI provider is configured. Add an API key and select a default model under AI Providers.",
            details={"action": "configure_provider"},
        )

    prefs = get_app_settings(db)
    excluded_patterns = prefs.get("excluded_paths") or []
    refs = plan.get("evidence_refs", [])
    excluded_by_user = [r for r in refs if is_path_excluded(r, excluded_patterns)]
    refs = [r for r in refs if not is_path_excluded(r, excluded_patterns)]
    limits: dict[str, int] = {}
    if prefs.get("ai_max_files"):
        limits["max_files"] = int(prefs["ai_max_files"])
    if prefs.get("ai_max_file_chars"):
        limits["max_chars_per_file"] = int(prefs["ai_max_file_chars"])
    evidence = collect_evidence(project_files_dir(project.id), refs, **limits)
    secret_files = set((analysis.get("secrets") or {}).get("files_with_secrets") or [])

    return {
        "provider": provider_key,
        "provider_label": provider_label,
        "model": model,
        "doc_type": payload.doc_type,
        "template": plan.get("template"),
        "template_name": plan.get("template_name"),
        "language": plan.get("language"),
        "language_name": plan.get("language_name"),
        "notice": (
            "ReadSage is local-first, but AI generation sends the evidence listed below to "
            f"{provider_label} for processing under that provider's own terms and privacy policy. "
            "Detected secrets are redacted automatically. Exclude paths in Settings to remove more."
        ),
        "files": [
            {
                "path": item.path,
                "chars": len(item.content),
                "truncated": item.truncated,
                "redactions": item.redactions,
                "injection_lines_removed": item.injection_lines_removed,
                "had_secret_findings": item.path in secret_files,
            }
            for item in evidence.items
        ],
        "total_chars": evidence.total_chars,
        "redactions": sum(i.redactions for i in evidence.items),
        "excluded_by_user": excluded_by_user,
        "stages": [
            {"key": s["key"], "name": s["name"], "specialists": s["specialist_names"], "output": s["output"]}
            for s in plan.get("stages", [])
        ],
        "specialists": [s["name"] for s in plan.get("selected_specialists", [])],
    }


# ---------------------------------------------------------------------------
# Generation
# ---------------------------------------------------------------------------


@router.post("/{project_id}/generate", summary="Generate a documentation type with the dynamic skill pipeline")
async def generate_document(
    payload: GenerateRequest, request: Request, project: Project = Depends(get_project), db: Session = Depends(get_db)
) -> dict[str, Any]:
    enforce_generation_limit(request)
    result = await run_generation(
        db,
        project,
        doc_type=payload.doc_type,
        template=payload.template or project_service.default_template_for(db),
        task="generate",
        provider=payload.provider or project.default_provider,
        model=payload.model,
        language=payload.language,
        stream=False,
    )
    return {"result": result}


def _sse(event: dict[str, Any]) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"


@router.post("/{project_id}/generate/stream", summary="Generate a document with Server-Sent Events progress and token streaming")
async def generate_document_stream(project_id: str, payload: GenerateRequest, request: Request) -> StreamingResponse:
    client_host = request.client.host if request.client else "local"

    async def event_source() -> AsyncIterator[str]:
        # This generator owns its DB session. The generation task borrows it and
        # must be fully awaited (including after cancellation) before close().
        db = SessionLocal()
        task: asyncio.Task[Any] | None = None
        try:
            project = db.get(Project, project_id)
            if project is None:
                yield _sse({"type": "error", "error": {"code": "not_found", "message": "Project not found."}})
                return
            if not generation_limiter.allow(client_host):
                yield _sse({"type": "error", "error": {"code": "provider_rate_limited", "message": "Generation rate limit reached. Wait a minute and try again."}})
                return
            queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

            async def on_event(event: dict[str, Any]) -> None:
                await queue.put(event)

            task = asyncio.create_task(
                run_generation(
                    db,
                    project,
                    doc_type=payload.doc_type,
                    template=payload.template or project_service.default_template_for(db),
                    task="generate",
                    provider=payload.provider or project.default_provider,
                    model=payload.model,
                    language=payload.language,
                    on_event=on_event,
                    stream=True,
                )
            )
            yield _sse({"type": "start", "doc_type": payload.doc_type})
            while True:
                getter = asyncio.create_task(queue.get())
                done, _ = await asyncio.wait({getter, task}, return_when=asyncio.FIRST_COMPLETED)
                if getter in done:
                    yield _sse(getter.result())
                    if task not in done:
                        continue
                    break
                getter.cancel()
                with suppress(asyncio.CancelledError):
                    await getter
                break
            while not queue.empty():
                yield _sse(queue.get_nowait())
            try:
                result = task.result()
            except ReadSageError as exc:
                yield _sse({"type": "error", "error": {"code": exc.code, "message": exc.message, "details": exc.details}})
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                logger.exception("Generation stream failed")
                yield _sse({"type": "error", "error": {"code": "internal_error", "message": "Generation failed unexpectedly. Check the backend log."}})
            else:
                yield _sse({"type": "result", "result": result})
        finally:
            if task is not None:
                if not task.done():
                    task.cancel()
                # Wait for the task to finish before closing the session it uses,
                # even when this stream itself is being cancelled on disconnect.
                while not task.done():
                    try:
                        await asyncio.shield(task)
                    except asyncio.CancelledError:
                        if task.done():
                            break
                        continue
                    except Exception:  # noqa: BLE001
                        break
                if not task.cancelled():
                    with suppress(Exception):
                        task.exception()
            with suppress(Exception):
                db.rollback()
            db.close()

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


@router.post("/{project_id}/improve", summary="Improve the saved document (optionally driven by an audit)")
async def improve_document(
    payload: ImproveRequest, request: Request, project: Project = Depends(get_project), db: Session = Depends(get_db)
) -> dict[str, Any]:
    enforce_generation_limit(request)
    result = await run_generation(
        db,
        project,
        doc_type=payload.doc_type,
        template=payload.template or (project_service.default_template_for(db) if payload.doc_type == "readme" else None),
        task="improve",
        provider=payload.provider or project.default_provider,
        model=payload.model,
        audit_id=payload.audit_id,
        language=payload.language,
    )
    return {"result": result}


@router.post("/{project_id}/regenerate-section", summary="Regenerate a single README section and merge it into the saved document")
async def regenerate_section(
    payload: SectionRequest, request: Request, project: Project = Depends(get_project), db: Session = Depends(get_db)
) -> dict[str, Any]:
    enforce_generation_limit(request)
    result = await run_generation(
        db,
        project,
        doc_type=payload.doc_type,
        template=payload.template,
        task="section",
        section=payload.section,
        provider=payload.provider or project.default_provider,
        model=payload.model,
        language=payload.language,
    )
    return {"result": result}


# ---------------------------------------------------------------------------
# Audit & verification
# ---------------------------------------------------------------------------


def _resolve_document(db: Session, project_id: str, document_id: str | None) -> Document | None:
    if document_id:
        doc = db.get(Document, document_id)
        if doc is None or doc.project_id != project_id:
            raise NotFoundError(f"Document '{document_id}' was not found in this project.")
        return doc
    return None


@router.post("/{project_id}/audit", summary="Audit a document (or the latest saved document) for quality and evidence")
def audit(
    payload: AuditRequest, project: Project = Depends(get_project), db: Session = Depends(get_db)
) -> dict[str, Any]:
    analysis = require_analysis(db, project.id)
    doc = _resolve_document(db, project.id, payload.document_id)
    content = payload.content if payload.content is not None else (doc.content if doc else None)
    if content is None:
        latest = db.scalar(
            select(Document).where(Document.project_id == project.id).order_by(Document.updated_at.desc()).limit(1)
        )
        if latest is None:
            raise ConflictError("There is no saved document to audit yet. Generate a document first.")
        doc = latest
        content = latest.content
    doc_type = payload.doc_type or (doc.doc_type if doc else "readme")
    template_id = payload.template or (doc.template if doc else None) or (project_service.default_template_for(db) if doc_type == "readme" else None)
    rows = get_project_file_rows(db, project.id)
    result = audit_document(
        content,
        analysis,
        [r.path for r in rows],
        doc_type=doc_type,
        template_id=template_id,
        root=project_files_dir(project.id),
        document_filename=doc.filename if doc else None,
    )
    run = AuditRun(project_id=project.id, document_id=doc.id if doc else None, score=float(result["score"]), data=result)
    db.add(run)
    db.commit()
    db.refresh(run)
    return {"audit": result, "id": run.id, "created_at": to_iso_utc(run.created_at)}


@router.get("/{project_id}/audits", summary="Audit history for a project")
def list_audits(project: Project = Depends(get_project), db: Session = Depends(get_db)) -> dict[str, Any]:
    rows = list(
        db.scalars(select(AuditRun).where(AuditRun.project_id == project.id).order_by(AuditRun.created_at.desc()).limit(30)).all()
    )
    return {"audits": [project_service.audit_summary(a) for a in rows]}


@router.post("/{project_id}/verify", summary="Statically verify commands and claims in a document")
def verify(
    payload: VerifyRequest, project: Project = Depends(get_project), db: Session = Depends(get_db)
) -> dict[str, Any]:
    analysis = require_analysis(db, project.id)
    doc = _resolve_document(db, project.id, payload.document_id)
    content = payload.content if payload.content is not None else (doc.content if doc else None)
    if content is None:
        # Match audit behaviour: verify the most recently updated saved document.
        latest = db.scalar(
            select(Document)
            .where(Document.project_id == project.id)
            .order_by(Document.updated_at.desc(), Document.id.desc())
            .limit(1)
        )
        if latest is None:
            raise ConflictError("There is no saved document to verify yet.")
        content = latest.content
    rows = get_project_file_rows(db, project.id)
    return {"verification": verify_document(content, analysis, [r.path for r in rows], root=project_files_dir(project.id))}


@router.get("/{project_id}/documents", summary="List documents in the project workspace")
def list_documents(project: Project = Depends(get_project), db: Session = Depends(get_db)) -> dict[str, Any]:
    docs = list(
        db.scalars(select(Document).where(Document.project_id == project.id).order_by(Document.updated_at.desc())).all()
    )
    return {"documents": [project_service.document_summary(d) for d in docs]}


__all__ = ["router", "get_template"]
