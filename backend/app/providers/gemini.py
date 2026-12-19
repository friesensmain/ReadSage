"""Google Gemini API adapter (v1beta generateContent contract)."""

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


class GeminiAdapter(ProviderAdapter):
    key = "gemini"
    label = "Google Gemini"
    docs_url = "https://ai.google.dev/gemini-api/docs"
    default_base_url = "https://generativelanguage.googleapis.com/v1beta"
    supports_streaming = True
    supports_model_discovery = True
    supports_json_mode = True

    def _headers(self) -> dict[str, str]:
        return {"Content-Type": "application/json", "x-goog-api-key": self._require_key()}

    async def list_models(self) -> list[ProviderModel]:
        async with self._client() as client:
            response = await self._request_with_retry(
                client,
                "GET",
                f"{self.base_url}/models",
                headers=self._headers(),
                params={"pageSize": 200},
            )
        payload = response.json()
        models: list[ProviderModel] = []
        for item in payload.get("models", []):
            if not isinstance(item, dict):
                continue
            methods = item.get("supportedGenerationMethods") or []
            if methods and "generateContent" not in methods:
                continue
            raw_name = str(item.get("name") or "")
            model_id = raw_name.removeprefix("models/")
            if not model_id:
                continue
            models.append(
                ProviderModel(
                    id=model_id,
                    name=str(item.get("displayName") or model_id),
                    context_length=item.get("inputTokenLimit"),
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
            message=f"Connected to Google Gemini. {len(models)} models available.",
            latency_ms=self._timed(start),
            models=models,
        )

    @staticmethod
    def _convert(messages: list[ChatMessage]) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
        system_parts: list[str] = []
        contents: list[dict[str, Any]] = []
        for message in messages:
            if message.role == "system":
                system_parts.append(message.content)
            else:
                contents.append(
                    {
                        "role": "model" if message.role == "assistant" else "user",
                        "parts": [{"text": message.content}],
                    }
                )
        system = {"parts": [{"text": "\n\n".join(system_parts)}]} if system_parts else None
        return contents, system

    def _build_body(
        self,
        messages: list[ChatMessage],
        temperature: float,
        max_tokens: int,
        response_format: dict[str, Any] | None,
    ) -> dict[str, Any]:
        contents, system = self._convert(messages)
        body: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
        }
        if system:
            body["systemInstruction"] = system
        if response_format and response_format.get("type") == "json_object":
            body["generationConfig"]["responseMimeType"] = "application/json"
        return body

    @staticmethod
    def _extract_text(payload: dict[str, Any]) -> str:
        candidates = payload.get("candidates") or []
        if not candidates:
            return ""
        parts = (candidates[0].get("content") or {}).get("parts") or []
        return "".join(str(part.get("text", "")) for part in parts if isinstance(part, dict))

    async def generate(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
        response_format: dict[str, Any] | None = None,
    ) -> GenerationResult:
        body = self._build_body(messages, temperature, max_tokens, response_format)
        model_id = model.removeprefix("models/")
        async with self._client() as client:
            response = await self._request_with_retry(
                client,
                "POST",
                f"{self.base_url}/models/{model_id}:generateContent",
                headers=self._headers(),
                json=body,
            )
        payload = response.json()
        candidates = payload.get("candidates") or []
        usage = payload.get("usageMetadata") or {}
        text = self._extract_text(payload)
        if not candidates:
            block = (payload.get("promptFeedback") or {}).get("blockReason")
            raise ProviderError(
                "Gemini returned no candidates"
                + (f" (blocked: {block})" if block else "")
                + ". The prompt may have been filtered.",
                details={"provider": self.key},
            )
        return GenerationResult(
            text=text,
            model=model_id,
            usage=Usage(
                prompt_tokens=usage.get("promptTokenCount"),
                completion_tokens=usage.get("candidatesTokenCount"),
                total_tokens=usage.get("totalTokenCount"),
            ),
            finish_reason=candidates[0].get("finishReason"),
        )

    async def stream(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
    ) -> AsyncIterator[str]:
        body = self._build_body(messages, temperature, max_tokens, None)
        model_id = model.removeprefix("models/")
        async with self._client() as client, client.stream(
            "POST",
            f"{self.base_url}/models/{model_id}:streamGenerateContent",
            headers=self._headers(),
            json=body,
            params={"alt": "sse"},
        ) as response:
            if response.status_code >= 400:
                await response.aread()
                raise self._normalise_error(response, context="streaming generation")
            async for chunk in self._iter_sse_lines(response.aiter_lines()):
                try:
                    payload = json.loads(chunk)
                except json.JSONDecodeError:
                    continue
                text = self._extract_text(payload)
                if text:
                    yield text
