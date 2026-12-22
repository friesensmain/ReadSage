# The Dynamic Skill Engine

The Skill Engine turns repository evidence into a documentation plan. It consists of ten built-in specialist profiles,
a deterministic planner that selects which specialists apply to a request, and a sequential orchestrator that executes
the plan in stages. Planning is local and makes no AI call; only the confirmed execution stages contact a provider.

## Built-in specialists

| Specialist | Mission | Typical evidence trigger |
| --- | --- | --- |
| Repository Analyst | Turn static evidence into a factual brief of what the project is, does and contains | Always active — grounds every stage in repository facts |
| README Expert | Design a README that helps a new developer understand, install and run the project | README/documentation tasks |
| Installation Specialist | Produce accurate setup instructions from manifests and configuration | Package managers, scripts, Docker, env examples |
| API Documentation Expert | Document APIs strictly from detected routes, schemas and specs | API routes or OpenAPI specifications detected |
| Security Documentation Auditor | Ensure security-relevant docs are accurate and do not invite credential exposure | Security files, secret findings, security doc types |
| Open Source Documentation Expert | Guide contribution, licensing, changelog and community docs | Licence, CONTRIBUTING/CHANGELOG/docs, community doc types |
| Technical Writer | Structure headings, clarity, examples and consistent terminology | Drafting/revising long-form documents |
| Dependency Analyst | Extract dependency and package-manager facts | Manifests detected |
| Architecture Analyst | Describe structure, entry points, frameworks and runtime layout | Entry points, frameworks, Docker/compose, source layout |
| Documentation Quality Reviewer | Review drafts for unsupported claims, missing sections and clarity | Review stage of generation |

Each profile in `backend/app/skills/profiles.py` declares its mission, what it cares about, what it avoids, its
output focus, a concrete checklist and a quality bar. The planner adds repository-specific reasons and instructions
derived from evidence.

## Selection

`POST /api/projects/{id}/skills/plan` builds a plan from:

- the active repository analysis (languages, frameworks, manifests, scripts, Docker, CI, tests, env vars, routes,
  docs, licence, secret and injection findings),
- the requested document type and template,
- the output language: an explicit `language` code from the request, otherwise the saved `default_doc_language` for new
  documents (or the existing document's language when improving / regenerating a section); the plan carries
  `language`, `language_name` and `language_native_name`, and stage instructions tell the model to write in that
  language while keeping code, commands, paths and identifiers unchanged,
- the optional user task (`generate_document`, `improve_document`, `regenerate_section`, etc.),
- user exclusions and configured provider/model.

Each selected specialist includes a **reason** string explaining which evidence caused its selection. The plan also
contains stage objectives, instructions, evidence references, hard constraints and a compact evidence context.

Example plan shape:

```json
{
  "doc_type": "readme",
  "template_name": "Professional Open Source",
  "task": "generate_document",
  "language": "en",
  "language_name": "English",
  "language_native_name": "English",
  "execution_model": {
    "type": "sequential_pipeline",
    "stage_count": 3,
    "description": "...",
    "stages": ["brief", "draft", "review"]
  },
  "selected_specialists": [
    { "id": "repository_analyst", "name": "Repository Analyst", "stage": "brief", "reason": "Always active: ..." }
  ],
  "stages": [
    { "index": 0, "key": "brief", "name": "Brief", "output": "json", "specialists": ["repository_analyst"], "objective": "...", "instructions": ["..."], "evidence_refs": ["..."] },
    { "index": 1, "key": "draft", "name": "Draft", "output": "markdown", "specialists": ["..."], "...": "..." },
    { "index": 2, "key": "review", "name": "Review", "output": "json", "specialists": ["..."], "...": "..." }
  ],
  "constraints": ["..."],
  "context": { "...": "..." },
  "excluded_by_user": ["vendor"]
}
```

## Execution model

Generation is an honest **sequential pipeline**:

1. **Brief** — planned JSON summary of confirmed facts, gaps and risks; recoverable on failure.
2. **Draft** — streamed Markdown document; required. A failure here fails the generation.
3. **Review** — JSON review of the draft against evidence; recoverable.
4. **Revision** (optional) — runs only when the review reports high-severity issues.

Later stages read the outputs of earlier stages; there are no parallel autonomous agents. The UI reports stage
progress, durations and token usage exactly as recorded.

### Task variants

- **Generate** (`generate_document`): all three stages (and optional revision).
- **Improve** (`improve_document`): reuses the existing document and, when supplied, feeds audit findings into the
  prompt. Requires an existing saved document of that type.
- **Regenerate section** (`regenerate_section`): targets a single H2 section, skips the brief stage, and merges the
  rewritten section back into the full document.

### Failure handling

- Provider/adapter failures surface as structured `ApiError` / SSE `error` events with provider-safe messages.
- Missing provider configuration fails before any evidence is sent (`409 conflict`, `details.action =
  configure_provider`).
- Brief and review failures are recoverable (the pipeline records a warning and continues); draft failure is fatal.
- The Studio's streaming run can be stopped from the UI; the partial stream is not saved as a document.

## Evidence package

Before generation, `POST /api/projects/{id}/generate/preview` returns:

- resolved provider and model,
- the resolved document language (`language`, `language_name`),
- a notice explaining that listed evidence will be sent to that provider,
- per-file entries with characters, truncation flag, redaction count, injection lines removed and secret findings
  flag,
- totals (files, characters, redactions), user exclusions, the sequential stages and specialist names.

Evidence collection applies, in order: imported-snapshot reading (never executes code), user exclusions, binary and
size limits, secret redaction, prompt-injection line stripping and per-file/total character limits from settings.
The user must confirm this package in the UI before the stream request is made.
