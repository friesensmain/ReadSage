"""Repository import tests: ZIP safety, uploads, folder uploads, tree and files."""

from __future__ import annotations

import zipfile
from io import BytesIO

import pytest

from app.core.errors import ImportError_, SecurityError
from app.repository.archive import extract_zip_bytes
from tests.conftest import make_zip_bytes


def _write_raw_zip(entries: list[tuple[zipfile.ZipInfo, bytes]]) -> bytes:
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for info, data in entries:
            archive.writestr(info, data)
    return buffer.getvalue()


def test_zip_traversal_entry_is_rejected(tmp_path):
    data = make_zip_bytes({"../evil.txt": "pwned", "app/main.py": "print('ok')"})
    with pytest.raises(SecurityError):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=10_000_000, max_file_count=100)
    assert not (tmp_path / "evil.txt").exists()


def test_zip_nested_traversal_is_rejected(tmp_path):
    data = make_zip_bytes({"app/../../evil.txt": "pwned"})
    with pytest.raises(SecurityError):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=10_000_000, max_file_count=100)


def test_zip_windows_drive_letter_is_rejected(tmp_path):
    data = make_zip_bytes({"C:/Windows/system32/evil.txt": "pwned"})
    with pytest.raises(SecurityError):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=10_000_000, max_file_count=100)


def test_zip_symlink_entry_is_rejected(tmp_path):
    info = zipfile.ZipInfo("link")
    info.create_system = 3
    info.external_attr = (0o120777 << 16)
    data = _write_raw_zip([(info, b"/etc/passwd")])
    with pytest.raises(SecurityError):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=10_000_000, max_file_count=100)


def test_zip_bomb_ratio_is_rejected(tmp_path):
    # 8 MiB of zeros compresses to a few KiB: ratio far above the 200x guard.
    data = make_zip_bytes({"big.bin.txt": b"0" * (8 * 1024 * 1024)})
    with pytest.raises(SecurityError):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=50 * 1024 * 1024, max_file_count=100)


def test_zip_extraction_respects_configured_size_limit(tmp_path):
    data = make_zip_bytes({"a.txt": "x" * 2000, "b.txt": "y" * 2000})
    with pytest.raises(ImportError_):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=3000, max_file_count=100)


def test_zip_extraction_respects_file_count_limit(tmp_path):
    data = make_zip_bytes({f"f{i}.txt": "data" for i in range(12)})
    with pytest.raises(ImportError_):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=10_000_000, max_file_count=5)


def test_zip_extraction_strips_common_root_and_skips_unnecessary_files(tmp_path):
    data = make_zip_bytes(
        {
            "repo-main/README.md": "# Demo",
            "repo-main/src/app.py": "print('hi')",
            "repo-main/node_modules/pkg/index.js": "module.exports = {}",
            "repo-main/.git/config": "[core]",
            "repo-main/.env": "SECRET=abc",
            "repo-main/.env.example": "SECRET=changeme",
            "repo-main/dist/bundle.js": "x",
        }
    )
    result = extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=10_000_000, max_file_count=100)
    assert sorted(result.extracted) == [".env.example", "README.md", "src/app.py"]
    assert (tmp_path / "out" / "README.md").read_text() == "# Demo"
    assert not (tmp_path / "out" / "node_modules").exists()
    assert not (tmp_path / "out" / ".git").exists()
    assert not (tmp_path / "out" / ".env").exists()


def test_zip_rejects_non_zip_payload(tmp_path):
    with pytest.raises(ImportError_):
        extract_zip_bytes(b"definitely not a zip", tmp_path / "out", max_extracted_bytes=1000, max_file_count=10)


def test_zip_upload_endpoint_imports_and_analyzes(client, sample_zip_bytes):
    response = client.post(
        "/api/projects/import",
        data={"source_type": "zip"},
        files={"archive": ("sample-python-api.zip", sample_zip_bytes, "application/zip")},
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    assert project["name"] == "taskflow-api"
    assert project["source_type"] == "zip"
    assert project["primary_language"] == "Python"
    assert "FastAPI" in project["frameworks"]
    assert project["license"] == "MIT"
    assert project["file_count"] >= 10
    assert project["analysis"]["api"]["detected"] is True
    assert project["analysis"]["docker"]["has_docker"] is True


def test_zip_upload_endpoint_rejects_traversal(client):
    payload = make_zip_bytes({"../escape.txt": "nope"})
    response = client.post(
        "/api/projects/import",
        data={"source_type": "zip"},
        files={"archive": ("evil.zip", payload, "application/zip")},
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "security_error"
    # Failed import must not leave a project behind.
    assert client.get("/api/projects").json()["projects"] == []


def test_zip_traversal_is_rejected_by_raw_sanitisation_not_silently_rewritten(tmp_path):
    data = make_zip_bytes({"../../outside.txt": "x"})
    with pytest.raises(SecurityError):
        extract_zip_bytes(data, tmp_path / "out", max_extracted_bytes=10_000, max_file_count=10)


def test_individual_files_upload_with_relative_paths(client):
    response = client.post(
        "/api/projects/import",
        data={"source_type": "files", "name": "Snippets", "paths": ["src/hello.py", "README.md", "node_modules/x.js"]},
        files=[
            ("files", ("hello.py", b"print('hello')\n", "text/plain")),
            ("files", ("README.md", b"# Snippets\n", "text/markdown")),
            ("files", ("x.js", b"module.exports=1", "text/javascript")),
        ],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    assert project["name"] == "Snippets"
    assert project["source_type"] == "files"
    tree = client.get(f"/api/projects/{project['id']}/tree").json()
    flat = client.get(f"/api/projects/{project['id']}/tree", params={"flat": True}).json()
    paths = sorted(f["path"] for f in flat["files"])
    assert paths == ["README.md", "src/hello.py"]
    assert [node["name"] for node in tree["tree"]] == ["src", "README.md"]


def test_zip_import_preserves_explicit_user_name(client):
    data = make_zip_bytes(
        {
            "README.md": "# taskflow-api\n\nA demo.\n",
            "package.json": '{"name": "taskflow-api", "scripts": {"start": "node index.js"}}',
            "index.js": "console.log('hi')\n",
        }
    )
    response = client.post(
        "/api/projects/import",
        data={"source_type": "zip", "name": "My Custom Name"},
        files={"archive": ("sample.zip", data, "application/zip")},
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    assert project["name"] == "My Custom Name"
    assert project["analysis"] is not None


def test_zip_import_without_name_uses_detected_repository_name(client):
    data = make_zip_bytes(
        {
            "README.md": "# taskflow-api\n\nA demo.\n",
            "package.json": '{"name": "taskflow-api", "scripts": {"start": "node index.js"}}',
            "index.js": "console.log('hi')\n",
        }
    )
    response = client.post(
        "/api/projects/import",
        data={"source_type": "zip", "name": ""},
        files={"archive": ("sample.zip", data, "application/zip")},
    )
    assert response.status_code == 201, response.text
    assert response.json()["project"]["name"] == "taskflow-api"


def test_folder_upload_strips_common_root_folder(client):
    response = client.post(
        "/api/projects/import",
        data={
            "source_type": "folder",
            "name": "",
            "paths": ["my-project/package.json", "my-project/src/index.js"],
        },
        files=[
            ("files", ("package.json", b'{"name": "my-project", "scripts": {"start": "node src/index.js"}}', "application/json")),
            ("files", ("index.js", b"console.log('hi')\n", "text/javascript")),
        ],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    assert project["name"] == "my-project"
    assert project["source_type"] == "folder"
    flat = client.get(f"/api/projects/{project['id']}/tree", params={"flat": True}).json()
    assert sorted(f["path"] for f in flat["files"]) == ["package.json", "src/index.js"]
    assert "npm" in project["analysis"]["package_managers"]


def test_file_read_endpoint_and_traversal_protection(client, imported_project):
    pid = imported_project["id"]
    ok = client.get(f"/api/projects/{pid}/file", params={"path": "app/main.py"})
    assert ok.status_code == 200
    assert "FastAPI" in ok.json()["content"]

    bad = client.get(f"/api/projects/{pid}/file", params={"path": "../../readsage.db"})
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "security_error"

    missing = client.get(f"/api/projects/{pid}/file", params={"path": "does/not/exist.py"})
    assert missing.status_code == 404


def test_tree_supports_flat_pagination(client, imported_project):
    pid = imported_project["id"]
    page = client.get(f"/api/projects/{pid}/tree", params={"flat": True, "limit": 3, "offset": 0}).json()
    assert page["flat"] is True
    assert len(page["files"]) == 3
    assert page["total"] > 3
    page2 = client.get(f"/api/projects/{pid}/tree", params={"flat": True, "limit": 3, "offset": 3}).json()
    assert page2["files"][0]["path"] != page["files"][0]["path"]


def test_deleting_project_removes_storage(client, imported_project):
    from app.core.config import get_settings

    pid = imported_project["id"]
    project_dir = get_settings().projects_dir / pid
    assert project_dir.exists()
    response = client.delete(f"/api/projects/{pid}")
    assert response.status_code == 200
    assert not project_dir.exists()
    assert client.get(f"/api/projects/{pid}").status_code == 404
