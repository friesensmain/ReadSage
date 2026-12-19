"""Evidence-based documentation auditor.

Every finding is grounded in a concrete observation (missing file, mismatched
script, undetected technology, absent section) with the evidence attached. The
score is a transparent heuristic derived from finding severities — it is never
presented as an objective guarantee.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.documentation.sections import DOC_TYPES, README_SECTIONS
from app.documentation.templates import get_template
from app.verification.verifier import VERIFIED, verify_document

DISCLAIMER = (
    "The ReadSage score is a heuristic quality indicator computed from static evidence checks. "
    "It is not an objective guarantee of documentation quality. Verified errors are directly "
    "contradicted by repository evidence; potential issues need human judgement; recommendations are suggestions."
)

CATEGORIES: list[dict[str, Any]] = [
    {"id": "completeness", "name": "Completeness", "weight": 0.20},
    {"id": "accuracy", "name": "Accuracy & Claims", "weight": 0.25},
    {"id": "setup", "name": "Setup Instructions", "weight": 0.15},
    {"id": "configuration", "name": "Configuration", "weight": 0.10},
    {"id": "api_reference", "name": "API Reference", "weight": 0.10},
    {"id": "community", "name": "Community & License", "weight": 0.05},
    {"id": "security", "name": "Security", "weight": 0.05},
    {"id": "structure", "name": "Links & Structure", "weight": 0.10},
]

_SEVERITY_PENALTY = {"error": 18, "warning": 8, "info": 2}
_CLASSIFICATION = {
    "error": "verified_error",
    "warning": "potential_issue",
    "info": "recommendation",
}


def _strip_fences(markdown: str) -> str:
    return re.sub(r"^(```|~~~)[^\n]*\n.*?^\1\s*$", "", markdown, flags=re.S | re.M)


def _headings(markdown: str) -> list[tuple[int, str, int]]:
    """(level, title, line_no) for headings outside fenced code blocks."""
    result: list[tuple[int, str, int]] = []
    in_fence = False
    fence = ""
    for idx, line in enumerate(markdown.splitlines(), start=1):
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            marker = stripped[:3]
            if not in_fence:
                in_fence, fence = True, marker
            elif marker == fence:
                in_fence = False
            continue
        if in_fence:
            continue
        m = re.match(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$", line)
        if m:
            result.append((len(m.group(1)), re.sub(r"[`*_~]", "", m.group(2)).strip(), idx))
    return result


def _section_content(markdown: str, title: str, level: int = 2) -> str:
    """Body text under the first heading with *title* until the next heading of same/higher level."""
    lines = markdown.splitlines()
    in_fence = False
    fence = ""
    start = None
    collected: list[str] = []
    for idx, line in enumerate(lines):
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            marker = stripped[:3]
            if not in_fence:
                in_fence, fence = True, marker
            elif marker == fence:
                in_fence = False
            if start is not None:
                collected.append(line)
            continue
        if not in_fence:
            m = re.match(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$", line)
            if m:
                h_level = len(m.group(1))
                h_title = re.sub(r"[`*_~]", "", m.group(2)).strip().lower()
                if start is None:
                    if h_title == title.lower() and h_level == level:
                        start = idx
                        continue
                elif h_level <= level:
                    break
        if start is not None:
            collected.append(line)
    return "\n".join(collected)


def _normalise_heading(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _intro_paragraph(markdown: str) -> str:
    """Text between the H1 title and the next heading (outside code fences)."""
    lines: list[str] = []
    seen_h1 = False
    in_fence = False
    for line in markdown.splitlines():
        stripped = line.lstrip()
        if stripped.startswith(("```", "~~~")):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if re.match(r"^\s{0,3}#\s+", line):
            seen_h1 = True
            continue
        if seen_h1 and re.match(r"^\s{0,3}#{1,6}\s+", line):
            break
        if seen_h1:
            lines.append(line)
    return "\n".join(lines).strip()


def _has_heading(headings: list[tuple[int, str, int]], wanted: str) -> bool:
    target = _normalise_heading(wanted)
    for _, title, _ in headings:
        norm = _normalise_heading(title)
        if norm == target or norm.startswith(target + " ") or target in norm.split(" / "):
            return True
    return False


def audit_document(
    content: str,
    analysis: dict[str, Any],
    file_paths: list[str] | set[str] | None = None,
    *,
    doc_type: str = "readme",
    template_id: str | None = None,
    root: Path | None = None,
    document_filename: str | None = None,
) -> dict[str, Any]:
    files = set(file_paths or [])
    doc_type = doc_type if doc_type in DOC_TYPES else "readme"
    template = get_template(template_id) if doc_type == "readme" else None
    findings: list[dict[str, Any]] = []

    def add(category: str, severity: str, title: str, description: str, evidence: str, suggestion: str, location: str = "") -> None:
        findings.append(
            {
                "id": f"f{len(findings) + 1:03d}",
                "category": category,
                "severity": severity,
                "classification": _CLASSIFICATION[severity],
                "title": title,
                "description": description,
                "evidence": evidence,
                "suggestion": suggestion,
                "location": location,
            }
        )

    verification = verify_document(content, analysis, files, root=root)
    text = content or ""
    headings = _headings(text)
    heading_titles = [h[1] for h in headings]
    lower_text = text.lower()

    # ---------------------------------------------------------------- structure
    if not text.strip():
        add("completeness", "error", "Document is empty", "The document has no content.", "0 characters", "Generate or write the document before auditing.", "Document")
    else:
        if len(text.strip()) < 250:
            add("completeness", "warning", "Document is very short", "The document has fewer than 250 characters and likely lacks required detail.", f"{len(text.strip())} characters", "Add the sections required by the template or documentation type.", "Document")
        h1s = [h for h in headings if h[0] == 1]
        if doc_type != "readme" or not template:
            if not h1s:
                add("structure", "warning", "Missing document title", "No H1 heading was found.", "Headings: " + (", ".join(heading_titles[:8]) or "none"), "Start the document with a single `# Title` heading.", "Top of document")
        elif not h1s:
            add("structure", "warning", "Missing project title", "The README has no H1 heading.", "Headings: " + (", ".join(heading_titles[:8]) or "none"), "Start the README with `# <Project name>`.", "Top of document")
        if sum(1 for h in headings if h[0] == 1) > 1:
            add("structure", "warning", "Multiple H1 headings", "More than one H1 heading weakens document hierarchy.", " | ".join(h[1] for h in headings if h[0] == 1)[:200], "Keep one H1 and demote the others to H2.", "Document")
        if text.count("```") % 2 != 0:
            add("structure", "error", "Unclosed code fence", "The number of triple-backtick markers is odd, so part of the document will render as code.", f"{text.count('```')} fence markers", "Close every fenced code block.", "Document")
        duplicates = sorted({t for t in heading_titles if heading_titles.count(t) > 1 and len(t) > 2})
        if duplicates:
            add("structure", "warning", "Duplicate section headings", "The same section heading appears more than once.", ", ".join(duplicates[:6]), "Merge or rename duplicated sections.", "Headings")

    # ------------------------------------------------------- markdown links
    link_claims = [c for c in verification["claims"] if c["type"] == "link"]
    broken_links = [c for c in link_claims if c["status"] == "contradicted"]
    for claim in broken_links[:12]:
        add(
            "structure", "error", f"Broken relative link: {claim['claim']}",
            f"The link target `{claim['claim']}` does not exist in the repository.",
            claim["evidence"], "Create the referenced file or correct the link target.", claim["section"],
        )

    # ------------------------------------------------------- verification claims
    claims = verification["claims"]
    contradicted_commands = [c for c in claims if c["type"] in {"command", "endpoint"} and c["status"] == "contradicted"]
    for claim in contradicted_commands[:15]:
        add(
            "accuracy", "error", f"Contradicted {claim['type']}: {claim['claim']}",
            "Repository evidence conflicts with this claim.", claim["evidence"], "Replace it with a command/endpoint that matches the repository, or remove it.", claim["section"],
        )
    partial_commands = [c for c in claims if c["type"] in {"command", "endpoint"} and c["status"] == "partially_verified"]
    for claim in partial_commands[:8]:
        add(
            "setup" if claim["type"] == "command" else "api_reference", "warning",
            f"Partially verified {claim['type']}: {claim['claim']}",
            "Repository evidence is consistent with this but does not fully confirm it.", claim["evidence"], "Double-check this against the repository and adjust arguments or wording.", claim["section"],
        )
    unverified_commands = [c for c in claims if c["type"] in {"command", "endpoint"} and c["status"] == "unverified"]
    for claim in unverified_commands[:8]:
        add(
            "setup" if claim["type"] == "command" else "api_reference", "info",
            f"Unverified {claim['type']}: {claim['claim']}",
            "No repository evidence was found either way for this claim.", claim["evidence"], "Confirm it manually or add supporting configuration to the repository.", claim["section"],
        )
    tech_contradictions = [c for c in claims if c["type"] == "technology" and c["status"] == "contradicted"]
    for claim in tech_contradictions[:10]:
        add("accuracy", "error", f"Technology claim contradicts evidence: {claim['claim']}",
            "The document says the project uses a technology that the analysis did not detect.",
            claim["evidence"], "Remove the technology claim or correct it to match the manifests and source.", claim["section"])
    license_contradictions = [c for c in claims if c["type"] == "license" and c["status"] == "contradicted"]
    for claim in license_contradictions[:5]:
        add("community", "error", f"License inconsistency: {claim['claim']}", "The license statement conflicts with the repository.", claim["evidence"], "State the license that matches the LICENSE file, or add the license file.", claim["section"] or "License")
    env_unverified = [c for c in claims if c["type"] == "env_var" and c["status"] == "unverified"]
    if env_unverified:
        names = list(dict.fromkeys(c["claim"] for c in env_unverified))[:10]
        add("configuration", "warning", f"{len(env_unverified)} environment variable(s) not found in the repository",
            "These variable names are documented but do not appear in env examples or environment lookups in code.",
            ", ".join(names), "Verify the names against the code and .env.example, or list them in an example file.", env_unverified[0]["section"])
    package_unverified = [c for c in claims if c["type"] == "package" and c["status"] in {"unverified", "contradicted"}]
    if package_unverified:
        names = list(dict.fromkeys(c["claim"] for c in package_unverified))[:10]
        add("setup", "warning", "Packages installed but not declared in manifests",
            "Install instructions reference packages that are not declared in the project's manifests.",
            ", ".join(names), "Align the install command with the project's dependency manifests.", package_unverified[0]["section"])

    # --------------------------------------------------------- section coverage
    env = analysis.get("env") or {}
    api = analysis.get("api") or {}
    license_info = analysis.get("license")
    contribution = analysis.get("contribution") or {}
    security_info = analysis.get("security") or {}
    manifests = analysis.get("manifests") or []

    if doc_type == "readme" and template:
        required = list(template["structure"])
        optional = set(template.get("optional_sections", []))
        # Sections that are optional in practice when the evidence is absent.
        conditional = {"badges", "screenshots", "api", "architecture", "deployment", "testing", "contributing", "security", "acknowledgements", "examples", "configuration", "env_vars", "structure", "license", "requirements"}
        for sid in required:
            info = README_SECTIONS.get(sid, {})
            title = info.get("title")
            if not title:
                continue
            present = _has_heading(headings, title)
            if sid == "description":
                # A README's description is normally the intro paragraph under the H1,
                # not an H2 heading.
                present = present or len(_intro_paragraph(text)) >= 20
            if sid == "contributing" and not contribution.get("has_contributing"):
                present = present or "contribut" in lower_text
            if sid == "security" and not security_info.get("has_security_policy"):
                present = present or "secur" in lower_text
            if present:
                continue
            if sid in conditional:
                add("completeness", "warning", f"Missing section: {title}",
                    f"The {template['name']} template recommends a '{title}' section and the document does not contain one.",
                    f"Expected H2 heading '{title}' in template {template['name']}.", f"Add a '{title}' section grounded in repository evidence, or switch to a template that omits it.", "Structure")
            else:
                add("completeness", "error", f"Missing required section: {title}",
                    f"The {template['name']} template requires a '{title}' section.",
                    f"Expected H2 heading '{title}' in template {template['name']}.", f"Add the '{title}' section.", "Structure")
        present_headings = {_normalise_heading(h) for h in heading_titles}
        for sid in optional:
            if README_SECTIONS.get(sid, {}).get("title") and _normalise_heading(README_SECTIONS[sid]["title"]) in present_headings:
                continue
        if template.get("excluded_sections"):
            for sid in template["excluded_sections"]:
                title = README_SECTIONS.get(sid, {}).get("title")
                if title and _has_heading(headings, title):
                    add("completeness", "info", f"Section not used by the {template['name']} template: {title}",
                        f"The document contains a '{title}' section that this template normally omits.",
                        f"Template {template['name']} excludes '{sid}'.", "Keep it only if it adds real value for this project.", title)
    else:
        expected = DOC_TYPES[doc_type]["sections"]
        for sid in expected:
            title = README_SECTIONS.get(sid, {}).get("title")
            if not title or sid in {"contributing", "security"}:
                continue
            if not _has_heading(headings, title) and title.lower() not in lower_text:
                add("completeness", "warning", f"Missing section: {title}", f"{DOC_TYPES[doc_type]['label']} documents normally include a '{title}' section.", f"No heading or mention of '{title}' found.", f"Add a '{title}' section based on repository evidence.", "Structure")

    # ----------------------------------------------- installation completeness
    if doc_type in {"readme", "installation"}:
        install_body = _section_content(text, "Installation")
        if not install_body.strip() and "install" in lower_text:
            # heading may be named "Getting Started", "Setup", "Quick Start"
            for alt in ("Quick Start", "Getting Started", "Setup", "Quick start"):
                install_body = _section_content(text, alt)
                if install_body.strip():
                    break
        if not install_body.strip():
            add("setup", "error", "Installation instructions missing", "No installation section with content was found.", "No 'Installation', 'Quick Start' or 'Setup' section body.", "Add step-by-step installation commands derived from the package manager or Docker configuration.", "Installation")
        else:
            install_has_code = bool(re.search(r"(```|~~~)", install_body))
            if not install_has_code:
                add("setup", "warning", "Installation section has no commands", "The installation section contains no fenced code block with commands.", install_body.strip()[:160], "Add the concrete commands needed to install the project.", "Installation")
            if not re.search(r"(install|clone|docker|poetry|pip|npm|pnpm|yarn|bun|cargo|go get|go install|composer|bundle|flutter|dotnet|mvn|gradle)", install_body, re.I):
                add("setup", "warning", "Installation section lacks an install step", "The installation section does not appear to contain an installation command.", install_body.strip()[:160], "Include the actual install command for the detected package manager.", "Installation")

    # ------------------------------------ prerequisites declared in manifests
    declared_prereqs: list[str] = []
    for m in manifests:
        if m.get("requires_python"):
            declared_prereqs.append(f"Python {m['requires_python']}")
        for k, v in (m.get("engines") or {}).items():
            declared_prereqs.append(f"{k} {v}")
    if declared_prereqs:
        pre_text = text
        pre_mentioned = any(
            re.search(rf"\b{re.escape(str(m.get('requires_python') or '').replace('>=', '').strip()[:2])}\b", pre_text)
            for m in manifests if m.get("requires_python")
        )
        heading_present = _has_heading(headings, "Requirements") or _has_heading(headings, "Prerequisites") or "prerequisite" in lower_text or "requirement" in lower_text
        version_present = bool(
            re.search(r"(python\s*[>≥=~^]+\s*\d|node(\.js)?\s*(>=|>|version)?\s*\d|requires? python|node\.js\s+\d|\b\d+\+\b)", pre_text, re.I)
        )
        if not (heading_present and version_present) and not pre_mentioned:
            add("setup", "warning", "Missing prerequisites", "Manifests declare runtime version requirements that the document does not state.", "Declared: " + ", ".join(declared_prereqs[:5]), "Add a Requirements/Prerequisites section with the declared versions.", "Requirements")

    # ------------------------------------------------- env var documentation
    env_vars = [v["name"] for v in env.get("variables", [])]
    if env.get("undocumented_in_examples"):
        for name in env["undocumented_in_examples"][:6]:
            add("configuration", "info", f"Environment variable used in code but absent from examples: {name}",
                "The code reads this variable, but no .env example declares it.", f"Referenced in source code; example files: {', '.join(env.get('examples', [])) or 'none'}",
                "Add it to .env.example so users can discover it, and document it.", ".env.example")
    if env_vars and doc_type in {"readme", "installation"}:
        missing_env = [v for v in env_vars if v not in text]
        if missing_env:
            add("configuration", "warning", f"{len(missing_env)} of {len(env_vars)} environment variable(s) are undocumented",
                "Environment variables declared in the example file are not mentioned in the document.", ", ".join(missing_env[:10]),
                "Document each variable with whether it is required and what it controls.", "Configuration")
    if env_vars and not _has_heading(headings, "Configuration") and not _has_heading(headings, "Environment Variables") and doc_type in {"readme", "installation"} and not any(v in text for v in env_vars):
        add("configuration", "info", "No configuration section", "The project is configured through environment variables but the document has no configuration section.", f"Variables: {', '.join(env_vars[:8])}", "Add a Configuration or Environment Variables section.", "Configuration")

    # ------------------------------------------------------- API documentation
    routes = api.get("routes") or []
    api_relevant = doc_type == "api" or (doc_type == "readme" and bool(routes or api.get("specs")))
    if api_relevant:
        if not routes and api.get("specs"):
            add("api_reference", "info", "OpenAPI spec present but no routes extracted from source", "Route definitions were not parsed from source; the API section should follow the OpenAPI specification.", "Specs: " + ", ".join(api.get("specs", [])), "Document endpoints from the OpenAPI spec.", "API")
        elif routes:
            documented = 0
            for r in routes:
                path = r["path"].rstrip("/") or "/"
                if path in text:
                    documented += 1
            if documented == 0:
                add("api_reference", "error" if doc_type == "api" else "warning",
                    "API routes are not documented",
                    f"{len(routes)} route definitions were detected but none of their paths appear in the document.",
                    "Detected routes: " + ", ".join(f"{r['method']} {r['path']}" for r in routes[:8]),
                    "Document the detected endpoints (method, path, purpose) or remove the API section if the API is internal.", "API Reference")
            elif documented < len(routes):
                add("api_reference", "warning", f"{len(routes) - documented} of {len(routes)} detected routes are not documented",
                    "Some route definitions were not found in the document.", "Undocumented: " + ", ".join(f"{r['method']} {r['path']}" for r in routes if (r['path'].rstrip('/') or '/') not in text)[:8],
                    "Document the remaining routes or state clearly that only a subset is covered.", "API Reference")
    if doc_type == "api" and not routes and not api.get("specs"):
        add("api_reference", "warning", "No API surface detected", "No routes or OpenAPI specifications were found in the repository, so API documentation cannot be evidence-based.", "0 routes, 0 specs", "Confirm the repository actually exposes an API; otherwise consider a different document type.", "Document")

    # --------------------------------------------- contribution / community
    if contribution.get("has_contributing") and doc_type in {"readme", "contributing"} and "contribut" not in lower_text:
        add("community", "info", "Contributing information not referenced",
            "The repository has contribution guidelines that the document does not reference.", "Files: " + ", ".join(contribution.get("files", [])),
            "Add a Contributing section linking to CONTRIBUTING.md.", "Contributing")
    if license_info:
        if not re.search(r"\blicen[cs]e\b", lower_text) and doc_type in {"readme", "installation"}:
            add("community", "warning", "License not mentioned",
                f"The repository contains a license file ({license_info['file']}, {license_info['spdx']}) but the document does not mention a license.",
                f"Detected {license_info['spdx']} in {license_info['file']}.", f"Add a License section stating {license_info['spdx']}.", "License")
    elif doc_type in {"readme", "installation"} and _has_heading(headings, "License"):
        lic_body = _section_content(text, "License")
        if lic_body.strip():
            add("community", "warning", "License section without a license file",
                "The document has a License section but no LICENSE file was detected in the repository.",
                "No LICENSE file found.", "Add a LICENSE file at the repository root or remove the License section and avoid license claims.", "License")

    # --------------------------------------------------- security documentation
    if doc_type == "security":
        if not re.search(r"(report|advisories|contact|email|placeholder|\[insert)", lower_text):
            add("security", "warning", "No vulnerability reporting instructions",
                "A SECURITY.md should explain how to report vulnerabilities privately.", "No reporting, contact or placeholder wording found.",
                "Add reporting instructions; use a clearly marked placeholder if no contact exists yet.", "Document")
        if re.search(r"(we (guarantee|promise)|100% secure|completely secure|unhackable|production[- ]ready)", lower_text):
            add("security", "warning", "Overreaching security claim",
                "The document makes an absolute security or readiness claim that the repository cannot evidence.", "Absolute wording detected in security document.",
                "Replace guarantees with a factual description of supported versions and reporting process.", "Security")
    elif doc_type == "readme":
        if security_info.get("has_security_policy") and "secur" not in lower_text:
            add("security", "info", "Security policy not referenced", "The repository has a security policy file that the README does not mention.", "Files: " + ", ".join(security_info.get("files", [])), "Add a Security section linking to SECURITY.md.", "Security")
        if re.search(r"\b(production[- ]ready|enterprise[- ]grade|100% secure|battle[- ]tested|guaranteed)\b", lower_text):
            add("security", "info", "Unsupported quality or security claim",
                "The README uses absolute quality or security wording that is not evidenced by repository files.", "Marketing-style absolute wording detected.",
                "Replace with concrete, verifiable statements.", "Document")
        # A Security section that links to a missing SECURITY.md is already
        # reported as a broken relative link by verification above.

    # ------------------------------------------- consistencies & placeholders
    repo_name = ((analysis.get("repo") or {}).get("name") or "").strip()
    h1_titles = [h[1] for h in headings if h[0] == 1]
    if doc_type == "readme" and repo_name and h1_titles:
        norm_repo = re.sub(r"[^a-z0-9]+", "", repo_name.lower())
        norm_h1 = re.sub(r"[^a-z0-9]+", "", h1_titles[0].lower())
        if norm_repo and norm_h1 and norm_repo not in norm_h1 and norm_h1 not in norm_repo and len(norm_h1) > 3:
            add("completeness", "info", "Project title differs from the detected project name",
                "The H1 does not match the project name found in manifests.", f"Manifest/repository name: '{repo_name}'; document H1: '{h1_titles[0]}'.",
                "Confirm the title is the intended project name; consistency helps readers.", h1_titles[0])
    placeholder_hits = [p for p in ("lorem ipsum", "tbd", "[insert ", "<your ", "your-project-name", "todo:") if p in lower_text]
    if placeholder_hits:
        add("completeness", "warning", "Placeholder content remains",
            "The document still contains placeholder text that must be completed before publishing.", ", ".join(placeholder_hits),
            "Replace placeholders with verified information or remove them.", "Document")

    # ---------------------------------------------------------------- scoring
    by_category: dict[str, list[dict[str, Any]]] = {c["id"]: [] for c in CATEGORIES}
    for f in findings:
        by_category.setdefault(f["category"], []).append(f)

    # API reference only counts when it is applicable.
    applicable_ids = {c["id"] for c in CATEGORIES}
    if not api_relevant and not any(f["category"] == "api_reference" for f in findings):
        applicable_ids.discard("api_reference")

    categories_out: list[dict[str, Any]] = []
    weighted_sum = 0.0
    weight_total = 0.0
    for cat in CATEGORIES:
        cid = cat["id"]
        cat_findings = by_category.get(cid, [])
        score = 100.0
        for f in cat_findings:
            score -= _SEVERITY_PENALTY.get(f["severity"], 4)
        score = max(0.0, min(100.0, score))
        applicable = cid in applicable_ids
        categories_out.append(
            {
                "id": cid,
                "name": cat["name"],
                "score": round(score),
                "applicable": applicable,
                "weight": cat["weight"],
                "finding_count": len(cat_findings),
                "errors": sum(1 for f in cat_findings if f["severity"] == "error"),
                "warnings": sum(1 for f in cat_findings if f["severity"] == "warning"),
                "recommendations": sum(1 for f in cat_findings if f["severity"] == "info"),
                "summary": (
                    "No issues found." if not cat_findings
                    else f"{sum(1 for f in cat_findings if f['severity'] == 'error')} verified error(s), "
                         f"{sum(1 for f in cat_findings if f['severity'] == 'warning')} potential issue(s), "
                         f"{sum(1 for f in cat_findings if f['severity'] == 'info')} recommendation(s)."
                ),
            }
        )
        if applicable:
            weighted_sum += score * cat["weight"]
            weight_total += cat["weight"]

    overall = round(weighted_sum / weight_total) if weight_total else 0
    if not text.strip():
        # An empty document cannot earn partial credit for sections that do not exist.
        for cat in categories_out:
            if cat["applicable"]:
                cat["score"] = 0
        overall = 0
    errors = sum(1 for f in findings if f["severity"] == "error")
    warnings = sum(1 for f in findings if f["severity"] == "warning")
    recommendations = sum(1 for f in findings if f["severity"] == "info")

    return {
        "score": int(overall),
        "categories": categories_out,
        "findings": findings,
        "verification": verification,
        "doc_type": doc_type,
        "template": template_id if template else None,
        "document_filename": document_filename,
        "summary": {"errors": errors, "warnings": warnings, "recommendations": recommendations, "total": len(findings)},
        "disclaimer": DISCLAIMER,
        "audited_at": datetime.now(UTC).isoformat(),
    }


def audit_findings_to_instructions(audit: dict[str, Any], limit: int = 14) -> list[str]:
    """Turn audit findings into concise fix instructions for an AI improvement pass."""
    instructions: list[str] = []
    ordered = sorted(
        audit.get("findings", []),
        key=lambda f: {"error": 0, "warning": 1, "info": 2}.get(f["severity"], 3),
    )
    for f in ordered[:limit]:
        instructions.append(
            f"[{f['severity'].upper()} | {f['category']}] {f['title']}: {f['suggestion']} (evidence: {f['evidence'][:160]})"
        )
    return instructions


__all__ = ["audit_document", "audit_findings_to_instructions", "DISCLAIMER", "VERIFIED"]
