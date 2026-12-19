"""Typed application errors mapped to consistent HTTP responses."""

from __future__ import annotations

from typing import Any


class ReadSageError(Exception):
    """Base error with a stable machine-readable code."""

    status_code = 400
    code = "readsage_error"

    def __init__(self, message: str, *, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}

    def to_dict(self) -> dict[str, Any]:
        return {"error": {"code": self.code, "message": self.message, "details": self.details}}


class NotFoundError(ReadSageError):
    status_code = 404
    code = "not_found"


class ValidationError(ReadSageError):
    status_code = 422
    code = "validation_error"


class ConflictError(ReadSageError):
    status_code = 409
    code = "conflict"


class ProviderError(ReadSageError):
    status_code = 502
    code = "provider_error"


class ProviderNotConfiguredError(ReadSageError):
    status_code = 409
    code = "provider_not_configured"


class RateLimitError(ProviderError):
    status_code = 429
    code = "provider_rate_limited"


class SecurityError(ReadSageError):
    status_code = 400
    code = "security_error"


class GitHubError(ReadSageError):
    status_code = 502
    code = "github_error"


class ImportError_(ReadSageError):
    status_code = 400
    code = "import_error"
