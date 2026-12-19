"""OpenRouter adapter.

OpenRouter exposes an OpenAI-compatible surface but adds attribution headers
and returns richer model metadata (context length, pricing, modality).
"""

from __future__ import annotations

from typing import Any

from app.providers.base import ProviderModel
from app.providers.openai_compatible import OpenAICompatibleAdapter


class OpenRouterAdapter(OpenAICompatibleAdapter):
    key = "openrouter"
    label = "OpenRouter"
    docs_url = "https://openrouter.ai/docs"
    default_base_url = "https://openrouter.ai/api/v1"
    supports_streaming = True
    supports_model_discovery = True

    def _extra_headers(self) -> dict[str, str]:
        # Attribution headers are recommended by OpenRouter. Values are static
        # app metadata, never user data.
        return {
            "HTTP-Referer": "http://127.0.0.1:8765",
            "X-Title": "ReadSage",
        }

    def _headers(self) -> dict[str, str]:
        headers = super()._headers()
        if not self.api_key:
            # Model discovery works without a key on OpenRouter.
            headers.pop("Authorization", None)
        return headers

    def _parse_models(self, payload: Any) -> list[ProviderModel]:
        items = payload.get("data", []) if isinstance(payload, dict) else []
        models: list[ProviderModel] = []
        for item in items:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            architecture = item.get("architecture") or {}
            pricing = item.get("pricing") or {}
            models.append(
                ProviderModel(
                    id=str(item["id"]),
                    name=str(item.get("name") or item["id"]),
                    context_length=item.get("context_length"),
                    description=item.get("description"),
                    pricing={
                        "prompt": pricing.get("prompt"),
                        "completion": pricing.get("completion"),
                        "modality": architecture.get("modality"),
                    }
                    if pricing
                    else None,
                )
            )
        models.sort(key=lambda m: m.id)
        return models
