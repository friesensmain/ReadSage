"""Documentation auditor tests."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.auditor.auditor import audit_document, audit_findings_to_instructions
from app.repository.analyzer import analyze_repository

GOOD_README = """# TaskFlow API

TaskFlow API is a small task management REST API built with FastAPI. It exposes HTTP endpoints for creating, listing, fetching and deleting tasks.

## Features

- Create, list, fetch and delete tasks over HTTP
- Liveness probe at `/health`
- Optional filtering of tasks by completion state

## Architecture

The service lives in `app/main.py`, which defines the FastAPI application and all routes. Configuration is loaded in `app/config.py` from environment variables. Tests live in `tests/test_tasks.py`.

## Tech Stack

- Python 3.11+
- FastAPI
- Pydantic
- SQLAlchemy (declared dependency)
- pytest for tests

## Requirements

- Python 3.11 or newer (from `requires-python` in `pyproject.toml`)

## Installation

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e .
cp .env.example .env
```

### Docker

```bash
docker compose up --build
```

## Configuration

Copy `.env.example` to `.env` and adjust the values for your environment. The API reads its settings in `app/config.py`.

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `SERVICE_NAME` | No | Service name reported by the health endpoint |
| `DATABASE_URL` | No | Database connection string used by the configuration |
| `API_KEY` | No | API key placeholder used when authentication is enabled |
| `LOG_LEVEL` | No | Application log level |

## API Reference

### `GET /health`

Returns `{"status": "ok", "service": "taskflow"}`.

### `GET /tasks`

Lists all tasks. Pass `?done=true` or `?done=false` to filter.

### `POST /tasks`

Creates a task from a JSON body with `title` and optional `done`.

### `GET /tasks/{task_id}`

Returns a single task or `404` when it does not exist.

### `DELETE /tasks/{task_id}`

Deletes a task and returns `204`.

## Usage

Start the development server:

```bash
uvicorn app.main:app --reload
```

## Examples

Check that the service is running:

```bash
curl http://localhost:8000/health
```

## Testing

```bash
pytest
```

The CI workflow in `.github/workflows/ci.yml` installs the project and runs the tests.

## Deployment

Build the container from the `Dockerfile` and start the service with `docker compose up --build`. The compose file exposes port `8000`.

## Contributing

Contributions are welcome — read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Security

Please follow the guidance above for environment variables: never commit a real `.env` file or API keys.

## License

Released under the MIT License. See [LICENSE](LICENSE) for the full text.
"""


@pytest.fixture(scope="module")
def repo_data(sample_repo: Path):
    analysis = analyze_repository(sample_repo)
    files = {p.relative_to(sample_repo).as_posix() for p in sample_repo.rglob("*") if p.is_file()}
    return analysis, files, sample_repo


def test_good_readme_scores_high_with_no_verified_errors(repo_data):
    analysis, files, root = repo_data
    result = audit_document(GOOD_README, analysis, files, doc_type="readme", template_id="api-backend", root=root)
    errors = [f for f in result["findings"] if f["severity"] == "error"]
    assert errors == [], errors
    assert result["score"] >= 85
    assert result["summary"]["errors"] == 0
    assert result["verification"]["summary"]["contradicted"] == 0
    assert result["verification"]["summary"]["partially_verified"] == 0
    assert result["verification"]["summary"]["unverified"] == 0, [c for c in result["verification"]["claims"] if c["status"] == "unverified"]
    assert "not an objective guarantee" in result["disclaimer"]
    categories = {c["id"]: c for c in result["categories"]}
    assert categories["accuracy"]["score"] == 100
    assert categories["setup"]["score"] == 100
    assert categories["completeness"]["score"] >= 85  # only optional/conditional warnings allowed
    assert all(c["finding_count"] == len([f for f in result["findings"] if f["category"] == c["id"]]) for c in result["categories"])
    for finding in result["findings"]:
        assert finding["classification"] in {"verified_error", "potential_issue", "recommendation"}
        assert finding["evidence"] and finding["suggestion"]


def test_weak_readme_produces_evidence_based_findings(repo_data):
    analysis, files, root = repo_data
    weak = (root / "README.md").read_text(encoding="utf-8")
    result = audit_document(weak, analysis, files, doc_type="readme", template_id="professional-open-source", root=root)
    titles = {f["title"] for f in result["findings"]}
    # The intro paragraph under the H1 counts as the description.
    assert "Missing required section: Description" not in titles
    assert "Missing required section: Features" in titles
    assert "Missing required section: Tech Stack" in titles
    assert "Missing prerequisites" in titles
    assert "API routes are not documented" in titles
    assert "4 of 4 environment variable(s) are undocumented" in titles
    assert "License not mentioned" in titles
    assert "Installation instructions missing" not in titles  # weak readme has an installation section
    assert result["score"] < 85
    config = next(c for c in result["categories"] if c["id"] == "configuration")
    assert config["score"] < 100


def test_auditor_detects_verified_errors(repo_data):
    analysis, files, root = repo_data
    bad = """# TaskFlow

## Installation

```bash
npm install
pip install -r requirements-missing.txt
```

## Usage

Start with `uvicorn ghost.app:app`.

## API Reference

### `GET /ghosts`

## Environment Variables

Set `NOT_REAL_ENV` before starting.

## License

Licensed under the Apache License 2.0.

See [the guide](docs/guide.md) and [the licence](LICENSE).

TODO: finish the deployment section.
"""
    result = audit_document(bad, analysis, files, doc_type="readme", template_id="minimal", root=root)
    errors = [f for f in result["findings"] if f["severity"] == "error"]
    error_titles = " | ".join(f["title"] for f in errors)
    assert "Contradicted command: npm install" in error_titles
    assert "Contradicted command: pip install -r requirements-missing.txt" in error_titles
    assert "Contradicted command: uvicorn ghost.app:app" in error_titles
    assert "Contradicted endpoint: GET /ghosts" in error_titles
    assert "License inconsistency: Apache-2.0" in error_titles
    assert "Broken relative link: docs/guide.md" in error_titles
    assert all(f["classification"] == "verified_error" for f in errors)
    warning_or_error_titles = " | ".join(f["title"] for f in result["findings"] if f["severity"] in {"error", "warning"})
    assert "environment variable(s) not found in the repository" in warning_or_error_titles
    assert any(f["title"] == "Placeholder content remains" for f in result["findings"])
    assert result["verification"]["summary"]["contradicted"] >= 5
    assert result["score"] < 70
    accuracy = next(c for c in result["categories"] if c["id"] == "accuracy")
    assert accuracy["score"] < 60


def test_audit_handles_empty_document(repo_data):
    analysis, files, root = repo_data
    result = audit_document("", analysis, files, doc_type="readme", template_id="minimal", root=root)
    assert any(f["title"] == "Document is empty" and f["severity"] == "error" for f in result["findings"])
    assert result["score"] < 40


def test_unclosed_code_fence_is_an_error(repo_data):
    analysis, files, root = repo_data
    content = "# Demo\n\n## Installation\n\n```bash\npip install -e .\n"
    result = audit_document(content, analysis, files, doc_type="readme", template_id="minimal", root=root)
    assert any(f["title"] == "Unclosed code fence" and f["severity"] == "error" for f in result["findings"])


def test_api_reference_category_only_scored_when_applicable(repo_data):
    analysis, files, root = repo_data
    node_one = {
        "repo": {"name": "tiny-web", "file_count": 2, "top_level_entries": ["package.json", "index.html"]},
        "languages": [{"name": "HTML", "percentage": 100.0}],
        "framework_names": [],
        "package_managers": ["npm"],
        "manifests": [{"path": "package.json", "kind": "npm", "name": "tiny-web", "scripts": {}, "dependencies": [], "dev_dependencies": []}],
        "dependency_names": [],
        "scripts": {"npm": {}},
        "entry_points": [],
        "docker": {"has_docker": False, "dockerfiles": [], "compose_files": [], "services": [], "exposed_ports": []},
        "ci": {"providers": [], "workflows": [], "commands": []},
        "tests": {"frameworks": [], "directories": [], "file_count": 0, "sample_files": []},
        "env": {"examples": [], "variables": [], "referenced_in_code": [], "undocumented_in_examples": []},
        "license": None,
        "docs": {"readme": None, "files": []},
        "api": {"detected": False, "specs": [], "routes": [], "spec_info": []},
        "contribution": {"files": [], "has_contributing": False},
        "security": {"files": [], "has_security_policy": False},
        "changelog": {"files": [], "has_changelog": False},
        "deployment": {"files": []},
    }
    content = "# Tiny Web\n\nA tiny static page.\n\n## Installation\n\nOpen `index.html` in a browser or run:\n\n```bash\nnpm install\n```\n"
    result = audit_document(content, node_one, {"package.json", "index.html"}, doc_type="readme", template_id="minimal")
    api_category = next(c for c in result["categories"] if c["id"] == "api_reference")
    assert api_category["applicable"] is False
    assert not any(f["category"] == "api_reference" for f in result["findings"])


def test_audit_findings_to_instructions_orders_errors_first(repo_data):
    analysis, files, root = repo_data
    bad = "# X\n\n## Installation\n\n```bash\nnpm install\n```\n\nTodo: write more.\n"
    result = audit_document(bad, analysis, files, doc_type="readme", template_id="minimal", root=root)
    instructions = audit_findings_to_instructions(result)
    assert instructions
    assert instructions[0].startswith("[ERROR")
