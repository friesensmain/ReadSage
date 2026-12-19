"""Static verification tests: commands, env vars, paths, endpoints, technology and license claims."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.repository.analyzer import analyze_repository
from app.verification.verifier import VerificationContext, verify_command, verify_document


def _base_analysis(**overrides) -> dict:
    analysis = {
        "repo": {"name": "demo", "source_url": None},
        "languages": [{"name": "TypeScript", "percentage": 100.0}],
        "framework_names": [],
        "package_managers": ["npm"],
        "manifests": [
            {
                "path": "package.json", "kind": "npm", "name": "demo", "scripts": {"dev": "vite", "build": "vite build", "test": "vitest"},
                "dependencies": ["react"], "dev_dependencies": ["vite", "vitest", "typescript"],
            }
        ],
        "dependency_names": ["react", "vite", "vitest", "typescript"],
        "scripts": {"npm": {"dev": "vite", "build": "vite build", "test": "vitest"}},
        "docker": {"dockerfiles": [], "compose_files": [], "services": [], "exposed_ports": [], "has_docker": False},
        "api": {"detected": False, "specs": [], "routes": [], "spec_info": []},
        "env": {"examples": [], "variables": [], "referenced_in_code": []},
        "tests": {"frameworks": ["Vitest"], "directories": ["tests"], "file_count": 1, "sample_files": []},
        "ci": {"providers": [], "workflows": [], "commands": []},
        "license": None,
    }
    analysis.update(overrides)
    return analysis


NODE_FILES = {"package.json", "src/index.ts", "src/app.tsx", "vite.config.ts", "README.md"}
NODE_ANALYSIS = _base_analysis()


def node_ctx() -> VerificationContext:
    return VerificationContext(analysis=NODE_ANALYSIS, files=set(NODE_FILES), dirs={"src"})


@pytest.fixture(scope="module")
def python_ctx(sample_repo: Path) -> VerificationContext:
    analysis = analyze_repository(sample_repo)
    files = {p.relative_to(sample_repo).as_posix() for p in sample_repo.rglob("*") if p.is_file()}
    return VerificationContext(analysis=analysis, files=files, dirs={"app", "tests", ".github", ".github/workflows"}, root=sample_repo)


@pytest.fixture(scope="module")
def python_analysis(sample_repo: Path) -> dict:
    return analyze_repository(sample_repo)


@pytest.fixture(scope="module")
def python_files(sample_repo: Path) -> set[str]:
    return {p.relative_to(sample_repo).as_posix() for p in sample_repo.rglob("*") if p.is_file()}


# ---------------------------------------------------------------------------
# npm / node commands
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("command", "expected"),
    [
        ("npm install", "verified"),
        ("npm ci", "verified"),
        ("pnpm install", "verified"),
        ("yarn", "verified"),
        ("npm run dev", "verified"),
        ("npm run build", "verified"),
        ("npm test", "verified"),
        ("pnpm dev", "verified"),
        ("yarn build", "verified"),
        ("npm run deploy", "contradicted"),
        ("pnpm lint", "contradicted"),
        ("npm start", "unverified"),
    ],
)
def test_npm_commands_are_checked_against_package_json(command, expected):
    status, _evidence = verify_command(command, node_ctx())
    assert status == expected


def test_npm_commands_are_contradicted_without_package_json(python_ctx):
    status, evidence = verify_command("npm install", python_ctx)
    assert status == "contradicted"
    assert "package.json" in evidence
    status, _ = verify_command("npm run dev", python_ctx)
    assert status == "contradicted"


# ---------------------------------------------------------------------------
# Python commands
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("command", "expected"),
    [
        ("pip install -e .", "verified"),
        ("pip install -r requirements.txt", "verified"),
        ("python -m venv .venv", "verified"),
        ("source .venv/bin/activate", "verified"),
        ("pytest", "verified"),
        ("pytest -q", "verified"),
        ("python -m pytest", "verified"),
        ("uvicorn app.main:app --reload", "verified"),
        ("uvicorn app.main:app --host 0.0.0.0 --port 8000", "verified"),
        ("docker compose up --build", "verified"),
        ("docker compose up api", "verified"),
        ("docker build -t taskflow .", "verified"),
        ("docker compose up worker", "contradicted"),
        ("docker run taskflow", "partially_verified"),
        ("pip install -r requirements-dev.txt", "contradicted"),
        ("pip install flask", "partially_verified"),
        ("pip install -e \".[dev]\"", "partially_verified"),
        ("uvicorn app.missing:app", "contradicted"),
        ("uvicorn app.main:missing", "partially_verified"),
        ("python app/main.py", "verified"),
        ("python scripts/missing.py", "contradicted"),
        ("python manage.py runserver", "contradicted"),
        ("make test", "contradicted"),
        ("flask run", "contradicted"),
        ("fastapi dev app/main.py", "verified"),
        ("cp .env.example .env", "verified"),
        ("curl http://localhost:8000/tasks", "verified"),
        ("curl http://localhost:8000/nope", "contradicted"),
        ("git init", "verified"),
        ("git clone https://github.com/other/repo.git", "partially_verified"),
        ("frobnicate --now", "unverified"),
        ("npm install", "contradicted"),
    ],
)
def test_python_project_commands(python_ctx, command, expected):
    status, _evidence = verify_command(command, python_ctx)
    assert status == expected, f"{command}: {status}"


def test_missing_requirements_file_is_explained(python_ctx):
    status, evidence = verify_command("pip install -r requirements-dev.txt", python_ctx)
    assert status == "contradicted"
    assert "requirements-dev.txt" in evidence


def test_make_targets_verify_when_makefile_exists(tmp_path):
    (tmp_path / "Makefile").write_text("build:\n\techo build\ntest:\n\tpytest\n", encoding="utf-8")
    (tmp_path / "app.py").write_text("print(1)\n", encoding="utf-8")
    analysis = _base_analysis(package_managers=[], manifests=[], scripts={"make": ["build", "test"]}, dependency_names=[], languages=[{"name": "Python", "percentage": 100.0}])
    ctx = VerificationContext(analysis=analysis, files={"Makefile", "app.py"}, dirs=set(), root=tmp_path)
    assert verify_command("make build", ctx)[0] == "verified"
    assert verify_command("make deploy", ctx)[0] == "contradicted"


# ---------------------------------------------------------------------------
# Document-level claims
# ---------------------------------------------------------------------------


def test_document_claims_in_node_project():
    content = (
        "# Demo\n\n"
        "## Install\n\n```bash\nnpm install\nnpm run dev\nnpm run deploy\n```\n\n"
        "## Configuration\n\nSet `VITE_API_URL` and `MISSING_VAR`. Copy `.env.example` to `.env`.\n\n"
        "## Project structure\n\nThe entry point is `src/index.ts`; see also `src/missing.ts` and `docs/`.\n\n"
        "## Links\n\n[Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).\n"
    )
    verification = verify_document(content, NODE_ANALYSIS, NODE_FILES | {".env.example"})
    claims = {(c["type"], c["claim"]): c for c in verification["claims"]}

    assert claims[("command", "npm install")]["status"] == "verified"
    assert claims[("command", "npm run dev")]["status"] == "verified"
    deploy = claims[("command", "npm run deploy")]
    assert deploy["status"] == "contradicted"
    assert "deploy" in deploy["evidence"]

    assert claims[("env_var", "VITE_API_URL")]["status"] == "unverified"  # not configured in this fixture
    assert claims[("env_var", "MISSING_VAR")]["status"] == "unverified"
    assert claims[("path", "src/index.ts")]["status"] == "verified"
    assert claims[("path", "src/missing.ts")]["status"] == "unverified"
    assert claims[("link", "CONTRIBUTING.md")]["status"] == "contradicted"
    assert claims[("link", "SECURITY.md")]["status"] == "contradicted"

    summary = verification["summary"]
    assert summary["total"] == len(verification["claims"])
    assert summary["contradicted"] >= 3
    assert verification["method"] == "static_repository_inspection"
    assert "No generated command was executed" in verification["note"]


def test_env_var_claim_verified_against_example_file(python_analysis, python_files, sample_repo):
    content = "Set `DATABASE_URL` in `.env`.\n"
    verification = verify_document(content, python_analysis, python_files, root=sample_repo)
    env_claims = [c for c in verification["claims"] if c["type"] == "env_var"]
    assert env_claims and env_claims[0]["claim"] == "DATABASE_URL"
    assert env_claims[0]["status"] == "verified"


def test_endpoint_claims(python_analysis, python_files, sample_repo, python_ctx):
    content = (
        "### `GET /tasks`\n\n```http\nGET /tasks HTTP/1.1\nHost: localhost\n```\n\n"
        "### `POST /tasks`\n\n### `GET /tasks/{task_id}`\n\n### `GET /tasks/123`\n\n"
        "### `GET /missing`\n\n### `DELETE /tasks/{task_id}`\n\n"
        "Try `http://localhost:8000/health` or `http://localhost:8000/unknown`.\n"
    )
    verification = verify_document(content, python_analysis, python_files, root=sample_repo)
    endpoints = [(c["claim"], c["status"]) for c in verification["claims"] if c["type"] == "endpoint"]
    status_by_claim = {}
    for claim, status in endpoints:
        status_by_claim.setdefault(claim, []).append(status)

    assert status_by_claim["GET /tasks"][0] == "verified"
    assert status_by_claim["POST /tasks"][0] == "verified"
    assert status_by_claim["GET /tasks/{task_id}"][0] == "verified"
    assert status_by_claim["DELETE /tasks/{task_id}"][0] == "verified"
    assert status_by_claim["GET /missing"][0] == "contradicted"
    assert status_by_claim["http://localhost:8000/health"][0] == "verified"
    assert status_by_claim["http://localhost:8000/unknown"][0] == "contradicted"
    # Concrete id matches the parameterised route only partially.
    assert "partially_verified" in status_by_claim["GET /tasks/123"]


def test_technology_claims_are_checked_against_evidence(python_analysis, python_files, sample_repo):
    content = (
        "# TaskFlow\n\n"
        "This project is built with FastAPI and uses Python. It uses Docker for packaging.\n\n"
        "The service is built with Django and uses PostgreSQL for storage.\n"
    )
    verification = verify_document(content, python_analysis, python_files, root=sample_repo)
    technologies = {c["claim"].split(" (line")[0]: c["status"] for c in verification["claims"] if c["type"] == "technology"}
    assert technologies["FastAPI"] == "verified"
    assert technologies["Python"] == "verified"
    assert technologies["Docker"] == "verified"
    assert technologies["Django"] == "contradicted"
    assert technologies["PostgreSQL"] == "contradicted"


def test_negated_technology_mentions_are_not_flagged(python_analysis, python_files, sample_repo):
    content = "TaskFlow does not use Django, and it is not built with PostgreSQL.\n"
    verification = verify_document(content, python_analysis, python_files, root=sample_repo)
    assert not [c for c in verification["claims"] if c["type"] == "technology"]


def test_license_claim_matches_and_mismatches(python_analysis, python_files, sample_repo):
    ok = verify_document("# X\n\n## License\n\nReleased under the MIT License.\n", python_analysis, python_files, root=sample_repo)
    license_claims = [c for c in ok["claims"] if c["type"] == "license"]
    assert any(c["claim"] == "MIT" and c["status"] == "verified" for c in license_claims)

    wrong = verify_document("# X\n\n## License\n\nLicensed under the Apache License 2.0.\n", python_analysis, python_files, root=sample_repo)
    asserted = [c for c in wrong["claims"] if c["type"] == "license"]
    assert any(c["claim"] == "Apache-2.0" and c["status"] == "contradicted" for c in asserted)
    assert "MIT" in asserted[0]["evidence"]  # the evidence names the actual detected license
    assert not any(c["claim"] == "MIT" for c in asserted)  # only asserted licenses are checked


def test_license_claim_without_license_file_is_contradicted():
    content = "# Demo\n\n## License\n\nMIT\n"
    verification = verify_document(content, NODE_ANALYSIS, NODE_FILES)
    claims = [c for c in verification["claims"] if c["type"] == "license"]
    assert claims and claims[0]["status"] == "contradicted"
    assert "no license file was detected" in claims[0]["evidence"].lower()


def test_package_claims_from_install_commands():
    content = "```bash\npip install fastapi requests\n```\n"
    python_analysis = _base_analysis(
        languages=[{"name": "Python", "percentage": 100.0}],
        package_managers=["pip"],
        manifests=[{"path": "requirements.txt", "kind": "requirements", "dependencies": ["fastapi"], "dev_dependencies": []}],
        dependency_names=["fastapi"],
    )
    verification = verify_document(content, python_analysis, ["requirements.txt"])
    packages = {c["claim"]: c["status"] for c in verification["claims"] if c["type"] == "package"}
    assert packages["fastapi"] == "verified"
    assert packages["requests"] == "unverified"


def test_json_api_samples_are_verified():
    content = '```json\n{\n  "GET /tasks": "list tasks",\n  "POST /tasks": "create task"\n}\n```\n'
    analysis = _base_analysis(
        api={
            "detected": True, "specs": [], "spec_info": [],
            "routes": [
                {"method": "GET", "path": "/tasks", "file": "app.py", "framework": "fastapi"},
                {"method": "POST", "path": "/tasks", "file": "app.py", "framework": "fastapi"},
            ],
        }
    )
    verification = verify_document(content, analysis, {"app.py"})
    statuses = {c["claim"]: c["status"] for c in verification["claims"] if c["type"] == "endpoint"}
    assert statuses == {"GET /tasks": "verified", "POST /tasks": "verified"}
