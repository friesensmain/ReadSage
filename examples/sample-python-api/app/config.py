"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    service_name: str = "taskflow"
    database_url: str = "sqlite:///./taskflow.db"
    api_key: str = ""
    log_level: str = "info"


def get_settings() -> Settings:
    return Settings(
        service_name=os.environ.get("SERVICE_NAME", "taskflow"),
        database_url=os.environ.get("DATABASE_URL", "sqlite:///./taskflow.db"),
        api_key=os.environ.get("API_KEY", ""),
        log_level=os.environ.get("LOG_LEVEL", "info"),
    )
