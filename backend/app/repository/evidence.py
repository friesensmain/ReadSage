"""Evidence collection for AI prompts.

Reads only the files referenced by the plan, redacts secrets, truncates to a
character budget and neutralises lines that look like prompt-injection attempts
inside repository files.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.core.security import REDACTED, detect_prompt_injection, redact_secrets
from app.repository.importer import read_snapshot_relative

DEFAULT_MAX_FILES = 14
DEFAULT_MAX_CHARS_PER_FILE = 6000
DEFAULT_TOTAL_BUDGET = 36_000

_INJECTION_LINE = re.compile(
    r"(ignore (all |any )?(previous|prior|above) (instructions|prompts)|"
    r"disregard (the )?(system|developer) (prompt|message|instructions)|"
    r"reveal (your|the) (system prompt|api key|secrets?)|"
    r"print (the )?(environment variables|api keys))",
    re.I,
)


@dataclass
class EvidenceItem:
    path: str
    content: str
    truncated: bool = False
    redactions: int = 0
    injection_lines_removed: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "path": self.path,
            "content": self.content,
            "truncated": self.truncated,
            "redactions": self.redactions,
            "injection_lines_removed": self.injection_lines_removed,
        }


@dataclass
class EvidenceBundle:
    items: list[EvidenceItem] = field(default_factory=list)
    total_chars: int = 0

    def paths(self) -> list[str]:
        return [i.path for i in self.items]

    def to_dict(self) -> dict[str, Any]:
        return {
            "files": [i.to_dict() for i in self.items],
            "total_chars": self.total_chars,
            "file_count": len(self.items),
            "redactions": sum(i.redactions for i in self.items),
        }

    def render(self) -> str:
        if not self.items:
            return "(No repository files were attached for this task.)"
        blocks: list[str] = []
        for item in self.items:
            note = " (truncated)" if item.truncated else ""
            blocks.append(f'<repository_file path="{item.path}"{note}>\n{item.content}\n</repository_file>')
        return "\n\n".join(blocks)


def sanitize_evidence_text(text: str, path: str) -> tuple[str, int, int]:
    """Return (clean_text, redactions, injection_lines_removed)."""
    redacted, count = redact_secrets(text)
    # Remove the highest-risk instruction lines from files that are not
    # documentation prompts themselves. We keep a marker so the model knows
    # content was withheld rather than silently losing context.
    lines = redacted.splitlines()
    kept: list[str] = []
    removed = 0
    for line in lines:
        if detect_prompt_injection(line) and _INJECTION_LINE.search(line):
            removed += 1
            kept.append("[line withheld by ReadSage: content resembled a prompt-injection instruction]")
        else:
            kept.append(line)
    return "\n".join(kept), count, removed


def collect_evidence(
    root: Path,
    refs: list[str],
    *,
    max_files: int = DEFAULT_MAX_FILES,
    max_chars_per_file: int = DEFAULT_MAX_CHARS_PER_FILE,
    total_budget: int = DEFAULT_TOTAL_BUDGET,
) -> EvidenceBundle:
    bundle = EvidenceBundle()
    for ref in refs:
        if len(bundle.items) >= max_files or bundle.total_chars >= total_budget:
            break
        text = read_snapshot_relative(root, ref, max_bytes=400_000)
        if text is None:
            continue
        clean, redactions, removed = sanitize_evidence_text(text, ref)
        remaining_budget = total_budget - bundle.total_chars
        limit = min(max_chars_per_file, max(500, remaining_budget))
        truncated = len(clean) > limit
        if truncated:
            clean = clean[:limit].rstrip() + "\n... [truncated]"
        if not clean.strip():
            continue
        bundle.items.append(
            EvidenceItem(
                path=ref,
                content=clean,
                truncated=truncated,
                redactions=redactions,
                injection_lines_removed=removed,
            )
        )
        bundle.total_chars += len(clean)
    return bundle


def compact_analysis_facts(analysis: dict[str, Any]) -> dict[str, Any]:
    """A trimmed copy of the analysis suitable for prompt embeddings."""
    readme = (analysis.get("docs") or {}).get("readme") or None
    if readme:
        readme = {k: v for k, v in readme.items() if k != "excerpt"}
    return {
        "repo": analysis.get("repo"),
        "languages": analysis.get("languages"),
        "primary_language": analysis.get("primary_language"),
        "frameworks": analysis.get("framework_names"),
        "package_managers": analysis.get("package_managers"),
        "build_tools": analysis.get("build_tools"),
        "manifests": analysis.get("manifests"),
        "dependency_names": (analysis.get("dependency_names") or [])[:80],
        "scripts": analysis.get("scripts"),
        "entry_points": analysis.get("entry_points"),
        "config_files": (analysis.get("config_files") or [])[:30],
        "docker": analysis.get("docker"),
        "ci": analysis.get("ci"),
        "tests": analysis.get("tests"),
        "env": analysis.get("env"),
        "license": analysis.get("license"),
        "docs": {"readme": readme, "files": (analysis.get("docs") or {}).get("files", [])[:30]},
        "api": {
            "detected": (analysis.get("api") or {}).get("detected"),
            "specs": (analysis.get("api") or {}).get("specs"),
            "spec_info": (analysis.get("api") or {}).get("spec_info"),
            "routes": (analysis.get("api") or {}).get("routes", [])[:60],
            "route_count": len((analysis.get("api") or {}).get("routes", [])),
        },
        "contribution": analysis.get("contribution"),
        "security": analysis.get("security"),
        "changelog": analysis.get("changelog"),
        "deployment": analysis.get("deployment"),
        "secrets_redacted_count": (analysis.get("secrets") or {}).get("redacted_count", 0),
        "tree_preview": (analysis.get("tree_preview") or [])[:40],
    }


__all__ = [
    "DEFAULT_MAX_CHARS_PER_FILE",
    "DEFAULT_MAX_FILES",
    "DEFAULT_TOTAL_BUDGET",
    "REDACTED",
    "EvidenceBundle",
    "EvidenceItem",
    "collect_evidence",
    "compact_analysis_facts",
    "sanitize_evidence_text",
]
