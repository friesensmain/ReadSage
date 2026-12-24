"""Shared pytest fixtures.

Environment variables are set before any application module is imported so the
cached Settings object points at an isolated temporary data directory and the
OS keyring is bypassed (tests use the encrypted-file credential fallback).
"""

from __future__ import annotations

import os
import shutil
import tempfile
import zipfile
from io import BytesIO
from pathlib import Path

import pytest

_TMP_ROOT = Path(tempfile.mkdtemp(prefix="readsage-tests-"))
os.environ["READSAGE_DATA_DIR"] = str(_TMP_ROOT / "data")
os.environ["READSAGE_DISABLE_KEYRING"] = "true"
os.environ["READSAGE_LOG_LEVEL"] = "WARNING"

from fastapi.testclient import TestClient  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.ratelimit import default_limiter, generation_limiter  # noqa: E402
from app.database.base import Base  # noqa: E402
from app.database.session import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.services import credentials as credentials_module  # noqa: E402

SAMPLE_REPO = Path(__file__).resolve().parents[2] / "examples" / "sample-python-api"


@pytest.fixture(scope="session", autouse=True)
def _cleanup_tmp_root():
    yield
    shutil.rmtree(_TMP_ROOT, ignore_errors=True)


@pytest.fixture(autouse=True)
def fresh_state():
    """Reset database, project storage and credential store before every test."""
    settings = get_settings()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    for directory in (settings.projects_dir, settings.temp_dir):
        shutil.rmtree(directory, ignore_errors=True)
    for name in ("credentials.enc", ".credential.key"):
        (settings.data_dir / name).unlink(missing_ok=True)
    credentials_module._store = None
    default_limiter.reset()
    generation_limiter.reset()
    yield


@pytest.fixture()
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def sample_repo() -> Path:
    return SAMPLE_REPO


def make_zip_bytes(files: dict[str, bytes | str], *, compress: bool = True) -> bytes:
    buffer = BytesIO()
    compression = zipfile.ZIP_DEFLATED if compress else zipfile.ZIP_STORED
    with zipfile.ZipFile(buffer, "w", compression=compression) as archive:
        for name, content in files.items():
            archive.writestr(name, content.encode("utf-8") if isinstance(content, str) else content)
    return buffer.getvalue()


@pytest.fixture()
def sample_zip_bytes(sample_repo: Path) -> bytes:
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(sample_repo.rglob("*")):
            if path.is_file():
                archive.write(path, "sample-python-api/" + path.relative_to(sample_repo).as_posix())
    return buffer.getvalue()


@pytest.fixture()
def imported_project(client: TestClient, sample_zip_bytes: bytes) -> dict:
    response = client.post(
        "/api/projects/import",
        data={"source_type": "zip", "name": ""},
        files={"archive": ("sample-python-api.zip", sample_zip_bytes, "application/zip")},
    )
    assert response.status_code == 201, response.text
    return response.json()["project"]
