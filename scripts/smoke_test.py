"""Live smoke test against a running ReadSage backend (built frontend + API).

Usage:
    python scripts/smoke_test.py [base_url]

It imports examples/sample-python-api as a ZIP, analyses it, builds a skill
plan, runs static verification and an audit on pasted Markdown, checks that
AI generation is refused cleanly without a provider, and finally deletes the
temporary project. No AI provider or GitHub token is needed.
"""

from __future__ import annotations

import io
import sys
import zipfile
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "examples" / "sample-python-api"
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765").rstrip("/")

SAMPLE_MARKDOWN = """# sample-python-api

A small FastAPI task API used as a ReadSage fixture.

## Installation

```bash
pip install -r requirements.txt
```

## Usage

Run `uvicorn app.main:app --reload` and open http://127.0.0.1:8000/docs.

## Testing

```bash
pytest -q
```

## License

MIT
"""


def main() -> int:
    client = httpx.Client(base_url=BASE, timeout=60.0, follow_redirects=True)
    checks: list[str] = []

    def ok(name: str) -> None:
        checks.append(name)
        print(f"  ok  {name}")

    health = client.get("/api/health")
    assert health.status_code == 200, health.text
    info = health.json()
    assert info["status"] == "ok" and info["host"] == "127.0.0.1", info
    ok(f"health: {info['name']} {info['version']} on {info['host']}:{info['port']}")

    index = client.get("/")
    assert index.status_code == 200 and "ReadSage" in index.text, index.status_code
    assert "X-Content-Type-Options" in index.headers
    assert "/assets/" in index.text
    ok("SPA index.html served with security headers")

    studio = client.get("/studio")
    assert studio.status_code == 200 and "<div id=\"root\">" in studio.text
    ok("SPA fallback route /studio")

    asset = index.text.split("/assets/", 1)[1].split('"', 1)[0]
    asset_response = client.get(f"/assets/{asset}")
    assert asset_response.status_code == 200 and len(asset_response.content) > 1000
    ok(f"hashed frontend asset served ({asset})")

    templates = client.get("/api/templates").json()
    assert templates["count"] == 12, templates["count"]
    doc_types = client.get("/api/doc-types").json()["doc_types"]
    assert len(doc_types) == 7, len(doc_types)
    ok("12 templates and 7 document types exposed")

    providers = client.get("/api/providers").json()
    keys = {p["key"] for p in providers["providers"]}
    assert keys == {"openrouter", "deepseek", "openai", "gemini", "anthropic"}, keys
    assert all("api_key" not in p or p["api_key"] in (None, "") for p in providers["providers"])
    ok(f"5 provider adapters listed; credential backend={providers['credential_backend']}")

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(SAMPLE.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(SAMPLE).as_posix())
    buffer.seek(0)
    imported = client.post(
        "/api/projects/import",
        data={"source_type": "zip", "name": "smoke-sample"},
        files={"archive": ("sample.zip", buffer.getvalue(), "application/zip")},
    )
    assert imported.status_code in (200, 201), imported.text
    project = imported.json()["project"]
    project_id = project["id"]
    ok(f"imported sample ZIP as project {project_id} ({project['file_count']} files)")

    try:
        tree = client.get(f"/api/projects/{project_id}/tree", params={"flat": "true", "limit": 500})
        assert tree.status_code == 200 and tree.json()["total"] >= 5, tree.text
        file = client.get(f"/api/projects/{project_id}/file", params={"path": "app/main.py"})
        assert file.status_code == 200 and "FastAPI" in file.json()["content"]
        ok("tree and file reads work")

        analysis = client.post(f"/api/projects/{project_id}/analyze")
        assert analysis.status_code == 200, analysis.text
        payload = analysis.json()["analysis"]
        framework_names = {f["name"].lower() for f in payload["frameworks"]}
        assert "fastapi" in framework_names, framework_names
        assert payload["api"]["detected"], "API routes should be detected"
        ok(f"static analysis detected FastAPI, {len(payload['languages'])} languages, {len(payload['api']['routes'])} routes")

        plan_response = client.post(
            f"/api/projects/{project_id}/skills/plan",
            json={"doc_type": "readme", "template": "standard"},
        )
        assert plan_response.status_code == 200, plan_response.text
        plan = plan_response.json()["plan"]
        assert plan["execution_model"]["type"] == "sequential_pipeline"
        assert len(plan["selected_specialists"]) >= 1
        ok(f"skill plan selected {len(plan['selected_specialists'])} specialists across {len(plan['stages'])} sequential stages")

        preview = client.post(
            f"/api/projects/{project_id}/generate/preview",
            json={"doc_type": "readme", "template": "standard"},
        )
        # No provider is configured in this smoke environment: the backend must refuse cleanly.
        if preview.status_code == 409:
            error = preview.json()["error"]
            assert error["details"].get("action") == "configure_provider", preview.text
            ok("generation preview refused cleanly: no AI provider configured (409 conflict, action=configure_provider)")
        else:
            data = preview.json()
            assert "files" in data and "redactions" in data, data
            ok("generation preview returned an evidence package")

        audit = client.post(
            f"/api/projects/{project_id}/audit",
            json={"content": SAMPLE_MARKDOWN, "doc_type": "readme", "template": "standard"},
        )
        assert audit.status_code == 200, audit.text
        audit_body = audit.json()["audit"]
        assert 0 <= audit_body["score"] <= 100 and audit_body["disclaimer"]
        ok(f"audit completed: score={round(audit_body['score'])} findings={audit_body['summary']['total']}")

        verify = client.post(
            f"/api/projects/{project_id}/verify",
            json={"content": SAMPLE_MARKDOWN, "doc_type": "readme"},
        )
        assert verify.status_code == 200, verify.text
        summary = verify.json()["verification"]["summary"]
        assert summary["verified"] >= 1, summary
        ok(f"verification: {summary.get('verified', 0)} verified, {summary.get('unverified', 0)} unverified")

        settings = client.get("/api/settings").json()
        assert settings["runtime"]["host"] == "127.0.0.1"
        ok(f"settings runtime data_dir={settings['runtime']['data_dir']}")

        backup = client.get("/api/settings/backup")
        assert backup.status_code == 200 and backup.headers["content-type"].startswith("application/json")
        ok(f"backup JSON downloaded ({len(backup.content)} bytes)")

        cross = client.post(
            "/api/settings/reset",
            json={"confirm": "DELETE"},
            headers={"Origin": "https://evil.example"},
        )
        assert cross.status_code == 403 and cross.json()["error"]["code"] == "forbidden_origin", cross.text
        ok("cross-origin state-changing request rejected (403)")

        missing = client.get("/api/does-not-exist")
        assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"
        ok("unknown API route returns structured 404 (not SPA HTML)")
    finally:
        deleted = client.delete(f"/api/projects/{project_id}")
        assert deleted.status_code == 200, deleted.text
        ok("temporary smoke project deleted")

    print(f"\nSmoke test passed: {len(checks)} checks.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
