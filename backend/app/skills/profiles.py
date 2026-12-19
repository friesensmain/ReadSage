"""Built-in specialist profiles for the Dynamic Skill Engine.

These are internal capabilities, not user-authored skill packages. The planner
composes them automatically based on repository evidence and the requested
documentation task. Each profile describes *what* the specialist cares about;
the planner adds repository-specific instructions on top.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class SpecialistProfile:
    id: str
    name: str
    mission: str
    cares_about: tuple[str, ...]
    avoids: tuple[str, ...]
    output_focus: tuple[str, ...] = field(default_factory=tuple)


PROFILES: dict[str, SpecialistProfile] = {
    "repository_analyst": SpecialistProfile(
        id="repository_analyst",
        name="Repository Analyst",
        mission="Turn static repository evidence into a factual brief of what the project is, does, and contains.",
        cares_about=(
            "What the project actually is, inferred only from manifests, entry points and source structure",
            "Which facts are directly evidenced versus unknown",
            "Gaps in repository information that documentation must not fill with guesses",
        ),
        avoids=(
            "Describing features that are not supported by file evidence",
            "Assuming a license, author, or release status that was not detected",
        ),
        output_focus=("confirmed_facts", "purpose", "missing_information", "risks"),
    ),
    "readme_expert": SpecialistProfile(
        id="readme_expert",
        name="README Expert",
        mission="Design a README that lets a new developer understand, install and run the project quickly.",
        cares_about=(
            "A first screen that states what the project is and who it is for",
            "Section order and length appropriate to the project type",
            "Working quick-start path consistent with manifests and scripts",
        ),
        avoids=(
            "Marketing superlatives and filler prose",
            "Sections a project does not need (for example, an API section with no API)",
        ),
        output_focus=("section_plan", "quick_start", "headings"),
    ),
    "installation_specialist": SpecialistProfile(
        id="installation_specialist",
        name="Installation Specialist",
        mission="Produce accurate, copy-pasteable setup instructions grounded in manifests and configuration files.",
        cares_about=(
            "Runtime and package manager versions declared in manifests",
            "Exact install, run, build and test commands that exist in scripts or standard tooling",
            "Environment variables listed in env example files",
            "Container workflows when Dockerfiles or compose files exist",
        ),
        avoids=(
            "Inventing script names, flags, ports or env vars",
            "Mixing package managers (for example npm install with yarn scripts)",
        ),
        output_focus=("prerequisites", "install_commands", "run_commands", "env_vars", "docker"),
    ),
    "api_docs_expert": SpecialistProfile(
        id="api_docs_expert",
        name="API Documentation Expert",
        mission="Document HTTP or programmatic interfaces strictly from detected routes, schemas and specs.",
        cares_about=(
            "Routes discovered in source or OpenAPI specifications: method, path, source file",
            "Request and response shapes that are visible in code",
            "Authentication mechanisms only when configured in the repository",
        ),
        avoids=(
            "Inventing endpoints, query parameters or response fields",
            "Presenting example responses as real output unless taken from tests or fixtures",
        ),
        output_focus=("endpoint_table", "auth_notes", "example_requests"),
    ),
    "security_auditor": SpecialistProfile(
        id="security_auditor",
        name="Security Documentation Auditor",
        mission="Ensure security-relevant documentation is accurate and does not leak or invite credential exposure.",
        cares_about=(
            "How secrets and environment variables should be handled",
            "Whether SECURITY.md or a vulnerability reporting process exists",
            "Any risky claims (for example, that the project is 'secure' or 'production ready')",
        ),
        avoids=(
            "Echoing real secret values found during analysis",
            "Promising security guarantees the project does not document",
        ),
        output_focus=("security_notes", "secret_handling", "risk_claims"),
    ),
    "opensource_expert": SpecialistProfile(
        id="opensource_expert",
        name="Open Source Documentation Expert",
        mission="Align documentation with open-source community conventions and the actual licensing and governance files.",
        cares_about=(
            "The detected license and any license inconsistencies",
            "Contributing guidelines, code of conduct and changelog files that exist or are missing",
            "Accurate instructions for reporting issues and contributing",
        ),
        avoids=(
            "Claiming a license, maintainer, sponsor or contributor process that is not in the repository",
            "Inventing links to chat servers or mailing lists",
        ),
        output_focus=("license_section", "contributing_section", "community_files"),
    ),
    "technical_writer": SpecialistProfile(
        id="technical_writer",
        name="Technical Writer",
        mission="Shape verified facts and specialist findings into clear, consistent Markdown that follows the chosen template.",
        cares_about=(
            "Template section hierarchy and formatting conventions",
            "Consistent voice, tense and heading capitalisation",
            "Fenced code blocks with language identifiers and valid Markdown",
            "A table of contents that matches the final headings when the template uses one",
        ),
        avoids=(
            "Duplicating the same content in multiple sections",
            "HTML where Markdown is sufficient",
            "Placeholder text such as 'TODO' or lorem ipsum",
        ),
        output_focus=("markdown_document",),
    ),
    "dependency_analyst": SpecialistProfile(
        id="dependency_analyst",
        name="Dependency Analyst",
        mission="Explain the technology stack, package managers and dependencies exactly as declared in manifests.",
        cares_about=(
            "Declared dependency names and version constraints",
            "Which package manager and lockfile apply",
            "Distinguishing runtime dependencies from development dependencies",
        ),
        avoids=(
            "Adding dependencies that are not declared",
            "Recommending specific version numbers that are not in the manifests",
        ),
        output_focus=("tech_stack", "dependency_groups", "package_manager"),
    ),
    "architecture_analyst": SpecialistProfile(
        id="architecture_analyst",
        name="Architecture Analyst",
        mission="Describe the project's structure and runtime architecture from directory layout, entry points and configuration.",
        cares_about=(
            "Top-level directories and their apparent responsibilities",
            "Entry points and how components connect (frontend, backend, workers, database)",
            "Monorepo or multi-service layouts and Docker services",
        ),
        avoids=(
            "Describing components, services or data flows that leave no trace in the repository",
            "Overstating architecture for small scripts",
        ),
        output_focus=("architecture_summary", "component_map", "data_flow"),
    ),
    "quality_reviewer": SpecialistProfile(
        id="quality_reviewer",
        name="Documentation Quality Reviewer",
        mission="Review a draft against repository evidence and flag unsupported claims, inaccuracies and missing required content.",
        cares_about=(
            "Claims that contradict the analysis or have no evidence",
            "Commands that do not match scripts, manifests or Docker configuration",
            "Missing prerequisites, environment variables or licence information",
            "Markdown structure problems (broken code fences, inconsistent headings)",
        ),
        avoids=(
            "Rewriting content that is already accurate",
            "Approving a draft that contains contradictions with evidence",
        ),
        output_focus=("issues", "unsupported_claims", "corrections"),
    ),
}

ALL_PROFILE_IDS: tuple[str, ...] = tuple(PROFILES.keys())
