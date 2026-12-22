"""Application-level user preferences persisted in SQLite."""

from __future__ import annotations

from fnmatch import fnmatch
from typing import Any

from sqlalchemy.orm import Session

from app.models import AppSetting

SETTINGS_KEY = "preferences"

DEFAULTS: dict[str, Any] = {
    "excluded_paths": [],  # glob patterns relative to the repo root, e.g. "docs/internal/**"
    "ai_max_files": None,  # None -> derive from model context budget
    "ai_max_file_chars": None,
    "default_template": "professional-open-source",
    "default_doc_language": "en",  # ISO 639-1 code for generated document prose
}


def get_app_settings(db: Session) -> dict[str, Any]:
    row = db.get(AppSetting, SETTINGS_KEY)
    merged = dict(DEFAULTS)
    if row is not None and isinstance(row.value, dict):
        merged.update({k: v for k, v in row.value.items() if k in DEFAULTS})
    return merged


def update_app_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    current = get_app_settings(db)
    for key, value in patch.items():
        if key in DEFAULTS and value is not None:
            current[key] = value
    row = db.get(AppSetting, SETTINGS_KEY)
    if row is None:
        row = AppSetting(key=SETTINGS_KEY, value=current)
        db.add(row)
    else:
        row.value = current
    db.commit()
    return current


def is_path_excluded(path: str, patterns: list[str]) -> bool:
    """Return True when *path* matches any user-configured exclusion glob."""
    if not patterns:
        return False
    norm = path.replace("\\", "/").lstrip("./")
    name = norm.rsplit("/", 1)[-1]
    for pattern in patterns:
        pat = str(pattern).strip().replace("\\", "/").lstrip("./")
        if not pat:
            continue
        if fnmatch(norm, pat) or fnmatch(name, pat):
            return True
        if pat.endswith("/") and (norm == pat.rstrip("/") or norm.startswith(pat)):
            return True
    return False
