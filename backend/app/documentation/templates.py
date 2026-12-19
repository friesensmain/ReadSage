"""Professional README template library.

Each template is a distinct structural/presentational specification — section
hierarchy, recommended content, badge placement, table of contents behaviour,
example style and formatting conventions. Templates never carry repository
content themselves; the generator passes them to the skill pipeline as the
structure to follow, and switching templates re-renders existing section
content without regenerating it.
"""

from __future__ import annotations

import re
from typing import Any

TEMPLATES: list[dict[str, Any]] = [
    {
        "id": "minimal",
        "name": "Minimal",
        "tagline": "Only what a reader needs to install and run the project.",
        "best_for": ["Small utilities", "Internal scripts", "Early-stage prototypes"],
        "structure": ["title", "description", "installation", "usage", "license"],
        "optional_sections": ["requirements", "testing", "contributing"],
        "excluded_sections": ["badges", "screenshots", "acknowledgements", "architecture", "deployment"],
        "badge_placement": "none",
        "toc": "none",
        "examples": "single",
        "conventions": [
            "Sentence-case H2 headings",
            "One short paragraph per section; no bullet padding",
            "Single fenced code block per command sequence",
        ],
    },
    {
        "id": "professional-open-source",
        "name": "Professional Open Source",
        "tagline": "Complete community-facing README with badges, usage and contribution paths.",
        "best_for": ["Libraries and tools published publicly", "Projects accepting external contributions"],
        "structure": [
            "title", "description", "badges", "features", "tech_stack", "installation", "usage",
            "configuration", "api", "testing", "contributing", "security", "license", "acknowledgements",
        ],
        "optional_sections": ["screenshots", "architecture", "structure", "deployment", "examples"],
        "excluded_sections": [],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "multiple",
        "conventions": [
            "Title-case H2 headings",
            "Inline status badges below the title, separated by spaces (no badge rows)",
            "Table of contents immediately after the intro paragraph",
            "Relative links to CONTRIBUTING.md, SECURITY.md and LICENSE",
        ],
    },
    {
        "id": "developer-tool",
        "name": "Developer Tool",
        "tagline": "Command-forward layout for CLIs, SDKs and build tooling.",
        "best_for": ["CLI tools", "Build tools", "Developer utilities"],
        "structure": [
            "title", "description", "badges", "features", "requirements", "installation", "usage",
            "examples", "configuration", "architecture", "api", "contributing", "license",
        ],
        "optional_sections": ["env_vars", "testing", "deployment"],
        "excluded_sections": ["screenshots", "acknowledgements"],
        "badge_placement": "below-title",
        "toc": "sidebar-list",
        "examples": "multiple",
        "conventions": [
            "Sentence-case H2 headings",
            "Every command in a separate fenced block with a `bash` or `sh` language tag",
            "Show the primary command before any explanation in Usage",
            "Group examples under H3 headings",
        ],
    },
    {
        "id": "saas-product",
        "name": "SaaS Product",
        "tagline": "Product-oriented overview with screenshots, configuration and deployment.",
        "best_for": ["Web applications", "Hosted products with self-hosting instructions"],
        "structure": [
            "title", "description", "screenshots", "features", "architecture", "tech_stack",
            "requirements", "installation", "configuration", "env_vars", "usage", "deployment",
            "security", "license",
        ],
        "optional_sections": ["api", "testing", "contributing"],
        "excluded_sections": ["acknowledgements"],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "single",
        "conventions": [
            "Title-case H2 headings",
            "Features as a tight bulleted list with bold lead-ins",
            "Screenshots placed before Features when image assets exist",
            "Environment variables in a table with Name, Required, Description",
        ],
    },
    {
        "id": "cli-application",
        "name": "CLI Application",
        "tagline": "Command reference first: install, run, options, configuration.",
        "best_for": ["Terminal applications", "Task runners", "Developer CLIs"],
        "structure": [
            "title", "description", "badges", "features", "installation", "usage", "examples",
            "configuration", "env_vars", "contributing", "license",
        ],
        "optional_sections": ["requirements", "testing"],
        "excluded_sections": ["screenshots", "deployment", "architecture"],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "multiple",
        "conventions": [
            "Sentence-case H2 headings",
            "One fenced `bash` block per command",
            "Examples grouped by task under H3 headings",
            "Options documented in a table with Flag, Description",
        ],
    },
    {
        "id": "api-backend",
        "name": "API / Backend",
        "tagline": "Endpoint-aware structure for services and REST/GraphQL backends.",
        "best_for": ["HTTP services", "Microservices", "Backend APIs"],
        "structure": [
            "title", "description", "badges", "features", "architecture", "tech_stack",
            "requirements", "installation", "configuration", "env_vars", "api", "examples",
            "testing", "deployment", "security", "license",
        ],
        "optional_sections": ["structure", "contributing"],
        "excluded_sections": ["screenshots", "acknowledgements"],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "multiple",
        "conventions": [
            "Title-case H2 headings",
            "API Reference as an H2 with one H3 per endpoint",
            "Requests and responses in separate fenced `http` or `json` blocks",
            "Environment variables in a table with Name, Required, Description",
        ],
    },
    {
        "id": "frontend-application",
        "name": "Frontend Application",
        "tagline": "Screenshot-first README for single-page and client applications.",
        "best_for": ["React/Vue/Svelte apps", "Single-page applications", "Dashboards"],
        "structure": [
            "title", "description", "screenshots", "features", "tech_stack", "requirements",
            "installation", "configuration", "env_vars", "usage", "structure", "testing",
            "deployment", "contributing", "license",
        ],
        "optional_sections": ["api", "architecture"],
        "excluded_sections": ["acknowledgements"],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "single",
        "conventions": [
            "Sentence-case H2 headings",
            "Screenshots immediately after the description",
            "Scripts table with Script, Description",
            "Environment variables use the VITE_/PUBLIC_/NEXT_PUBLIC_ prefixes found in the project",
        ],
    },
    {
        "id": "python-package",
        "name": "Python Package",
        "tagline": "Packaging-aware README: install from PyPI or source, import, configure.",
        "best_for": ["Installable Python libraries", "PyPI packages"],
        "structure": [
            "title", "description", "badges", "features", "requirements", "installation",
            "usage", "api", "configuration", "contributing", "license",
        ],
        "optional_sections": ["examples", "testing", "env_vars"],
        "excluded_sections": ["screenshots", "deployment"],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "multiple",
        "conventions": [
            "Sentence-case H2 headings",
            "Install commands tagged `bash`; Python snippets tagged `python`",
            "Use the package name and extras exactly as declared in pyproject.toml",
            "Quickstart in the first Usage block under 15 lines",
        ],
    },
    {
        "id": "js-ts-package",
        "name": "JavaScript / TypeScript Package",
        "tagline": "npm-ecosystem layout with import examples and script reference.",
        "best_for": ["npm packages", "TypeScript libraries", "Monorepo packages"],
        "structure": [
            "title", "description", "badges", "features", "requirements", "installation",
            "usage", "api", "examples", "contributing", "license",
        ],
        "optional_sections": ["configuration", "testing", "structure"],
        "excluded_sections": ["screenshots", "deployment", "acknowledgements"],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "multiple",
        "conventions": [
            "Sentence-case H2 headings",
            "Install commands tagged `bash`; code tagged `ts` or `js` matching the package language",
            "Use the package manager detected in the repo consistently",
            "Show ESM import syntax unless the manifest declares CommonJS only",
        ],
    },
    {
        "id": "full-stack",
        "name": "Full-Stack Application",
        "tagline": "Frontend + backend + deployment narrative for complete applications.",
        "best_for": ["Monorepos", "Frontend and backend in one repository", "Starters"],
        "structure": [
            "title", "description", "screenshots", "features", "architecture", "tech_stack",
            "requirements", "installation", "configuration", "env_vars", "usage", "structure",
            "api", "testing", "deployment", "contributing", "security", "license",
        ],
        "optional_sections": ["examples", "acknowledgements"],
        "excluded_sections": [],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "multiple",
        "conventions": [
            "Title-case H2 headings",
            "Architecture describes each app/package and how they connect",
            "Separate install and run instructions per component when there are multiple package managers",
            "Environment variables grouped by component in tables",
        ],
    },
    {
        "id": "library-sdk",
        "name": "Library / SDK",
        "tagline": "API-surface reference with examples and integration guidance.",
        "best_for": ["Client SDKs", "Frameworks", "Shared libraries"],
        "structure": [
            "title", "description", "badges", "features", "installation", "usage", "examples",
            "api", "requirements", "testing", "contributing", "license",
        ],
        "optional_sections": ["configuration", "architecture", "env_vars"],
        "excluded_sections": ["screenshots", "deployment"],
        "badge_placement": "below-title",
        "toc": "sidebar-list",
        "examples": "multiple",
        "conventions": [
            "Sentence-case H2 headings",
            "API section lists public symbols grouped under H3 headings",
            "Every example is a complete, runnable snippet",
            "Compatibility and requirements stated only from manifest data",
        ],
    },
    {
        "id": "mobile-application",
        "name": "Mobile Application",
        "tagline": "Screenshots, platform requirements, build and release guidance.",
        "best_for": ["Flutter", "React Native", "Native iOS/Android apps"],
        "structure": [
            "title", "description", "screenshots", "features", "tech_stack", "requirements",
            "installation", "configuration", "env_vars", "usage", "structure", "testing",
            "deployment", "contributing", "license",
        ],
        "optional_sections": ["api", "architecture"],
        "excluded_sections": ["acknowledgements"],
        "badge_placement": "below-title",
        "toc": "after-intro",
        "examples": "single",
        "conventions": [
            "Sentence-case H2 headings",
            "Platform requirements listed per platform (iOS, Android) only when configured",
            "Screenshots in a compact two-column HTML table or stacked images",
            "Build and store release steps come from actual configuration files",
        ],
    },
]

TEMPLATES_BY_ID: dict[str, dict[str, Any]] = {t["id"]: t for t in TEMPLATES}
DEFAULT_TEMPLATE = "professional-open-source"


def get_template(template_id: str | None) -> dict[str, Any]:
    if template_id and template_id in TEMPLATES_BY_ID:
        return TEMPLATES_BY_ID[template_id]
    return TEMPLATES_BY_ID[DEFAULT_TEMPLATE]


# ---------------------------------------------------------------------------
# Preview rendering (illustrative sample content, clearly labelled)
# ---------------------------------------------------------------------------

_SAMPLE_SECTIONS: dict[str, str] = {
    "title": "# Acme Notes\n",
    "description": "A sample project description that states what the project does and who it is for. In a generated document this is derived from manifests and repository evidence, never invented.",
    "badges": "[![build](https://img.shields.io/badge/build-passing-brightgreen)](#) [![license](https://img.shields.io/badge/license-MIT-blue)](#)",
    "screenshots": "![Acme Notes screenshot](docs/screenshot.png)\n\n*Screenshot caption (included only when image assets exist).*",
    "features": "- **Fast capture** — create notes from the command line or web UI.\n- **Full-text search** — find notes by title or content.\n- **Markdown export** — write notes to portable files.",
    "tech_stack": "| Layer | Technology |\n| --- | --- |\n| Language | TypeScript |\n| Framework | React, Fastify |\n| Package manager | pnpm |",
    "architecture": "Acme Notes is split into a `web` frontend and an `api` service. The frontend calls the API over HTTP; both read configuration from environment variables.",
    "requirements": "- Node.js 20 or newer (from `package.json` `engines`)\n- pnpm 9 (from `packageManager`)",
    "installation": "```bash\npnpm install\n```\n\nWith Docker:\n\n```bash\ndocker compose up --build\n```",
    "configuration": "Configuration lives in `.env` (see `.env.example`). Copy the example file and adjust values before first run.",
    "env_vars": "| Variable | Required | Description |\n| --- | --- | --- |\n| `DATABASE_URL` | Yes | Connection string for the database |\n| `PORT` | No | HTTP port (default `3000`) |",
    "usage": "```bash\npnpm dev\n```\n\nOpen `http://localhost:3000` after the dev server starts.",
    "examples": "### Create a note\n\n```bash\nacme notes create \"Shopping list\"\n```\n\n### Search notes\n\n```bash\nacme notes search \"shopping\"\n```",
    "api": "### `GET /notes`\n\nReturns all notes.\n\n```http\nGET /notes HTTP/1.1\n```\n\n```json\n[{ \"id\": \"n_1\", \"title\": \"Shopping list\" }]\n```",
    "structure": "```text\nacme-notes/\n  src/        application source\n  tests/      automated tests\n  docs/       project documentation\n```",
    "testing": "```bash\npnpm test\n```",
    "deployment": "The repository includes a `Dockerfile`; build and push it with your registry of choice. CI runs on every push to the default branch.",
    "contributing": "Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.",
    "security": "Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Do not open public issues for security reports.",
    "license": "Released under the MIT License. See [LICENSE](LICENSE) for details.",
    "acknowledgements": "Thanks to the open-source projects listed in the dependency manifests.",
}

def _heading(title: str, level: int = 2) -> str:
    return f"{'#' * level} {title}"


def _toc_for(sections: list[str]) -> str:
    from app.documentation.sections import README_SECTIONS

    lines = ["## Table of Contents", ""]
    for sid in sections:
        info = README_SECTIONS.get(sid, {})
        title = info.get("title")
        level = info.get("level", 2)
        if not title or sid in {"title", "description", "badges", "screenshots"} or level < 2:
            continue
        anchor = re.sub(r"[^a-z0-9 -]", "", title.lower()).strip().replace(" ", "-")
        lines.append(f"- [{title}](#{anchor})")
    return "\n".join(lines)


def render_template_preview(template_id: str, project_name: str = "Acme Notes") -> str:
    """Render an illustrative preview of a template with clearly sample content."""
    template = get_template(template_id)
    from app.documentation.sections import DOC_TYPES, README_SECTIONS

    sections: list[str] = list(template["structure"])
    # Interleave optional sections after their natural neighbours for the preview.
    for optional in template.get("optional_sections", []):
        if optional in template.get("excluded_sections", []):
            continue
        if optional in sections:
            continue
        order = DOC_TYPES["readme"]["sections"]
        if optional in order:
            idx = order.index(optional)
            insert_at = len(sections)
            for pos, existing in enumerate(sections):
                if existing in order and order.index(existing) > idx:
                    insert_at = pos
                    break
            sections.insert(insert_at, optional)

    blocks: list[str] = ["<!-- ReadSage template preview. Sample content for illustration only. -->"]
    toc_inserted = False
    toc = _toc_for(sections)
    for sid in sections:
        if sid == "title":
            blocks.append(f"# {project_name}")
            if template["toc"] == "none":
                pass
            continue
        if sid == "description":
            blocks.append(_SAMPLE_SECTIONS["description"])
            continue
        if sid == "badges":
            if template["badge_placement"] != "none":
                blocks.append(_SAMPLE_SECTIONS["badges"])
            if template["toc"] == "after-intro" and not toc_inserted:
                blocks.append(toc)
                toc_inserted = True
            continue
        if not toc_inserted and template["toc"] == "after-intro":
            blocks.append(toc)
            toc_inserted = True
        title = README_SECTIONS.get(sid, {}).get("title") or sid.replace("_", " ").title()
        blocks.append(_heading(title) + "\n\n" + _SAMPLE_SECTIONS.get(sid, ""))

    markdown = "\n\n".join(blocks).rstrip() + "\n"
    return markdown


def list_templates() -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for t in TEMPLATES:
        result.append(
            {
                **t,
                "recommended_content": {
                    sid: __import__("app.documentation.sections", fromlist=["README_SECTIONS"]).README_SECTIONS[sid]["purpose"]
                    for sid in t["structure"]
                    if sid != "title"
                },
                "preview_markdown": render_template_preview(t["id"]),
            }
        )
    return result
