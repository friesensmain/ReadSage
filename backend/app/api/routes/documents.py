"""Document workspace endpoints: read, edit, versions, restore, export."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError
from app.core.time import to_iso_utc
from app.database.session import get_db
from app.models import Document, DocumentVersion, Project
from app.repository.importer import save_generated_file
from app.schemas.requests import DocumentUpdateRequest
from app.services.projects import document_summary

router = APIRouter(prefix="/documents", tags=["documents"])


def _get_document(db: Session, document_id: str) -> Document:
    doc = db.get(Document, document_id)
    if doc is None:
        raise NotFoundError(f"Document '{document_id}' was not found.")
    return doc


def _version_summary(v: DocumentVersion) -> dict[str, Any]:
    return {
        "id": v.id,
        "version": v.version,
        "label": v.label,
        "source": v.source,
        "created_at": to_iso_utc(v.created_at),
        "content_length": len(v.content or ""),
    }


def _document_detail(doc: Document, *, include_versions: bool = True, full_versions: bool = False) -> dict[str, Any]:
    data = {
        **document_summary(doc),
        "content": doc.content,
    }
    if include_versions:
        versions = sorted(doc.versions, key=lambda v: v.version, reverse=True)
        data["versions"] = [
            {**_version_summary(v), **({"content": v.content} if full_versions else {})} for v in versions
        ]
    return data


@router.get("/{document_id}", summary="Get a document with its version history")
def get_document(document_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = _get_document(db, document_id)
    return {"document": _document_detail(doc)}


@router.put("/{document_id}", summary="Save edited Markdown as a new document version")
def update_document(document_id: str, payload: DocumentUpdateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = _get_document(db, document_id)
    if payload.content == doc.content:
        return {"document": _document_detail(doc), "unchanged": True}
    doc.version += 1
    doc.content = payload.content
    db.add(
        DocumentVersion(
            document_id=doc.id,
            version=doc.version,
            content=payload.content,
            label=(payload.label or "Manual edit")[:160],
            source="edit",
        )
    )
    db.commit()
    db.refresh(doc)
    return {"document": _document_detail(doc), "unchanged": False}


@router.get("/{document_id}/versions/{version_id}", summary="Get the full content of a specific version")
def get_version(document_id: str, version_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = _get_document(db, document_id)
    version = db.scalar(
        select(DocumentVersion).where(DocumentVersion.document_id == doc.id, DocumentVersion.id == version_id)
    )
    if version is None:
        raise NotFoundError("Version not found.")
    return {"version": {**_version_summary(version), "content": version.content}}


@router.post("/{document_id}/versions/{version_id}/restore", summary="Restore a previous version as the current content")
def restore_version(document_id: str, version_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = _get_document(db, document_id)
    version = db.scalar(
        select(DocumentVersion).where(DocumentVersion.document_id == doc.id, DocumentVersion.id == version_id)
    )
    if version is None:
        raise NotFoundError("Version not found.")
    if version.content == doc.content:
        raise ConflictError("That version is already the current content.")
    doc.version += 1
    doc.content = version.content
    db.add(
        DocumentVersion(
            document_id=doc.id,
            version=doc.version,
            content=version.content,
            label=f"Restored v{version.version}: {version.label}"[:160],
            source="restore",
        )
    )
    db.commit()
    db.refresh(doc)
    return {"document": _document_detail(doc), "restored_from": _version_summary(version)}


@router.post("/{document_id}/save-to-project", summary="Write the document into the project's local generated/ folder")
def save_to_project(document_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = _get_document(db, document_id)
    project = db.get(Project, doc.project_id)
    if project is None:
        raise NotFoundError("Project not found.")
    target = save_generated_file(project.id, doc.filename, doc.content)
    return {
        "saved": True,
        "filename": doc.filename,
        "location": str(target),
        "note": "Saved inside the ReadSage project workspace (generated/ folder). The imported snapshot was not modified.",
    }


@router.delete("/{document_id}", summary="Delete a document and its versions")
def delete_document(document_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    doc = _get_document(db, document_id)
    from app.models import Generation

    for gen in db.scalars(select(Generation).where(Generation.document_id == doc.id)).all():
        gen.document_id = None
    db.delete(doc)
    db.commit()
    return {"deleted": True, "id": document_id}


@router.get("/{document_id}/download", summary="Download the document as Markdown")
def download_document(document_id: str, db: Session = Depends(get_db)) -> Response:
    doc = _get_document(db, document_id)
    filename = doc.filename
    return Response(
        content=doc.content.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )
