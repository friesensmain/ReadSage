"""DeepSeek API adapter (OpenAI-compatible)."""

from __future__ import annotations

from app.providers.openai_compatible import OpenAICompatibleAdapter


class DeepSeekAdapter(OpenAICompatibleAdapter):
    key = "deepseek"
    label = "DeepSeek"
    docs_url = "https://api-docs.deepseek.com/"
    default_base_url = "https://api.deepseek.com/v1"
    supports_streaming = True
    supports_model_discovery = True
