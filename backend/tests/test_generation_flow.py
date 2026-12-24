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


# ---------------------------------------------------------------------------
# v0.1.2: restore guards, verify fallback, metadata, backup and streaming
# ---------------------------------------------------------------------------


def test_restore_generation_rejects_section_and_improve_generations(
    client: TestClient, imported_project: dict, use_fake
):
    pid = imported_project["id"]
    use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    generated = client.post(
        f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"}
    )
    assert generated.status_code == 200, generated.text
    doc_id = generated.json()["result"]["document_id"]

    use_fake(FakeAdapter(script=[BRIEF, README_V2, REVIEW_OK]))
    improved = client.post(
        f"/api/projects/{pid}/improve", json={"doc_type": "readme", "template": "api-backend"}
    )
    assert improved.status_code == 200, improved.text

    use_fake(FakeAdapter(script=[USAGE_SECTION, REVIEW_OK]))
    section = client.post(
        f"/api/projects/{pid}/regenerate-section",
        json={"doc_type": "readme", "section": "usage", "template": "api-backend"},
    )
    assert section.status_code == 200, section.text

    history = client.get("/api/history", params={"project_id": pid}).json()["items"]
    by_task = {item["task"]: item for item in history}
    assert {"generate", "improve", "section"} <= set(by_task)

    for task in ("improve", "section"):
        rejected = client.post(f"/api/history/{by_task[task]['id']}/restore")
        assert rejected.status_code == 409
        assert "Only full-document generations can be restored" in rejected.json()["error"]["message"]
    detail = client.get(f"/api/history/{by_task['generate']['id']}").json()["generation"]
    assert detail["project_name"] == imported_project["name"]
    assert detail["created_at"].endswith("Z")
    current = client.get(f"/api/documents/{doc_id}").json()["document"]
    assert current["content"] == section.json()["result"]["content"]


def test_verify_without_document_uses_most_recently_updated_document(client: TestClient, imported_project: dict):
    from datetime import datetime, timedelta

    from app.models import Document

    pid = imported_project["id"]
    base = datetime(2026, 2, 1, 12, 0, 0)
    with SessionLocal() as db:
        older = Document(
            project_id=pid,
            doc_type="readme",
            filename="README.md",
            title="README",
            content="```bash\npytest -q\n```\n",
            version=1,
            updated_at=base,
            created_at=base,
        )
        newer = Document(
            project_id=pid,
            doc_type="readme",
            filename="NEWER.md",
            title="Newer",
            content="```bash\nnpm install\n```\n",
            version=1,
            updated_at=base + timedelta(hours=1),
            created_at=base + timedelta(hours=1),
        )
        db.add_all([newer, older])
        db.commit()

    response = client.post(f"/api/projects/{pid}/verify", json={})
    assert response.status_code == 200, response.text
    claims = [claim["claim"] for claim in response.json()["verification"]["claims"]]
    assert "npm install" in claims
    assert "pytest -q" not in claims


def test_generation_persists_language_at_document_creation_and_reuses_it(
    client: TestClient, imported_project: dict, use_fake, monkeypatch
):
    from app.models import Document

    pid = imported_project["id"]
    use_fake(
        FakeAdapter(
            script=[
                BRIEF,
                "# TaskFlow API\n\nDies ist eine ausführliche deutsche Dokumentation für das TaskFlow-Projekt.\n",
                REVIEW_OK,
            ]
        )
    )
    captured: dict = {}
    original_record = generator._record_generation

    def spy_record(db, project, **kwargs):
        document_id = kwargs.get("document_id")
        if document_id:
            doc = db.get(Document, document_id)
            captured["language_at_record"] = (doc.metadata_ or {}).get("language")
        return original_record(db, project, **kwargs)

    monkeypatch.setattr(generator, "_record_generation", spy_record)
    response = client.post(
        f"/api/projects/{pid}/generate",
        json={"doc_type": "readme", "template": "api-backend", "language": "de"},
    )
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["language"] == "de"
    assert captured["language_at_record"] == "de"
    with SessionLocal() as db:
        doc = db.get(Document, result["document_id"])
        assert doc.metadata_["language"] == "de"

    # Changing the global default must not change the language of later edits
    # to an existing document.
    assert client.patch("/api/settings", json={"default_doc_language": "fr"}).status_code == 200
    use_fake(
        FakeAdapter(
            script=[
                BRIEF,
                "# TaskFlow API\n\nDies ist die überarbeitete und erweiterte deutsche Dokumentation.\n",
                REVIEW_OK,
            ]
        )
    )
    improved = client.post(
        f"/api/projects/{pid}/improve", json={"doc_type": "readme", "template": "api-backend"}
    )
    assert improved.status_code == 200, improved.text
    assert improved.json()["result"]["language"] == "de"


def test_backup_timestamps_are_utc_and_restore_preserves_them(
    client: TestClient, imported_project: dict, use_fake
):
    from datetime import datetime

    from app.models import AuditRun, Document, DocumentVersion, Generation, Project

    pid = imported_project["id"]
    use_fake(FakeAdapter(script=[BRIEF, README_V1, REVIEW_OK]))
    generated = client.post(
        f"/api/projects/{pid}/generate", json={"doc_type": "readme", "template": "api-backend"}
    )
    assert generated.status_code == 200, generated.text
    doc_id = generated.json()["result"]["document_id"]
    audited = client.post(f"/api/projects/{pid}/audit", json={"document_id": doc_id})
    assert audited.status_code == 200, audited.text

    backup = client.get("/api/settings/backup")
    assert backup.status_code == 200
    payload = backup.json()
    assert payload["exported_at"].endswith("Z")
    original = payload["projects"][0]
    for key in ("created_at", "updated_at", "last_analyzed_at"):
        assert original[key] is None or original[key].endswith("Z")
    assert original["created_at"].endswith("Z")
    doc_payload = original["documents"][0]
    assert doc_payload["created_at"].endswith("Z")
    assert doc_payload["updated_at"].endswith("Z")
    assert doc_payload["versions"][0]["created_at"].endswith("Z")
    assert original["generations"][0]["created_at"].endswith("Z")
    assert original["audits"][0]["created_at"].endswith("Z")

    # Wipe local copies and move project timestamps away from the backup values.
    with SessionLocal() as db:
        db.query(AuditRun).filter(AuditRun.project_id == pid).delete()
        db.query(Generation).filter(Generation.project_id == pid).delete()
        db.query(DocumentVersion).delete()
        db.query(Document).filter(Document.project_id == pid).delete()
        project = db.get(Project, pid)
        assert project is not None
        project.created_at = datetime(2000, 1, 1, 0, 0, 0)
        project.updated_at = datetime(2000, 1, 1, 0, 0, 0)
        project.last_analyzed_at = datetime(2000, 1, 1, 0, 0, 0)
        db.commit()

    restored = client.post(
        "/api/settings/restore",
        files={"file": ("backup.json", backup.content, "application/json")},
    )
    assert restored.status_code == 200, restored.text
    counts = restored.json()["restored"]
    assert counts["documents"] == 1
    assert counts["generations"] == 1
    assert counts["audits"] == 1

    after = client.get("/api/settings/backup").json()["projects"][0]
    assert original["last_analyzed_at"].endswith("Z")
    assert after["created_at"] == original["created_at"]
    assert after["updated_at"] == original["updated_at"]
    assert after["last_analyzed_at"] == original["last_analyzed_at"]
    after_doc = after["documents"][0]
    assert after_doc["id"] == doc_payload["id"]
    assert after_doc["created_at"] == doc_payload["created_at"]
    assert after_doc["updated_at"] == doc_payload["updated_at"]
    assert after_doc["versions"][0]["created_at"] == doc_payload["versions"][0]["created_at"]
    assert after["generations"][0]["created_at"] == original["generations"][0]["created_at"]
    assert after["generations"][0]["document_id"] == doc_payload["id"]
    assert after["audits"][0]["created_at"] == original["audits"][0]["created_at"]


def test_backup_restore_validation_rolls_back_everything(client: TestClient, imported_project: dict):
    from app.models import Document

    pid = imported_project["id"]
    payload = {
        "format": "readsage-backup",
        "version": 1,
        "projects": [
            {
                "id": pid,
                "documents": [
                    {
                        "id": "valid_doc_1",
                        "doc_type": "readme",
                        "filename": "VALID.md",
                        "title": "Valid",
                        "content": "# Valid\n",
                        "version": 1,
                    },
                    {
                        "id": "invalid_doc_2",
                        "doc_type": "not-a-real-type",
                        "filename": "INVALID.md",
                    },
                ],
            }
        ],
    }
    response = client.post(
        "/api/settings/restore",
        files={"file": ("backup.json", json.dumps(payload).encode(), "application/json")},
    )
    assert response.status_code == 422
    assert response.json()["error"]["details"]["field"] == "projects[0].documents[1].doc_type"
    with SessionLocal() as db:
        assert db.query(Document).filter(Document.project_id == pid).count() == 0

    # Unsafe filenames and invalid timestamps are rejected before committing.
    bad_filename = json.loads(json.dumps(payload))
    bad_filename["projects"][0]["documents"] = [
        {"id": "doc_bad_name", "doc_type": "readme", "filename": "../escape.md", "content": "x"}
    ]
    rejected = client.post(
        "/api/settings/restore",
        files={"file": ("backup.json", json.dumps(bad_filename).encode(), "application/json")},
    )
    assert rejected.status_code == 422
    assert rejected.json()["error"]["details"]["field"] == "projects[0].documents[0].filename"

    bad_timestamp = json.loads(json.dumps(payload))
    bad_timestamp["projects"][0]["documents"] = [
        {"id": "doc_bad_time", "doc_type": "readme", "filename": "TIME.md", "content": "x", "created_at": "yesterday"}
    ]
    rejected_time = client.post(
        "/api/settings/restore",
        files={"file": ("backup.json", json.dumps(bad_timestamp).encode(), "application/json")},
    )
    assert rejected_time.status_code == 422
    assert rejected_time.json()["error"]["details"]["field"] == "projects[0].documents[0].created_at"
    with SessionLocal() as db:
        assert db.query(Document).filter(Document.project_id == pid).count() == 0


async def test_generate_document_stream_cancellation_awaits_task_before_closing_session(
    imported_project: dict, monkeypatch
):
    import asyncio

    from app.api.routes import projects as project_routes
    from app.schemas.requests import GenerateRequest

    pid = imported_project["id"]
    order: list[str] = []
    started = asyncio.Event()
    sessions: list = []

    class SpySession:
        def __init__(self, inner):
            self._inner = inner
            self.closed = False

        def get(self, *args, **kwargs):
            return self._inner.get(*args, **kwargs)

        def rollback(self):
            order.append("rollback")
            return self._inner.rollback()

        def close(self):
            order.append("close")
            self.closed = True
            return self._inner.close()

        def __getattr__(self, name):
            return getattr(self._inner, name)

    def session_factory():
        spy = SpySession(SessionLocal())
        sessions.append(spy)
        return spy

    async def blocking_run_generation(db, project, **kwargs):
        started.set()
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            order.append("task_cancelled")
            await asyncio.sleep(0)
            order.append("task_cleanup_done")
            raise

    monkeypatch.setattr(project_routes, "SessionLocal", session_factory)
    monkeypatch.setattr(project_routes, "run_generation", blocking_run_generation)

    request = type(
        "FakeRequest", (), {"client": type("Client", (), {"host": "stream-cancel-test"})()}
    )()
    response = await project_routes.generate_document_stream(
        pid, GenerateRequest(doc_type="readme", template="api-backend"), request
    )
    iterator = response.body_iterator
    first_event = await iterator.__anext__()
    assert first_event.startswith("data: ") and '"type": "start"' in first_event
    await asyncio.wait_for(started.wait(), timeout=2)
    assert order == []
    assert len(sessions) == 1 and not sessions[0].closed

    await asyncio.wait_for(iterator.aclose(), timeout=2)
    assert sessions[0].closed is True
    assert order.index("task_cancelled") < order.index("task_cleanup_done") < order.index("rollback") < order.index("close")


async def test_generate_document_stream_concurrent_requests_use_distinct_sessions(
    imported_project: dict, monkeypatch
):
    import asyncio

    from app.api.routes import projects as project_routes
    from app.schemas.requests import GenerateRequest

    pid = imported_project["id"]
    sessions: list = []
    started = [asyncio.Event(), asyncio.Event()]
    release = asyncio.Event()

    class TrackedSession:
        def __init__(self, inner):
            self._inner = inner
            self.closed = False

        def get(self, *args, **kwargs):
            return self._inner.get(*args, **kwargs)

        def close(self):
            self.closed = True
            return self._inner.close()

        def __getattr__(self, name):
            return getattr(self._inner, name)

    def session_factory():
        session = TrackedSession(SessionLocal())
        sessions.append(session)
        return session

    counter = {"value": 0}
    lock = asyncio.Lock()

    async def concurrent_run_generation(db, project, **kwargs):
        async with lock:
            index = counter["value"]
            counter["value"] += 1
        started[index].set()
        await release.wait()
        return {"generation_id": f"gen-{index}", "document_id": f"doc-{index}", "content": f"# Doc {index}\n"}

    monkeypatch.setattr(project_routes, "SessionLocal", session_factory)
    monkeypatch.setattr(project_routes, "run_generation", concurrent_run_generation)

    class FakeRequest:
        def __init__(self, host: str):
            self.client = type("Client", (), {"host": host})()

    async def consume(host: str) -> list[str]:
        response = await project_routes.generate_document_stream(
            pid, GenerateRequest(doc_type="readme", template="api-backend"), FakeRequest(host)
        )
        events: list[str] = []
        async for chunk in response.body_iterator:
            events.append(chunk)
            if len(events) == 1:
                await release.wait()
        return events

    tasks = [
        asyncio.create_task(consume("stream-concurrent-a")),
        asyncio.create_task(consume("stream-concurrent-b")),
    ]
    await asyncio.wait_for(asyncio.gather(*(event.wait() for event in started)), timeout=2)
    assert len(sessions) == 2 and sessions[0] is not sessions[1]
    release.set()
    results = await asyncio.wait_for(asyncio.gather(*tasks), timeout=3)
    for events in results:
        assert any('"type": "result"' in event for event in events)
    assert all(session.closed for session in sessions)
