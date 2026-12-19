"""Provider-agnostic AI adapter interface.

Every adapter implements the same contract so the orchestration layer never
needs to know which vendor is behind it. Errors are normalised into the
application error hierarchy and never include credential material.
"""

from __future__ import annotations

import abc
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx

from app.core.errors import ProviderError, RateLimitError

Role = Literal["system", "user", "assistant"]


@dataclass
class ChatMessage:
    role: Role
    content: str


@dataclass
class ProviderModel:
    id: str
    name: str
    context_length: int | None = None
    description: str | None = None
    pricing: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "context_length": self.context_length,
            "description": self.description,
            "pricing": self.pricing,
        }


@dataclass
class Usage:
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "total_tokens": self.total_tokens,
        }


@dataclass
class GenerationResult:
    text: str
    model: str
    usage: Usage = field(default_factory=Usage)
    finish_reason: str | None = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class ConnectionTest:
    ok: bool
    message: str
    latency_ms: int | None = None
    models: list[ProviderModel] = field(default_factory=list)
    details: dict[str, Any] = field(default_factory=dict)


class ProviderAdapter(abc.ABC):
    key: str
    label: str
    docs_url: str
    default_base_url: str
    supports_streaming: bool = True
    supports_model_discovery: bool = True
    supports_json_mode: bool = False
    requires_api_key: bool = True

    def __init__(self, api_key: str | None, settings: dict[str, Any] | None = None) -> None:
        self.api_key = (api_key or "").strip()
        self.settings = settings or {}
        self.base_url = (self.settings.get("base_url") or self.default_base_url).rstrip("/")
        self.timeout = float(self.settings.get("timeout_seconds") or 120)
        self.max_retries = int(self.settings.get("max_retries") or 1)

    # ------------------------------------------------------------ utilities
    def _require_key(self) -> str:
        if self.requires_api_key and not self.api_key:
            raise ProviderError(
                f"{self.label} API key is not configured. Add it under AI Providers.",
                details={"provider": self.key},
            )
        return self.api_key

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=httpx.Timeout(self.timeout, connect=20.0))

    def _normalise_error(self, response: httpx.Response, *, context: str) -> Exception:
        status = response.status_code
        detail = ""
        try:
            payload = response.json()
            if isinstance(payload, dict):
                err = payload.get("error")
                if isinstance(err, dict):
                    detail = str(err.get("message") or err.get("type") or "")
                elif isinstance(err, str):
                    detail = err
                detail = detail or str(payload.get("message") or payload.get("detail") or "")
        except ValueError:
            detail = response.text[:300]

        # Scrub anything key-shaped before surfacing.
        from app.core.logging import redact

        detail = redact(detail)[:400]

        if status == 429:
            retry_after = response.headers.get("retry-after")
            message = f"{self.label} rate limit reached."
            if retry_after:
                message += f" Retry after {retry_after}s."
            return RateLimitError(message, details={"provider": self.key, "status": status})
        if status in (401, 403):
            return ProviderError(
                f"{self.label} rejected the credentials (HTTP {status}). Check the API key and its permissions.",
                details={"provider": self.key, "status": status},
            )
        if status == 404:
            return ProviderError(
                f"{self.label} endpoint or model not found during {context}.",
                details={"provider": self.key, "status": status, "detail": detail},
            )
        if status >= 500:
            return ProviderError(
                f"{self.label} service error (HTTP {status}) during {context}.",
                details={"provider": self.key, "status": status, "detail": detail},
            )
        return ProviderError(
            f"{self.label} request failed during {context} (HTTP {status}).",
            details={"provider": self.key, "status": status, "detail": detail},
        )

    async def _request_with_retry(
        self, client: httpx.AsyncClient, method: str, url: str, **kwargs: Any
    ) -> httpx.Response:
        last_exc: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                response = await client.request(method, url, **kwargs)
            except httpx.TimeoutException as exc:
                last_exc = ProviderError(
                    f"{self.label} request timed out after {int(self.timeout)}s.",
                    details={"provider": self.key},
                )
                if attempt < self.max_retries:
                    continue
                raise last_exc from exc
            except httpx.HTTPError as exc:
                raise ProviderError(
                    f"Could not reach {self.label}: {type(exc).__name__}.",
                    details={"provider": self.key},
                ) from exc

            if response.status_code in (429, 500, 502, 503, 504) and attempt < self.max_retries:
                import asyncio

                await asyncio.sleep(1.5 * (attempt + 1))
                continue
            if response.status_code >= 400:
                raise self._normalise_error(response, context="request")
            return response
        raise last_exc or ProviderError(f"{self.label} request failed.", details={"provider": self.key})

    @staticmethod
    def _iter_sse_lines(raw: AsyncIterator[str]) -> AsyncIterator[str]:
        async def _gen() -> AsyncIterator[str]:
            async for line in raw:
                line = line.strip()
                if not line:
                    continue
                if line.startswith("data:"):
                    yield line[5:].strip()
                elif line.startswith("event:") or line.startswith(":"):
                    continue
                else:
                    yield line

        return _gen()

    # --------------------------------------------------------------- contract
    @abc.abstractmethod
    async def test_connection(self) -> ConnectionTest: ...

    @abc.abstractmethod
    async def list_models(self) -> list[ProviderModel]: ...

    @abc.abstractmethod
    async def generate(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
        response_format: dict[str, Any] | None = None,
    ) -> GenerationResult: ...

    async def stream(
        self,
        *,
        model: str,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 4096,
    ) -> AsyncIterator[str]:
        """Default streaming implementation: fall back to a single call."""
        result = await self.generate(
            model=model, messages=messages, temperature=temperature, max_tokens=max_tokens
        )
        yield result.text

    def describe(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "label": self.label,
            "docs_url": self.docs_url,
            "supports_streaming": self.supports_streaming,
            "supports_model_discovery": self.supports_model_discovery,
            "requires_api_key": self.requires_api_key,
            "default_base_url": self.default_base_url,
        }

    @staticmethod
    def _timed(start: float) -> int:
        return int((time.monotonic() - start) * 1000)
