"""Pydantic request models. Every request body is validated here."""

from __future__ import annotations

from typing import Any, Literal
from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator

ProviderKey = Literal["openrouter", "deepseek", "openai", "gemini", "anthropic"]
DocType = Literal["readme", "contributing", "changelog", "security", "code_of_conduct", "api", "installation"]
DocLanguage = Literal["en", "de", "fr", "pt", "it", "tr", "pl", "es", "nl"]


class ProviderUpsertRequest(BaseModel):
    provider: ProviderKey
    api_key: str | None = Field(default=None, max_length=512)
    default_model: str | None = Field(default=None, max_length=200)
    is_default: bool | None = None
    settings: dict[str, Any] | None = None
    label: str | None = Field(default=None, max_length=80)

    @field_validator("settings")
    @classmethod
    def _check_settings(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return value
        allowed = {"base_url", "timeout_seconds", "max_retries", "temperature", "max_tokens"}
        unknown = set(value) - allowed
        if unknown:
            raise ValueError(f"Unsupported provider setting(s): {', '.join(sorted(unknown))}")
        if "base_url" in value and value["base_url"]:
            url = str(value["base_url"])
            parsed = urlparse(url)
            if parsed.scheme not in {"http", "https"} or not parsed.hostname:
                raise ValueError("base_url must be a valid http:// or https:// URL")
            if parsed.username or parsed.password:
                raise ValueError("Do not put credentials in base_url; use the API key field.")
            if any(token in url.lower() for token in ("api_key=", "key=", "token=", "secret=")):
                raise ValueError("Do not put credentials in base_url; use the API key field.")
        return value


class ProviderUpdateRequest(BaseModel):
    api_key: str | None = Field(default=None, max_length=512)
    default_model: str | None = Field(default=None, max_length=200)
    is_default: bool | None = None
    settings: dict[str, Any] | None = None
    label: str | None = Field(default=None, max_length=80)

    @field_validator("settings")
    @classmethod
    def _check_settings(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        return ProviderUpsertRequest._check_settings(value)


class GithubImportRequest(BaseModel):
    url: str = Field(min_length=3, max_length=500)
    branch: str | None = Field(default=None, max_length=200)


class ProjectUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    default_provider: str | None = Field(default=None, max_length=32)
    default_model: str | None = Field(default=None, max_length=200)


class PlanRequest(BaseModel):
    doc_type: DocType = "readme"
    template: str | None = None
    task: Literal["generate", "improve", "section"] = "generate"
    section: str | None = None
    provider: str | None = None
    model: str | None = None
    language: DocLanguage | None = None


class GenerateRequest(BaseModel):
    doc_type: DocType = "readme"
    template: str | None = None
    provider: str | None = None
    model: str | None = None
    stream: bool = False
    language: DocLanguage | None = None


class ImproveRequest(BaseModel):
    doc_type: DocType = "readme"
    template: str | None = None
    provider: str | None = None
    model: str | None = None
    audit_id: str | None = None
    language: DocLanguage | None = None


class SectionRequest(BaseModel):
    doc_type: DocType = "readme"
    section: str = Field(min_length=1, max_length=60)
    template: str | None = None
    provider: str | None = None
    model: str | None = None
    language: DocLanguage | None = None


class AuditRequest(BaseModel):
    document_id: str | None = None
    content: str | None = Field(default=None, max_length=400_000)
    doc_type: DocType | None = None
    template: str | None = None


class VerifyRequest(BaseModel):
    document_id: str | None = None
    content: str | None = Field(default=None, max_length=400_000)
    doc_type: DocType | None = None


class DocumentUpdateRequest(BaseModel):
    content: str = Field(max_length=400_000)
    label: str | None = Field(default=None, max_length=160)


class GithubConnectRequest(BaseModel):
    token: str = Field(min_length=10, max_length=300)


class GithubDevicePollRequest(BaseModel):
    device_code: str = Field(min_length=5, max_length=200)


class GithubPushPreviewRequest(BaseModel):
    project_id: str
    document_id: str | None = None
    filename: str | None = Field(default=None, max_length=200)
    content: str | None = Field(default=None, max_length=400_000)
    branch: str | None = Field(default=None, max_length=200)
    owner: str | None = Field(default=None, max_length=100)
    repo: str | None = Field(default=None, max_length=100)


class GithubPushRequest(BaseModel):
    project_id: str
    document_id: str | None = None
    filename: str | None = Field(default=None, max_length=200)
    branch: str | None = Field(default=None, max_length=200)
    owner: str | None = Field(default=None, max_length=100)
    repo: str | None = Field(default=None, max_length=100)
    message: str = Field(min_length=3, max_length=200)
    expected_remote_sha: str | None = None
    confirm: bool = False


class SettingsUpdateRequest(BaseModel):
    excluded_paths: list[str] | None = None
    ai_max_files: int | None = Field(default=None, ge=1, le=40)
    ai_max_file_chars: int | None = Field(default=None, ge=500, le=30_000)
    default_template: str | None = None
    default_doc_language: DocLanguage | None = None


class SettingsResetRequest(BaseModel):
    confirm: Literal["DELETE"]
