"""AI provider management endpoints.

Secrets are write-only: they can be set, tested and deleted, but responses only
ever contain a masked hint.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import enforce_default_limit
from app.database.session import get_db
from app.schemas.requests import ProviderUpdateRequest, ProviderUpsertRequest
from app.services import providers as provider_service
from app.services.credentials import get_credential_store

router = APIRouter(prefix="/providers", tags=["providers"])


def _state(db: Session, provider: str) -> dict[str, Any]:
    states = provider_service.list_provider_states(db)
    return next(s for s in states if s["key"] == provider)


@router.get("", summary="List provider families with configuration status")
def list_providers(db: Session = Depends(get_db)) -> dict[str, Any]:
    store = get_credential_store()
    return {
        "providers": provider_service.list_provider_states(db),
        "credential_backend": store.backend,
        "uses_os_credential_store": store.using_os_store,
        "note": "API keys are stored in the operating system credential store when available and are never returned to the browser after saving.",
    }


@router.post("", status_code=201, summary="Add or update a provider configuration")
def upsert_provider(payload: ProviderUpsertRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    config = provider_service.upsert_provider(
        db,
        provider=payload.provider,
        api_key=payload.api_key,
        default_model=payload.default_model,
        is_default=payload.is_default,
        settings=payload.settings,
        label=payload.label,
    )
    return {"provider": _state(db, config.provider)}


@router.patch("/{provider}", summary="Update a provider configuration")
def update_provider(provider: str, payload: ProviderUpdateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    config = provider_service.upsert_provider(
        db,
        provider=provider,
        api_key=payload.api_key,
        default_model=payload.default_model,
        is_default=payload.is_default,
        settings=payload.settings,
        label=payload.label,
    )
    return {"provider": _state(db, config.provider)}


@router.delete("/{provider}", summary="Remove a provider configuration and its API key")
def delete_provider(provider: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    provider_service.delete_provider(db, provider)
    return {"deleted": True, "provider": provider}


@router.delete("/{provider}/key", summary="Remove only the stored API key")
def delete_provider_key(provider: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    provider_service.remove_api_key(db, provider)
    return {"provider": _state(db, provider)}


@router.post("/{provider}/test", summary="Test connectivity with the stored credentials")
async def test_provider(provider: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    result = await provider_service.test_provider(db, provider)
    return {"result": result, "provider": _state(db, provider)}


@router.get("/{provider}/models", summary="Retrieve available models from the provider")
async def list_models(provider: str, request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    enforce_default_limit(request)
    models = await provider_service.list_models(db, provider)
    return {"provider": provider, "models": [m.to_dict() for m in models], "count": len(models)}
