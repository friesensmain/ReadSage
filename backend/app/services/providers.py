"""Provider configuration service.

Combines database configuration with secrets held in the credential store and
builds ready-to-use adapters. Secrets never leave this module unmasked.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import (
    NotFoundError,
    ProviderNotConfiguredError,
    ValidationError,
)
from app.core.security import mask_secret
from app.core.time import to_iso_utc
from app.models import ProviderConfig
from app.providers.base import ChatMessage, GenerationResult, ProviderAdapter, ProviderModel
from app.providers.registry import ADAPTERS, create_adapter, describe_all, get_adapter_class
from app.services.credentials import get_credential_store

logger = logging.getLogger(__name__)


def credential_account(provider: str) -> str:
    return f"provider:{provider}"


def _get_or_create(db: Session, provider: str) -> ProviderConfig:
    cls = get_adapter_class(provider)
    config = db.scalar(select(ProviderConfig).where(ProviderConfig.provider == provider))
    if config is None:
        config = ProviderConfig(provider=provider, label=cls.label, settings={})
        db.add(config)
        db.commit()
        db.refresh(config)
    return config


def list_provider_states(db: Session) -> list[dict[str, Any]]:
    store = get_credential_store()
    existing = {c.provider: c for c in db.scalars(select(ProviderConfig)).all()}
    result: list[dict[str, Any]] = []
    for meta in describe_all():
        key = meta["key"]
        config = existing.get(key)
        secret = store.get(credential_account(key))
        result.append(
            {
                **meta,
                "configured": bool(config),
                "has_api_key": bool(secret),
                "api_key_masked": mask_secret(secret) if secret else None,
                "default_model": config.default_model if config else None,
                "is_default": bool(config.is_default) if config else False,
                "settings": config.settings if config else {},
                "last_test_status": config.last_test_status if config else None,
                "last_test_message": config.last_test_message if config else None,
                "last_tested_at": to_iso_utc(config.last_tested_at) if config else None,
            }
        )
    return result


def upsert_provider(
    db: Session,
    *,
    provider: str,
    api_key: str | None = None,
    default_model: str | None = None,
    is_default: bool | None = None,
    settings: dict[str, Any] | None = None,
    label: str | None = None,
) -> ProviderConfig:
    get_adapter_class(provider)  # validates key
    config = _get_or_create(db, provider)
    if label:
        config.label = label
    if default_model is not None:
        config.default_model = default_model or None
    if settings is not None:
        # Only allow known, non-secret keys.
        allowed = {"base_url", "timeout_seconds", "max_retries", "temperature", "max_tokens"}
        config.settings = {k: v for k, v in settings.items() if k in allowed}
    if api_key:
        get_credential_store().set(credential_account(provider), api_key.strip())
        config.last_test_status = None
        config.last_test_message = None
        config.last_tested_at = None
    if is_default is not None:
        if is_default:
            for other in db.scalars(select(ProviderConfig)).all():
                other.is_default = other.provider == provider
        else:
            config.is_default = False
    db.commit()
    db.refresh(config)
    return config


def usable_default_config(db: Session) -> ProviderConfig | None:
    """Return the best provider config that actually has a key and a model.

    An explicitly flagged default wins when it is usable; otherwise providers
    with a default model and a stored API key are considered newest first.
    Configs without a usable key (or model) are never returned, so callers never
    select a default that cannot run.
    """
    store = get_credential_store()
    configs = list(
        db.scalars(
            select(ProviderConfig).order_by(ProviderConfig.updated_at.desc(), ProviderConfig.id.desc())
        ).all()
    )
    explicit = [c for c in configs if c.is_default]
    ordered = explicit + [c for c in configs if not c.is_default]
    for config in ordered:
        if config.default_model and store.get(credential_account(config.provider)):
            return config
    return None


def delete_provider(db: Session, provider: str) -> None:
    config = db.scalar(select(ProviderConfig).where(ProviderConfig.provider == provider))
    if config is None:
        raise NotFoundError(f"Provider '{provider}' is not configured.")
    was_default = bool(config.is_default)
    db.delete(config)
    db.flush()
    get_credential_store().delete(credential_account(provider))
    if was_default:
        replacement = usable_default_config(db)
        if replacement is not None:
            replacement.is_default = True
    db.commit()


def remove_api_key(db: Session, provider: str) -> ProviderConfig:
    config = _get_or_create(db, provider)
    get_credential_store().delete(credential_account(provider))
    config.last_test_status = None
    config.last_test_message = "API key removed."
    config.last_tested_at = None
    config.is_default = False
    db.commit()
    db.refresh(config)
    return config


def build_adapter(db: Session, provider: str) -> ProviderAdapter:
    config = db.scalar(select(ProviderConfig).where(ProviderConfig.provider == provider))
    secret = get_credential_store().get(credential_account(provider))
    settings = config.settings if config else {}
    return create_adapter(provider, secret, settings)


async def test_provider(db: Session, provider: str) -> dict[str, Any]:
    config = _get_or_create(db, provider)
    adapter = build_adapter(db, provider)
    result = await adapter.test_connection()
    config.last_test_status = "ok" if result.ok else "error"
    config.last_test_message = result.message[:1000]
    config.last_tested_at = datetime.now(UTC)
    db.commit()
    return {
        "ok": result.ok,
        "message": result.message,
        "latency_ms": result.latency_ms,
        "model_count": len(result.models),
        "models": [m.to_dict() for m in result.models[:200]],
    }


async def list_models(db: Session, provider: str) -> list[ProviderModel]:
    adapter = build_adapter(db, provider)
    return await adapter.list_models()


def resolve_default(db: Session) -> tuple[ProviderConfig, ProviderAdapter, str] | None:
    """Return the configured default provider, adapter and model, if usable."""
    config = usable_default_config(db)
    if config is None:
        return None
    model = config.default_model
    if not model:
        return None
    adapter = build_adapter(db, config.provider)
    return config, adapter, model


def resolve_for_request(
    db: Session, provider: str | None, model: str | None
) -> tuple[str, ProviderAdapter, str]:
    if provider:
        config = db.scalar(select(ProviderConfig).where(ProviderConfig.provider == provider))
        if config is None:
            raise NotFoundError(f"Provider '{provider}' is not configured.")
        chosen_model = model or config.default_model
        if not chosen_model:
            raise ValidationError(
                f"No model selected for {config.label}. Choose a model under AI Providers."
            )
        return provider, build_adapter(db, provider), chosen_model

    resolved = resolve_default(db)
    if resolved is None:
        raise ProviderNotConfiguredError(
            "No AI provider is configured. Add an API key and select a default model under AI Providers.",
            details={"action": "configure_provider"},
        )
    config, adapter, default_model = resolved
    return config.provider, adapter, model or default_model


async def generate_text(
    adapter: ProviderAdapter,
    *,
    model: str,
    messages: list[ChatMessage],
    temperature: float = 0.3,
    max_tokens: int = 4096,
    response_format: dict[str, Any] | None = None,
) -> GenerationResult:
    return await adapter.generate(
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
        response_format=response_format,
    )


def provider_label(provider: str) -> str:
    cls = ADAPTERS.get(provider)
    return cls.label if cls else provider
