"""Project lifecycle service: creation from imports, analysis, serialization."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError
from app.core.time import to_iso_utc
from app.documentation.templates import get_template
from app.github.client import parse_github_url
from app.github.service import import_repository
from app.models import Analysis, AuditRun, Document, Generation, Project, ProjectFile
from app.repository.analyzer import analyze_repository, build_analysis_summary
from app.repository.archive import extract_zip_bytes
from app.repository.importer import (
    index_project_files,
    project_files_dir,
    remove_project_storage,
    reset_project_files,
    save_generated_file,
    save_uploaded_files,
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Analysis
# ---------------------------------------------------------------------------


def run_analysis(db: Session, project: Project) -> Analysis:
    from app.core.config import get_settings

    root = project_files_dir(project.id)
    if not root.exists():
        raise ConflictError("The project has no imported files. Re-import the repository.")
    data = analyze_repository(root)
    # The analyzer never executes anything; this second pass only reads.
    settings = get_settings()
    data["limits"] = {
        "max_file_bytes_for_ai": settings.max_file_bytes_for_ai,
        "max_files_for_ai": settings.max_files_for_ai,
    }
    summary = build_analysis_summary(data)
    analysis = Analysis(project_id=project.id, data=data, summary=summary)
    db.add(analysis)
    # Flush so the timestamp default is populated before copying it to the project.
    db.flush()
    project.last_analyzed_at = analysis.created_at
    if data.get("repo", {}).get("description") and not project.description:
        project.description = str(data["repo"]["description"])[:1000]
    db.commit()
    db.refresh(analysis)
    return analysis


# ---------------------------------------------------------------------------
# Creation
# ---------------------------------------------------------------------------


def _finish_import(db: Session, project: Project, *, fallback_name: str, preserve_name: bool = False) -> Project:
    root = project_files_dir(project.id)
    file_count = index_project_files(db, project, root)
    if file_count == 0:
        db.delete(project)
        db.commit()
        remove_project_storage(project.id)
        raise ConflictError("No importable files were found.")
    analysis = run_analysis(db, project)
    repo_name = (analysis.data.get("repo") or {}).get("name")
    # Adopt the detected repository name only when the user did not supply one.
    if not preserve_name and (project.name == fallback_name or not project.name) and repo_name:
        project.name = str(repo_name)[:200]
    db.commit()
    db.refresh(project)
    return project


def create_project_from_zip(db: Session, *, archive_name: str, data: bytes, name: str | None = None) -> Project:
    from app.core.config import get_settings

    settings = get_settings()
    fallback = (name or Path(archive_name).stem or "Imported project").strip()[:200]
    project = Project(name=fallback, source_type="zip", source_url=None)
    db.add(project)
    db.commit()
    db.refresh(project)
    try:
        files_dir = reset_project_files(project.id)
        result = extract_zip_bytes(
            data,
            files_dir,
            max_extracted_bytes=settings.max_extracted_bytes,
            max_file_count=settings.max_file_count,
            max_single_file_bytes=settings.max_file_bytes_for_ai * 4,
        )
        stats = {
            "files": len(result.extracted),
            "bytes": result.total_bytes,
            "skipped": len(result.skipped),
            "truncated": False,
            "failures": [],
            "failure_count": 0,
            "partial": False,
            "import_method": "zip",
        }
        project.metadata_ = {**(project.metadata_ or {}), "import_stats": stats}
        db.commit()
        return _finish_import(db, project, fallback_name=fallback, preserve_name=bool(name and name.strip()))
    except Exception:
        db.rollback()
        existing = db.get(Project, project.id)
        if existing is not None:
            db.delete(existing)
            db.commit()
        remove_project_storage(project.id)
        raise


def create_project_from_uploads(
    db: Session,
    *,
    files: list[tuple[str, bytes]],
    source_type: str = "files",
    name: str | None = None,
) -> Project:
    fallback = (name or "Uploaded project").strip()[:200]
    project = Project(name=fallback, source_type=source_type if source_type in {"files", "folder"} else "files")
    db.add(project)
    db.commit()
    db.refresh(project)
    try:
        files_dir = reset_project_files(project.id)
        result = save_uploaded_files(files, files_dir)
        stats = {
            "files": len(result.imported),
            "bytes": result.total_bytes,
            "skipped": len(result.skipped),
            "truncated": False,
            "failures": [],
            "failure_count": 0,
            "partial": False,
            "import_method": "upload",
        }
        project.metadata_ = {**(project.metadata_ or {}), "import_stats": stats}
        db.commit()
        return _finish_import(db, project, fallback_name=fallback, preserve_name=bool(name and name.strip()))
    except Exception:
        db.rollback()
        existing = db.get(Project, project.id)
        if existing is not None:
            db.delete(existing)
            db.commit()
        remove_project_storage(project.id)
        raise


async def create_project_from_github(db: Session, *, url: str, branch: str | None = None) -> Project:
    owner, repo, url_branch = parse_github_url(url)
    fallback = repo[:200]
    project = Project(
        name=fallback,
        source_type="github",
        source_url=f"https://github.com/{owner}/{repo}",
        source_branch=branch or url_branch,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    try:
        files_dir = reset_project_files(project.id)
        result = await import_repository(
            db, owner=owner, repo=repo, branch=branch or url_branch, destination=files_dir
        )
        project.source_branch = result["branch"]
        project.description = (result.get("description") or "")[:1000] or None
        project.name = (result.get("name") or fallback)[:200]
        project.metadata_ = {
            **(project.metadata_ or {}),
            "import_stats": {
                "files": result["files"],
                "bytes": result["bytes"],
                "skipped": result["skipped"],
                "truncated": result["truncated"],
                "failures": result.get("failures", []),
                "failure_count": result.get("failure_count", 0),
                "partial": result.get("partial", False),
                "import_method": result.get("import_method"),
                "fallback_reason": result.get("fallback_reason"),
                "default_branch": result["default_branch"],
                "private": result.get("private"),
                "html_url": result.get("html_url"),
            },
        }
        db.commit()
        return _finish_import(db, project, fallback_name=fallback, preserve_name=True)
    except Exception:
        db.rollback()
        existing = db.get(Project, project.id)
        if existing is not None:
            db.delete(existing)
            db.commit()
        remove_project_storage(project.id)
        raise


def delete_project(db: Session, project: Project) -> None:
    from sqlalchemy import update

    project_id = project.id
    db.execute(update(Generation).where(Generation.project_id == project_id).values(document_id=None))
    db.delete(project)
    db.commit()
    remove_project_storage(project_id)


# ---------------------------------------------------------------------------
# Serialization
# ---------------------------------------------------------------------------


def latest_analysis_row(db: Session, project_id: str) -> Analysis | None:
    return db.scalar(
        select(Analysis).where(Analysis.project_id == project_id).order_by(Analysis.created_at.desc(), Analysis.id.desc())
    )


def project_summary(db: Session, project: Project) -> dict[str, Any]:
    analysis_row = latest_analysis_row(db, project.id)
    analysis = analysis_row.data if analysis_row else None
    file_count = db.scalar(select(func.count()).select_from(ProjectFile).where(ProjectFile.project_id == project.id)) or 0
    doc_count = db.scalar(select(func.count()).select_from(Document).where(Document.project_id == project.id)) or 0
    gen_count = db.scalar(select(func.count()).select_from(Generation).where(Generation.project_id == project.id)) or 0
    latest_audit = db.scalar(
        select(AuditRun).where(AuditRun.project_id == project.id).order_by(AuditRun.created_at.desc()).limit(1)
    )
    return {
        "id": project.id,
        "name": project.name,
        "description": project.description,
        "source_type": project.source_type,
        "source_url": project.source_url,
        "source_branch": project.source_branch,
        "default_provider": project.default_provider,
        "default_model": project.default_model,
        "created_at": to_iso_utc(project.created_at),
        "updated_at": to_iso_utc(project.updated_at),
        "last_analyzed_at": to_iso_utc(project.last_analyzed_at),
        "file_count": file_count,
        "document_count": doc_count,
        "generation_count": gen_count,
        "primary_language": analysis.get("primary_language") if analysis else None,
        "languages": list(analysis.get("languages") or []) if analysis else [],
        "frameworks": list(analysis.get("framework_names") or []) if analysis else [],
        "license": (analysis.get("license") or {}).get("spdx") if analysis else None,
        "has_readme": bool(((analysis or {}).get("docs") or {}).get("readme")),
        "analysis_summary": analysis_row.summary if analysis_row else None,
        "latest_audit_score": latest_audit.score if latest_audit else None,
        "latest_audit_at": to_iso_utc(latest_audit.created_at) if latest_audit else None,
        "import_stats": (project.metadata_ or {}).get("import_stats") if hasattr(project, "metadata_") else None,
    }


def project_detail(db: Session, project: Project) -> dict[str, Any]:
    summary = project_summary(db, project)
    analysis_row = latest_analysis_row(db, project.id)
    documents = list(
        db.scalars(select(Document).where(Document.project_id == project.id).order_by(Document.updated_at.desc())).all()
    )
    audits = list(
        db.scalars(select(AuditRun).where(AuditRun.project_id == project.id).order_by(AuditRun.created_at.desc()).limit(5)).all()
    )
    analysis_history = list(
        db.scalars(
            select(Analysis).where(Analysis.project_id == project.id).order_by(Analysis.created_at.desc()).limit(10)
        ).all()
    )
    return {
        **summary,
        "analysis": analysis_row.data if analysis_row else None,
        "analysis_summary": analysis_row.summary if analysis_row else None,
        "analysis_history": [
            {"id": a.id, "created_at": to_iso_utc(a.created_at), "summary": a.summary}
            for a in analysis_history
        ],
        "documents": [document_summary(d) for d in documents],
        "recent_audits": [audit_summary(a) for a in audits],
        "github": {
            "owner": parse_github_url(project.source_url)[0] if project.source_type == "github" and project.source_url else None,
            "repo": parse_github_url(project.source_url)[1] if project.source_type == "github" and project.source_url else None,
        }
        if project.source_type == "github" and project.source_url
        else None,
    }


def document_summary(doc: Document) -> dict[str, Any]:
    verification = (doc.metadata_ or {}).get("verification") or {}
    return {
        "id": doc.id,
        "project_id": doc.project_id,
        "doc_type": doc.doc_type,
        "filename": doc.filename,
        "title": doc.title,
        "template": doc.template,
        "version": doc.version,
        "content_length": len(doc.content or ""),
        "created_at": to_iso_utc(doc.created_at),
        "updated_at": to_iso_utc(doc.updated_at),
        "last_generation_id": (doc.metadata_ or {}).get("last_generation_id"),
        "verification_summary": verification,
        "source": (doc.metadata_ or {}).get("source"),
    }


def audit_summary(audit: AuditRun) -> dict[str, Any]:
    data = audit.data or {}
    return {
        "id": audit.id,
        "project_id": audit.project_id,
        "document_id": audit.document_id,
        "score": audit.score,
        "summary": data.get("summary"),
        "doc_type": data.get("doc_type"),
        "template": data.get("template"),
        "document_filename": data.get("document_filename"),
        "created_at": to_iso_utc(audit.created_at),
    }


def default_template_for(db: Session) -> str:
    from app.services.app_settings import get_app_settings

    settings = get_app_settings(db)
    template = get_template(settings.get("default_template"))
    return template["id"]


__all__ = [
    "audit_summary",
    "create_project_from_github",
    "create_project_from_uploads",
    "create_project_from_zip",
    "default_template_for",
    "delete_project",
    "document_summary",
    "latest_analysis_row",
    "project_detail",
    "project_summary",
    "run_analysis",
    "save_generated_file",
]
