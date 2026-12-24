"""Provider adapter tests using httpx.MockTransport. No network access, no real keys."""

from __future__ import annotations

import json

import httpx
import pytest

from app.core.errors import ProviderError, RateLimitError
from app.providers.anthropic import AnthropicAdapter
from app.providers.base import ChatMessage
from app.providers.deepseek import DeepSeekAdapter
from app.providers.gemini import GeminiAdapter
from app.providers.openai import OpenAIAdapter
from app.providers.openrouter import OpenRouterAdapter
from app.services.credentials import CredentialStore
from tests.fakes import FakeAdapter

MESSAGES = [
    ChatMessage("system", "You are precise."),
    ChatMessage("user", "Say hello."),
]


def wire(adapter, handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def wrapped(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    transport = httpx.MockTransport(wrapped)
    adapter._client = lambda: httpx.AsyncClient(transport=transport)  # type: ignore[method-assign]
    return seen


# ---------------------------------------------------------------------------
# OpenAI
# ---------------------------------------------------------------------------


async def test_openai_generate_parses_text_and_usage():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer sk-test-openai"
        body = json.loads(request.content)
        assert body["model"] == "gpt-test"
        assert body["messages"][0] == {"role": "system", "content": "You are precise."}
        return httpx.Response(
            200,
            json={
                "id": "cmpl-1",
                "model": "gpt-test-2026",
                "choices": [{"message": {"role": "assistant", "content": "Hello!"}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 11, "completion_tokens": 3, "total_tokens": 14},
            },
        )

    adapter = OpenAIAdapter("sk-test-openai")
    seen = wire(adapter, handler)
    result = await adapter.generate(model="gpt-test", messages=MESSAGES)
    assert result.text == "Hello!"
    assert result.usage.prompt_tokens == 11
    assert result.usage.completion_tokens == 3
    assert len(seen) == 1


async def test_openai_list_models_is_sorted_and_parsed():
    adapter = OpenAIAdapter("sk-test-openai")
    wire(
        adapter,
        lambda request: httpx.Response(
            200,
            json={"data": [{"id": "gpt-z"}, {"id": "gpt-a", "context_window": 128000}]},
        ),
    )
    models = await adapter.list_models()
    assert [m.id for m in models] == ["gpt-a", "gpt-z"]
    assert models[0].context_length == 128000


async def test_openai_invalid_key_is_normalised_without_leaking_key():
    secret = "sk-test-super-secret-value-123456"
    adapter = OpenAIAdapter(secret)
    wire(adapter, lambda request: httpx.Response(401, json={"error": {"message": f"Incorrect API key provided: {secret}"}}))
    with pytest.raises(ProviderError) as info:
        await adapter.generate(model="gpt-test", messages=MESSAGES)
    assert "rejected the credentials" in info.value.message
    assert secret not in info.value.message
    assert secret not in str(info.value.details)


async def test_openai_rate_limit_maps_to_rate_limit_error_with_retry_after():
    adapter = OpenAIAdapter("sk-test-openai", {"max_retries": 0})
    wire(adapter, lambda request: httpx.Response(429, headers={"retry-after": "17"}, json={"error": {"message": "slow"}}))
    with pytest.raises(RateLimitError) as info:
        await adapter.generate(model="gpt-test", messages=MESSAGES)
    assert "17s" in info.value.message


async def test_openai_stream_parses_sse_chunks():
    body = (
        'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"lo "}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"world"}}]}\n\n'
        "data: [DONE]\n\n"
    )
    adapter = OpenAIAdapter("sk-test-openai")
    wire(adapter, lambda request: httpx.Response(200, text=body, headers={"content-type": "text/event-stream"}))
    chunks = [chunk async for chunk in adapter.stream(model="gpt-test", messages=MESSAGES)]
    assert "".join(chunks) == "Hello world"


async def test_missing_api_key_raises_clear_error():
    adapter = OpenAIAdapter("")
    with pytest.raises(ProviderError) as info:
        await adapter.generate(model="gpt-test", messages=MESSAGES)
    assert "API key is not configured" in info.value.message


async def test_test_connection_reports_failure_instead_of_raising():
    adapter = OpenAIAdapter("sk-test-openai")
    wire(adapter, lambda request: httpx.Response(401, json={"error": {"message": "bad"}}))
    result = await adapter.test_connection()
    assert result.ok is False
    assert "rejected" in result.message


# ---------------------------------------------------------------------------
# DeepSeek / OpenRouter
# ---------------------------------------------------------------------------


async def test_deepseek_uses_official_base_url():
    adapter = DeepSeekAdapter("sk-deepseek-test")
    assert adapter.base_url == "https://api.deepseek.com/v1"
    seen = wire(adapter, lambda request: httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}], "usage": {}}))
    result = await adapter.generate(model="deepseek-chat", messages=MESSAGES)
    assert result.text == "ok"
    assert str(seen[0].url) == "https://api.deepseek.com/v1/chat/completions"


async def test_openrouter_sends_attribution_headers_and_parses_model_metadata():
    adapter = OpenRouterAdapter("sk-or-test")
    seen = wire(
        adapter,
        lambda request: httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "anthropic/claude-x",
                        "name": "Claude X",
                        "context_length": 200000,
                        "pricing": {"prompt": "0.000003", "completion": "0.000015"},
                        "architecture": {"modality": "text->text"},
                    }
                ]
            },
        ),
    )
    models = await adapter.list_models()
    assert seen[0].headers["x-title"] == "ReadSage"
    assert seen[0].headers["http-referer"].startswith("http://127.0.0.1")
    assert models[0].id == "anthropic/claude-x"
    assert models[0].context_length == 200000
    assert models[0].pricing["prompt"] == "0.000003"


# ---------------------------------------------------------------------------
# Gemini
# ---------------------------------------------------------------------------


async def test_gemini_generate_uses_system_instruction_and_parser():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1beta/models/gemini-test:generateContent"
        assert request.headers["x-goog-api-key"] == "AIza-test-key"
        body = json.loads(request.content)
        assert body["systemInstruction"]["parts"][0]["text"] == "You are precise."
        assert body["contents"] == [{"role": "user", "parts": [{"text": "Say hello."}]}]
        assert body["generationConfig"]["maxOutputTokens"] == 512
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": "Hi "}, {"text": "there"}]}, "finishReason": "STOP"}],
                "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 2, "totalTokenCount": 9},
            },
        )

    adapter = GeminiAdapter("AIza-test-key")
    seen = wire(adapter, handler)
    result = await adapter.generate(model="gemini-test", messages=MESSAGES, max_tokens=512)
    assert result.text == "Hi there"
    assert result.usage.prompt_tokens == 7
    assert str(seen[0].url).startswith("https://generativelanguage.googleapis.com/v1beta/models/gemini-test")


async def test_gemini_list_models_filters_non_generation_models():
    adapter = GeminiAdapter("AIza-test-key")
    wire(
        adapter,
        lambda request: httpx.Response(
            200,
            json={
                "models": [
                    {"name": "models/gemini-flash", "displayName": "Gemini Flash", "inputTokenLimit": 1048576, "supportedGenerationMethods": ["generateContent"]},
                    {"name": "models/embedding-001", "supportedGenerationMethods": ["embedContent"]},
                ]
            },
        ),
    )
    models = await adapter.list_models()
    assert [m.id for m in models] == ["gemini-flash"]
    assert models[0].context_length == 1048576


async def test_gemini_stream_parses_sse():
    body = (
        'data: {"candidates":[{"content":{"parts":[{"text":"A"}]}}]}\n\n'
        'data: {"candidates":[{"content":{"parts":[{"text":"B"}]}}]}\n\n'
    )
    adapter = GeminiAdapter("AIza-test-key")
    wire(adapter, lambda request: httpx.Response(200, text=body))
    chunks = [c async for c in adapter.stream(model="gemini-test", messages=MESSAGES)]
    assert chunks == ["A", "B"]


# ---------------------------------------------------------------------------
# Anthropic
# ---------------------------------------------------------------------------


async def test_anthropic_generate_splits_system_and_uses_headers():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/messages"
        assert request.headers["x-api-key"] == "sk-ant-test"
        assert request.headers["anthropic-version"] == "2023-06-01"
        body = json.loads(request.content)
        assert body["system"] == "You are precise."
        assert body["messages"] == [{"role": "user", "content": "Say hello."}]
        assert body["max_tokens"] == 1024
        return httpx.Response(
            200,
            json={
                "model": "claude-test",
                "content": [{"type": "text", "text": "Hello from Claude"}],
                "stop_reason": "end_turn",
                "usage": {"input_tokens": 10, "output_tokens": 4},
            },
        )

    adapter = AnthropicAdapter("sk-ant-test")
    wire(adapter, handler)
    result = await adapter.generate(model="claude-test", messages=MESSAGES, max_tokens=1024)
    assert result.text == "Hello from Claude"
    assert result.usage.prompt_tokens == 10
    assert result.usage.completion_tokens == 4


async def test_anthropic_list_models():
    adapter = AnthropicAdapter("sk-ant-test")
    wire(
        adapter,
        lambda request: httpx.Response(
            200,
            json={"data": [{"id": "claude-b", "display_name": "Claude B"}, {"id": "claude-a", "display_name": "Claude A", "max_input_tokens": 200000}]},
        ),
    )
    models = await adapter.list_models()
    assert [m.id for m in models] == ["claude-a", "claude-b"]
    assert models[0].context_length == 200000


async def test_anthropic_stream_handles_text_deltas():
    body = (
        'event: message_start\ndata: {"type":"message_start","message":{"id":"m1"}}\n\n'
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}\n\n'
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"lo"}}\n\n'
        'data: {"type":"message_stop"}\n\n'
    )
    adapter = AnthropicAdapter("sk-ant-test")
    wire(adapter, lambda request: httpx.Response(200, text=body))
    chunks = [c async for c in adapter.stream(model="claude-test", messages=MESSAGES)]
    assert "".join(chunks) == "Hello"


async def test_anthropic_merges_consecutive_messages():
    adapter = AnthropicAdapter("sk-ant-test")
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(json.loads(request.content))
        return httpx.Response(200, json={"content": [{"type": "text", "text": "ok"}], "usage": {"input_tokens": 1, "output_tokens": 1}})

    wire(adapter, handler)
    await adapter.generate(
        model="claude-test",
        messages=[ChatMessage("user", "first"), ChatMessage("assistant", "second"), ChatMessage("user", "third")],
    )
    assert [m["role"] for m in captured["messages"]] == ["user", "assistant", "user"]


# ---------------------------------------------------------------------------
# Credential store & provider API
# ---------------------------------------------------------------------------


def test_credential_store_encrypted_fallback_roundtrip(tmp_path):
    store = CredentialStore(tmp_path, prefer_keyring=False)
    assert store.using_os_store is False
    store.set("provider:openai", "sk-secret-value-123")
    assert store.get("provider:openai") == "sk-secret-value-123"
    raw = (tmp_path / "credentials.enc").read_bytes()
    assert b"sk-secret-value-123" not in raw
    # A fresh instance (empty cache) must decrypt the file.
    store2 = CredentialStore(tmp_path, prefer_keyring=False)
    assert store2.get("provider:openai") == "sk-secret-value-123"
    assert store2.delete("provider:openai") is True
    assert CredentialStore(tmp_path, prefer_keyring=False).get("provider:openai") is None


def test_provider_api_never_returns_raw_key(client):
    secret = "sk-live-should-never-leak-987654321"
    created = client.post("/api/providers", json={"provider": "openai", "api_key": secret, "default_model": "gpt-test", "is_default": True})
    assert created.status_code == 201
    assert secret not in created.text
    listing = client.get("/api/providers")
    assert secret not in listing.text
    provider = next(p for p in listing.json()["providers"] if p["key"] == "openai")
    assert provider["has_api_key"] is True
    assert provider["is_default"] is True
    assert provider["default_model"] == "gpt-test"
    assert provider["api_key_masked"] != secret


def test_provider_api_update_default_and_remove_key(client):
    client.post("/api/providers", json={"provider": "openai", "api_key": "sk-first-1234567890"})
    patched = client.patch("/api/providers/openai", json={"default_model": "gpt-5-mini", "is_default": True, "settings": {"temperature": 0.1}})
    assert patched.status_code == 200
    body = patched.json()["provider"]
    assert body["default_model"] == "gpt-5-mini"
    assert body["is_default"] is True
    assert body["settings"]["temperature"] == 0.1
    assert body["has_api_key"] is True

    removed = client.delete("/api/providers/openai/key")
    assert removed.status_code == 200
    assert removed.json()["provider"]["has_api_key"] is False

    deleted = client.delete("/api/providers/openai")
    assert deleted.status_code == 200
    assert client.patch("/api/providers/openai", json={"default_model": "x"}).status_code == 200


def test_provider_api_validates_settings(client):
    bad = client.post("/api/providers", json={"provider": "openai", "api_key": "sk-x", "settings": {"unknown": 1}})
    assert bad.status_code == 422
    bad_url = client.post("/api/providers", json={"provider": "openai", "api_key": "sk-x", "settings": {"base_url": "https://user:key@evil.example/v1"}})
    assert bad_url.status_code == 422
    bad_provider = client.post("/api/providers", json={"provider": "not-a-provider"})
    assert bad_provider.status_code == 422


def test_provider_test_and_models_with_fake_adapter(client, monkeypatch):
    from app.services import providers as provider_service

    fake = FakeAdapter()
    monkeypatch.setattr(provider_service, "build_adapter", lambda db, provider: fake)
    client.post("/api/providers", json={"provider": "openai", "api_key": "sk-test-1234567890"})
    tested = client.post("/api/providers/openai/test")
    assert tested.status_code == 200
    result = tested.json()["result"]
    assert result["ok"] is True
    assert result["model_count"] == 1
    assert result["models"][0]["id"] == "fake-model"

    models = client.get("/api/providers/openai/models")
    assert models.status_code == 200
    assert models.json()["models"][0]["id"] == "fake-model"


def test_settings_never_expose_credentials(client):
    client.post("/api/providers", json={"provider": "deepseek", "api_key": "sk-deepseek-super-secret-12345"})
    for path in ("/api/settings", "/api/settings/backup", "/api/health"):
        response = client.get(path)
        assert response.status_code == 200
        assert "sk-deepseek-super-secret-12345" not in response.text


# ---------------------------------------------------------------------------
# v0.1.2: default selection, key removal, deletion and timestamps
# ---------------------------------------------------------------------------


def _provider(payload: dict, key: str) -> dict:
    return next(p for p in payload["providers"] if p["key"] == key)


def test_provider_is_default_false_is_honoured_and_keyless_default_is_not_usable(client):
    from app.database.session import SessionLocal
    from app.services.providers import resolve_default

    created = client.post(
        "/api/providers",
        json={"provider": "openai", "default_model": "gpt-test", "is_default": True},
    )
    assert created.status_code == 201
    assert created.json()["provider"]["is_default"] is True
    # A configured default without an API key must never be resolved/healthy.
    assert client.get("/api/health").json()["ai_configured"] is False
    with SessionLocal() as db:
        assert resolve_default(db) is None

    cleared = client.patch("/api/providers/openai", json={"is_default": False})
    assert cleared.status_code == 200
    assert cleared.json()["provider"]["is_default"] is False

    with_key = client.post(
        "/api/providers",
        json={"provider": "openai", "api_key": "sk-openai-provider-test-123456", "is_default": True},
    )
    assert with_key.status_code == 201
    assert client.get("/api/health").json()["ai_configured"] is True

    removed = client.delete("/api/providers/openai/key")
    assert removed.status_code == 200
    assert removed.json()["provider"]["has_api_key"] is False
    assert removed.json()["provider"]["is_default"] is False
    assert client.get("/api/health").json()["ai_configured"] is False
    with SessionLocal() as db:
        assert resolve_default(db) is None


def test_delete_default_provider_transfers_default_to_usable_provider(client):
    from app.services.credentials import get_credential_store

    client.post("/api/providers", json={"provider": "openai", "api_key": "sk-first-1234567890", "default_model": "gpt-a", "is_default": True})
    client.post("/api/providers", json={"provider": "deepseek", "api_key": "sk-second-1234567890", "default_model": "deepseek-chat"})
    providers = client.get("/api/providers").json()["providers"]
    assert _provider({"providers": providers}, "openai")["is_default"] is True
    assert _provider({"providers": providers}, "deepseek")["is_default"] is False

    deleted = client.delete("/api/providers/openai")
    assert deleted.status_code == 200
    assert get_credential_store().get("provider:openai") is None
    providers = client.get("/api/providers").json()["providers"]
    assert _provider({"providers": providers}, "deepseek")["is_default"] is True
    assert _provider({"providers": providers}, "openai")["configured"] is False
    assert client.get("/api/health").json()["ai_configured"] is True

    assert client.delete("/api/providers/deepseek").status_code == 200
    assert get_credential_store().get("provider:deepseek") is None
    assert client.get("/api/health").json()["ai_configured"] is False


def test_delete_missing_provider_does_not_remove_orphaned_credential(client):
    from app.services.credentials import get_credential_store

    store = get_credential_store()
    store.set("provider:openai", "sk-orphaned-key-1234567890")
    missing = client.delete("/api/providers/openai")
    assert missing.status_code == 404
    assert store.get("provider:openai") == "sk-orphaned-key-1234567890"


def test_provider_test_records_utc_timestamp(client, monkeypatch):
    from app.services import providers as provider_service

    fake = FakeAdapter()
    monkeypatch.setattr(provider_service, "build_adapter", lambda db, provider: fake)
    client.post("/api/providers", json={"provider": "openai", "api_key": "sk-test-1234567890"})
    tested = client.post("/api/providers/openai/test")
    assert tested.status_code == 200
    tested_at = tested.json()["provider"]["last_tested_at"]
    assert isinstance(tested_at, str) and tested_at.endswith("Z")
    listed = _provider(client.get("/api/providers").json(), "openai")
    assert listed["last_tested_at"] == tested_at
