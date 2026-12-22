"""Health, metadata and catalog endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import __version__
from app.core.config import get_settings
from app.database.session import get_db
from app.documentation.languages import language_payload
from app.documentation.sections import DOC_TYPE_ORDER, DOC_TYPES
from app.documentation.templates import TEMPLATES, TEMPLATES_BY_ID, render_template_preview
from app.github.service import github_connection_state
from app.models import Document, Generation, Project, ProviderConfig
from app.services.credentials import get_credential_store

router = APIRouter(tags=["meta"])


@router.get("/health", summary="Health check and local runtime status")
def health(db: Session = Depends(get_db)) -> dict[str, Any]:
    settings = get_settings()
    store = get_credential_store()
    default = db.scalar(select(ProviderConfig).where(ProviderConfig.is_default.is_(True)))
    if default is None:
        default = db.scalar(
            select(ProviderConfig).where(ProviderConfig.default_model.is_not(None)).order_by(ProviderConfig.updated_at.desc())
        )
    return {
        "status": "ok",
        "name": settings.app_name,
        "version": __version__,
        "host": settings.host,
        "port": settings.port,
        "credential_backend": store.backend,
        "uses_os_credential_store": store.using_os_store,
        "ai_configured": bool(default and default.default_model and store.has(f"provider:{default.provider}")),
        "default_provider": default.provider if default else None,
        "default_model": default.default_model if default else None,
        "github_connected": github_connection_state(db)["connected"],
    }


@router.get("/templates", summary="List README templates with previews")
def list_templates() -> dict[str, Any]:
    items = []
    for template in TEMPLATES:
        items.append({**template, "preview_markdown": render_template_preview(template["id"])})
    return {"templates": items, "count": len(items)}


@router.get("/templates/{template_id}", summary="Template detail with live preview")
def get_template_detail(template_id: str) -> dict[str, Any]:
    from app.core.errors import NotFoundError

    if template_id not in TEMPLATES_BY_ID:
        raise NotFoundError(f"Template '{template_id}' does not exist.")
    template = TEMPLATES_BY_ID[template_id]
    return {**template, "preview_markdown": render_template_preview(template_id)}


@router.get("/languages", summary="Supported document output languages")
def list_languages() -> dict[str, Any]:
    languages = language_payload()
    return {"languages": languages, "count": len(languages)}


@router.get("/doc-types", summary="Supported documentation types")
def list_doc_types() -> dict[str, Any]:
    return {
        "doc_types": [
            {
                **DOC_TYPES[key],
                "requires_ai": True,
            }
            for key in DOC_TYPE_ORDER
        ]
    }


@router.get("/catalog/stats", summary="Local workspace counters for the dashboard")
def catalog_stats(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {
        "projects": db.scalar(select(func.count()).select_from(Project)) or 0,
        "documents": db.scalar(select(func.count()).select_from(Document)) or 0,
        "generations": db.scalar(select(func.count()).select_from(Generation)) or 0,
        "templates": len(TEMPLATES),
        "doc_types": len(DOC_TYPE_ORDER),
    }
