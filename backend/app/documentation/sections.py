"""Canonical README sections and supported documentation types."""

from __future__ import annotations

from typing import Any

# Each section: id, title, purpose, evidence needed, and whether a project
# without supporting evidence should omit it.
README_SECTIONS: dict[str, dict[str, Any]] = {
    "title": {"title": None, "purpose": "Project name as the document H1.", "evidence": "manifest name or repository name", "requires_evidence": True, "level": 1},
    "description": {"title": "Description", "purpose": "Short, factual statement of what the project is and who it is for.", "evidence": "manifest description, package metadata, source semantics", "requires_evidence": True, "level": 2},
    "badges": {"title": None, "purpose": "Status badges that link to real services only when that service is configured in the repository.", "evidence": "CI workflows, published package config, license", "requires_evidence": True, "level": 2},
    "screenshots": {"title": "Screenshots", "purpose": "Visual previews when image assets exist in the repository.", "evidence": "existing image files under docs/ or assets/", "requires_evidence": True, "level": 2},
    "features": {"title": "Features", "purpose": "Concrete capabilities evidenced by source code, routes, CLI commands or docs.", "evidence": "source modules, routes, CLI arg parsers, existing docs", "requires_evidence": True, "level": 2},
    "tech_stack": {"title": "Tech Stack", "purpose": "Languages, frameworks and tooling declared in the repository.", "evidence": "languages, manifests, dependency names", "requires_evidence": True, "level": 2},
    "architecture": {"title": "Architecture", "purpose": "How the main components are organised and interact.", "evidence": "directory structure, entry points, docker services", "requires_evidence": True, "level": 2},
    "requirements": {"title": "Requirements", "purpose": "Runtime versions and system prerequisites declared in the project.", "evidence": "engines, requires-python, tool-versions, docs", "requires_evidence": True, "level": 2},
    "installation": {"title": "Installation", "purpose": "Steps to obtain and install the project using the detected package manager or container tooling.", "evidence": "package managers, manifests, lockfiles, Dockerfiles", "requires_evidence": True, "level": 2},
    "configuration": {"title": "Configuration", "purpose": "How to configure the application after installation.", "evidence": "config files, settings modules, env examples", "requires_evidence": True, "level": 2},
    "env_vars": {"title": "Environment Variables", "purpose": "Environment variables with their purpose and default/example values.", "evidence": ".env.example and env references in code", "requires_evidence": True, "level": 2},
    "usage": {"title": "Usage", "purpose": "How to run the project and use its primary entry points.", "evidence": "scripts, entry points, CLI definitions, README existing usage", "requires_evidence": True, "level": 2},
    "examples": {"title": "Examples", "purpose": "Concrete usage examples grounded in real commands or routes.", "evidence": "scripts, routes, tests", "requires_evidence": True, "level": 2},
    "api": {"title": "API Reference", "purpose": "Endpoints or public interfaces documented from detected routes or specs.", "evidence": "route definitions, OpenAPI specs", "requires_evidence": True, "level": 2},
    "structure": {"title": "Project Structure", "purpose": "Directory map to help readers navigate the repository.", "evidence": "top-level directories and key files", "requires_evidence": True, "level": 2},
    "testing": {"title": "Testing", "purpose": "How to run the test suite.", "evidence": "test frameworks, test directories, scripts", "requires_evidence": True, "level": 2},
    "deployment": {"title": "Deployment", "purpose": "How the project can be deployed using configuration that exists in the repository.", "evidence": "Docker, CI/CD, deploy config", "requires_evidence": True, "level": 2},
    "contributing": {"title": "Contributing", "purpose": "How to contribute, pointing to CONTRIBUTING.md when present.", "evidence": "CONTRIBUTING.md or contributing section in README", "requires_evidence": False, "level": 2},
    "security": {"title": "Security", "purpose": "How to report vulnerabilities, pointing to SECURITY.md when present.", "evidence": "SECURITY.md or security policy", "requires_evidence": False, "level": 2},
    "license": {"title": "License", "purpose": "License statement strictly matching the detected license file or manifest field.", "evidence": "LICENSE file, manifest license field", "requires_evidence": True, "level": 2},
    "acknowledgements": {"title": "Acknowledgements", "purpose": "Credits only when the repository references third-party projects or people.", "evidence": "existing README, NOTICE files", "requires_evidence": True, "level": 2},
}

SECTION_ORDER: list[str] = list(README_SECTIONS.keys())


def section_title(section_id: str) -> str | None:
    return README_SECTIONS.get(section_id, {}).get("title")


# ---------------------------------------------------------------------------
# Documentation types
# ---------------------------------------------------------------------------

DOC_TYPES: dict[str, dict[str, Any]] = {
    "readme": {
        "id": "readme",
        "filename": "README.md",
        "title": "README",
        "label": "README",
        "description": "The front door of the repository: what it is, how to install and use it.",
        "icon": "BookOpen",
        "sections": SECTION_ORDER,
        "focus": "a complete, template-shaped README grounded in repository evidence",
    },
    "contributing": {
        "id": "contributing",
        "filename": "CONTRIBUTING.md",
        "title": "Contributing Guide",
        "label": "CONTRIBUTING.md",
        "description": "How to propose changes, set up a dev environment, test and open pull requests.",
        "icon": "GitPullRequest",
        "sections": ["title", "description", "requirements", "installation", "testing", "usage", "contributing", "license"],
        "focus": "a contribution workflow that matches the project's actual tooling and scripts",
    },
    "changelog": {
        "id": "changelog",
        "filename": "CHANGELOG.md",
        "title": "Changelog",
        "label": "CHANGELOG.md",
        "description": "A Keep a Changelog-style record. ReadSage never invents releases or dates.",
        "icon": "History",
        "sections": ["title", "description"],
        "focus": "a changelog scaffold based on the manifest version, with an explicit Unreleased section and no fabricated release history",
    },
    "security": {
        "id": "security",
        "filename": "SECURITY.md",
        "title": "Security Policy",
        "label": "SECURITY.md",
        "description": "Supported versions and how to report vulnerabilities responsibly.",
        "icon": "ShieldCheck",
        "sections": ["title", "description", "security", "license"],
        "focus": "a security policy that does not invent contact channels or supported version promises",
    },
    "code_of_conduct": {
        "id": "code_of_conduct",
        "filename": "CODE_OF_CONDUCT.md",
        "title": "Code of Conduct",
        "label": "CODE_OF_CONDUCT.md",
        "description": "Community standards and enforcement process.",
        "icon": "Users",
        "sections": ["title", "description", "contributing", "license"],
        "focus": "a Contributor Covenant-based code of conduct with project-specific placeholders clearly marked for the maintainer to complete",
    },
    "api": {
        "id": "api",
        "filename": "API.md",
        "title": "API Documentation",
        "label": "API Documentation",
        "description": "Endpoints, request/response shapes and authentication from detected routes and specs.",
        "icon": "Braces",
        "sections": ["title", "description", "architecture", "api", "usage", "examples", "security"],
        "focus": "reference documentation for the routes and interfaces that exist in the repository, grouped by resource",
    },
    "installation": {
        "id": "installation",
        "filename": "INSTALLATION.md",
        "title": "Installation Guide",
        "label": "Installation Guide",
        "description": "Detailed prerequisites, setup, configuration and verification steps.",
        "icon": "Download",
        "sections": ["title", "description", "requirements", "installation", "configuration", "env_vars", "usage", "testing", "deployment", "license"],
        "focus": "step-by-step local, container and troubleshooting setup using only detected commands and configuration",
    },
}

DOC_TYPE_ORDER = ["readme", "contributing", "changelog", "security", "code_of_conduct", "api", "installation"]


def doc_type_info(doc_type: str) -> dict[str, Any]:
    return DOC_TYPES[doc_type]
