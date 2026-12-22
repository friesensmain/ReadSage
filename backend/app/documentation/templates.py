"""Professional README template library.

Each template is a distinct structural/presentational specification — section
hierarchy, recommended content, badge placement, table of contents behaviour,
example style, formatting conventions and editorial guidelines. Templates never
carry repository content themselves; the generator passes them to the skill
pipeline as the structure to follow, and switching templates re-renders existing
section content without regenerating it.
"""

from __future__ import annotations

import re
from typing import Any

TEMPLATES: list[dict[str, Any]] = [
    {
        "id": "minimal",
        "name": "Minimal",
        "tagline": "A short, no-nonsense README that gets a reader from clone to running in under a minute.",
        "best_for": ["Small utilities", "Internal scripts", "Early-stage prototypes"],
        "structure": ["title", "description", "installation", "usage", "license"],
        "optional_sections": ["requirements", "testing", "contributing"],
        "excluded_sections": ["badges", "screenshots", "acknowledgements", "architecture", "deployment"],
        "badge_placement": "none",
        "toc": "none",
        "examples": "single",
        "conventions": [
            "Sentence-case H2 headings",
            "One short paragraph per section; no bullet padding or marketing prose",
            "Single fenced code block per command sequence",
            "No badges, table of contents or decorative separators",
            "Keep the whole document under roughly 150 lines unless evidence requires more",
        ],
        "guidelines": [
            "State what the project does in one or two sentences directly below the title.",
            "Show the exact install command and the single most useful run command.",
            "Mention tests, contributing or requirements only when the repository proves they exist.",
            "Stop once the reader can install and run the project; omit sections without evidence.",
        ],
    },
    {
        "id": "professional-open-source",
        "name": "Professional Open Source",
        "tagline": "The complete community-facing README: clear overview, badges, usage, contribution paths and license.",
        "best_for": ["Libraries and tools published publicly", "Projects accepting external contributions", "Long-lived open-source repositories"],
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
            "Inline status badges below the title, separated by spaces (no badge rows or HTML tables)",
            "Table of contents immediately after the intro paragraph and kept in sync with final H2 headings",
            "Relative links to CONTRIBUTING.md, SECURITY.md and LICENSE only when those files exist",
            "Features as concise bullets with bold lead-ins; no superlatives",
            "Code fences always carry a language tag and runnable commands use the detected package manager",
        ],
        "guidelines": [
            "Open with a one-line tagline followed by a factual two-to-three sentence overview.",
            "Order sections so a new contributor can understand, install, run and then contribute.",
            "Include only template sections that repository evidence supports; omit the rest silently.",
            "Keep the contribution and security sections short and link to the dedicated files.",
            "State the detected SPDX license exactly; never invent a license when none exists.",
        ],
    },
    {
        "id": "developer-tool",
        "name": "Developer Tool",
        "tagline": "Command-forward documentation for CLIs, SDKs and build tooling, with copy-paste workflows up front.",
        "best_for": ["CLI tools", "Build tools", "Developer utilities", "Code generators and linters"],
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
            "Every command in its own fenced block tagged `bash` or `sh`",
            "Show the primary command before any explanation in Usage",
            "Group realistic workflows under H3 headings (one task per example)",
            "Document flags and options in a table with Flag, Description and Default when known",
            "Call out required runtime versions before the first install command",
        ],
        "guidelines": [
            "Lead with the problem the tool solves and the shortest command that demonstrates it.",
            "Prefer real, tested commands from package scripts or manifest entry points over placeholders.",
            "Explain configuration after the reader has a working command, not before.",
            "Use the architecture section only when the repository has more than one meaningful module.",
            "Never document flags or subcommands that cannot be traced to source or help output.",
        ],
    },
    {
        "id": "saas-product",
        "name": "SaaS Product",
        "tagline": "Product-led overview for web apps and hosted services, covering screenshots, configuration and deployment.",
        "best_for": ["Web applications", "Hosted products with self-hosting instructions", "Customer-facing dashboards"],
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
            "Features as a tight bulleted list with bold lead-ins that describe user outcomes",
            "Screenshots placed before Features and included only when image assets exist",
            "Environment variables in a table with Name, Required, Description and a safe example value",
            "Configuration steps ordered from local development to production deployment",
            "Security notes describe implemented controls only; no absolute guarantees",
        ],
        "guidelines": [
            "Describe the product in terms of who uses it and which workflow it improves.",
            "Keep installation and configuration distinct: install first, then configure services.",
            "List every environment variable shown in example files and group related variables together.",
            "Use deployment instructions only from Dockerfiles, compose files, CI or platform configs that exist.",
            "Link to the API section only when routes or an OpenAPI specification were detected.",
        ],
    },
    {
        "id": "cli-application",
        "name": "CLI Application",
        "tagline": "Terminal-first documentation: install, run, options and configuration, with a command reference readers can scan.",
        "best_for": ["Terminal applications", "Task runners", "Developer CLIs", "Shell scripts with subcommands"],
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
            "One fenced `bash` block per command; avoid mixing several unrelated commands in one block",
            "Examples grouped by task under H3 headings",
            "Options documented in a table with Flag, Description and Default when known",
            "Show the executable name exactly as declared by the package or script entry point",
            "Configuration file formats and precedence rules only when visible in code",
        ],
        "guidelines": [
            "Put the primary invocation directly under Usage before explaining every flag.",
            "Show a realistic end-to-end example that a first-time user can copy and run.",
            "Document global flags once and subcommand-specific flags near their subcommand.",
            "Keep the focus on the terminal; do not add web screenshots or architecture sections.",
            "Mention exit codes, output formats or config precedence only when evidenced in source.",
        ],
    },
    {
        "id": "api-backend",
        "name": "API / Backend",
        "tagline": "Endpoint-aware structure for HTTP services and backends, from architecture and configuration to request examples.",
        "best_for": ["HTTP services", "Microservices", "Backend APIs", "REST and GraphQL servers"],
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
            "API Reference as an H2 with one H3 per endpoint or endpoint group",
            "Requests and responses in separate fenced `http` or `json` blocks",
            "Environment variables in a table with Name, Required, Description and a safe default",
            "Authentication and error envelopes documented only when visible in code or specs",
            "Every endpoint matches the detected HTTP method and path exactly",
        ],
        "guidelines": [
            "Explain the service boundary and main components before listing endpoints.",
            "Document only routes found in source or an OpenAPI specification; never invent endpoints or fields.",
            "Derive example requests from real paths and visible parameters; never fabricate response payloads.",
            "State the local run command and how configuration is supplied before deployment notes.",
            "Use the security section for evidenced controls, secret handling and reporting guidance only.",
        ],
    },
    {
        "id": "frontend-application",
        "name": "Frontend Application",
        "tagline": "Screenshot-first README for single-page and client applications, with scripts, environment and structure at a glance.",
        "best_for": ["React/Vue/Svelte apps", "Single-page applications", "Dashboards and client portals"],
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
            "Screenshots immediately after the description, only when image assets exist",
            "Scripts table with Script and Description using the detected package manager",
            "Environment variables use the client-side prefixes found in the project (for example VITE_, NEXT_PUBLIC_)",
            "Project structure tree highlights only meaningful directories and files",
            "Deployment steps reflect actual build scripts and hosting configuration files",
        ],
        "guidelines": [
            "Tell the reader what the interface does and which stack renders it in the opening paragraph.",
            "Put the install, dev and build commands near the top so the app runs quickly.",
            "Document environment variables with the exact names found in source or example files.",
            "Mention backend API integration only when the repository contains API calls or specs.",
            "Keep component-level detail out unless the repository documents a public component API.",
        ],
    },
    {
        "id": "python-package",
        "name": "Python Package",
        "tagline": "Packaging-aware README for Python libraries: install from PyPI or source, import, configure and contribute.",
        "best_for": ["Installable Python libraries", "PyPI packages", "Reusable Python modules"],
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
            "Use the package name and extras exactly as declared in pyproject.toml or setup metadata",
            "Quickstart in the first Usage block under 15 lines",
            "Show the supported Python version from requires-python or classifiers",
            "Document public classes and functions only when they are importable from the package",
        ],
        "guidelines": [
            "Explain what the package provides and a minimal import example before installation details.",
            "Prefer `pip install -e .` for source checkouts and only claim PyPI install when package metadata supports it.",
            "List runtime requirements from manifest data rather than guessing version ranges.",
            "Keep the API section focused on public symbols with short, runnable examples.",
            "Mention tests only when a test suite and runner are detected.",
        ],
    },
    {
        "id": "js-ts-package",
        "name": "JavaScript / TypeScript Package",
        "tagline": "npm-ecosystem layout with import examples, API surface and script reference for JS and TS packages.",
        "best_for": ["npm packages", "TypeScript libraries", "Monorepo packages", "Shared JS utilities"],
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
            "Use the package manager detected in the repo consistently (npm, pnpm, yarn or bun)",
            "Show ESM import syntax unless the manifest declares CommonJS only",
            "Declare the minimum Node.js version from engines when present",
            "Examples show the smallest complete import-and-call snippet",
        ],
        "guidelines": [
            "State the package's purpose and primary export in the first two sentences.",
            "Use the exact package name from package.json in import examples.",
            "Document each public export briefly and link to more complete examples where useful.",
            "Describe build, test and publish scripts only when they exist in package.json.",
            "Do not claim registry publication or compatibility that manifests do not support.",
        ],
    },
    {
        "id": "full-stack",
        "name": "Full-Stack Application",
        "tagline": "End-to-end documentation for repositories that combine frontend, backend, data and deployment in one place.",
        "best_for": ["Monorepos", "Frontend and backend in one repository", "Starter templates", "Full-stack demos"],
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
            "Architecture describes each app or package and how they connect using evidenced imports, routes or config",
            "Separate install and run instructions per component when there are multiple package managers",
            "Environment variables grouped by component in tables",
            "Project structure maps top-level directories to their responsibilities",
            "Root-level commands are distinguished from per-component commands",
        ],
        "guidelines": [
            "Open with the user-facing capability and a compact map of the repository's main parts.",
            "Give a single quick-start path for local development, then per-component details.",
            "Show how the frontend reaches the backend only when code or configuration demonstrates it.",
            "Document the API surface from detected routes or specifications, not from assumptions.",
            "Include deployment and security notes only when the repository contains supporting files.",
        ],
    },
    {
        "id": "library-sdk",
        "name": "Library / SDK",
        "tagline": "API-surface reference with complete examples and integration guidance for client SDKs, frameworks and shared libraries.",
        "best_for": ["Client SDKs", "Frameworks", "Shared libraries", "Plugin APIs"],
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
            "Every example is a complete, runnable snippet with imports included",
            "Compatibility and requirements stated only from manifest data",
            "Use the language of the library for code blocks and keep identifiers verbatim",
            "Configuration options grouped by concern rather than listed alphabetically",
        ],
        "guidelines": [
            "Explain the integration problem the library solves and its main abstraction in the intro.",
            "Show the most common integration path first, then advanced examples under Examples.",
            "Group public API entries by module or class and note required arguments.",
            "Avoid internal helpers, private symbols and undocumented behaviour.",
            "Mention runtime compatibility, peer dependencies and version constraints from manifests.",
        ],
    },
    {
        "id": "mobile-application",
        "name": "Mobile Application",
        "tagline": "Screenshots, platform requirements, build and release guidance for iOS, Android and cross-platform apps.",
        "best_for": ["Flutter", "React Native", "Native iOS/Android apps", "Mobile starter projects"],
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
            "Environment variables and build flavours use the exact names found in project configuration",
            "Project structure highlights platform folders, shared code and assets",
        ],
        "guidelines": [
            "Describe the app, its target platforms and the main user flow in the opening paragraph.",
            "Put prerequisites and the first run command before platform-specific details.",
            "Document signing, build variants and store release only when config files show them.",
            "Include screenshots only when image assets exist in the repository.",
            "Keep API and architecture sections optional and evidence-driven.",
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
    from app.documentation.sections import README_SECTIONS

    result: list[dict[str, Any]] = []
    for t in TEMPLATES:
        result.append(
            {
                **t,
                "recommended_content": {
                    sid: README_SECTIONS[sid]["purpose"]
                    for sid in t["structure"]
                    if sid != "title"
                },
                "preview_markdown": render_template_preview(t["id"]),
            }
        )
    return result
