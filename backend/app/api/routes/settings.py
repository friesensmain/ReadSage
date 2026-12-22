"""Settings, privacy controls, backup and restore."""

from __future__ import annotations

import json
import shutil
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import __version__
from app.core.config import get_settings
from app.core.errors import ValidationError
from app.database.session import get_db
from app.documentation.languages import DOC_LANGUAGE_CODES, language_payload
from app.documentation.sections import DOC_TYPES
from app.documentation.templates import TEMPLATES, TEMPLATES_BY_ID
from app.models import (
    Analysis,
    AppSetting,
    AuditRun,
    Document,
    DocumentVersion,
    Generation,
    GitHubAccount,
    Project,
    ProjectFile,
    ProviderConfig,
)
from app.schemas.requests import SettingsResetRequest, SettingsUpdateRequest
from app.services.app_settings import get_app_settings, update_app_settings
from app.services.credentials import get_credential_store
from app.services.providers import list_provider_states

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", summary="Read preferences, local limits and privacy posture")
def read_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    settings = get_settings()
    store = get_credential_store()
    return {
        "preferences": get_app_settings(db),
        "languages": language_payload(),
        "templates": [{"id": t["id"], "name": t["name"]} for t in TEMPLATES],
        "doc_types": [{"id": k, "label": v["label"]} for k, v in DOC_TYPES.items()],
        "limits": {
            "max_upload_bytes": settings.max_upload_bytes,
            "max_extracted_bytes": settings.max_extracted_bytes,
            "max_file_count": settings.max_file_count,
            "max_file_bytes_for_ai": settings.max_file_bytes_for_ai,
            "max_files_for_ai": settings.max_files_for_ai,
        },
        "runtime": {
            "host": settings.host,
            "port": settings.port,
            "data_dir": str(settings.data_dir),
            "credential_backend": store.backend,
            "uses_os_credential_store": store.using_os_store,
            "version": __version__,
        },
        "privacy": {
            "telemetry": False,
            "analytics": False,
            "cloud_account_required": False,
            "local_database": "SQLite in the ReadSage data directory",
            "note": (
                "Everything stays on this computer unless you explicitly run an AI generation or import a "
                "GitHub repository. AI generation sends only the evidence previewed before you confirm; "
                "secrets are redacted automatically."
            ),
        },
    }


@router.patch("", summary="Update preferences (exclusions, AI evidence limits, default template, default document language)")
def patch_settings(payload: SettingsUpdateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    patch: dict[str, Any] = {}
    if payload.excluded_paths is not None:
        cleaned: list[str] = []
        for raw in payload.excluded_paths[:200]:
            pattern = str(raw).strip().replace("\\", "/")
            if not pattern:
                continue
            if len(pattern) > 200:
                raise ValidationError("Exclusion patterns must be 200 characters or fewer.")
            if pattern.startswith("/") or ":" in pattern or ".." in pattern.split("/"):
                raise ValidationError(f"Exclusion pattern must be relative to the repository root: {pattern!r}")
            cleaned.append(pattern)
        patch["excluded_paths"] = list(dict.fromkeys(cleaned))
    if payload.ai_max_files is not None:
        patch["ai_max_files"] = payload.ai_max_files
    if payload.ai_max_file_chars is not None:
        patch["ai_max_file_chars"] = payload.ai_max_file_chars
    if payload.default_template is not None:
        if payload.default_template not in TEMPLATES_BY_ID:
            raise ValidationError("Unknown template.")
        patch["default_template"] = payload.default_template
    if payload.default_doc_language is not None:
        if payload.default_doc_language not in DOC_LANGUAGE_CODES:
            raise ValidationError("Unknown document language.")
        patch["default_doc_language"] = payload.default_doc_language
    prefs = update_app_settings(db, patch)
    return {"preferences": prefs}


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None and hasattr(value, "isoformat") else None


@router.get("/backup", summary="Download a JSON backup of local ReadSage data (never includes API keys)")
def backup(db: Session = Depends(get_db)) -> Response:
    payload: dict[str, Any] = {
        "format": "readsage-backup",
        "version": 1,
        "exported_at": datetime.now(UTC).isoformat(),
        "app_version": __version__,
        "note": "Credentials (API keys and GitHub token) are intentionally excluded from backups.",
        "preferences": get_app_settings(db),
        "providers": [
            {
                "provider": c.provider,
                "label": c.label,
                "default_model": c.default_model,
                "is_default": c.is_default,
                "settings": c.settings,
            }
            for c in db.scalars(select(ProviderConfig)).all()
        ],
        "projects": [],
    }
    for project in db.scalars(select(Project)).all():
        docs = []
        for doc in db.scalars(select(Document).where(Document.project_id == project.id)).all():
            docs.append(
                {
                    "id": doc.id,
                    "doc_type": doc.doc_type,
                    "filename": doc.filename,
                    "title": doc.title,
                    "content": doc.content,
                    "template": doc.template,
                    "version": doc.version,
                    "metadata": doc.metadata_ or {},
                    "created_at": _iso(doc.created_at),
                    "updated_at": _iso(doc.updated_at),
                    "versions": [
                        {
                            "version": v.version,
                            "content": v.content,
                            "label": v.label,
                            "source": v.source,
                            "created_at": _iso(v.created_at),
                        }
                        for v in doc.versions
                    ],
                }
            )
        generations = [
            {
                "id": g.id,
                "document_id": g.document_id,
                "doc_type": g.doc_type,
                "template": g.template,
                "provider": g.provider,
                "model": g.model,
                "status": g.status,
                "content": g.content,
                "skill_plan": g.skill_plan,
                "verification": g.verification,
                "analysis_meta": g.analysis_meta,
                "prompt_tokens": g.prompt_tokens,
                "completion_tokens": g.completion_tokens,
                "error": g.error,
                "created_at": _iso(g.created_at),
            }
            for g in db.scalars(select(Generation).where(Generation.project_id == project.id)).all()
        ]
        analyses = [
            {"created_at": _iso(a.created_at), "summary": a.summary, "data": a.data}
            for a in db.scalars(select(Analysis).where(Analysis.project_id == project.id)).all()
        ]
        audits = [
            {"id": a.id, "document_id": a.document_id, "score": a.score, "data": a.data, "created_at": _iso(a.created_at)}
            for a in db.scalars(select(AuditRun).where(AuditRun.project_id == project.id)).all()
        ]
        payload["projects"].append(
            {
                "id": project.id,
                "name": project.name,
                "description": project.description,
                "source_type": project.source_type,
                "source_url": project.source_url,
                "source_branch": project.source_branch,
                "default_provider": project.default_provider,
                "default_model": project.default_model,
                "metadata": project.metadata_ or {},
                "created_at": _iso(project.created_at),
                "updated_at": _iso(project.updated_at),
                "last_analyzed_at": _iso(project.last_analyzed_at),
                "documents": docs,
                "generations": generations,
                "analyses": analyses,
                "audits": audits,
            }
        )
    filename = f"readsage-backup-{datetime.now(UTC).strftime('%Y%m%d-%H%M%S')}.json"
    return Response(
        content=json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8"),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/restore", summary="Restore documents, history and audits from a ReadSage backup into existing projects")
async def restore(file: UploadFile = File(...), db: Session = Depends(get_db)) -> dict[str, Any]:
    settings = get_settings()
    raw = await file.read(settings.max_upload_bytes + 1)
    if len(raw) > settings.max_upload_bytes:
        raise ValidationError("Backup file is too large.")
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValidationError("The backup file is not valid JSON.") from exc
    if not isinstance(payload, dict) or payload.get("format") != "readsage-backup":
        raise ValidationError("This is not a ReadSage backup file.")
    restored = {"documents": 0, "generations": 0, "audits": 0, "projects_missing": 0, "skipped": 0}
    for proj in payload.get("projects", []):
        project = db.get(Project, proj.get("id"))
        if project is None:
            restored["projects_missing"] += 1
            continue
        from datetime import datetime as _dt

        for doc_data in proj.get("documents", []):
            existing = db.scalar(
                select(Document).where(Document.project_id == project.id, Document.filename == doc_data.get("filename"))
            )
            if existing is not None:
                restored["skipped"] += 1
                continue
            doc = Document(
                id=doc_data["id"],
                project_id=project.id,
                doc_type=doc_data.get("doc_type", "readme"),
                filename=doc_data.get("filename", "README.md"),
                title=doc_data.get("title", "README"),
                content=doc_data.get("content", ""),
                template=doc_data.get("template"),
                version=int(doc_data.get("version", 1)),
                metadata_=doc_data.get("metadata") or {},
            )
            db.add(doc)
            db.flush()
            for v in doc_data.get("versions", []):
                db.add(
                    DocumentVersion(
                        document_id=doc.id,
                        version=int(v.get("version", 1)),
                        content=v.get("content", ""),
                        label=str(v.get("label", "Restored"))[:160],
                        source=str(v.get("source", "restore")),
                    )
                )
            restored["documents"] += 1
        for gen_data in proj.get("generations", []):
            if db.get(Generation, gen_data.get("id")):
                restored["skipped"] += 1
                continue
            created = None
            if gen_data.get("created_at"):
                try:
                    created = _dt.fromisoformat(str(gen_data["created_at"]))
                except ValueError:
                    created = None
            gen = Generation(
                id=gen_data["id"],
                project_id=project.id,
                document_id=gen_data.get("document_id"),
                doc_type=gen_data.get("doc_type", "readme"),
                template=gen_data.get("template"),
                provider=gen_data.get("provider", "unknown"),
                model=gen_data.get("model", "unknown"),
                status=gen_data.get("status", "completed"),
                content=gen_data.get("content", ""),
                skill_plan=gen_data.get("skill_plan") or {},
                verification=gen_data.get("verification") or {},
                analysis_meta=gen_data.get("analysis_meta") or {},
                prompt_tokens=gen_data.get("prompt_tokens"),
                completion_tokens=gen_data.get("completion_tokens"),
                error=gen_data.get("error"),
            )
            if created is not None:
                gen.created_at = created
            db.add(gen)
            restored["generations"] += 1
        existing_audits = {a.id for a in db.scalars(select(AuditRun).where(AuditRun.project_id == project.id)).all()}
        for a in proj.get("audits", []):
            if a.get("id") in existing_audits:
                restored["skipped"] += 1
                continue
            run = AuditRun(
                id=a["id"], project_id=project.id, document_id=a.get("document_id"),
                score=float(a.get("score", 0)), data=a.get("data") or {},
            )
            db.add(run)
            restored["audits"] += 1
        db.commit()
    return {
        "restored": restored,
        "note": "Projects must exist locally before restoring their documents and history. Credentials are never restored from backups; re-enter API keys under AI Providers.",
    }


@router.post("/reset", summary="Delete all local ReadSage data (projects, documents, history, credentials)")
def reset(payload: SettingsResetRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    settings = get_settings()
    store = get_credential_store()
    for provider in ("openrouter", "deepseek", "openai", "gemini", "anthropic"):
        store.delete(f"provider:{provider}")
    store.delete("github:token")
    for model in (
        Generation, AuditRun, DocumentVersion, Document, Analysis, ProjectFile, Project,
        ProviderConfig, GitHubAccount, AppSetting,
    ):
        db.execute(delete(model))
    db.commit()
    if settings.projects_dir.exists():
        shutil.rmtree(settings.projects_dir, ignore_errors=True)
    settings.ensure_dirs()
    return {"reset": True, "note": "All local ReadSage data and stored credentials were deleted."}


@router.get("/providers", summary="Provider setup status (convenience alias)")
def provider_status(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"providers": list_provider_states(db)}
