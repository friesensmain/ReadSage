"""OpenAI-compatible chat adapter.

Used directly by OpenAI and DeepSeek, and as the base class for OpenRouter,
which adds attribution headers and richer model metadata.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

from app.core.errors import ProviderError
from app.providers.base import (
    ChatMessage,
    ConnectionTest,
    GenerationResult,
    ProviderAdapter,
    ProviderModel,
    Usage,
)


class OpenAICompatibleAdapter(ProviderAdapter):
    """Adapter for the widely implemented /chat/completions contract."""

    chat_path = "/chat/completions"
    models_path = "/models"
    supports_json_mode = True

    def _extra_headers(self) -> dict[str, str]:
        """Hook for providers that need static attribution/settings headers."""
        return {}

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", **self._extra_headers()}
        key = self._require_key()
        if key:
            headers["Authorization"] = f"Bearer {key}"
        return headers

    def _parse_models(self, payload: Any) -> list[ProviderModel]:
        items = payload.get("data", []) if isinstance(payload, dict) else []
        models: list[ProviderModel] = []
        for item in items:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            models.append(
                ProviderModel(
                    id=str(item["id"]),
                    name=str(item.get("name") or item["id"]),
                    context_length=item.get("context_length") or item.get("context_window"),
                    description=item.get("description"),
                    pricing=item.get("pricing") if isinstance(item.get("pricing"), dict) else None,
                )
            )
        models.sort(key=lambda m: m.id)
        return models

    async def list_models(self) -> list[ProviderModel]:
        async with self._client() as client:
            response = await self._request_with_retry(
                client, "GET", f"{self.base_url}{self.models_path}", headers=self._headers()
            )
            return self._parse_models(response.json())

    async def test_connection(self) -> ConnectionTest:
        import time

        start = time.monotonic()
        try:
            models = await self.list_models()
        except ProviderError as exc:
            return ConnectionTest(ok=False, message=exc.message, latency_ms=self._timed(start))
        return ConnectionTest(
            ok=True,
            message=f"Connected to {self.label}. {len(models)} models available.",
            latency_ms=self._timed(start),
            models=models,
        )

    def _payload(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float,
        max_tokens: int,
        stream: bool,
        response_format: dict[str, Any] | None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": stream,
        }
        if response_format:
            payload["response_format"] = response_format
        if stream:
            payload["stream_options"] = {"include_usage": True}
        return payload

    async def generate(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
        response_format: dict[str, Any] | None = None,
    ) -> GenerationResult:
        payload = self._payload(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            stream=False,
            response_format=response_format,
        )
        async with self._client() as client:
            response = await self._request_with_retry(
                client,
                "POST",
                f"{self.base_url}{self.chat_path}",
                headers=self._headers(),
                json=payload,
            )
        data = response.json()
        choices = data.get("choices") or []
        if not choices:
            raise ProviderError(
                f"{self.label} returned no completion choices.", details={"provider": self.key}
            )
        message = choices[0].get("message") or {}
        content = message.get("content") or ""
        if isinstance(content, list):  # some providers return content parts
            content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
        usage = data.get("usage") or {}
        return GenerationResult(
            text=str(content),
            model=str(data.get("model") or model),
            usage=Usage(
                prompt_tokens=usage.get("prompt_tokens"),
                completion_tokens=usage.get("completion_tokens"),
                total_tokens=usage.get("total_tokens"),
            ),
            finish_reason=choices[0].get("finish_reason"),
            raw={"id": data.get("id")},
        )

    async def stream(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
    ) -> AsyncIterator[str]:
        payload = self._payload(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            stream=True,
            response_format=None,
        )
        async with self._client() as client, client.stream(
            "POST",
            f"{self.base_url}{self.chat_path}",
            headers=self._headers(),
            json=payload,
        ) as response:
            if response.status_code >= 400:
                await response.aread()
                raise self._normalise_error(response, context="streaming generation")
            async for chunk in self._iter_sse_lines(response.aiter_lines()):
                if chunk == "[DONE]":
                    break
                try:
                    data = json.loads(chunk)
                except json.JSONDecodeError:
                    continue
                choices = data.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta") or {}
                text = delta.get("content")
                if text:
                    yield text
