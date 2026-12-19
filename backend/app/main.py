"""ReadSage FastAPI application entry point.

The server binds to 127.0.0.1 by default. Cross-origin state-changing requests
from unknown origins are rejected, security headers are applied, and in
production the built frontend is served from the same origin.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app import __version__
from app.api.router import api_router
from app.core.config import get_settings
from app.core.errors import NotFoundError, ReadSageError
from app.core.logging import configure_logging, redact
from app.core.security import is_within

logger = logging.getLogger("readsage")

API_DESCRIPTION = """
ReadSage is a local-first repository intelligence and documentation platform.

* All endpoints are served from `127.0.0.1` only.
* Repository content is treated as untrusted; secrets are redacted before any AI call.
* AI features require a configured provider. Without one, analysis, skill planning,
  verification, auditing, templates and history remain fully usable.
""".strip()

STATE_CHANGING = {"POST", "PUT", "PATCH", "DELETE"}


def run_migrations() -> None:
    """Apply Alembic migrations (fallback to metadata.create_all if unavailable)."""
    settings = get_settings()
    settings.ensure_dirs()
    backend_dir = Path(__file__).resolve().parents[1]
    alembic_ini = backend_dir / "alembic.ini"
    try:
        from alembic.config import Config

        from alembic import command

        cfg = Config(str(alembic_ini))
        cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        cfg.set_main_option("sqlalchemy.url", settings.database_url.replace("%", "%%"))
        command.upgrade(cfg, "head")
    except Exception as exc:  # pragma: no cover - fallback path
        logger.warning("Alembic migration failed (%s); falling back to metadata.create_all", exc)
        import app.models  # noqa: F401
        from app.database.base import Base
        from app.database.session import engine

        Base.metadata.create_all(bind=engine)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    configure_logging(settings.log_level)
    run_migrations()
    logger.info("ReadSage %s ready on http://%s:%s", __version__, settings.host, settings.port)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="ReadSage API",
        version=__version__,
        description=API_DESCRIPTION,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url=None,
        openapi_url="/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept"],
        max_age=600,
    )

    @app.middleware("http")
    async def local_origin_guard(request: Request, call_next: Any) -> Any:
        # Local-only API: reject state-changing browser requests from foreign origins.
        if request.url.path.startswith("/api") and request.method in STATE_CHANGING:
            origin = request.headers.get("origin")
            fetch_site = request.headers.get("sec-fetch-site")
            if origin and origin not in settings.allowed_origins:
                return JSONResponse(
                    status_code=403,
                    content={"error": {"code": "forbidden_origin", "message": "Cross-origin requests are not allowed for this local API."}},
                )
            if fetch_site == "cross-site":
                return JSONResponse(
                    status_code=403,
                    content={"error": {"code": "forbidden_origin", "message": "Cross-site requests are not allowed for this local API."}},
                )
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        return response

    @app.exception_handler(ReadSageError)
    async def readsage_error_handler(_request: Request, exc: ReadSageError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {"loc": [str(x) for x in e.get("loc", [])], "msg": redact(str(e.get("msg", ""))), "type": e.get("type")}
            for e in exc.errors()[:20]
        ]
        return JSONResponse(
            status_code=422,
            content={"error": {"code": "validation_error", "message": "Request validation failed.", "details": {"errors": errors}}},
        )

    @app.exception_handler(Exception)
    async def unhandled_error_handler(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error: %s", type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={"error": {"code": "internal_error", "message": "An unexpected error occurred. Check the backend log for details."}},
        )

    app.include_router(api_router)

    # ---- Static frontend (production build) ---------------------------------
    dist = settings.frontend_dist
    if dist.exists() and (dist / "index.html").exists():
        assets = dist / "assets"
        if assets.exists():
            app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> Any:
            if full_path.startswith("api/") or full_path in {"api", "openapi.json", "docs"}:
                raise NotFoundError("Endpoint not found.")
            candidate = (dist / full_path).resolve()
            if full_path and is_within(dist, candidate) and candidate.is_file():
                return FileResponse(str(candidate))
            index = dist / "index.html"
            response = FileResponse(str(index))
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; "
                "script-src 'self'; worker-src 'self' blob:; font-src 'self' data:; "
                "connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*"
            )
            return response
    else:

        @app.get("/", include_in_schema=False)
        async def dev_root() -> dict[str, Any]:
            return {
                "name": "ReadSage",
                "version": __version__,
                "message": "Frontend build not found. Run the Vite dev server (npm run dev) or build it (npm run build).",
                "docs": "/docs",
                "health": "/api/health",
            }

    return app


app = create_app()
