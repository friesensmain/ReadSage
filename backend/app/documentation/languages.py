"""Supported output languages for AI-generated documentation.

The codes follow ISO 639-1. English is the default and the language the
templates, section ids and planner prompts are written in. When another
language is selected, the planner adds a deterministic instruction so the
pipeline writes the document in that language while leaving code, commands,
paths, identifiers and URLs untouched.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class DocLanguage:
    code: str
    name: str
    native_name: str
    # Short style hint appended to the language instruction.
    style_hint: str


DOC_LANGUAGES: tuple[DocLanguage, ...] = (
    DocLanguage("en", "English", "English", "clear, natural English"),
    DocLanguage("tr", "Turkish", "Türkçe", "clear, natural Turkish as used by native technical writers"),
    DocLanguage("de", "German", "Deutsch", "clear, natural German; use the formal address consistently"),
    DocLanguage("fr", "French", "Français", "clear, natural French; use the formal address consistently"),
    DocLanguage("es", "Spanish", "Español", "clear, natural Spanish; use the formal address consistently"),
    DocLanguage("pt", "Portuguese", "Português", "clear, natural Portuguese; use the formal address consistently"),
    DocLanguage("it", "Italian", "Italiano", "clear, natural Italian; use the formal address consistently"),
    DocLanguage("pl", "Polish", "Polski", "clear, natural Polish as used by native technical writers"),
    DocLanguage("nl", "Dutch", "Nederlands", "clear, natural Dutch as used by native technical writers"),
)

DOC_LANGUAGES_BY_CODE: dict[str, DocLanguage] = {lang.code: lang for lang in DOC_LANGUAGES}
DOC_LANGUAGE_CODES: tuple[str, ...] = tuple(lang.code for lang in DOC_LANGUAGES)
DEFAULT_DOC_LANGUAGE = "en"


def get_doc_language(code: str | None) -> DocLanguage:
    """Return the language definition for *code*, falling back to English."""
    if code and code in DOC_LANGUAGES_BY_CODE:
        return DOC_LANGUAGES_BY_CODE[code]
    return DOC_LANGUAGES_BY_CODE[DEFAULT_DOC_LANGUAGE]


def language_instruction(code: str | None) -> str:
    """Deterministic instruction injected into the drafting stage."""
    lang = get_doc_language(code)
    if lang.code == DEFAULT_DOC_LANGUAGE:
        return (
            "Write the document in clear, natural English. "
            "Keep code blocks, commands, file paths, environment variable names, package names, URLs and identifiers unchanged."
        )
    return (
        f"Write the entire document in {lang.style_hint} ({lang.native_name}). "
        "Translate all prose, section headings, list items, table headers and explanatory text; "
        "the heading structure must still match the template's sections. "
        "Do not translate code blocks, commands, file paths, environment variable names, package names, "
        "URLs, API endpoints, identifiers or product names. Use idiomatic technical writing for developers."
    )


def language_payload() -> list[dict[str, str]]:
    """JSON-serialisable list used by settings/health endpoints."""
    return [
        {"code": lang.code, "name": lang.name, "native_name": lang.native_name}
        for lang in DOC_LANGUAGES
    ]
