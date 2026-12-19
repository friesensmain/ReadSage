"""Deterministic fakes for tests. No real API keys or network calls are needed."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

from app.providers.base import (
    ChatMessage,
    ConnectionTest,
    GenerationResult,
    ProviderAdapter,
    ProviderModel,
    Usage,
)


class FakeAdapter(ProviderAdapter):
    """Scripted provider adapter.

    ``script`` items are consumed in call order by ``generate``/``stream``.
    An item may be a string, a list of stream chunks, or an Exception instance
    (which is raised).
    """

    key = "fake"
    label = "Fake Provider"
    docs_url = "https://example.invalid/docs"
    default_base_url = "https://fake.invalid/v1"
    requires_api_key = False

    def __init__(self, script: list[Any] | None = None, settings: dict[str, Any] | None = None) -> None:
        super().__init__("test-key", settings or {})
        self.script: list[Any] = list(script or [])
        self.calls: list[dict[str, Any]] = []
        self.models = [ProviderModel(id="fake-model", name="Fake Model", context_length=128_000)]

    def _next(self, kind: str, messages: list[ChatMessage], **extra: Any) -> Any:
        self.calls.append({"kind": kind, "messages": messages, **extra})
        if not self.script:
            raise AssertionError(f"FakeAdapter script exhausted on {kind} call")
        item = self.script.pop(0)
        if isinstance(item, BaseException):
            raise item
        return item

    async def test_connection(self) -> ConnectionTest:
        return ConnectionTest(ok=True, message="Fake connected", latency_ms=5, models=self.models)

    async def list_models(self) -> list[ProviderModel]:
        return list(self.models)

    async def generate(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
        response_format: dict[str, Any] | None = None,
    ) -> GenerationResult:
        item = self._next("generate", messages, model=model, response_format=response_format)
        text = "".join(item) if isinstance(item, list) else str(item)
        return GenerationResult(
            text=text,
            model=model,
            usage=Usage(prompt_tokens=100, completion_tokens=40, total_tokens=140),
            finish_reason="stop",
        )

    async def stream(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
    ) -> AsyncIterator[str]:
        item = self._next("stream", messages, model=model)
        chunks = item if isinstance(item, list) else [str(item)]
        for chunk in chunks:
            yield chunk
