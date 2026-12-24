"""Settings, privacy controls, backup and restore."""

from __future__ import annotations

import json
import math
import re
import shutil
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import Response
from sqlalchemy import delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import __version__
from app.core.config import get_settings
from app.core.errors import ConflictError, ValidationError
from app.core.time import now_iso, parse_iso_utc, to_iso_utc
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
    return to_iso_utc(value) if isinstance(value, datetime) else None


@router.get("/backup", summary="Download a JSON backup of local ReadSage data (never includes API keys)")
def backup(db: Session = Depends(get_db)) -> Response:
    payload: dict[str, Any] = {
        "format": "readsage-backup",
        "version": 1,
        "exported_at": now_iso(),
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


_BACKUP_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_MAX_BACKUP_ITEMS = 50_000


def _backup_text(
    data: dict[str, Any],
    key: str,
    *,
    field: str,
    max_length: int,
    default: str | None = None,
    required: bool = False,
) -> str | None:
    value = data.get(key, default)
    if value is None:
        if required:
            raise ValidationError(f"Backup field '{field}' is required.", details={"field": field})
        return default
    if not isinstance(value, str):
        raise ValidationError(f"Backup field '{field}' must be a string.", details={"field": field})
    if len(value) > max_length:
        raise ValidationError(
            f"Backup field '{field}' exceeds the {max_length} character limit.",
            details={"field": field},
        )
    return value


def _backup_int(
    data: dict[str, Any],
    key: str,
    *,
    field: str,
    default: int | None = None,
    minimum: int = 0,
    maximum: int | None = None,
    required: bool = False,
) -> int | None:
    value = data.get(key, default)
    if value is None:
        if required:
            raise ValidationError(f"Backup field '{field}' is required.", details={"field": field})
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValidationError(f"Backup field '{field}' must be an integer.", details={"field": field})
    if value < minimum or (maximum is not None and value > maximum):
        raise ValidationError(f"Backup field '{field}' is out of range.", details={"field": field})
    return value


def _backup_identifier(
    data: dict[str, Any], key: str, *, field: str, required: bool = True
) -> str | None:
    value = data.get(key)
    if value is None:
        if required:
            raise ValidationError(f"Backup field '{field}' is required.", details={"field": field})
        return None
    if not isinstance(value, str) or not _BACKUP_ID_RE.match(value):
        raise ValidationError(f"Backup field '{field}' is not a valid identifier.", details={"field": field})
    return value


def _backup_dict(data: dict[str, Any], key: str, *, field: str) -> dict[str, Any]:
    value = data.get(key)
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise ValidationError(f"Backup field '{field}' must be an object.", details={"field": field})
    return value


def _backup_timestamp(data: dict[str, Any], key: str, *, field: str) -> datetime | None:
    value = data.get(key)
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValidationError(f"Backup field '{field}' has an invalid timestamp.", details={"field": field})
    parsed = parse_iso_utc(value)
    if parsed is None:
        raise ValidationError(f"Backup field '{field}' has an invalid timestamp.", details={"field": field})
    return parsed


def _backup_filename(value: str, *, field: str) -> str:
    if (
        not value
        or value.startswith(".")
        or "/" in value
        or "\\" in value
        or value in {".", ".."}
        or ".." in value
    ):
        raise ValidationError(
            f"Backup field '{field}' must be a top-level documentation filename.",
            details={"field": field},
        )
    return value


def _backup_list(data: dict[str, Any], key: str, *, field: str) -> list[Any]:
    value = data.get(key)
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValidationError(f"Backup field '{field}' must be an array.", details={"field": field})
    return value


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
    if payload.get("version") not in (None, 1):
        raise ValidationError("Unsupported backup version.", details={"field": "version"})
    projects = payload.get("projects", [])
    if not isinstance(projects, list):
        raise ValidationError("Backup field 'projects' must be an array.", details={"field": "projects"})
    if len(projects) > 1000:
        raise ValidationError("Backup contains too many projects.")

    restored = {"documents": 0, "generations": 0, "audits": 0, "projects_missing": 0, "skipped": 0}
    seen_projects: set[str] = set()
    try:
        for p_idx, proj in enumerate(projects):
            p_field = f"projects[{p_idx}]"
            if not isinstance(proj, dict):
                raise ValidationError(f"Backup field '{p_field}' must be an object.", details={"field": p_field})
            project_id = _backup_identifier(proj, "id", field=f"{p_field}.id")
            assert project_id is not None
            if project_id in seen_projects:
                raise ValidationError(
                    "The backup contains the same project more than once.", details={"field": f"{p_field}.id"}
                )
            seen_projects.add(project_id)
            project = db.get(Project, project_id)
            if project is None:
                restored["projects_missing"] += 1
                continue

            raw_docs = _backup_list(proj, "documents", field=f"{p_field}.documents")
            raw_gens = _backup_list(proj, "generations", field=f"{p_field}.generations")
            raw_audits = _backup_list(proj, "audits", field=f"{p_field}.audits")
            if len(raw_docs) + len(raw_gens) + len(raw_audits) > _MAX_BACKUP_ITEMS:
                raise ValidationError("Backup project contains too many records.", details={"field": p_field})

            project_created = _backup_timestamp(proj, "created_at", field=f"{p_field}.created_at")
            project_updated = _backup_timestamp(proj, "updated_at", field=f"{p_field}.updated_at")
            project_analyzed = _backup_timestamp(proj, "last_analyzed_at", field=f"{p_field}.last_analyzed_at")

            for d_idx, doc_data in enumerate(raw_docs):
                d_field = f"{p_field}.documents[{d_idx}]"
                if not isinstance(doc_data, dict):
                    raise ValidationError(f"Backup field '{d_field}' must be an object.", details={"field": d_field})
                doc_id = _backup_identifier(doc_data, "id", field=f"{d_field}.id")
                assert doc_id is not None
                doc_type = _backup_text(
                    doc_data, "doc_type", field=f"{d_field}.doc_type", max_length=40, default="readme"
                ) or "readme"
                if doc_type not in DOC_TYPES:
                    raise ValidationError(
                        f"Backup field '{d_field}.doc_type' is not a supported documentation type.",
                        details={"field": f"{d_field}.doc_type"},
                    )
                filename = _backup_filename(
                    _backup_text(
                        doc_data,
                        "filename",
                        field=f"{d_field}.filename",
                        max_length=200,
                        default=DOC_TYPES[doc_type]["filename"],
                    ) or "",
                    field=f"{d_field}.filename",
                )
                title = _backup_text(
                    doc_data, "title", field=f"{d_field}.title", max_length=200, default=DOC_TYPES[doc_type]["title"]
                ) or DOC_TYPES[doc_type]["title"]
                content = _backup_text(
                    doc_data, "content", field=f"{d_field}.content", max_length=400_000, default=""
                ) or ""
                template = _backup_text(
                    doc_data, "template", field=f"{d_field}.template", max_length=80, default=None
                )
                version = _backup_int(
                    doc_data, "version", field=f"{d_field}.version", default=1, minimum=1, maximum=1_000_000
                ) or 1
                metadata = _backup_dict(doc_data, "metadata", field=f"{d_field}.metadata")
                doc_created = _backup_timestamp(doc_data, "created_at", field=f"{d_field}.created_at")
                doc_updated = _backup_timestamp(doc_data, "updated_at", field=f"{d_field}.updated_at")
                raw_versions = _backup_list(doc_data, "versions", field=f"{d_field}.versions")
                if len(raw_versions) > _MAX_BACKUP_ITEMS:
                    raise ValidationError("Backup document contains too many versions.", details={"field": d_field})

                existing = db.scalar(
                    select(Document).where(Document.project_id == project.id, Document.filename == filename)
                )
                if existing is not None or db.get(Document, doc_id) is not None:
                    restored["skipped"] += 1
                    continue

                doc = Document(
                    id=doc_id,
                    project_id=project.id,
                    doc_type=doc_type,
                    filename=filename,
                    title=title,
                    content=content,
                    template=template,
                    version=version,
                    metadata_=metadata,
                )
                if doc_created is not None:
                    doc.created_at = doc_created
                if doc_updated is not None:
                    doc.updated_at = doc_updated
                db.add(doc)
                db.flush()
                seen_versions: set[int] = set()
                for v_idx, v in enumerate(raw_versions):
                    v_field = f"{d_field}.versions[{v_idx}]"
                    if not isinstance(v, dict):
                        raise ValidationError(f"Backup field '{v_field}' must be an object.", details={"field": v_field})
                    v_number = _backup_int(
                        v, "version", field=f"{v_field}.version", required=True, minimum=1, maximum=1_000_000
                    )
                    if v_number is None or v_number in seen_versions:
                        raise ValidationError(
                            f"Backup field '{v_field}.version' is duplicated.", details={"field": f"{v_field}.version"}
                        )
                    seen_versions.add(v_number)
                    v_content = _backup_text(
                        v, "content", field=f"{v_field}.content", max_length=400_000, default=""
                    ) or ""
                    v_label = _backup_text(
                        v, "label", field=f"{v_field}.label", max_length=160, default="Restored"
                    ) or "Restored"
                    v_source = _backup_text(
                        v, "source", field=f"{v_field}.source", max_length=30, default="restore"
                    ) or "restore"
                    v_created = _backup_timestamp(v, "created_at", field=f"{v_field}.created_at")
                    version_row = DocumentVersion(
                        document_id=doc.id,
                        version=v_number,
                        content=v_content,
                        label=v_label[:160],
                        source=v_source[:30],
                    )
                    if v_created is not None:
                        version_row.created_at = v_created
                    db.add(version_row)
                restored["documents"] += 1

            for g_idx, gen_data in enumerate(raw_gens):
                g_field = f"{p_field}.generations[{g_idx}]"
                if not isinstance(gen_data, dict):
                    raise ValidationError(f"Backup field '{g_field}' must be an object.", details={"field": g_field})
                gen_id = _backup_identifier(gen_data, "id", field=f"{g_field}.id")
                assert gen_id is not None
                gen_doc_id = _backup_identifier(
                    gen_data, "document_id", field=f"{g_field}.document_id", required=False
                )
                gen_doc_type = _backup_text(
                    gen_data, "doc_type", field=f"{g_field}.doc_type", max_length=40, default="readme"
                ) or "readme"
                if gen_doc_type not in DOC_TYPES:
                    raise ValidationError(
                        f"Backup field '{g_field}.doc_type' is not a supported documentation type.",
                        details={"field": f"{g_field}.doc_type"},
                    )
                gen_template = _backup_text(
                    gen_data, "template", field=f"{g_field}.template", max_length=80, default=None
                )
                gen_provider = _backup_text(
                    gen_data, "provider", field=f"{g_field}.provider", max_length=32, default="unknown"
                ) or "unknown"
                gen_model = _backup_text(
                    gen_data, "model", field=f"{g_field}.model", max_length=200, default="unknown"
                ) or "unknown"
                gen_status = _backup_text(
                    gen_data, "status", field=f"{g_field}.status", max_length=20, default="completed"
                ) or "completed"
                if gen_status not in {"completed", "failed", "streaming"}:
                    raise ValidationError(
                        f"Backup field '{g_field}.status' is invalid.", details={"field": f"{g_field}.status"}
                    )
                gen_content = _backup_text(
                    gen_data, "content", field=f"{g_field}.content", max_length=400_000, default=""
                ) or ""
                gen_plan = _backup_dict(gen_data, "skill_plan", field=f"{g_field}.skill_plan")
                gen_verification = _backup_dict(gen_data, "verification", field=f"{g_field}.verification")
                gen_analysis = _backup_dict(gen_data, "analysis_meta", field=f"{g_field}.analysis_meta")
                gen_prompt_tokens = _backup_int(
                    gen_data, "prompt_tokens", field=f"{g_field}.prompt_tokens", default=None, minimum=0
                )
                gen_completion_tokens = _backup_int(
                    gen_data, "completion_tokens", field=f"{g_field}.completion_tokens", default=None, minimum=0
                )
                gen_error = _backup_text(
                    gen_data, "error", field=f"{g_field}.error", max_length=4000, default=None
                )
                gen_created = _backup_timestamp(gen_data, "created_at", field=f"{g_field}.created_at")
                if db.get(Generation, gen_id) is not None:
                    restored["skipped"] += 1
                    continue
                gen = Generation(
                    id=gen_id,
                    project_id=project.id,
                    document_id=gen_doc_id,
                    doc_type=gen_doc_type,
                    template=gen_template,
                    provider=gen_provider,
                    model=gen_model,
                    status=gen_status,
                    content=gen_content,
                    skill_plan=gen_plan,
                    verification=gen_verification,
                    analysis_meta=gen_analysis,
                    prompt_tokens=gen_prompt_tokens,
                    completion_tokens=gen_completion_tokens,
                    error=gen_error,
                )
                if gen_created is not None:
                    gen.created_at = gen_created
                db.add(gen)
                restored["generations"] += 1

            for a_idx, a in enumerate(raw_audits):
                a_field = f"{p_field}.audits[{a_idx}]"
                if not isinstance(a, dict):
                    raise ValidationError(f"Backup field '{a_field}' must be an object.", details={"field": a_field})
                audit_id = _backup_identifier(a, "id", field=f"{a_field}.id")
                assert audit_id is not None
                audit_doc_id = _backup_identifier(
                    a, "document_id", field=f"{a_field}.document_id", required=False
                )
                raw_score = a.get("score", 0)
                if isinstance(raw_score, bool) or not isinstance(raw_score, (int, float)):
                    raise ValidationError(
                        f"Backup field '{a_field}.score' must be a number.", details={"field": f"{a_field}.score"}
                    )
                score = float(raw_score)
                if not math.isfinite(score):
                    raise ValidationError(
                        f"Backup field '{a_field}.score' must be finite.", details={"field": f"{a_field}.score"}
                    )
                audit_data = _backup_dict(a, "data", field=f"{a_field}.data")
                audit_created = _backup_timestamp(a, "created_at", field=f"{a_field}.created_at")
                if db.get(AuditRun, audit_id) is not None:
                    restored["skipped"] += 1
                    continue
                run = AuditRun(
                    id=audit_id,
                    project_id=project.id,
                    document_id=audit_doc_id,
                    score=score,
                    data=audit_data,
                )
                if audit_created is not None:
                    run.created_at = audit_created
                db.add(run)
                restored["audits"] += 1

            if project_created is not None:
                project.created_at = project_created
            if project_updated is not None:
                project.updated_at = project_updated
            if project_analyzed is not None:
                project.last_analyzed_at = project_analyzed
            db.flush()
        db.commit()
    except ValidationError:
        db.rollback()
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        raise ConflictError(
            "The backup could not be restored because it conflicts with existing data."
        ) from exc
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
