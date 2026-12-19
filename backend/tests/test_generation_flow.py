"""API-level generation workflow tests with a scripted fake provider."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.errors import ProviderError
from app.database.session import SessionLocal
from app.documentation import generator
from app.models import Analysis, Generation, ProviderConfig
from tests.fakes import FakeAdapter

BRIEF = json.dumps(
    {
        "project_summary": "TaskFlow is a FastAPI task API.",
        "confirmed_facts": ["FastAPI routes in app/main.py", "pytest tests"],
        "purpose": "Manage tasks over HTTP",
        "section_plan": [{"section": "Installation", "include": True, "reason": "Python package"}],
        "missing_information": [],
        "risks": [],
    }
)
REVIEW_OK = json.dumps({"verdict": "pass", "issues": []})
README_V1 = """# TaskFlow API

A small task management REST API built with FastAPI.

## Features

- Create, list, fetch and delete tasks

## Installation

```bash
pip install -e .
```

## Usage

```bash
uvicorn app.main:app --reload
```

## License

MIT
"""
README_V2 = README_V1.replace("A small task management REST API built with FastAPI.", "A small, well-documented task management REST API built with FastAPI.") + "\n## Testing\n\n```bash\npytest\n```\n"
USAGE_SECTION = "## Usage\n\nStart the server, then create a task.\n\n```bash\nuvicorn app.main:app --reload\n```\n"


@pytest.fixture()
def use_fake(monkeypatch):
    def _use(fake: FakeAdapter):
        def _resolve(db, provider, model):
            return "fake", fake, "fake-model"

        monkeypatch.setattr(generator, "resolve_for_request", _resolve)
        return fake

    return _use


@pytest.fixture()
def registered_openai(client: TestClient) -> None:
    response = client.post(
        "/api/providers",
        json={"provider": "openai", "api_key": "sk-test-openai-not-real-123456", "default_model": "gpt-fake", "is_default": True},
    )
    assert response.status_code == 201


def test_generation_without_provider_returns_clear_409(client: TestClient, imported_project: dict):
    pid = imported_project["id"]
    plan = client.post(f"/api/projects/{pid}/skills/plan", json={"doc_type": "readme", "template": "api-backend"})
    assert plan.status_code == 200  # analysis and planning work without AI
    response = client.post(f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"})
    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "provider_not_configured"
    assert error["details"]["action"] == "configure_provider"
    preview = client.post(f"/api/projects/{pid}/generate/preview", json={"doc_type": "readme"})
    assert preview.status_code == 409


def test_skill_plan_endpoint(client: TestClient, imported_project: dict):
    pid = imported_project["id"]
    response = client.post(f"/api/projects/{pid}/skills/plan", json={"doc_type": "readme", "template": "api-backend"})
    assert response.status_code == 200
    plan = response.json()["plan"]
    names = [s["id"] for s in plan["selected_specialists"]]
    assert "repository_analyst" in names and "api_docs_expert" in names and "quality_reviewer" in names
    assert [s["key"] for s in plan["stages"]] == ["brief", "draft", "review"]
    assert plan["template_name"] == "API / Backend"
    assert plan["context"]["api_detected"] is True
    assert plan["context"]["license"] == "MIT"


def test_transmission_preview_lists_provider_files_and_honours_exclusions(client: TestClient, imported_project: dict, registered_openai, monkeypatch):
    from app.api.routes import projects as project_routes

    pid = imported_project["id"]
    with SessionLocal() as db:
        config = db.query(ProviderConfig).filter(ProviderConfig.provider == "openai").one()
        monkeypatch.setattr(project_routes, "resolve_default", lambda _db: (config, FakeAdapter(), "gpt-fake"))
    response = client.post(f"/api/projects/{pid}/generate/preview", json={"doc_type": "readme", "template": "api-backend"})
    assert response.status_code == 200, response.text
    preview = response.json()
    assert preview["provider"] == "openai"
    assert preview["provider_label"] == "OpenAI"
    assert preview["model"] == "gpt-fake"
    paths = [f["path"] for f in preview["files"]]
    assert "pyproject.toml" in paths and "app/main.py" in paths
    assert "tests/test_tasks.py" in paths
    assert preview["total_chars"] > 0
    assert "OpenAI" in preview["notice"] and "third-party" in preview["notice"] or "provider's own terms" in preview["notice"]
    assert preview["specialists"]

    # Configure an exclusion and confirm the file is no longer included.
    patched = client.patch("/api/settings", json={"excluded_paths": ["tests/**"]})
    assert patched.status_code == 200
    response = client.post(f"/api/projects/{pid}/generate/preview", json={"doc_type": "readme", "template": "api-backend"})
    preview2 = response.json()
    assert "tests/test_tasks.py" not in [f["path"] for f in preview2["files"]]
    assert "tests/test_tasks.py" in preview2["excluded_by_user"]
    client.patch("/api/settings", json={"excluded_paths": []})


def test_full_documentation_workflow(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]

    # --- generate -----------------------------------------------------------
    use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    response = client.post(f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"})
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["content"].startswith("# TaskFlow API")
    assert result["document_version"] == 1
    assert [s["key"] for s in result["stages"]] == ["brief", "draft", "review"]
    assert all(s["status"] == "completed" for s in result["stages"])
    assert result["model"] == "fake-model"
    assert result["provider"] == "fake"
    verification = result["verification"]
    assert verification["summary"]["verified"] >= 3
    assert verification["summary"]["contradicted"] == 0
    doc_id = result["document_id"]
    gen1_id = result["generation_id"]

    docs = client.get(f"/api/projects/{pid}/documents").json()["documents"]
    assert len(docs) == 1 and docs[0]["filename"] == "README.md"
    document = client.get(f"/api/documents/{doc_id}").json()["document"]
    assert document["content"] == result["content"]
    assert document["version"] == 1
    assert len(document["versions"]) == 1

    # --- manual edit creates a version --------------------------------------
    edited = document["content"] + "\n<!-- manual note -->\n"
    saved = client.put(f"/api/documents/{doc_id}", json={"content": edited, "label": "Added note"})
    assert saved.status_code == 200
    assert saved.json()["document"]["version"] == 2
    assert [v["label"] for v in saved.json()["document"]["versions"]][0] == "Added note"
    unchanged = client.put(f"/api/documents/{doc_id}", json={"content": edited})
    assert unchanged.json()["unchanged"] is True

    # --- audit ---------------------------------------------------------------
    audit_response = client.post(f"/api/projects/{pid}/audit", json={"document_id": doc_id})
    assert audit_response.status_code == 200, audit_response.text
    audit = audit_response.json()["audit"]
    assert isinstance(audit["score"], int) and 0 <= audit["score"] <= 100
    assert audit["disclaimer"]
    assert audit["verification"]["summary"]["total"] >= 3
    assert {c["id"] for c in audit["categories"]} >= {"accuracy", "completeness", "setup", "configuration"}
    assert client.get(f"/api/projects/{pid}/audits").json()["audits"]
    audit_id = audit_response.json()["id"]

    # --- improve (one-click AI improvement driven by audit) -----------------
    fake2 = use_fake(FakeAdapter(script=[BRIEF, README_V2, REVIEW_OK]))
    improved = client.post(f"/api/projects/{pid}/improve", json={"doc_type": "readme", "template": "api-backend", "audit_id": audit_id})
    assert improved.status_code == 200, improved.text
    imp_result = improved.json()["result"]
    assert "well-documented" in imp_result["content"]
    assert imp_result["document_version"] == 3
    draft_prompt = fake2.calls[1]["messages"][1].content
    assert "Audit findings to resolve" in draft_prompt
    assert "<existing_document>" in draft_prompt

    # --- improve requires an existing document ------------------------------
    none_doc = client.post(f"/api/projects/{pid}/improve", json={"doc_type": "security"})
    assert none_doc.status_code == 409

    # --- section regeneration merges into the full document -----------------
    fake3 = use_fake(FakeAdapter(script=[USAGE_SECTION, REVIEW_OK]))
    section = client.post(f"/api/projects/{pid}/regenerate-section", json={"doc_type": "readme", "section": "usage", "template": "api-backend"})
    assert section.status_code == 200, section.text
    sec_result = section.json()["result"]
    merged = sec_result["content"]
    assert "Start the server, then create a task." in merged
    assert merged.count("## Usage") == 1
    assert "## License" in merged and "pip install -e ." in merged
    assert "well-documented" in merged
    assert sec_result["document_version"] == 4
    assert fake3.calls[0]["messages"][1].content.count("ONLY the 'Usage' section") == 1

    # --- verify endpoint ------------------------------------------------------
    verify_response = client.post(f"/api/projects/{pid}/verify", json={"document_id": doc_id})
    assert verify_response.status_code == 200
    assert verify_response.json()["verification"]["summary"]["total"] >= 3

    # --- history, export, restore, delete ------------------------------------
    history = client.get("/api/history", params={"project_id": pid}).json()
    assert history["total"] == 3
    assert history["items"][0]["doc_type"] == "readme"
    assert history["items"][0]["task"] == "section"
    assert history["items"][0]["template_name"] == "API / Backend"
    assert history["items"][0]["project_name"] == "taskflow-api"
    detail = client.get(f"/api/history/{gen1_id}").json()["generation"]
    assert detail["content"] == README_V1
    assert detail["skill_plan"]["stages"][0]["status"] == "completed"
    assert detail["verification"]["summary"]["verified"] >= 3
    exported = client.get(f"/api/history/{gen1_id}/export")
    assert exported.status_code == 200
    assert exported.text == README_V1
    assert "attachment" in exported.headers["content-disposition"]

    restored = client.post(f"/api/history/{gen1_id}/restore")
    assert restored.status_code == 200, restored.text
    restored_doc = client.get(f"/api/documents/{doc_id}").json()["document"]
    assert restored_doc["content"] == README_V1
    assert restored_doc["version"] == 5
    assert restored_doc["versions"][0]["source"] == "restore"
    # Restoring the same content again is rejected rather than creating a duplicate.
    assert client.post(f"/api/history/{gen1_id}/restore").status_code == 409

    # --- version history & restore of a specific version ---------------------
    versions = restored_doc["versions"]
    v2 = next(v for v in versions if v["version"] == 2)
    full_v2 = client.get(f"/api/documents/{doc_id}/versions/{v2['id']}").json()["version"]
    assert full_v2["content"] == edited
    restore_v2 = client.post(f"/api/documents/{doc_id}/versions/{v2['id']}/restore")
    assert restore_v2.status_code == 200
    assert restore_v2.json()["document"]["content"] == edited
    assert restore_v2.json()["document"]["version"] == 6

    # --- save to project, download, delete history ----------------------------
    saved_to_project = client.post(f"/api/documents/{doc_id}/save-to-project")
    assert saved_to_project.status_code == 200
    saved_path = Path(saved_to_project.json()["location"])
    assert saved_path.is_file() and saved_path.read_text(encoding="utf-8") == edited
    assert get_settings().projects_dir in saved_path.parents
    download = client.get(f"/api/documents/{doc_id}/download")
    assert download.status_code == 200 and download.text == edited

    delete_gen = client.delete(f"/api/history/{gen1_id}")
    assert delete_gen.status_code == 200
    assert client.get(f"/api/history/{gen1_id}").status_code == 404
    assert client.get("/api/history", params={"project_id": pid}).json()["total"] == 2


def test_streaming_generation_emits_sse_events_and_saves_document(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]
    chunks = ["# TaskFlow API\n\n", "A small task API.\n\n", "## Installation\n\n```bash\npip install -e .\n```\n"]
    use_fake(FakeAdapter(script=[BRIEF, chunks, REVIEW_OK]))
    response = client.post(f"/api/projects/{pid}/generate/stream", json={"doc_type": "readme", "template": "api-backend"})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
    types = [e["type"] for e in events]
    assert types[0] == "start"
    assert types[-1] == "result"
    deltas = [e for e in events if e["type"] == "delta"]
    assert len(deltas) == 3
    assert "".join(d["text"] for d in deltas) == "".join(chunks)
    stage_starts = [e["stage"] for e in events if e["type"] == "stage_start"]
    assert stage_starts == ["brief", "draft", "review"]
    final = events[-1]["result"]
    assert final["content"].startswith("# TaskFlow API")
    assert final["verification"]["summary"]["verified"] >= 1  # `pip install -e .` is verified against pyproject.toml
    docs = client.get(f"/api/projects/{pid}/documents").json()["documents"]
    assert len(docs) == 1 and docs[0]["version"] == 1


def test_failed_provider_call_is_recorded_in_history(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]
    use_fake(FakeAdapter(script=[BRIEF, ProviderError("The AI provider is temporarily unavailable.")]))
    response = client.post(f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"})
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "provider_error"
    history = client.get("/api/history", params={"project_id": pid}).json()
    assert history["total"] == 1
    item = history["items"][0]
    assert item["status"] == "failed"
    assert "temporarily unavailable" in item["error"]
    assert client.get(f"/api/projects/{pid}/documents").json()["documents"] == []


def test_generation_requires_analysis(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]
    with SessionLocal() as db:
        db.query(Analysis).filter(Analysis.project_id == pid).delete()
        db.commit()
    use_fake(FakeAdapter(script=[]))
    response = client.post(f"/api/projects/{pid}/generate", json={"doc_type": "readme"})
    assert response.status_code == 409
    assert "not been analyzed" in response.json()["error"]["message"]


def test_all_document_types_can_be_generated(client: TestClient, imported_project: dict, use_fake, monkeypatch):
    pid = imported_project["id"]
    monkeypatch.setattr(generator, "verify_document", lambda content, *a, **k: {"summary": {"verified": 0, "partially_verified": 0, "unverified": 0, "contradicted": 0, "total": 0}, "claims": []})
    for doc_type in ("contributing", "changelog", "security", "code_of_conduct", "api", "installation"):
        fake = use_fake(FakeAdapter(script=[BRIEF, f"# {doc_type.title()}\n\nSome content for the {doc_type} document.\n", REVIEW_OK]))
        response = client.post(f"/api/projects/{pid}/generate", json={"doc_type": doc_type})
        assert response.status_code == 200, f"{doc_type}: {response.text}"
        result = response.json()["result"]
        assert result["filename"].endswith(".md")
        assert len(fake.calls) == 3
    docs = client.get(f"/api/projects/{pid}/documents").json()["documents"]
    assert len(docs) == 6


def test_provider_settings_and_project_defaults_used(client: TestClient, imported_project: dict, monkeypatch):
    pid = imported_project["id"]
    # Configure a provider and set it as the project's default provider/model.
    client.post("/api/providers", json={"provider": "openai", "api_key": "sk-test-openai-1234567890", "default_model": "gpt-default"})
    patched = client.patch(f"/api/projects/{pid}", json={"default_provider": "openai", "default_model": "gpt-project"})
    assert patched.status_code == 200
    assert patched.json()["project"]["default_provider"] == "openai"
    assert patched.json()["project"]["default_model"] == "gpt-project"

    captured: dict = {}

    def fake_resolve(db, provider, model):
        captured["provider"] = provider
        captured["model"] = model
        return "openai", FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]), model or "gpt-default"

    monkeypatch.setattr(generator, "resolve_for_request", fake_resolve)
    response = client.post(f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"})
    assert response.status_code == 200, response.text
    assert captured == {"provider": "openai", "model": "gpt-project"}
    assert response.json()["result"]["model"] == "gpt-project"


def test_backup_restore_and_reset(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]
    use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    gen = client.post(f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"}).json()["result"]
    client.post("/api/providers", json={"provider": "deepseek", "api_key": "sk-deepseek-backup-secret-123456"})

    backup = client.get("/api/settings/backup")
    assert backup.status_code == 200
    payload = backup.json()
    assert payload["format"] == "readsage-backup"
    assert len(payload["projects"]) == 1
    assert payload["projects"][0]["documents"][0]["content"] == gen["content"]
    assert "sk-deepseek-backup-secret-123456" not in backup.text
    assert "api_key" not in json.dumps(payload["providers"]).lower()

    # Delete the generation, then restore it from the backup.
    client.delete(f"/api/history/{gen['generation_id']}")
    assert client.get("/api/history", params={"project_id": pid}).json()["total"] == 0
    restore = client.post(
        "/api/settings/restore",
        files={"file": ("backup.json", backup.content, "application/json")},
    )
    assert restore.status_code == 200, restore.text
    restored = restore.json()["restored"]
    assert restored["generations"] == 1
    assert restored["documents"] == 0  # document already exists locally -> skipped
    assert client.get("/api/history", params={"project_id": pid}).json()["total"] == 1

    invalid = client.post("/api/settings/restore", files={"file": ("x.json", b'{"format": "other"}', "application/json")})
    assert invalid.status_code == 422

    reset = client.post("/api/settings/reset", json={"confirm": "DELETE"})
    assert reset.status_code == 200
    assert client.get("/api/projects").json()["projects"] == []
    assert client.get("/api/history").json()["total"] == 0
    health = client.get("/api/health").json()
    assert health["ai_configured"] is False
    assert not (get_settings().projects_dir / pid).exists()


def test_history_pagination_and_filters(client: TestClient, imported_project: dict, use_fake):
    pid = imported_project["id"]
    for _ in range(3):
        use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
        client.post(f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"})
    page1 = client.get("/api/history", params={"project_id": pid, "limit": 2, "offset": 0}).json()
    assert page1["total"] == 3 and len(page1["items"]) == 2
    page2 = client.get("/api/history", params={"project_id": pid, "limit": 2, "offset": 2}).json()
    assert len(page2["items"]) == 1
    assert page2["items"][0]["id"] != page1["items"][0]["id"]
    assert client.get("/api/history", params={"project_id": pid, "doc_type": "security"}).json()["total"] == 0
    with SessionLocal() as db:
        assert db.query(Generation).count() == 3
