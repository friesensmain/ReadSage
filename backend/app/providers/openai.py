"""OpenAI (ChatGPT) API adapter."""

from __future__ import annotations

from app.providers.openai_compatible import OpenAICompatibleAdapter


class OpenAIAdapter(OpenAICompatibleAdapter):
    key = "openai"
    label = "OpenAI"
    docs_url = "https://platform.openai.com/docs/api-reference"
    default_base_url = "https://api.openai.com/v1"
    supports_streaming = True
    supports_model_discovery = True
