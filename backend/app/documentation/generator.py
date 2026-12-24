"""Documentation generation service.

Orchestrates: latest analysis -> skill plan -> AI pipeline -> static
verification -> persistence (generation history + versioned document).
"""

from __future__ import annotations

import logging
import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auditor.auditor import audit_findings_to_instructions
from app.core.errors import ConflictError, NotFoundError, ProviderError
from app.core.security import sanitize_markdown
from app.core.time import now_iso, to_iso_utc
from app.documentation.languages import get_doc_language
from app.documentation.sections import DOC_TYPES, README_SECTIONS
from app.documentation.templates import get_template
from app.models import Analysis, AuditRun, Document, DocumentVersion, Generation, Project
from app.repository.importer import get_project_file_rows, project_files_dir
from app.services.app_settings import get_app_settings, is_path_excluded
from app.services.providers import resolve_for_request
from app.skills.orchestrator import EventCallback, SkillOrchestrator
from app.skills.planner import build_skill_plan
from app.verification.verifier import verify_document

logger = logging.getLogger(__name__)


def doc_filename(doc_type: str) -> str:
    info = DOC_TYPES.get(doc_type)
    if not info:
        raise NotFoundError(f"Unknown documentation type '{doc_type}'.")
    return info["filename"]


def latest_analysis(db: Session, project_id: str) -> Analysis | None:
    return db.scalar(
        select(Analysis).where(Analysis.project_id == project_id).order_by(Analysis.created_at.desc(), Analysis.id.desc())
    )


def require_analysis(db: Session, project_id: str) -> dict[str, Any]:
    analysis = latest_analysis(db, project_id)
    if analysis is None:
        raise ConflictError("This project has not been analyzed yet. Run repository analysis first.")
    return analysis.data


def project_file_paths(db: Session, project_id: str) -> list[str]:
    return [pf.path for pf in get_project_file_rows(db, project_id)]


# ---------------------------------------------------------------------------
# Section operations on existing Markdown
# ---------------------------------------------------------------------------


def _fence_mask(lines: list[str]) -> list[bool]:
    """True for lines that are inside (or delimit) fenced code blocks."""
    mask: list[bool] = []
    in_fence = False
    fence = ""
    for line in lines:
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            marker = stripped[:3]
            mask.append(True)
            if not in_fence:
                in_fence, fence = True, marker
            elif marker == fence:
                in_fence = False
            continue
        mask.append(in_fence)
    return mask


def find_section_span(markdown: str, title: str) -> tuple[int, int, int] | None:
    """Return (start_idx, end_idx, heading_level) for the section with *title*."""
    lines = markdown.splitlines()
    mask = _fence_mask(lines)
    target = re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()
    start: int | None = None
    level_found = 0
    for idx, line in enumerate(lines):
        if mask[idx]:
            continue
        m = re.match(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$", line)
        if not m:
            continue
        level = len(m.group(1))
        text = re.sub(r"[^a-z0-9]+", " ", re.sub(r"[`*_~]", "", m.group(2)).lower()).strip()
        if start is None:
            if text == target or text.startswith(target + " "):
                start = idx
                level_found = level
        elif level <= level_found:
            return start, idx, level_found
    if start is None:
        return None
    return start, len(lines), level_found


def section_title_for_id(doc_type: str, section_id: str) -> str:
    info = README_SECTIONS.get(section_id)
    if info and info.get("title"):
        return str(info["title"])
    return section_id.replace("_", " ").title()


def replace_section(markdown: str, title: str, new_section_markdown: str) -> str:
    """Replace the section titled *title* in *markdown* with new content."""
    new_block = re.sub(r"^#{1,2}\s+.*\n+", "", new_section_markdown.strip(), count=1).strip() if new_section_markdown.lstrip().startswith("#") else new_section_markdown.strip()
    # If the model returned a heading with the same title use its body only.
    heading_match = re.match(r"^(#{1,6})\s+(.+?)\s*$", new_section_markdown.strip(), re.M)
    if heading_match:
        heading_text = re.sub(r"[`*_~]", "", heading_match.group(2)).strip()
        if re.sub(r"[^a-z0-9]+", " ", heading_text.lower()).strip() == re.sub(r"[^a-z0-9]+", " ", title.lower()).strip():
            new_block = new_section_markdown.strip()[heading_match.end():].strip()
        else:
            new_block = new_section_markdown.strip()
    span = find_section_span(markdown, title)
    block = f"## {title}\n\n{new_block}\n".rstrip() + "\n"
    if span is None:
        return markdown.rstrip() + "\n\n" + block
    start, end, level = span
    heading = "#" * level + " " + title
    # Keep a trailing blank line separation from the following section.
    replacement = f"{heading}\n\n{new_block}\n"
    if end < len(markdown.splitlines()):
        replacement += "\n"
    lines = markdown.splitlines()
    return "\n".join(lines[:start]) + ("\n" if start > 0 else "") + replacement + "\n".join(lines[end:]).lstrip("\n") + "\n"


# ---------------------------------------------------------------------------
# Persistence helpers
# ---------------------------------------------------------------------------


def _get_or_create_document(
    db: Session,
    project: Project,
    *,
    doc_type: str,
    content: str,
    template: str | None,
    label: str,
    source: str,
    language: str | None = None,
) -> Document:
    info = DOC_TYPES[doc_type]
    filename = info["filename"]
    doc = db.scalar(select(Document).where(Document.project_id == project.id, Document.filename == filename))
    if doc is None:
        metadata: dict[str, Any] = {"source": source}
        if language:
            metadata["language"] = language
        doc = Document(
            project_id=project.id,
            doc_type=doc_type,
            filename=filename,
            title=info["title"],
            content=content,
            template=template,
            version=1,
            metadata_=metadata,
        )
        db.add(doc)
        db.flush()
        db.add(DocumentVersion(document_id=doc.id, version=1, content=content, label=label[:160], source=source))
    else:
        doc.version += 1
        doc.content = content
        if template:
            doc.template = template
        metadata = {**(doc.metadata_ or {}), "source": source}
        # Persist the resolved output language together with the document
        # version so later improve / section runs reuse it.
        if language:
            metadata["language"] = language
        doc.metadata_ = metadata
        db.add(DocumentVersion(document_id=doc.id, version=doc.version, content=content, label=label[:160], source=source))
    return doc


def _record_generation(
    db: Session,
    project: Project,
    *,
    doc_type: str,
    template: str | None,
    provider: str,
    model: str,
    plan: dict[str, Any],
    result: Any | None,
    verification: dict[str, Any] | None,
    status: str,
    error: str | None = None,
    document_id: str | None = None,
    analysis_meta: dict[str, Any] | None = None,
) -> Generation:
    plan_snapshot = dict(plan)
    if result is not None:
        executed = {s.get("key"): s for s in result.stages}
        plan_snapshot["stages"] = [
            {**stage, "status": executed.get(stage["key"], {}).get("status", "skipped"), "duration_ms": executed.get(stage["key"], {}).get("duration_ms"), "error": executed.get(stage["key"], {}).get("error")}
            for stage in plan.get("stages", [])
        ]
        plan_snapshot["executed_stages"] = result.stages
    gen = Generation(
        project_id=project.id,
        document_id=document_id,
        doc_type=doc_type,
        template=template,
        provider=provider,
        model=model,
        status=status,
        content=result.content if result is not None else "",
        skill_plan=plan_snapshot,
        verification=verification or {},
        analysis_meta=analysis_meta or {},
        prompt_tokens=(result.usage.get("prompt_tokens") if result is not None else None),
        completion_tokens=(result.usage.get("completion_tokens") if result is not None else None),
        error=error,
    )
    db.add(gen)
    db.commit()
    db.refresh(gen)
    return gen


# ---------------------------------------------------------------------------
# Plan + run
# ---------------------------------------------------------------------------


def _resolve_language(
    language: str | None,
    prefs: dict[str, Any],
    *,
    existing_doc: Document | None = None,
    task: str = "generate",
) -> str:
    """Pick the output language: explicit request > existing doc (improve/section) > preference > English."""
    if language:
        return get_doc_language(language).code
    if existing_doc is not None and task in {"improve", "section"}:
        existing_lang = (existing_doc.metadata_ or {}).get("language")
        if existing_lang:
            return get_doc_language(str(existing_lang)).code
    return get_doc_language(prefs.get("default_doc_language")).code


def plan_for_project(
    db: Session,
    project: Project,
    *,
    doc_type: str = "readme",
    template: str | None = None,
    task: str = "generate",
    section: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    language: str | None = None,
) -> dict[str, Any]:
    if doc_type not in DOC_TYPES:
        raise NotFoundError(f"Unknown documentation type '{doc_type}'.")
    analysis = require_analysis(db, project.id)
    existing = db.scalar(
        select(Document).where(Document.project_id == project.id, Document.filename == DOC_TYPES[doc_type]["filename"])
    )
    resolved_language = _resolve_language(language, get_app_settings(db), existing_doc=existing, task=task)
    return build_skill_plan(
        analysis,
        doc_type=doc_type,
        template_id=template,
        task=task,
        section=section,
        existing_document=existing is not None,
        provider=provider or project.default_provider,
        model=model or project.default_model,
        language=resolved_language,
    )


async def run_generation(
    db: Session,
    project: Project,
    *,
    doc_type: str = "readme",
    template: str | None = None,
    task: str = "generate",
    section: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    audit_id: str | None = None,
    language: str | None = None,
    on_event: EventCallback | None = None,
    stream: bool = False,
) -> dict[str, Any]:
    if doc_type not in DOC_TYPES:
        raise NotFoundError(f"Unknown documentation type '{doc_type}'.")
    analysis = require_analysis(db, project.id)
    info = DOC_TYPES[doc_type]
    filename = info["filename"]
    template_id = template or (get_template(None)["id"] if doc_type == "readme" else None)
    template_obj = get_template(template_id) if doc_type == "readme" else None

    existing_doc = db.scalar(select(Document).where(Document.project_id == project.id, Document.filename == filename))
    prefs = get_app_settings(db)
    resolved_language = _resolve_language(language, prefs, existing_doc=existing_doc, task=task)
    doc_language = get_doc_language(resolved_language)
    existing_content: str | None = None
    if task == "improve":
        if existing_doc is None:
            raise ConflictError(f"There is no saved {filename} to improve yet. Generate it first or import a project that contains one.")
        existing_content = existing_doc.content
    elif task == "section":
        if not section:
            raise ConflictError("A section id is required for section regeneration.")
        if existing_doc is None:
            raise ConflictError(f"There is no saved {filename} to update. Generate the document first.")
        existing_content = existing_doc.content
        if doc_type == "readme" and template_id is None and existing_doc.template:
            template_id = existing_doc.template
            template_obj = get_template(template_id)

    # Provider resolution (raises a clear 409 when no provider is configured).
    chosen_provider = provider or project.default_provider
    chosen_model = model or (project.default_model if chosen_provider == project.default_provider else None)
    provider_key, adapter, resolved_model = resolve_for_request(db, chosen_provider, chosen_model)

    plan = build_skill_plan(
        analysis,
        doc_type=doc_type,
        template_id=template_id if doc_type == "readme" else None,
        task=task,
        section=section,
        existing_document=existing_doc is not None,
        provider=provider_key,
        model=resolved_model,
        language=resolved_language,
    )
    if template_obj is not None and doc_type == "readme":
        plan["template"] = template_obj["id"]
        plan["template_name"] = template_obj["name"]

    if audit_id:
        audit_row = db.scalar(select(AuditRun).where(AuditRun.id == audit_id, AuditRun.project_id == project.id))
        if audit_row is not None:
            instructions = audit_findings_to_instructions(audit_row.data)
            plan["audit_instructions"] = instructions
            for stage in plan["stages"]:
                if stage["key"] == "draft":
                    stage["instructions"].extend(f"Resolve audit finding: {item}" for item in instructions[:10])

    provider_settings = adapter.settings or {}
    temperature = float(provider_settings.get("temperature") or 0.25)
    max_tokens = int(provider_settings.get("max_tokens") or 6000)

    excluded_patterns = prefs.get("excluded_paths") or []
    if excluded_patterns:
        refs = plan.get("evidence_refs", [])
        plan["evidence_refs"] = [r for r in refs if not is_path_excluded(r, excluded_patterns)]
        plan["excluded_by_user"] = [r for r in refs if is_path_excluded(r, excluded_patterns)]
    evidence_limits: dict[str, int] = {}
    if prefs.get("ai_max_files"):
        evidence_limits["max_files"] = int(prefs["ai_max_files"])
    if prefs.get("ai_max_file_chars"):
        evidence_limits["max_chars_per_file"] = int(prefs["ai_max_file_chars"])

    orchestrator = SkillOrchestrator(
        adapter,
        resolved_model,
        provider_key=provider_key,
        temperature=temperature,
        max_tokens=max_tokens,
        on_event=on_event,
        stream=stream,
        evidence_limits=evidence_limits,
    )

    files = project_file_paths(db, project.id)
    root = project_files_dir(project.id)
    analysis_meta = {
        "primary_language": analysis.get("primary_language"),
        "frameworks": analysis.get("framework_names", [])[:12],
        "file_count": (analysis.get("repo") or {}).get("file_count"),
        "analysis_created_at": None,
    }
    latest = latest_analysis(db, project.id)
    if latest is not None and latest.created_at:
        analysis_meta["analysis_created_at"] = to_iso_utc(latest.created_at)

    try:
        result = await orchestrator.run(
            plan,
            analysis=analysis,
            root=root,
            existing_content=existing_content,
            section=section_title_for_id(doc_type, section) if section else None,
        )
    except ProviderError as exc:
        _record_generation(
            db, project, doc_type=doc_type, template=plan.get("template"), provider=provider_key,
            model=resolved_model, plan=plan, result=None, verification=None, status="failed",
            error=exc.message, analysis_meta=analysis_meta,
        )
        raise

    content = sanitize_markdown(result.content).rstrip() + "\n"
    final_content = content
    label = "Generation"
    source = "generation"
    if task == "section" and section and existing_content is not None:
        title = section_title_for_id(doc_type, section)
        final_content = replace_section(existing_content, title, content)
        label = f"Regenerated section: {title}"
        source = "section_regeneration"
    elif task == "improve" and existing_content is not None:
        label = "AI improvement"
        source = "improve"
    else:
        label = f"Generated with {plan.get('template_name') or info['label']}"

    verification = verify_document(final_content, analysis, files, root=root)
    doc = _get_or_create_document(
        db, project, doc_type=doc_type, content=final_content,
        template=plan.get("template") if doc_type == "readme" else None, label=label, source=source,
        language=doc_language.code,
    )
    gen = _record_generation(
        db, project, doc_type=doc_type, template=plan.get("template") if doc_type == "readme" else None,
        provider=provider_key, model=resolved_model, plan=plan, result=result,
        verification=verification, status="completed", document_id=doc.id, analysis_meta=analysis_meta,
    )
    doc.metadata_ = {
        **(doc.metadata_ or {}),
        "last_generation_id": gen.id,
        "verification": verification.get("summary", {}),
        "language": doc_language.code,
    }
    db.commit()

    return {
        "generation_id": gen.id,
        "document_id": doc.id,
        "document_version": doc.version,
        "filename": doc.filename,
        "content": final_content,
        "generated_markdown": content,
        "verification": verification,
        "skill_plan": gen.skill_plan,
        "stages": result.stages,
        "warnings": result.warnings,
        "usage": result.usage,
        "review": result.review,
        "brief": result.brief,
        "revised": result.revised,
        "model": resolved_model,
        "provider": provider_key,
        "task": task,
        "section": section,
        "language": doc_language.code,
        "language_name": doc_language.name,
        "template": plan.get("template"),
        "created_at": to_iso_utc(gen.created_at) or now_iso(),
        "evidence_paths": result.evidence_paths,
        "evidence_redactions": result.evidence_redactions,
    }
