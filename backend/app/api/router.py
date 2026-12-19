"""Aggregate API router mounted under /api."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.routes import documents, github, health, history, projects, providers, settings

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router)
api_router.include_router(providers.router)
api_router.include_router(projects.router)
api_router.include_router(documents.router)
api_router.include_router(history.router)
api_router.include_router(github.router)
api_router.include_router(settings.router)
