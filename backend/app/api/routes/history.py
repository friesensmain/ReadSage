"""Generation history: browse, compare, restore, delete, export."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError
from app.core.time import to_iso_utc
from app.database.session import get_db
from app.documentation.sections import DOC_TYPES
from app.documentation.templates import get_template
from app.models import Document, DocumentVersion, Generation, Project
from app.services.projects import document_summary

router = APIRouter(prefix="/history", tags=["history"])


def _get_generation(db: Session, generation_id: str) -> Generation:
    gen = db.get(Generation, generation_id)
    if gen is None:
        raise NotFoundError(f"Generation '{generation_id}' was not found.")
    return gen


def _history_item(
    gen: Generation, *, full: bool = False, project_name: str | None = None
) -> dict[str, Any]:
    plan = gen.skill_plan or {}
    return {
        "id": gen.id,
        "project_id": gen.project_id,
        "project_name": project_name,
        "document_id": gen.document_id,
        "doc_type": gen.doc_type,
        "doc_type_label": DOC_TYPES.get(gen.doc_type, {}).get("label", gen.doc_type),
        "template": gen.template,
        "template_name": get_template(gen.template)["name"] if gen.template else None,
        "provider": gen.provider,
        "model": gen.model,
        "status": gen.status,
        "task": plan.get("task"),
        "error": gen.error,
        "created_at": to_iso_utc(gen.created_at),
        "content_length": len(gen.content or ""),
        "content_preview": (gen.content or "")[:400],
        "tokens": {
            "prompt": gen.prompt_tokens,
            "completion": gen.completion_tokens,
        },
        "verification_summary": (gen.verification or {}).get("summary"),
        "analysis_meta": gen.analysis_meta or {},
        "specialists": [s.get("name") for s in plan.get("selected_specialists", [])],
        "stages": [
            {"key": s.get("key"), "name": s.get("name"), "status": s.get("status"), "duration_ms": s.get("duration_ms"), "error": s.get("error")}
            for s in plan.get("stages", [])
        ],
        **({"content": gen.content, "verification": gen.verification, "skill_plan": gen.skill_plan} if full else {}),
    }


@router.get("", summary="Browse generation history (newest first)")
def list_history(
    project_id: str | None = Query(default=None),
    doc_type: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    stmt = select(Generation).order_by(Generation.created_at.desc())
    if project_id:
        stmt = stmt.where(Generation.project_id == project_id)
    if doc_type:
        stmt = stmt.where(Generation.doc_type == doc_type)
    all_rows = list(db.scalars(stmt).all())
    total = len(all_rows)
    page = all_rows[offset : offset + limit]
    names = {p.id: p.name for p in db.scalars(select(Project)).all()}
    items = [_history_item(gen, project_name=names.get(gen.project_id)) for gen in page]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.get("/{generation_id}", summary="Get a generation with content, verification and executed skill plan")
def get_history_item(generation_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    gen = _get_generation(db, generation_id)
    project = db.get(Project, gen.project_id)
    item = _history_item(gen, full=True, project_name=project.name if project else None)
    return {"generation": item}


@router.post("/{generation_id}/restore", summary="Restore a generation's content as a new document version")
def restore_generation(generation_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    gen = _get_generation(db, generation_id)
    project = db.get(Project, gen.project_id)
    if project is None:
        raise ConflictError("The project for this generation no longer exists.")
    if not gen.content:
        raise ConflictError("This generation has no content to restore (it may have failed).")
    plan = gen.skill_plan or {}
    task = plan.get("task") or "generate"
    if task != "generate":
        # Improve and section generations are stored as their own output (for a
        # section that is only the section body), never as a full document.
        raise ConflictError(
            "Only full-document generations can be restored from history. "
            "Section regenerations and AI improvements are edits to the saved document."
        )
    doc = db.get(Document, gen.document_id) if gen.document_id else None
    if doc is None:
        filename = DOC_TYPES.get(gen.doc_type, {}).get("filename", f"{gen.doc_type}.md")
        doc = db.scalar(select(Document).where(Document.project_id == project.id, Document.filename == filename))
    language = plan.get("language")
    if doc is None:
        info = DOC_TYPES.get(gen.doc_type, {"title": gen.doc_type.title()})
        filename = info.get("filename", f"{gen.doc_type}.md")
        metadata: dict[str, Any] = {"source": "restore", "last_generation_id": gen.id}
        if language:
            metadata["language"] = language
        doc = Document(
            project_id=project.id,
            doc_type=gen.doc_type,
            filename=filename,
            title=info.get("title", gen.doc_type),
            content=gen.content,
            template=gen.template,
            version=1,
            metadata_=metadata,
        )
        db.add(doc)
        db.flush()
        db.add(DocumentVersion(document_id=doc.id, version=1, content=gen.content, label=f"Restored generation {gen.id[:8]}", source="restore"))
    else:
        if doc.content == gen.content:
            raise ConflictError("The document already matches this generation.")
        doc.version += 1
        doc.content = gen.content
        if gen.template:
            doc.template = gen.template
        metadata = {**(doc.metadata_ or {}), "last_generation_id": gen.id, "source": "restore"}
        if language:
            metadata["language"] = language
        doc.metadata_ = metadata
        db.add(DocumentVersion(document_id=doc.id, version=doc.version, content=gen.content, label=f"Restored generation {gen.id[:8]}", source="restore"))
    gen.document_id = doc.id
    db.commit()
    db.refresh(doc)
    return {"document_id": doc.id, "document": document_summary(doc), "project_id": project.id}


@router.delete("/{generation_id}", summary="Delete a generation from history")
def delete_generation(generation_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    gen = _get_generation(db, generation_id)
    db.delete(gen)
    db.commit()
    return {"deleted": True, "id": generation_id}


@router.get("/{generation_id}/export", summary="Download the generated document from history")
def export_generation(generation_id: str, db: Session = Depends(get_db)) -> Response:
    gen = _get_generation(db, generation_id)
    if not gen.content:
        raise ConflictError("This generation has no content to export.")
    filename = DOC_TYPES.get(gen.doc_type, {}).get("filename", f"{gen.doc_type}.md")
    return Response(
        content=gen.content.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )
