"""GitHub integration tests using patched GitHubClient methods (no network)."""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.errors import GitHubError
from app.database.session import SessionLocal
from app.github.client import GitHubClient, parse_github_url
from app.models import Document, GitHubAccount
from app.services.credentials import get_credential_store
from tests.conftest import make_zip_bytes

# ---------------------------------------------------------------------------
# URL parsing & device flow
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://github.com/acme/demo", ("acme", "demo", None)),
        ("https://github.com/acme/demo.git", ("acme", "demo", None)),
        ("https://github.com/acme/demo/tree/develop", ("acme", "demo", "develop")),
        ("https://github.com/acme/demo/tree/feature/login?tab=readme", ("acme", "demo", "feature/login")),
        ("https://github.com/acme/demo/blob/main/docs/Guide.md", ("acme", "demo", "main")),
        ("git@github.com:acme/demo.git", ("acme", "demo", None)),
        ("acme/demo", ("acme", "demo", None)),
    ],
)
def test_parse_github_url(url, expected):
    assert parse_github_url(url) == expected


@pytest.mark.parametrize("url", ["https://gitlab.com/acme/demo", "not a url", "", "https://github.com/acme"])
def test_parse_github_url_rejects_invalid(url):
    with pytest.raises(GitHubError):
        parse_github_url(url)


def test_github_status_without_configuration(client: TestClient):
    status = client.get("/api/github/status").json()["status"]
    assert status["connected"] is False
    assert status["device_flow_enabled"] is False
    assert "READSAGE_GITHUB_CLIENT_ID" in status["setup_hint"]
    assert "Personal Access Token" in status["setup_hint"]
    assert status["required_scopes"] == ["repo", "read:user"]


def test_device_flow_without_client_id_returns_actionable_error(client: TestClient):
    response = client.post("/api/github/device/start")
    assert response.status_code == 502
    error = response.json()["error"]
    assert error["code"] == "github_error"
    assert error["details"]["code"] == "device_flow_not_configured"
    assert "READSAGE_GITHUB_CLIENT_ID" in error["message"]


def test_repositories_endpoint_requires_connection(client: TestClient):
    response = client.get("/api/github/repositories")
    assert response.status_code == 502
    assert "Connect a GitHub account" in response.json()["error"]["message"]


# ---------------------------------------------------------------------------
# Account connection
# ---------------------------------------------------------------------------


def test_connect_pat_disconnect(client: TestClient, monkeypatch):
    token = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4"

    async def fake_get_user(self):
        assert self.token == token
        return {"login": "octocat", "avatar_url": "https://avatars.example/octo.png", "name": "Octo"}

    monkeypatch.setattr(GitHubClient, "get_user", fake_get_user)
    response = client.post("/api/github/connect", json={"token": token})
    assert response.status_code == 200, response.text
    assert token not in response.text
    status = response.json()["status"]
    assert status["connected"] is True
    assert status["account"]["login"] == "octocat"
    assert status["account"]["auth_type"] == "pat"
    assert get_credential_store().get("github:token") == token
    with SessionLocal() as db:
        assert db.query(GitHubAccount).filter(GitHubAccount.login == "octocat").count() == 1
    assert client.get("/api/health").json()["github_connected"] is True

    repos = None
    monkeypatch.setattr(
        GitHubClient,
        "list_user_repos",
        lambda self, **kw: _async_return([{"full_name": "octocat/hello", "private": False, "default_branch": "main", "name": "hello", "owner": "octocat", "description": None, "language": "Python", "stars": 1, "updated_at": None, "html_url": None, "size_kb": 1}]),
    )
    repos = client.get("/api/github/repositories")
    assert repos.status_code == 200
    assert repos.json()["repositories"][0]["full_name"] == "octocat/hello"

    disconnected = client.post("/api/github/disconnect")
    assert disconnected.status_code == 200
    assert disconnected.json()["status"]["connected"] is False
    assert get_credential_store().get("github:token") is None
    with SessionLocal() as db:
        assert db.query(GitHubAccount).count() == 0


async def _async_return(value):
    return value


def test_connect_with_invalid_token_reports_error(client: TestClient, monkeypatch):
    async def failing_get_user(self):
        raise GitHubError("GitHub authentication failed. Check your token or reconnect your account.")

    monkeypatch.setattr(GitHubClient, "get_user", failing_get_user)
    response = client.post("/api/github/connect", json={"token": "ghp_invalid_token_value_1234567890"})
    assert response.status_code == 502
    assert "authentication failed" in response.json()["error"]["message"]
    assert client.get("/api/github/status").json()["status"]["connected"] is False
    assert get_credential_store().get("github:token") is None


# ---------------------------------------------------------------------------
# Repository import
# ---------------------------------------------------------------------------

FAKE_TREE = [
    {"path": "README.md", "type": "blob", "sha": "sha_readme", "size": 20},
    {"path": "package.json", "type": "blob", "sha": "sha_pkg", "size": 60},
    {"path": "src/index.js", "type": "blob", "sha": "sha_index", "size": 30},
    {"path": "src", "type": "tree", "sha": "sha_tree"},
    {"path": "node_modules/left-pad/index.js", "type": "blob", "sha": "sha_nm", "size": 10},
    {"path": ".env", "type": "blob", "sha": "sha_env", "size": 10},
    {"path": "assets/logo.png", "type": "blob", "sha": "sha_png", "size": 10},
    {"path": "huge.txt", "type": "blob", "sha": "sha_huge", "size": 5_000_000},
]
FAKE_BLOBS = {
    "sha_readme": b"# Demo\n\nA demo repo.",
    "sha_pkg": b'{"name": "gh-demo", "description": "Demo from GitHub", "scripts": {"start": "node src/index.js"}, "dependencies": {"express": "^4.0.0"}}',
    "sha_index": b"const express = require('express');\nconst app = express();\napp.get('/ping', (req, res) => res.send('pong'));\n",
    "sha_nm": b"module.exports = {}",
    "sha_env": b"SECRET=do-not-import",
    "sha_png": b"\x89PNG\r\n",
    "sha_huge": b"x",
}


def _patch_github_import(monkeypatch, *, repo_meta=None, tree=None, blobs=None, zipball=None):
    meta = repo_meta or {
        "full_name": "acme/gh-demo", "name": "gh-demo", "owner": "acme", "description": "Demo from GitHub",
        "private": False, "default_branch": "main", "language": "JavaScript", "stars": 3,
        "updated_at": "2026-01-01T00:00:00Z", "html_url": "https://github.com/acme/gh-demo", "size_kb": 12,
    }
    tree_entries = FAKE_TREE if tree is None else tree
    blob_map = FAKE_BLOBS if blobs is None else blobs

    async def fake_get_repo(self, owner, repo):
        return meta

    async def fake_get_tree(self, owner, repo, branch):
        return tree_entries, False

    async def fake_get_blob(self, owner, repo, sha):
        return blob_map[sha]

    async def fake_download_zipball(self, owner, repo, ref, *, max_bytes):
        if zipball is None:
            raise GitHubError("Zipball download is unavailable in this test.")
        return zipball

    monkeypatch.setattr(GitHubClient, "get_repo", fake_get_repo)
    monkeypatch.setattr(GitHubClient, "get_tree", fake_get_tree)
    monkeypatch.setattr(GitHubClient, "get_blob", fake_get_blob)
    monkeypatch.setattr(GitHubClient, "download_zipball", fake_download_zipball)


def test_import_public_repository_from_github(client: TestClient, monkeypatch):
    _patch_github_import(monkeypatch)
    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/gh-demo"})
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    assert project["source_type"] == "github"
    assert project["source_url"] == "https://github.com/acme/gh-demo"
    assert project["source_branch"] == "main"
    assert project["name"] == "gh-demo"
    stats = project["import_stats"]
    assert stats["files"] == 3  # README.md, package.json, src/index.js
    assert stats["skipped"] >= 4  # node_modules, .env, binary png, oversized file
    flat = client.get(f"/api/projects/{project['id']}/tree", params={"flat": True}).json()
    paths = sorted(f["path"] for f in flat["files"])
    assert paths == ["README.md", "package.json", "src/index.js"]
    assert "Express" in project["frameworks"]
    assert project["analysis"]["api"]["routes"][0]["path"] == "/ping"
    # Secrets and excluded files were never written to the snapshot.
    from app.core.config import get_settings

    snapshot = get_settings().projects_dir / project["id"] / "files"
    assert not (snapshot / ".env").exists()
    assert not (snapshot / "node_modules").exists()
    assert not (snapshot / "huge.txt").exists()


def test_import_github_repository_with_selected_branch(client: TestClient, monkeypatch):
    seen: dict = {}
    _patch_github_import(monkeypatch)

    async def fake_get_tree(self, owner, repo, branch):
        seen["branch"] = branch
        return FAKE_TREE[:3], False

    monkeypatch.setattr(GitHubClient, "get_tree", fake_get_tree)
    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/gh-demo", "branch": "develop"})
    assert response.status_code == 201, response.text
    assert seen["branch"] == "develop"
    assert response.json()["project"]["source_branch"] == "develop"


def test_import_repository_not_found_leaves_no_project(client: TestClient, monkeypatch):
    async def failing_get_repo(self, owner, repo):
        raise GitHubError("GitHub repository or resource not found. Private repositories require a connected account with access.")

    monkeypatch.setattr(GitHubClient, "get_repo", failing_get_repo)
    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/private-thing"})
    assert response.status_code == 502
    assert "not found" in response.json()["error"]["message"].lower()
    assert client.get("/api/projects").json()["projects"] == []


def test_import_with_no_importable_files_fails_cleanly(client: TestClient, monkeypatch):
    _patch_github_import(monkeypatch, tree=[{"path": "node_modules/x/index.js", "type": "blob", "sha": "sha_nm", "size": 10}])
    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/gh-demo"})
    assert response.status_code == 502
    assert "No importable source files" in response.json()["error"]["message"]
    assert client.get("/api/projects").json()["projects"] == []


def test_list_branches_and_repo_metadata_endpoints(client: TestClient, monkeypatch):
    async def fake_get_repo(self, owner, repo):
        assert (owner, repo) == ("acme", "gh-demo")
        return {"full_name": "acme/gh-demo", "name": "gh-demo", "default_branch": "main", "private": False}

    async def fake_list_branches(self, owner, repo):
        return [{"name": "main", "sha": "abc"}, {"name": "develop", "sha": "def"}]

    monkeypatch.setattr(GitHubClient, "get_repo", fake_get_repo)
    monkeypatch.setattr(GitHubClient, "list_branches", fake_list_branches)
    meta = client.get("/api/github/repos/acme/gh-demo")
    assert meta.status_code == 200
    assert meta.json()["repository"]["default_branch"] == "main"
    branches = client.get("/api/github/repos/acme/gh-demo/branches")
    assert branches.status_code == 200
    assert [b["name"] for b in branches.json()["branches"]] == ["main", "develop"]


# ---------------------------------------------------------------------------
# Confirmed remote updates
# ---------------------------------------------------------------------------


@pytest.fixture()
def github_project(client: TestClient, monkeypatch) -> dict:
    _patch_github_import(monkeypatch)
    token = "ghp_" + "Z9y8X7w6V5u4T3s2R1q0P9o8N7m6"

    async def fake_get_user(self):
        return {"login": "octocat", "avatar_url": None, "name": "Octo"}

    monkeypatch.setattr(GitHubClient, "get_user", fake_get_user)
    assert client.post("/api/github/connect", json={"token": token}).status_code == 200
    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/gh-demo"})
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    with SessionLocal() as db:
        doc = Document(
            project_id=project["id"], doc_type="readme", filename="README.md", title="README",
            content="# Demo\n\nImproved documentation from ReadSage.\n", template="minimal", version=1,
        )
        db.add(doc)
        db.commit()
        project["document_id"] = doc.id
    return project


def test_push_preview_requires_connection_and_github_project(client: TestClient, github_project: dict, monkeypatch):

    # A non-GitHub project cannot be pushed.
    import io
    import zipfile

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("README.md", "# Local only\n")
    local = client.post(
        "/api/projects/import",
        data={"source_type": "zip"},
        files={"archive": ("local.zip", buffer.getvalue(), "application/zip")},
    ).json()["project"]
    assert local["source_type"] == "zip"
    conflict = client.post("/api/github/push-preview", json={"project_id": local["id"], "filename": "README.md", "content": "# x"})
    assert conflict.status_code == 409

    # Disconnected account cannot prepare a push.
    client.post("/api/github/disconnect")
    no_conn = client.post("/api/github/push-preview", json={"project_id": github_project["id"], "document_id": github_project["document_id"]})
    assert no_conn.status_code == 502
    assert "Connect a GitHub account" in no_conn.json()["error"]["message"]


def test_push_preview_diff_and_confirmed_push_flow(client: TestClient, github_project: dict, monkeypatch):
    pid = github_project["id"]
    doc_id = github_project["document_id"]
    remote_content = "# Demo\n\nA demo repo.\n"
    remote_sha = "remote-sha-1"
    calls: list[dict] = []

    async def fake_get_file(self, owner, repo, path, ref):
        calls.append({"op": "get_file", "owner": owner, "repo": repo, "path": path, "ref": ref})
        if path == "README.md":
            return {"path": path, "content": remote_content, "sha": remote_sha, "html_url": "https://github.com/acme/gh-demo/blob/main/README.md", "branch": ref}
        return None

    async def fake_put_file(self, owner, repo, path, content, message, branch, sha=None):
        calls.append({"op": "put_file", "owner": owner, "repo": repo, "path": path, "content": content, "message": message, "branch": branch, "sha": sha})
        return {"path": path, "sha": "new-sha", "commit": "commit123", "html_url": "https://github.com/acme/gh-demo/blob/main/README.md", "message": message}

    monkeypatch.setattr(GitHubClient, "get_file", fake_get_file)
    monkeypatch.setattr(GitHubClient, "put_file", fake_put_file)

    preview = client.post("/api/github/push-preview", json={"project_id": pid, "document_id": doc_id})
    assert preview.status_code == 200, preview.text
    data = preview.json()
    assert data["owner"] == "acme" and data["repo"] == "gh-demo"
    assert data["branch"] == "main" and data["filename"] == "README.md"
    assert data["remote_exists"] is True
    assert data["remote_sha"] == remote_sha
    assert data["status"] == "update"
    assert "-A demo repo." in data["diff"]
    assert "+Improved documentation from ReadSage." in data["diff"]
    assert data["additions"] >= 1 and data["deletions"] >= 1
    assert "explicit confirmation" in data["confirm_required"]
    # Preparing a preview never writes anything remotely.
    assert [c["op"] for c in calls] == ["get_file"]

    # Without confirmation the push is refused.
    refused = client.post(
        "/api/github/push",
        json={"project_id": pid, "document_id": doc_id, "message": "docs: update README", "expected_remote_sha": remote_sha, "confirm": False},
    )
    assert refused.status_code == 422
    assert not [c for c in calls if c["op"] == "put_file"]

    # A stale diff (remote changed) is rejected.
    stale = client.post(
        "/api/github/push",
        json={"project_id": pid, "document_id": doc_id, "message": "docs: update README", "expected_remote_sha": "stale-sha", "confirm": True},
    )
    assert stale.status_code == 502
    assert stale.json()["error"]["details"]["code"] == "remote_changed"
    assert not [c for c in calls if c["op"] == "put_file"]

    # Confirmed push with the matching diff succeeds.
    pushed = client.post(
        "/api/github/push",
        json={"project_id": pid, "document_id": doc_id, "message": "docs: update README", "expected_remote_sha": remote_sha, "confirm": True},
    )
    assert pushed.status_code == 200, pushed.text
    assert pushed.json()["pushed"] is True
    put_calls = [c for c in calls if c["op"] == "put_file"]
    assert len(put_calls) == 1
    assert put_calls[0]["sha"] == remote_sha
    assert put_calls[0]["branch"] == "main"
    assert put_calls[0]["path"] == "README.md"
    assert put_calls[0]["message"] == "docs: update README"
    assert "ReadSage." in put_calls[0]["content"]


def test_push_preview_status_create_when_remote_missing(client: TestClient, github_project: dict, monkeypatch):
    async def fake_get_file(self, owner, repo, path, ref):
        return None

    monkeypatch.setattr(GitHubClient, "get_file", fake_get_file)
    preview = client.post("/api/github/push-preview", json={"project_id": github_project["id"], "document_id": github_project["document_id"]})
    assert preview.status_code == 200
    data = preview.json()
    assert data["remote_exists"] is False
    assert data["remote_sha"] is None
    assert data["status"] == "create"
    assert "+Improved documentation from ReadSage." in data["diff"]


def test_push_preview_rejects_unsafe_filename(client: TestClient, github_project: dict, monkeypatch):
    async def fake_get_file(self, owner, repo, path, ref):
        return None

    monkeypatch.setattr(GitHubClient, "get_file", fake_get_file)
    bad = client.post("/api/github/push-preview", json={"project_id": github_project["id"], "filename": "../evil.md", "content": "x"})
    assert bad.status_code == 422


# ---------------------------------------------------------------------------
# v0.1.2: zipball-first import, partial failures and push targets
# ---------------------------------------------------------------------------


def test_import_repository_prefers_zipball_and_counts_empty_files(client: TestClient, monkeypatch):
    zipball = make_zip_bytes(
        {
            "gh-demo-main/README.md": b"# Zip Demo\n",
            "gh-demo-main/src/app.py": b"print('ok')\n",
            "gh-demo-main/empty.txt": b"",
            "gh-demo-main/.env": b"SECRET=skip",
        }
    )
    _patch_github_import(monkeypatch, zipball=zipball)

    async def unexpected_blob(self, owner, repo, sha):
        raise AssertionError("blob fallback should not run when zipball extraction succeeds")

    monkeypatch.setattr(GitHubClient, "get_blob", unexpected_blob)

    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/gh-demo"})
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    stats = project["import_stats"]
    assert stats["import_method"] == "zipball"
    assert stats["fallback_reason"] is None
    assert stats["files"] == 3  # README.md, src/app.py and the zero-byte empty.txt
    assert stats["bytes"] == len(b"# Zip Demo\n") + len(b"print('ok')\n")
    assert stats["skipped"] == 1
    assert stats["truncated"] is False
    assert stats["failure_count"] == 0
    assert stats["partial"] is False
    flat = client.get(f"/api/projects/{project['id']}/tree", params={"flat": True}).json()
    assert sorted(f["path"] for f in flat["files"]) == ["README.md", "empty.txt", "src/app.py"]


def test_import_repository_falls_back_to_blobs_when_zipball_is_unusable(client: TestClient, monkeypatch):
    _patch_github_import(monkeypatch, zipball=b"this is not a zip archive")

    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/gh-demo"})
    assert response.status_code == 201, response.text
    stats = response.json()["project"]["import_stats"]
    assert stats["import_method"] == "blobs"
    assert "not a valid ZIP archive" in stats["fallback_reason"]
    assert stats["files"] == 3
    assert stats["partial"] is False


def test_import_repository_records_partial_blob_failures(client: TestClient, monkeypatch):
    _patch_github_import(monkeypatch)

    async def flaky_get_blob(self, owner, repo, sha):
        if sha == "sha_pkg":
            raise GitHubError("GitHub blob request timed out.")
        return FAKE_BLOBS[sha]

    monkeypatch.setattr(GitHubClient, "get_blob", flaky_get_blob)

    response = client.post("/api/projects/github", json={"url": "https://github.com/acme/gh-demo"})
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    stats = project["import_stats"]
    assert stats["import_method"] == "blobs"
    assert stats["files"] == 2
    assert stats["failure_count"] == 1
    assert stats["partial"] is True
    assert "package.json" in stats["failures"][0]
    flat = client.get(f"/api/projects/{project['id']}/tree", params={"flat": True}).json()
    assert sorted(f["path"] for f in flat["files"]) == ["README.md", "src/index.js"]


def test_push_preview_and_push_use_selected_target_repo_and_branch(
    client: TestClient, github_project: dict, monkeypatch
):
    pid = github_project["id"]
    doc_id = github_project["document_id"]
    calls: list[dict] = []

    async def fake_get_file(self, owner, repo, path, ref):
        calls.append({"op": "get_file", "owner": owner, "repo": repo, "path": path, "ref": ref})
        return {
            "path": path,
            "content": "# Remote\n\nDifferent content.\n",
            "sha": "target-sha",
            "html_url": f"https://github.com/{owner}/{repo}/blob/{ref}/{path}",
            "branch": ref,
        }

    async def fake_put_file(self, owner, repo, path, content, message, branch, sha=None):
        calls.append(
            {
                "op": "put_file",
                "owner": owner,
                "repo": repo,
                "path": path,
                "branch": branch,
                "sha": sha,
                "message": message,
            }
        )
        return {"path": path, "sha": "new-sha", "commit": "c2", "html_url": "https://github.com/x", "message": message}

    monkeypatch.setattr(GitHubClient, "get_file", fake_get_file)
    monkeypatch.setattr(GitHubClient, "put_file", fake_put_file)

    target = {"owner": "other-org", "repo": "other-repo", "branch": "release/1.0"}
    preview = client.post(
        "/api/github/push-preview",
        json={"project_id": pid, "document_id": doc_id, **target},
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["owner"] == "other-org"
    assert preview.json()["repo"] == "other-repo"
    assert preview.json()["branch"] == "release/1.0"
    assert calls == [
        {"op": "get_file", "owner": "other-org", "repo": "other-repo", "path": "README.md", "ref": "release/1.0"}
    ]

    pushed = client.post(
        "/api/github/push",
        json={
            "project_id": pid,
            "document_id": doc_id,
            "message": "docs: publish to release branch",
            "expected_remote_sha": "target-sha",
            "confirm": True,
            **target,
        },
    )
    assert pushed.status_code == 200, pushed.text
    put_call = next(call for call in calls if call["op"] == "put_file")
    assert put_call["owner"] == "other-org"
    assert put_call["repo"] == "other-repo"
    assert put_call["branch"] == "release/1.0"
    assert put_call["sha"] == "target-sha"


def test_push_rejects_invalid_target_owner_or_repo(client: TestClient, github_project: dict, monkeypatch):
    async def unexpected_get_file(self, owner, repo, path, ref):
        raise AssertionError("invalid target must be rejected before contacting GitHub")

    monkeypatch.setattr(GitHubClient, "get_file", unexpected_get_file)
    for bad in ({"owner": "../evil"}, {"repo": "bad name"}, {"repo": ".."}):
        response = client.post(
            "/api/github/push-preview",
            json={"project_id": github_project["id"], "document_id": github_project["document_id"], **bad},
        )
        assert response.status_code == 422, response.text


# ---------------------------------------------------------------------------
# GitHubClient HTTP behaviour (MockTransport, no network)
# ---------------------------------------------------------------------------


async def test_github_client_reuses_one_http_client_and_retries_with_backoff():
    requests: list[httpx.Request] = []
    sleeps: list[float] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if len(requests) == 1:
            return httpx.Response(429, headers={"retry-after": "2"}, json={"message": "slow down"})
        if len(requests) == 2:
            return httpx.Response(503, json={"message": "unavailable"})
        return httpx.Response(200, json={"login": "octocat", "avatar_url": None, "name": "Octo"})

    async def fake_sleep(delay: float) -> None:
        sleeps.append(delay)

    client = GitHubClient(
        "token",
        transport=httpx.MockTransport(handler),
        max_retries=2,
        retry_base_delay=0.25,
        sleep=fake_sleep,
    )
    try:
        shared = client._client()
        user = await client.get_user()
        assert user["login"] == "octocat"
        assert client._client() is shared
        assert len(requests) == 3
        assert sleeps[0] == 2.0
        assert sleeps[1] > 0
    finally:
        await client.aclose()
    assert shared.is_closed


async def test_github_client_gives_up_after_max_retries():
    requests: list[httpx.Request] = []
    sleeps: list[float] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(502, json={"message": "bad gateway"})

    async def fake_sleep(delay: float) -> None:
        sleeps.append(delay)

    client = GitHubClient("token", transport=httpx.MockTransport(handler), max_retries=2, sleep=fake_sleep)
    try:
        with pytest.raises(GitHubError) as info:
            await client.get_user()
        assert "HTTP 502" in info.value.message
        assert len(requests) == 3
        assert len(sleeps) == 2
    finally:
        await client.aclose()


async def test_github_client_paginates_until_link_header_ends():
    pages: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        page = int(request.url.params.get("page", "1"))
        pages.append(page)
        if page == 1:
            return httpx.Response(
                200,
                headers={"link": '<https://api.github.com/user/repos?page=2>; rel="next"'},
                json=[{"full_name": "acme/a"}, {"full_name": "acme/b"}],
            )
        return httpx.Response(200, json=[{"full_name": "acme/c"}])

    async def fake_sleep(delay: float) -> None:
        return None

    client = GitHubClient(transport=httpx.MockTransport(handler), sleep=fake_sleep)
    try:
        repos = await client.list_user_repos(per_page=2)
    finally:
        await client.aclose()
    assert pages == [1, 2]
    assert [repo["full_name"] for repo in repos] == ["acme/a", "acme/b", "acme/c"]


async def test_github_client_get_file_uses_single_request_and_encodes_paths():
    import base64

    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        encoded = base64.b64encode(b"# Guide\n").decode("ascii")
        return httpx.Response(
            200,
            json={
                "sha": "file-sha",
                "html_url": "https://github.com/acme/demo/blob/main/docs/My%20Guide.md",
                "encoding": "base64",
                "content": encoded,
            },
        )

    client = GitHubClient(transport=httpx.MockTransport(handler))
    try:
        result = await client.get_file("acme", "demo", "docs/My Guide.md", "feature/x")
    finally:
        await client.aclose()
    assert len(requests) == 1
    assert b"/contents/docs/My%20Guide.md" in requests[0].url.raw_path
    assert requests[0].url.params["ref"] == "feature/x"
    assert result == {
        "path": "docs/My Guide.md",
        "content": "# Guide\n",
        "sha": "file-sha",
        "html_url": "https://github.com/acme/demo/blob/main/docs/My%20Guide.md",
        "branch": "feature/x",
    }


async def test_github_client_download_zipball_and_size_guard():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, content=b"PK\x03\x04archive-bytes")

    client = GitHubClient(transport=httpx.MockTransport(handler))
    try:
        data = await client.download_zipball("acme", "demo", "feature/foo", max_bytes=100)
        assert data == b"PK\x03\x04archive-bytes"
        assert b"/repos/acme/demo/zipball/feature%2Ffoo" in requests[0].url.raw_path
        with pytest.raises(GitHubError) as info:
            await client.download_zipball("acme", "demo", "main", max_bytes=4)
        assert info.value.details.get("code") == "archive_too_large"
    finally:
        await client.aclose()
