"""Shared route dependencies and helpers."""

from __future__ import annotations

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError, RateLimitError
from app.core.ratelimit import default_limiter, generation_limiter
from app.database.session import get_db
from app.models import Project

DbSession = Session


def get_project(project_id: str, db: Session = Depends(get_db)) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise NotFoundError(f"Project '{project_id}' was not found.")
    return project


def client_key(request: Request) -> str:
    return request.client.host if request.client else "local"


def enforce_default_limit(request: Request) -> None:
    if not default_limiter.allow(client_key(request)):
        raise RateLimitError("Too many local API requests. Slow down and try again shortly.")


def enforce_generation_limit(request: Request) -> None:
    if not generation_limiter.allow(client_key(request)):
        raise RateLimitError(
            "Generation rate limit reached (20 requests per minute). Wait a moment before trying again."
        )


def require_confirmation(confirm: bool) -> None:
    if not confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation is required for this operation.")
