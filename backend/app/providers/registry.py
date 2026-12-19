"""Provider registry: the single place that knows every adapter class."""

from __future__ import annotations

from typing import Any

from app.core.errors import ValidationError
from app.providers.anthropic import AnthropicAdapter
from app.providers.base import ProviderAdapter
from app.providers.deepseek import DeepSeekAdapter
from app.providers.gemini import GeminiAdapter
from app.providers.openai import OpenAIAdapter
from app.providers.openrouter import OpenRouterAdapter

ADAPTERS: dict[str, type[ProviderAdapter]] = {
    OpenAIAdapter.key: OpenAIAdapter,
    OpenRouterAdapter.key: OpenRouterAdapter,
    DeepSeekAdapter.key: DeepSeekAdapter,
    GeminiAdapter.key: GeminiAdapter,
    AnthropicAdapter.key: AnthropicAdapter,
}

PROVIDER_ORDER = ["openai", "anthropic", "gemini", "openrouter", "deepseek"]


def provider_keys() -> list[str]:
    return list(PROVIDER_ORDER)


def get_adapter_class(key: str) -> type[ProviderAdapter]:
    try:
        return ADAPTERS[key]
    except KeyError as exc:
        raise ValidationError(
            f"Unknown provider '{key}'.",
            details={"supported": provider_keys()},
        ) from exc


def create_adapter(
    key: str, api_key: str | None = None, settings: dict[str, Any] | None = None
) -> ProviderAdapter:
    return get_adapter_class(key)(api_key, settings)


def describe_all() -> list[dict[str, Any]]:
    return [ADAPTERS[key]("", {}).describe() for key in PROVIDER_ORDER]
