"""Anthropic Claude API adapter (Messages API)."""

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

ANTHROPIC_VERSION = "2023-06-01"


class AnthropicAdapter(ProviderAdapter):
    key = "anthropic"
    label = "Anthropic Claude"
    docs_url = "https://docs.anthropic.com/en/api/messages"
    default_base_url = "https://api.anthropic.com/v1"
    supports_streaming = True
    supports_model_discovery = True

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-api-key": self._require_key(),
            "anthropic-version": ANTHROPIC_VERSION,
        }

    async def list_models(self) -> list[ProviderModel]:
        async with self._client() as client:
            response = await self._request_with_retry(
                client,
                "GET",
                f"{self.base_url}/models",
                headers=self._headers(),
                params={"limit": 100},
            )
        payload = response.json()
        models: list[ProviderModel] = []
        for item in payload.get("data", []):
            if not isinstance(item, dict) or not item.get("id"):
                continue
            models.append(
                ProviderModel(
                    id=str(item["id"]),
                    name=str(item.get("display_name") or item["id"]),
                    context_length=item.get("context_window") or item.get("max_input_tokens"),
                    description=item.get("description"),
                )
            )
        models.sort(key=lambda m: m.id)
        return models

    async def test_connection(self) -> ConnectionTest:
        import time

        start = time.monotonic()
        try:
            models = await self.list_models()
        except ProviderError as exc:
            return ConnectionTest(ok=False, message=exc.message, latency_ms=self._timed(start))
        return ConnectionTest(
            ok=True,
            message=f"Connected to Anthropic. {len(models)} models available.",
            latency_ms=self._timed(start),
            models=models,
        )

    @staticmethod
    def _split(messages: list[ChatMessage]) -> tuple[str, list[dict[str, Any]]]:
        system_parts: list[str] = []
        converted: list[dict[str, Any]] = []
        for message in messages:
            if message.role == "system":
                system_parts.append(message.content)
            else:
                converted.append({"role": message.role, "content": message.content})
        # Anthropic requires the first message to be from the user and no
        # consecutive same-role messages.
        merged: list[dict[str, Any]] = []
        for item in converted:
            if merged and merged[-1]["role"] == item["role"]:
                merged[-1]["content"] += "\n\n" + item["content"]
            else:
                merged.append(item)
        if merged and merged[0]["role"] != "user":
            merged.insert(0, {"role": "user", "content": "Continue."})
        return "\n\n".join(system_parts), merged

    def _build_body(
        self,
        messages: list[ChatMessage],
        temperature: float,
        max_tokens: int,
        stream: bool,
    ) -> dict[str, Any]:
        system, converted = self._split(messages)
        body: dict[str, Any] = {
            "model": "",
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": converted,
            "stream": stream,
        }
        if system:
            body["system"] = system
        return body

    async def generate(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
        response_format: dict[str, Any] | None = None,
    ) -> GenerationResult:
        body = self._build_body(messages, temperature, max_tokens, stream=False)
        body["model"] = model
        async with self._client() as client:
            response = await self._request_with_retry(
                client, "POST", f"{self.base_url}/messages", headers=self._headers(), json=body
            )
        payload = response.json()
        blocks = payload.get("content") or []
        text = "".join(
            str(block.get("text", ""))
            for block in blocks
            if isinstance(block, dict) and block.get("type") == "text"
        )
        if not text and payload.get("stop_reason") == "max_tokens":
            raise ProviderError(
                "Claude hit the max_tokens limit before producing text. Increase the token budget.",
                details={"provider": self.key},
            )
        usage = payload.get("usage") or {}
        return GenerationResult(
            text=text,
            model=str(payload.get("model") or model),
            usage=Usage(
                prompt_tokens=usage.get("input_tokens"),
                completion_tokens=usage.get("output_tokens"),
                total_tokens=(usage.get("input_tokens") or 0) + (usage.get("output_tokens") or 0)
                if usage
                else None,
            ),
            finish_reason=payload.get("stop_reason"),
        )

    async def stream(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
    ) -> AsyncIterator[str]:
        body = self._build_body(messages, temperature, max_tokens, stream=True)
        body["model"] = model
        async with self._client() as client, client.stream(
            "POST", f"{self.base_url}/messages", headers=self._headers(), json=body
        ) as response:
            if response.status_code >= 400:
                await response.aread()
                raise self._normalise_error(response, context="streaming generation")
            async for chunk in self._iter_sse_lines(response.aiter_lines()):
                try:
                    payload = json.loads(chunk)
                except json.JSONDecodeError:
                    continue
                event_type = payload.get("type")
                if event_type == "content_block_delta":
                    delta = payload.get("delta") or {}
                    if delta.get("type") == "text_delta" and delta.get("text"):
                        yield str(delta["text"])
                elif event_type == "error":
                    error = payload.get("error") or {}
                    raise ProviderError(
                        f"Anthropic streaming error: {error.get('message', 'unknown')}",
                        details={"provider": self.key},
                    )
