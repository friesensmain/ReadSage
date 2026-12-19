"""Repository storage and import helpers.

Every project gets an isolated directory:
    <data>/projects/<project_id>/files      imported repository snapshot
    <data>/projects/<project_id>/generated  documents explicitly saved to disk
"""

from __future__ import annotations

import os
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ImportError_, NotFoundError
from app.core.security import safe_join, sanitize_relative_path, scan_secrets
from app.models import Project, ProjectFile
from app.repository.constants import (
    BINARY_EXTENSIONS,
    EXCLUDED_FILES,
    language_for,
    should_exclude_dir,
)

TEXT_SNIFF_BYTES = 8192


@dataclass
class UploadResult:
    imported: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    total_bytes: int = 0


def project_root(project_id: str) -> Path:
    return get_settings().projects_dir / project_id


def project_files_dir(project_id: str) -> Path:
    return project_root(project_id) / "files"


def project_generated_dir(project_id: str) -> Path:
    return project_root(project_id) / "generated"


def remove_project_storage(project_id: str) -> None:
    root = project_root(project_id)
    if root.exists():
        shutil.rmtree(root, ignore_errors=True)


def reset_project_files(project_id: str) -> Path:
    root = project_root(project_id)
    if root.exists():
        shutil.rmtree(root, ignore_errors=True)
    files_dir = project_files_dir(project_id)
    files_dir.mkdir(parents=True, exist_ok=True)
    return files_dir


def is_probably_binary(data: bytes) -> bool:
    if b"\x00" in data[:TEXT_SNIFF_BYTES]:
        return True
    if not data:
        return False
    sample = data[:TEXT_SNIFF_BYTES]
    printable = sum(1 for b in sample if b in (9, 10, 13) or 32 <= b < 127 or b >= 128)
    return printable / len(sample) < 0.85


def _should_skip_upload_path(path: str) -> bool:
    parts = path.split("/")
    if any(should_exclude_dir(part) for part in parts[:-1]):
        return True
    name = parts[-1]
    if name in EXCLUDED_FILES:
        return True
    lower = name.lower()
    return any(lower.endswith(ext) for ext in EXCLUDED_EXTENSIONS_LIST)


EXCLUDED_EXTENSIONS_LIST = (
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".tiff",
    ".pdf", ".zip", ".tar", ".gz", ".tgz", ".7z", ".rar",
    ".mp3", ".mp4", ".wav", ".mov", ".avi", ".webm",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".db", ".sqlite", ".sqlite3", ".pyc", ".pyo", ".class",
    ".exe", ".dll", ".so", ".dylib", ".wasm", ".jar", ".o", ".a", ".bin",
)


def save_uploaded_files(
    files: list[tuple[str, bytes]],
    destination: Path,
    *,
    max_file_count: int | None = None,
    max_total_bytes: int | None = None,
) -> UploadResult:
    """Persist a set of (relative_path, bytes) uploads safely.

    Browser folder uploads (``webkitRelativePath``) include the chosen folder name
    as the first path segment. When every file shares that prefix it is stripped
    so the stored snapshot matches the repository root.
    """
    settings = get_settings()
    max_file_count = max_file_count or settings.max_file_count
    max_total_bytes = max_total_bytes or settings.max_extracted_bytes

    destination.mkdir(parents=True, exist_ok=True)
    normalised: list[tuple[str, bytes]] = []
    roots: set[str] = set()
    for raw_path, data in files:
        safe = sanitize_relative_path(raw_path)
        normalised.append((safe, data))
        roots.add(safe.split("/", 1)[0])

    common_root: str | None = None
    if len(normalised) > 1 and len(roots) == 1 and all("/" in p for p, _ in normalised):
        common_root = next(iter(roots))

    result = UploadResult()
    for path, data in normalised:
        if common_root and path.startswith(common_root + "/"):
            path = path[len(common_root) + 1 :]
        if not path or _should_skip_upload_path(path):
            result.skipped.append(path)
            continue
        if len(result.imported) >= max_file_count:
            raise ImportError_(f"Upload exceeds the {max_file_count} file import limit.")
        if result.total_bytes + len(data) > max_total_bytes:
            raise ImportError_("Upload exceeds the maximum configured import size.")
        target = (destination / path).resolve()
        if destination.resolve() not in target.parents:
            raise ImportError_(f"Upload path escapes the project root: {path!r}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        result.imported.append(path)
        result.total_bytes += len(data)

    if not result.imported:
        raise ImportError_("No importable text files were found in the upload.")
    return result


def walk_repository(root: Path) -> list[tuple[str, Path, int]]:
    """Return (relative_posix_path, absolute_path, size) sorted by path."""
    entries: list[tuple[str, Path, int]] = []
    if not root.exists():
        return entries
    for dirpath, dirnames, filenames in os.walk(root):
        # Dot-directories are kept when they are meaningful (.github, .circleci);
        # build/cache/VCS directories are excluded by name.
        dirnames[:] = sorted(d for d in dirnames if not should_exclude_dir(d))
        rel_dir = Path(dirpath).relative_to(root)
        for filename in sorted(filenames):
            if filename in EXCLUDED_FILES:
                continue
            abs_path = Path(dirpath) / filename
            rel = (rel_dir / filename).as_posix()
            try:
                size = abs_path.stat().st_size
            except OSError:
                continue
            entries.append((rel, abs_path, size))
    return entries


def index_project_files(db: Session, project: Project, root: Path) -> int:
    """Scan the snapshot and record its files for fast tree / analysis queries."""
    db.execute(delete(ProjectFile).where(ProjectFile.project_id == project.id))
    rows: list[ProjectFile] = []
    for rel, abs_path, size in walk_repository(root):
        try:
            with open(abs_path, "rb") as handle:
                head = handle.read(TEXT_SNIFF_BYTES)
        except OSError:
            continue
        binary = is_probably_binary(head)
        rows.append(
            ProjectFile(
                project_id=project.id,
                path=rel,
                size=size,
                is_binary=binary,
                language=language_for(rel),
            )
        )
    db.add_all(rows)
    db.commit()
    return len(rows)


def read_repository_file(project_id: str, rel_path: str, *, max_bytes: int | None = None) -> str:
    max_bytes = max_bytes or 512 * 1024
    root = project_files_dir(project_id)
    target = safe_join(root, rel_path)
    if not target.is_file():
        raise NotFoundError(f"File not found in project: {rel_path}")
    if target.stat().st_size > max_bytes:
        raise ImportError_(f"File is too large to read ({target.stat().st_size} bytes).")
    raw = target.read_bytes()
    if is_probably_binary(raw):
        raise ImportError_(f"{rel_path} is a binary file and cannot be shown as text.")
    return raw.decode("utf-8", errors="replace")


def read_snapshot_relative(root: Path, rel_path: str, *, max_bytes: int = 400_000) -> str | None:
    """Read a file from a snapshot root; returns None when unavailable."""
    try:
        target = safe_join(root, rel_path)
    except Exception:
        return None
    if not target.is_file():
        return None
    try:
        if target.stat().st_size > max_bytes:
            return None
        raw = target.read_bytes()
    except OSError:
        return None
    if is_probably_binary(raw):
        return None
    return raw.decode("utf-8", errors="replace")


def build_tree(project_files: list[ProjectFile], *, limit: int | None = None) -> list[dict[str, Any]]:
    """Convert flat paths into a nested tree for the explorer."""
    root: dict[str, Any] = {}
    for pf in project_files:
        parts = pf.path.split("/")
        cursor = root
        for part in parts[:-1]:
            node = cursor.get(part)
            if node is None:
                node = {"name": part, "path": "", "type": "dir", "children": {}}
                cursor[part] = node
            cursor = node["children"]
        cursor[parts[-1]] = {
            "name": parts[-1],
            "path": pf.path,
            "type": "file",
            "size": pf.size,
            "language": pf.language,
            "is_binary": pf.is_binary,
        }

    def _to_list(nodes: dict[str, Any], prefix: str) -> list[dict[str, Any]]:
        dirs: list[dict[str, Any]] = []
        files: list[dict[str, Any]] = []
        for name, node in nodes.items():
            path = f"{prefix}/{name}" if prefix else name
            if node["type"] == "dir":
                children = _to_list(node["children"], path)
                dirs.append(
                    {
                        "name": name,
                        "path": path,
                        "type": "dir",
                        "children": children,
                    }
                )
            else:
                node["path"] = path
                files.append(node)
        return sorted(dirs, key=lambda d: d["name"].lower()) + sorted(
            files, key=lambda f: f["name"].lower()
        )

    tree = _to_list(root, "")
    if limit is not None:
        count = 0

        def _trim(nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
            nonlocal count
            kept: list[dict[str, Any]] = []
            for node in nodes:
                if count >= limit:
                    break
                count += 1
                if node["type"] == "dir":
                    node = {**node, "children": _trim(node["children"])}
                kept.append(node)
            return kept

        tree = _trim(tree)
    return tree


def get_project_file_rows(db: Session, project_id: str) -> list[ProjectFile]:
    return list(
        db.scalars(
            select(ProjectFile).where(ProjectFile.project_id == project_id).order_by(ProjectFile.path)
        ).all()
    )


def save_generated_file(project_id: str, filename: str, content: str) -> Path:
    """Write a generated document into the project's ``generated`` folder."""
    safe_name = Path(filename).name
    if not safe_name or safe_name in {".", ".."}:
        raise ImportError_("Invalid document filename.")
    directory = project_generated_dir(project_id)
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / safe_name
    target.write_text(content, encoding="utf-8")
    return target


def snapshot_contains_secret(root: Path) -> bool:
    """Quick check used by tests; scans small text files for obvious secrets."""
    for rel, abs_path, size in walk_repository(root):
        if size > 200_000 or rel.endswith((".png", ".jpg")):
            continue
        try:
            text = abs_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if scan_secrets(text):
            return True
    return False


__all__ = [
    "BINARY_EXTENSIONS",
    "UploadResult",
    "build_tree",
    "get_project_file_rows",
    "index_project_files",
    "project_files_dir",
    "project_generated_dir",
    "project_root",
    "read_repository_file",
    "read_snapshot_relative",
    "remove_project_storage",
    "reset_project_files",
    "safe_join",
    "save_generated_file",
    "save_uploaded_files",
    "walk_repository",
]
