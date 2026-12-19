"""Application configuration.

All paths default to a per-user data directory so that ReadSage never writes
into the source tree unless explicitly configured to do so.
"""

from __future__ import annotations

import contextlib
import os
from functools import lru_cache
from pathlib import Path

from platformdirs import user_data_dir
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_data_dir() -> Path:
    return Path(user_data_dir("ReadSage", "ReadSage"))


class Settings(BaseSettings):
    """Runtime settings, overridable through READSAGE_* environment variables."""

    model_config = SettingsConfigDict(
        env_prefix="READSAGE_",
        env_file=".env",
        extra="ignore",
    )

    app_name: str = "ReadSage"
    version: str = "0.1.0"
    host: str = "127.0.0.1"
    port: int = 8765

    # Local-only origins allowed to call the API.
    allowed_origins: list[str] = Field(
        default_factory=lambda: [
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:8765",
            "http://localhost:8765",
        ]
    )

    data_dir: Path = Field(default_factory=_default_data_dir)

    # Import limits
    max_upload_bytes: int = 100 * 1024 * 1024  # 100 MiB archive
    max_extracted_bytes: int = 500 * 1024 * 1024  # 500 MiB unpacked
    max_file_count: int = 20_000
    max_file_bytes_for_ai: int = 60_000
    max_files_for_ai: int = 40
    max_tree_entries: int = 5_000

    # GitHub OAuth device flow client id. Left empty on purpose: ReadSage must
    # never ship invented credentials. Users configure their own OAuth app.
    github_client_id: str = ""
    github_client_secret: str = ""

    # Optional: disable keyring (useful in CI / headless environments).
    disable_keyring: bool = False

    log_level: str = "INFO"

    @property
    def projects_dir(self) -> Path:
        return self.data_dir / "projects"

    @property
    def temp_dir(self) -> Path:
        return self.data_dir / "tmp"

    @property
    def database_url(self) -> str:
        return f"sqlite:///{(self.data_dir / 'readsage.db').as_posix()}"

    @property
    def frontend_dist(self) -> Path:
        return Path(__file__).resolve().parents[3] / "frontend" / "dist"

    def ensure_dirs(self) -> None:
        for path in (self.data_dir, self.projects_dir, self.temp_dir):
            path.mkdir(parents=True, exist_ok=True)
            with contextlib.suppress(OSError):  # windows best effort
                os.chmod(path, 0o700)


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_dirs()
    return settings
