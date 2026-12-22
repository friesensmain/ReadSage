"""Document-output-language tests: planner, settings, catalog and API flows."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.ratelimit import generation_limiter
from app.database.session import SessionLocal
from app.documentation import generator
from app.documentation.languages import DOC_LANGUAGE_CODES, language_instruction, language_payload
from app.models import Document
from app.repository.analyzer import analyze_repository
from app.skills.planner import build_skill_plan
from tests.fakes import FakeAdapter
from tests.test_generation_flow import BRIEF, README_V1, REVIEW_OK, USAGE_SECTION


@pytest.fixture(autouse=True)
def reset_generation_rate_limit():
    """Keep generation tests isolated from the shared in-memory sliding window."""
    with generation_limiter._lock:
        generation_limiter._hits.clear()
    yield
    with generation_limiter._lock:
        generation_limiter._hits.clear()


@pytest.fixture(scope="module")
def sample_analysis(sample_repo: Path) -> dict:
    return analyze_repository(sample_repo)


@pytest.fixture()
def use_fake(monkeypatch):
    def _use(fake: FakeAdapter):
        def _resolve(db, provider, model):
            return "fake", fake, "fake-model"

        monkeypatch.setattr(generator, "resolve_for_request", _resolve)
        return fake

    return _use


def _doc_metadata(project_id: str) -> dict:
    with SessionLocal() as db:
        doc = db.scalar(
            select(Document).where(Document.project_id == project_id, Document.filename == "README.md")
        )
        assert doc is not None
        return dict(doc.metadata_ or {})


# ---------------------------------------------------------------------------
# Planner
# ---------------------------------------------------------------------------


def test_build_skill_plan_with_turkish_language(sample_analysis):
    plan = build_skill_plan(sample_analysis, doc_type="readme", template_id="api-backend", language="tr")
    assert plan["language"] == "tr"
    assert plan["language_name"] == "Turkish"
    assert plan["language_native_name"] == "Türkçe"

    stages = {stage["key"]: stage for stage in plan["stages"]}
    instruction = language_instruction("tr")
    draft_text = "\n".join(stages["draft"]["instructions"])
    assert f"Target document language: Turkish (Türkçe). {instruction}" in draft_text

    review_text = "\n".join(stages["review"]["instructions"])
    assert "written in Turkish (Türkçe)" in review_text
    assert "different language" in review_text
    assert instruction in plan["constraints"]


def test_build_skill_plan_defaults_to_english(sample_analysis):
    plan = build_skill_plan(sample_analysis, doc_type="readme", template_id="api-backend")
    assert plan["language"] == "en"
    assert plan["language_name"] == "English"
    assert plan["language_native_name"] == "English"

    stages = {stage["key"]: stage for stage in plan["stages"]}
    instruction = language_instruction("en")
    draft_text = "\n".join(stages["draft"]["instructions"])
    assert f"Target document language: English (English). {instruction}" in draft_text
    assert "written in English (English)" in "\n".join(stages["review"]["instructions"])
    assert instruction in plan["constraints"]

    # Unknown codes fall back to English rather than leaking into prompts.
    fallback = build_skill_plan(sample_analysis, doc_type="readme", template_id="api-backend", language="zz")
    assert fallback["language"] == "en"
    assert fallback["language_name"] == "English"


# ---------------------------------------------------------------------------
# Language catalog and settings
# ---------------------------------------------------------------------------


def test_languages_endpoint_lists_supported_languages(client: TestClient):
    response = client.get("/api/languages")
    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] == 9
    assert payload["languages"] == language_payload()
    assert [item["code"] for item in payload["languages"]] == list(DOC_LANGUAGE_CODES)
    assert {"code": "tr", "name": "Turkish", "native_name": "Türkçe"} in payload["languages"]


def test_settings_exposes_and_persists_default_doc_language(client: TestClient):
    read = client.get("/api/settings")
    assert read.status_code == 200
    settings = read.json()
    assert settings["preferences"]["default_doc_language"] == "en"
    assert settings["languages"] == language_payload()

    patched = client.patch("/api/settings", json={"default_doc_language": "tr"})
    assert patched.status_code == 200, patched.text
    assert patched.json()["preferences"]["default_doc_language"] == "tr"
    assert client.get("/api/settings").json()["preferences"]["default_doc_language"] == "tr"

    rejected = client.patch("/api/settings", json={"default_doc_language": "xx"})
    assert rejected.status_code == 422
    # The rejected request must not overwrite the saved preference.
    assert client.get("/api/settings").json()["preferences"]["default_doc_language"] == "tr"


# ---------------------------------------------------------------------------
# Generation language precedence
# ---------------------------------------------------------------------------


def test_generation_uses_default_doc_language_preference(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]
    assert client.patch("/api/settings", json={"default_doc_language": "de"}).status_code == 200

    fake = use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    response = client.post(
        f"/api/projects/{pid}/generate",
        json={"doc_type": "readme", "template": "api-backend"},
    )
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["language"] == "de"
    assert result["language_name"] == "German"

    draft_system = fake.calls[1]["messages"][0].content
    draft_user = fake.calls[1]["messages"][1].content
    assert language_instruction("de") in draft_system
    assert "Target document language: German (Deutsch)." in draft_user
    assert "Target document language: German (Deutsch)." in fake.calls[2]["messages"][1].content
    assert _doc_metadata(pid)["language"] == "de"


def test_explicit_language_overrides_default_preference(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]
    assert client.patch("/api/settings", json={"default_doc_language": "de"}).status_code == 200

    fake = use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    response = client.post(
        f"/api/projects/{pid}/generate",
        json={"doc_type": "readme", "template": "api-backend", "language": "fr"},
    )
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["language"] == "fr"
    assert result["language_name"] == "French"

    draft_system = fake.calls[1]["messages"][0].content
    draft_user = fake.calls[1]["messages"][1].content
    assert language_instruction("fr") in draft_system
    assert language_instruction("de") not in draft_system
    assert "Target document language: French (Français)." in draft_user
    assert _doc_metadata(pid)["language"] == "fr"


# ---------------------------------------------------------------------------
# Existing document language retention (improve / regenerate-section)
# ---------------------------------------------------------------------------


def test_improve_retains_document_language_and_allows_override(
    client: TestClient, imported_project: dict, use_fake
):
    pid = imported_project["id"]
    use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    generated = client.post(
        f"/api/projects/{pid}/generate",
        json={"doc_type": "readme", "template": "api-backend", "language": "tr"},
    )
    assert generated.status_code == 200, generated.text
    assert generated.json()["result"]["language"] == "tr"
    assert _doc_metadata(pid)["language"] == "tr"

    # A different preference must not override the language of the existing document.
    assert client.patch("/api/settings", json={"default_doc_language": "de"}).status_code == 200
    fake_improve = use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    improved = client.post(
        f"/api/projects/{pid}/improve",
        json={"doc_type": "readme", "template": "api-backend"},
    )
    assert improved.status_code == 200, improved.text
    improved_result = improved.json()["result"]
    assert improved_result["language"] == "tr"
    assert improved_result["language_name"] == "Turkish"
    assert language_instruction("tr") in fake_improve.calls[1]["messages"][0].content
    assert "Target document language: Turkish (Türkçe)." in fake_improve.calls[1]["messages"][1].content
    assert _doc_metadata(pid)["language"] == "tr"

    # An explicit language overrides the existing document language.
    fake_override = use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    overridden = client.post(
        f"/api/projects/{pid}/improve",
        json={"doc_type": "readme", "template": "api-backend", "language": "fr"},
    )
    assert overridden.status_code == 200, overridden.text
    overridden_result = overridden.json()["result"]
    assert overridden_result["language"] == "fr"
    assert overridden_result["language_name"] == "French"
    assert language_instruction("fr") in fake_override.calls[1]["messages"][0].content
    assert _doc_metadata(pid)["language"] == "fr"


def test_regenerate_section_retains_document_language_and_allows_override(
    client: TestClient, imported_project: dict, use_fake
):
    pid = imported_project["id"]
    use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    generated = client.post(
        f"/api/projects/{pid}/generate",
        json={"doc_type": "readme", "template": "api-backend", "language": "tr"},
    )
    assert generated.status_code == 200, generated.text
    assert client.patch("/api/settings", json={"default_doc_language": "de"}).status_code == 200

    fake_section = use_fake(FakeAdapter(script=[USAGE_SECTION, REVIEW_OK]))
    section = client.post(
        f"/api/projects/{pid}/regenerate-section",
        json={"doc_type": "readme", "section": "usage", "template": "api-backend"},
    )
    assert section.status_code == 200, section.text
    section_result = section.json()["result"]
    assert section_result["language"] == "tr"
    assert section_result["language_name"] == "Turkish"
    assert language_instruction("tr") in fake_section.calls[0]["messages"][0].content
    assert "Target document language: Turkish (Türkçe)." in fake_section.calls[0]["messages"][1].content
    assert _doc_metadata(pid)["language"] == "tr"

    fake_override = use_fake(FakeAdapter(script=[USAGE_SECTION, REVIEW_OK]))
    overridden = client.post(
        f"/api/projects/{pid}/regenerate-section",
        json={"doc_type": "readme", "section": "usage", "template": "api-backend", "language": "es"},
    )
    assert overridden.status_code == 200, overridden.text
    overridden_result = overridden.json()["result"]
    assert overridden_result["language"] == "es"
    assert overridden_result["language_name"] == "Spanish"
    assert language_instruction("es") in fake_override.calls[0]["messages"][0].content
    assert _doc_metadata(pid)["language"] == "es"


# ---------------------------------------------------------------------------
# Plan and transmission-preview endpoints
# ---------------------------------------------------------------------------


def test_plan_endpoint_accepts_language_and_reflects_it(client: TestClient, imported_project: dict):
    pid = imported_project["id"]
    response = client.post(
        f"/api/projects/{pid}/skills/plan",
        json={"doc_type": "readme", "template": "api-backend", "language": "tr"},
    )
    assert response.status_code == 200, response.text
    plan = response.json()["plan"]
    assert plan["language"] == "tr"
    assert plan["language_name"] == "Turkish"
    assert plan["language_native_name"] == "Türkçe"
    draft_text = "\n".join(next(s for s in plan["stages"] if s["key"] == "draft")["instructions"])
    assert f"Target document language: Turkish (Türkçe). {language_instruction('tr')}" in draft_text

    # Without an explicit language, the saved preference drives the plan.
    assert client.patch("/api/settings", json={"default_doc_language": "de"}).status_code == 200
    pref_plan = client.post(
        f"/api/projects/{pid}/skills/plan",
        json={"doc_type": "readme", "template": "api-backend"},
    ).json()["plan"]
    assert pref_plan["language"] == "de"
    assert pref_plan["language_name"] == "German"


def test_generate_preview_accepts_language_and_reflects_it(client: TestClient, imported_project: dict):
    pid = imported_project["id"]
    created = client.post(
        "/api/providers",
        json={
            "provider": "openai",
            "api_key": "sk-test-openai-not-real-123456",
            "default_model": "gpt-fake",
            "is_default": True,
        },
    )
    assert created.status_code == 201

    response = client.post(
        f"/api/projects/{pid}/generate/preview",
        json={"doc_type": "readme", "template": "api-backend", "language": "tr"},
    )
    assert response.status_code == 200, response.text
    preview = response.json()
    assert preview["language"] == "tr"
    assert preview["language_name"] == "Turkish"
    assert preview["provider"] == "openai"
    assert preview["model"] == "gpt-fake"
    assert preview["stages"] and preview["files"]
