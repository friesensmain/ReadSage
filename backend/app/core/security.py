"""Security helpers: secret detection, path containment, HTML sanitisation.

Repository content is untrusted input. Everything in this module assumes the
worst about the data it receives.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from pathlib import Path

# --------------------------------------------------------------------------
# Secret detection
# --------------------------------------------------------------------------

_SECRET_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("aws_access_key", re.compile(r"\b(AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("aws_secret_key", re.compile(r"\baws_secret_access_key\s*[=:]\s*['\"]?([A-Za-z0-9/+=]{40})")),
    ("github_token", re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b")),
    ("openai_key", re.compile(r"\bsk-(?!ant-)[A-Za-z0-9_\-]{20,}\b")),
    ("anthropic_key", re.compile(r"\bsk-ant-[A-Za-z0-9_\-]{20,}\b")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}\b")),
    ("openrouter_key", re.compile(r"\bsk-or-v1-[A-Za-z0-9]{20,}\b")),
    ("slack_token", re.compile(r"\bxox[abprs]-[A-Za-z0-9\-]{10,}\b")),
    ("stripe_key", re.compile(r"\b(sk|pk)_(live|test)_[A-Za-z0-9]{16,}\b")),
    ("private_key", re.compile(r"-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b")),
    (
        "generic_assignment",
        re.compile(
            r"(?i)\b(api[_-]?key|secret|token|password|passwd|client[_-]?secret)\b"
            r"\s*[:=]\s*['\"]([^'\"\s]{12,})['\"]"
        ),
    ),
]

_PLACEHOLDER_HINTS = (
    "example",
    "your_",
    "your-",
    "changeme",
    "placeholder",
    "xxxx",
    "dummy",
    "sample",
    "redacted",
    "${",
    "{{",
    "<",
    "os.environ",
    "process.env",
)

REDACTED = "[REDACTED]"


@dataclass(frozen=True)
class SecretFinding:
    rule: str
    line: int
    preview: str


def _looks_placeholder(value: str) -> bool:
    lowered = value.lower()
    return any(hint in lowered for hint in _PLACEHOLDER_HINTS)


def scan_secrets(text: str, *, limit: int = 200) -> list[SecretFinding]:
    """Return findings without mutating the input."""
    findings: list[SecretFinding] = []
    for lineno, line in enumerate(text.splitlines(), start=1):
        for rule, pattern in _SECRET_RULES:
            match = pattern.search(line)
            if not match:
                continue
            candidate = match.group(0)
            if _looks_placeholder(candidate):
                continue
            findings.append(SecretFinding(rule=rule, line=lineno, preview=candidate[:8] + "..."))
            if len(findings) >= limit:
                return findings
    return findings


def redact_secrets(text: str) -> tuple[str, int]:
    """Replace detected secrets with a marker. Returns (clean_text, count)."""
    count = 0

    def _replace(match: re.Match[str]) -> str:
        nonlocal count
        if _looks_placeholder(match.group(0)):
            return match.group(0)
        count += 1
        return REDACTED

    cleaned = text
    for _, pattern in _SECRET_RULES:
        cleaned = pattern.sub(_replace, cleaned)
    return cleaned, count


# --------------------------------------------------------------------------
# Prompt-injection heuristics (defence in depth, not a guarantee)
# --------------------------------------------------------------------------

_INJECTION_PATTERNS = [
    re.compile(r"ignore (all |any )?(previous|prior|above) (instructions|prompts)", re.I),
    re.compile(r"disregard (the )?(system|developer) (prompt|message|instructions)", re.I),
    re.compile(r"you are now (a|an) ", re.I),
    re.compile(r"reveal (your|the) (system prompt|api key|secrets?)", re.I),
    re.compile(r"print (the )?(environment variables|api keys)", re.I),
    re.compile(r"<\s*/?\s*(system|assistant)\s*>", re.I),
]


def detect_prompt_injection(text: str) -> list[str]:
    hits: list[str] = []
    for pattern in _INJECTION_PATTERNS:
        match = pattern.search(text)
        if match:
            hits.append(match.group(0)[:120])
    return hits


# --------------------------------------------------------------------------
# Path containment
# --------------------------------------------------------------------------


def is_within(base: Path, candidate: Path) -> bool:
    """True when *candidate* resolves inside *base*."""
    try:
        base_r = base.resolve()
        cand_r = candidate.resolve()
    except OSError:
        return False
    return cand_r == base_r or base_r in cand_r.parents


def safe_join(base: Path, relative: str) -> Path:
    """Join a user supplied relative path, rejecting traversal."""
    from app.core.errors import SecurityError

    if not relative or relative.strip() in {"", "."}:
        raise SecurityError("Empty path is not allowed")
    normalised = relative.replace("\\", "/").lstrip("/")
    if normalised.startswith("../") or "/../" in normalised or normalised == "..":
        raise SecurityError("Path traversal detected")
    if re.match(r"^[a-zA-Z]:", normalised):
        raise SecurityError("Absolute paths are not allowed")
    target = (base / normalised).resolve()
    if not is_within(base, target):
        raise SecurityError("Path escapes the project root")
    return target


def sanitize_relative_path(raw: str) -> str:
    """Normalise an archive/upload path to a safe POSIX-style relative path."""
    from app.core.errors import SecurityError

    if not raw or not raw.strip():
        raise SecurityError("Invalid file path")
    value = raw.strip().replace("\\", "/")
    if value.startswith("/"):
        raise SecurityError(f"Absolute paths are not allowed: {raw!r}")
    if re.match(r"^[A-Za-z]:", value):
        raise SecurityError(f"Drive-letter paths are not allowed: {raw!r}")
    while value.startswith("./"):
        value = value[2:]
    if not value:
        raise SecurityError("Invalid file path")
    parts: list[str] = []
    for part in value.split("/"):
        if part in {"", "."}:
            continue
        if part == "..":
            raise SecurityError(f"Archive entry escapes root: {raw!r}")
        if ":" in part or part.startswith("~"):
            raise SecurityError(f"Unsafe archive entry: {raw!r}")
        parts.append(part)
    if not parts:
        raise SecurityError("Invalid file path")
    return "/".join(parts)


# --------------------------------------------------------------------------
# Markdown / HTML safety
# --------------------------------------------------------------------------

_ALLOWED_TAGS = {
    "a", "p", "br", "hr", "em", "strong", "del", "code", "pre", "blockquote",
    "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "table", "thead",
    "tbody", "tr", "th", "td", "img", "details", "summary", "span", "div",
    "sup", "sub", "kbd", "dl", "dt", "dd",
}


def sanitize_markdown(markdown_text: str) -> str:
    """Strip raw HTML from markdown while keeping safe inline tags.

    The frontend renders markdown with rehype-sanitize as the primary defence;
    this backend pass removes obviously dangerous constructs before storage or
    export so that generated files are safe in other renderers too.
    """
    text = markdown_text

    # Remove script/style/iframe blocks entirely.
    text = re.sub(r"(?is)<(script|style|iframe|object|embed)[^>]*>.*?</\1\s*>", "", text)
    text = re.sub(r"(?is)<(script|style|iframe|object|embed)[^>]*/?>", "", text)

    # Neutralise javascript: URLs.
    text = re.sub(r"(?i)(\]\()\s*javascript:", r"\1#", text)
    text = re.sub(r"(?i)(href|src)\s*=\s*['\"]\s*javascript:", r"\1=\"#", text)

    def _tag_replacer(match: re.Match[str]) -> str:
        tag = match.group(1).lower()
        raw_tag = match.group(0)
        if tag not in _ALLOWED_TAGS:
            return html.escape(raw_tag)
        # Even allowed tags must not carry event handlers or javascript: URLs.
        cleaned = re.sub(r"""(?i)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)""", "", raw_tag)
        cleaned = re.sub(r"""(?i)\s+(href|src)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)""", lambda m: "" if "javascript:" in m.group(2).lower() else m.group(0), cleaned)
        return cleaned

    return re.sub(r"(?i)<(/?[a-z][a-z0-9]*)(\s[^>]*)?>", _tag_replacer, text)


def mask_secret(value: str, *, visible: int = 4) -> str:
    """Mask an API key for display."""
    if not value:
        return ""
    if len(value) <= visible:
        return "*" * len(value)
    return value[:visible] + "*" * max(4, len(value) - visible - 2) + value[-2:]
