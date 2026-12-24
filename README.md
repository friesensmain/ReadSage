<p align="center">
  <img src="docs/logo.png" alt="ReadSage logo" width="120" />
</p>

<h1 align="center">ReadSage</h1>

<p align="center">
  Local-first AI repository intelligence and documentation platform.<br/>
  FastAPI + SQLite backend · React + TypeScript + Tailwind frontend · binds to <code>127.0.0.1</code> only
</p>

<p align="center">
  <a href="https://github.com/friesensmain/ReadSage/actions/workflows/ci.yml"><img src="https://github.com/friesensmain/ReadSage/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a>
</p>

<p align="center">
  <a href="https://github.com/friesensmain/ReadSage">Repository</a> ·
  <a href="https://github.com/friesensmain/ReadSage/issues">Issues</a> ·
  <a href="https://github.com/friesensmain/ReadSage/releases">Releases</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

ReadSage imports a repository snapshot (ZIP, local folder, files, or GitHub), analyses it **statically**, lets a
deterministic **Dynamic Skill Engine** choose the specialists and sequential stages needed for a document, shows you
the **exact evidence package** that will be sent to your chosen AI provider, and then generates, verifies, audits and
saves documentation — README, CONTRIBUTING, CHANGELOG, SECURITY, CODE_OF_CONDUCT, API reference and installation guides.

Repository code is **never executed**. API keys live in your operating system credential store (or an encrypted local
fallback). Everything stays on your machine except the repository evidence you explicitly confirm for an AI call.

> **Test status:** ReadSage's own REST API is tested. **210 backend pytest tests** exercise every route (health,
> catalog/languages, projects, import/analysis, documents/history, providers, GitHub, settings, backup/restore/reset,
> skill plan, generation preview/generate/improve/regenerate-section, audit, verification); an **18/18 live smoke
> test** runs against the real backend and production build; and a real-browser **Playwright E2E** run covers the main
> user flows. Outbound calls to third-party AI providers and GitHub are tested with `httpx.MockTransport` and a fake
> AI adapter; live calls with real provider keys or a real GitHub account were not exercised in the build environment.
> See [Testing](#testing) and [Known limitations](#known-limitations--honest-status).

---

## Table of contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Architecture](#architecture)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [API overview](#api-overview)
- [Using ReadSage](#using-readsage)
- [AI providers, privacy and credentials](#ai-providers-privacy-and-credentials)
- [Security model](#security-model)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Known limitations & honest status](#known-limitations--honest-status)
- [Documentation](#documentation)
- [License](#license)

---

## Screenshots

Captured from local ReadSage `0.1.1`/`0.1.2` instances running against an imported snapshot of this repository
(English UI, Navy theme unless noted; the Dark red dashboard was recaptured on `0.1.2`). No provider or GitHub calls
were made: the provider shown in Connections uses a placeholder key, and the evidence preview was never sent.

| | |
|:--:|:--:|
| [![Dashboard](docs/screenshots/01-dashboard.png)](docs/screenshots/01-dashboard.png)<br/>**Dashboard** — imported projects, catalog counts and recent generations at a glance. | [![Project workspace](docs/screenshots/02-project-workspace.png)](docs/screenshots/02-project-workspace.png)<br/>**Project workspace** — static analysis summary, stack, latest audit and quick actions. |
| [![Repository Explorer](docs/screenshots/03-explorer.png)](docs/screenshots/03-explorer.png)<br/>**Repository Explorer** — read-only file tree and Monaco viewer for the indexed snapshot. | [![Documentation Studio](docs/screenshots/04-studio-plan.png)](docs/screenshots/04-studio-plan.png)<br/>**Documentation Studio** — deterministic skill plan with sequential specialists chosen from repository evidence. |
| [![Evidence preview](docs/screenshots/05-evidence-preview.png)](docs/screenshots/05-evidence-preview.png)<br/>**Evidence preview** — exact files, characters and redactions shown before any AI transmission. | [![Documentation Auditor](docs/screenshots/06-auditor.png)](docs/screenshots/06-auditor.png)<br/>**Documentation Auditor** — heuristic quality scores and findings with explicit limitations. |
| [![Connections](docs/screenshots/07-connections.png)](docs/screenshots/07-connections.png)<br/>**Connections** — AI providers and GitHub; credentials stay local and only masked hints are shown. | [![Settings](docs/screenshots/08-settings.png)](docs/screenshots/08-settings.png)<br/>**Settings** — appearance, language, generation preferences and local runtime details. |
| [![Studio skills](docs/screenshots/09-studio-skills.png)](docs/screenshots/09-studio-skills.png)<br/>**Studio skills** — evidence-backed specialists and stages for the current task. | [![Studio templates](docs/screenshots/10-studio-templates.png)](docs/screenshots/10-studio-templates.png)<br/>**Studio templates** — 12 README templates with live preview, structure and conventions. |
| [![Turkish interface](docs/screenshots/11-turkish-white-theme.png)](docs/screenshots/11-turkish-white-theme.png)<br/>**Turkish interface, White theme** — one of 9 interface languages and 4 color themes. | [![Dark red theme](docs/screenshots/12-dark-red-dashboard.png)](docs/screenshots/12-dark-red-dashboard.png)<br/>**Dark red theme** — Dashboard with the alternative dark accent palette. |

---

## Features

### Repository import & static analysis

- Import from **ZIP archive**, **local folder** (`webkitdirectory`), **individual files** (drag & drop or picker), or a
  **GitHub repository URL/branch** (public repository; private repos when a GitHub account is connected). GitHub
  imports download the branch archive (zipball) in one request first and extract it with the same hardened ZIP guards;
  if that fails they fall back to fetching files individually. Partial imports list failed, truncated, skipped or
  fallback details in the Projects list and project workspace.
- Hardened archive extraction: path traversal, absolute paths, oversized archives/file counts and suspicious files are
  rejected or skipped. `.env` files are never imported (only `.env.example` and similar templates are).
- Static analysis detects: languages (percentage/bytes/files), frameworks with evidence, package managers, build tools,
  manifests, scripts, entry points, Docker/Compose, CI providers/workflows/commands, test frameworks/files, env
  examples and referenced-but-undocumented variables, license (SPDX), API routes/specs, existing docs, secret-like
  values (counts only) and prompt-injection-like lines.
- Analysis runs automatically after import and can be re-run from the project workspace.

### Repository Explorer

- Browse the imported snapshot tree, filter by path, open read-only files in a **locally bundled Monaco editor**
  (syntax highlighting, no CDN), inspect metadata, copy paths. Binary files are never decoded as text.

### Documentation Studio

- **7 document types:** `readme`, `contributing`, `changelog`, `security`, `code_of_conduct`, `api`, `installation`.
- **9 document languages:** the AI writes the document in English, Turkish, German, French, Spanish, Portuguese,
  Italian, Polish or Dutch. Pick a default in Settings or override it for a single run in the Studio; improving or
  regenerating a section of an existing document keeps that document's language unless you change it.
- **12 README templates:** Minimal, Professional Open Source, Developer Tool, SaaS Product, CLI Application,
  API / Backend, Frontend Application, Python Package, JavaScript / TypeScript Package, Full-Stack Application,
  Library / SDK, Mobile Application.
- Build a **skill plan** (specialists selected from repository evidence), **preview the exact transmission**
  (provider, model, notice, files, characters, redactions, injection lines removed, excluded paths, stages,
  specialists) and tick an explicit confirmation checkbox before anything is sent.
- Generation **streams over SSE** through a sequential pipeline with per-stage progress and a Stop button.
- Tabbed workspace: **Editor** (Monaco Markdown), **Preview** (sanitised GitHub-flavoured Markdown), **Sections**
  (reorder, remove, regenerate a single section and merge it), **Versions** (line diff against current draft and
  restore), **Verification** (claim statuses) and **Audit** (score, findings, one-click *Improve with audit findings*).
- Save creates a new document version; copy, download `.md`, or write the document into the imported project's
  `generated/` folder.
- Generation/auto-save also records the result in **Generation History**.

### Dynamic Skill Engine

- **10 built-in specialists** (not user-authored plugins): Repository Analyst, README Expert, Installation
  Specialist, API Documentation Expert, Security Documentation Auditor, Open Source Documentation Expert,
  Technical Writer, Dependency Analyst, Architecture Analyst, Documentation Quality Reviewer.
- The planner selects specialists and composes **three sequential stages**: brief (JSON, recoverable) → draft
  (streamed Markdown, required) → review (JSON, recoverable), with an optional targeted revision only when the review
  reports high-severity issues. This is an honest sequential pipeline, **not** parallel autonomous agents.
- The **Skills** tab in the Studio (also reachable from the project workspace) shows the plan: selected specialists and
  why, stage objectives/instructions/evidence, constraints, context facts and user exclusions. Planning itself is
  local and makes no AI call.
- Section regeneration reuses the relevant specialists and skips the brief stage.

### Documentation Auditor & static verification

- **Verification** checks commands, file paths, claims and links against the repository snapshot: `verified`,
  `partially_verified`, `unverified`, `contradicted`, each with evidence and location.
- **Audit** scores eight weighted categories (Completeness, Accuracy & Claims, Setup Instructions, Configuration,
  API Reference, Community & License, Security, Links & Structure) with applicability awareness (e.g. API reference is
  marked n/a when the repository has no API).
- Findings are explicitly classified as **verified errors**, **potential issues** or **recommendations**, each with
  evidence and a suggestion. The score ships with a clear heuristic disclaimer.
- Audit a saved document or pasted Markdown. *Improve with AI* feeds the audit findings into a new draft and shows
  the improved result (requires a saved document of that type).

### Providers

- Five adapters behind one interface: **OpenRouter, DeepSeek, OpenAI, Google Gemini, Anthropic Claude**.
- Add/update/remove API keys (only a masked hint is ever returned to the browser), test connectivity (latency + model
  count), fetch **live model lists** from the provider, choose a default model and a global default provider, override
  base URL and temperature.
- Model lists are discovered at runtime; there are no hardcoded model catalogs presented as truth. If no provider is
  configured, all local features still work and generation fails cleanly with a guidance error.

### GitHub integration

- Connect with a **Personal Access Token** (stored in the credential store, never shown again), optional **OAuth
  Device Flow** only when you configure your own OAuth App client ID (`READSAGE_GITHUB_CLIENT_ID`) — ReadSage never
  invents or ships a client ID.
- Browse visible repositories and branches, choose a saved project document, and generate a **push preview**: remote
  existence, remote SHA, unified diff, additions/deletions and status (`create` / `update` / `unchanged`).
- Pushing requires ticking the confirmation box; the push call sends `confirm: true` plus the reviewed
  `expected_remote_sha` so concurrent remote changes are not silently overwritten.
- The selected repository, branch and resolved `owner`/`repo` target are sent explicitly for both preview and push;
  the backend validates the target names and rejects deleted/changed remote files with a request to refresh the diff.

### History, Templates & Settings

- **Generation History** (Studio → History tab): filter by project/document type, paginate, inspect content (rendered
  or raw Markdown), executed stages, specialists, plan context and verification claims; restore as a new document
  version, delete, export Markdown.
- **Templates** (Studio → Templates tab): live rendered preview (sanitised), section structure, optional/excluded
  sections, badge placement, table-of-contents policy, examples, conventions, and *Use this template*.
- **Settings**: **Appearance & language** (4 color themes and 9 interface languages), generation preferences (excluded
  paths, max AI files / characters per file, default template, default document language), runtime details (data dir,
  binding, credential backend, version), privacy posture from the backend, **backup** (JSON, never contains API keys
  or GitHub tokens), **restore**, and **reset** guarded by typing `DELETE`.

### Interface

- **Six-destination sidebar:** Dashboard, Projects, Studio, Auditor, Connections (AI Providers + GitHub tabs) and
  Settings. Repository Explorer opens from the project workspace; History, Skills and Templates are tabs inside
  Studio. Legacy URLs redirect to the matching tab.
- **9 interface languages:** English, Türkçe, Deutsch, Français, Español, Português, Italiano, Polski and Nederlands.
  The first visit follows the browser language (falling back to English); the choice is saved per browser and can be
  changed instantly in Settings. Menus, forms, toasts, empty states and error messages are translated.
- **4 color themes:** Navy (default), Black, White and Dark red — applied instantly from Settings → Appearance.
- Collapsible sidebar, **command palette** (`Ctrl/Cmd+K`, including a theme-cycle action), keyboard shortcuts,
  responsive layout, toast notifications, empty/error/loading states, and honest notices wherever behaviour is
  heuristic or unavailable.

---

## Architecture

```mermaid
flowchart LR
  Browser["React SPA<br/>Vite · TS · Tailwind · Monaco"] -->|"/api on 127.0.0.1:8765"| API["FastAPI routes"]
  subgraph Backend["backend/app"]
    API --> Services["services<br/>(projects, providers, credentials, app settings)"]
    API --> Repo["repository<br/>safe importer · static analyzer"]
    API --> Skills["skills<br/>planner · profiles · orchestrator"]
    API --> Gen["documentation<br/>templates · generation pipeline"]
    API --> Verif["verification<br/>static claim checks"]
    API --> Audit["auditor<br/>weighted findings & score"]
    API --> GH["github<br/>client · oauth · service"]
    Services --> DB[("SQLite + Alembic")]
    Services --> Storage[("data dir<br/>projects/&lt;id&gt;/files · generated")]
    Services --> Creds["keyring or Fernet file fallback"]
    Gen --> Adapters["providers<br/>OpenRouter · DeepSeek · OpenAI · Gemini · Anthropic"]
  end
  Adapters -->|"HTTPS, only confirmed evidence"| LLM["AI providers"]
  GH -->|"HTTPS, only on explicit action"| GitHub["GitHub API"]
```

- **Backend:** Python 3.11, FastAPI, Pydantic v2, SQLAlchemy 2, SQLite, Alembic, httpx, keyring + cryptography (Fernet
  fallback), platformdirs, PyYAML. Binds to `127.0.0.1`; single-user local service.
- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS, shadcn/ui-style primitives built in-repo, Lucide icons,
  Monaco (bundled locally with workers), TanStack Query, Zustand, react-markdown + remark-gfm + rehype-sanitize.
- **Serving:** in production FastAPI serves `frontend/dist` from the same origin as the API (with CSP and security
  headers). In development Vite proxies `/api` to `127.0.0.1:8765`.
- **Data directory:** platform user-data directory (e.g. `%LOCALAPPDATA%\ReadSage` on Windows,
  `~/.local/share/ReadSage` on Linux), overridable with `READSAGE_DATA_DIR`. It contains `readsage.db`, `projects/`,
  `tmp/` and (when keyring is unavailable) encrypted credential material.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Quick start

### Requirements

- **Python 3.11+** with `venv`
- **Node.js 20+** and npm
- A modern browser (Chromium, Firefox or Safari; Monaco requires Web Workers, which are served from the local bundle)

### Option A — one-command launchers

```powershell
# Windows PowerShell
.\scripts\start.ps1
```

```sh
# Linux / macOS
./scripts/start.sh
```

The launcher creates the backend virtualenv and installs dependencies if missing, installs frontend packages and
builds the SPA when needed, starts the backend on `127.0.0.1:8765`, waits for health, and opens the browser. Use
`-SkipBuild` (PowerShell) or `READSAGE_SKIP_BUILD=1` (sh) to reuse an existing build.

### Option B — manual setup

**Backend**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8765
```

```sh
# Linux / macOS
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
```

Alembic migrations run automatically on startup. For development tooling install the extras:
`.venv/Scripts/python -m pip install pytest pytest-asyncio ruff mypy`.

**Frontend**

```sh
cd frontend
npm ci                 # or: npm install
npm run build          # outputs frontend/dist, served by the backend at http://127.0.0.1:8765
```

Then start the backend as above and open **http://127.0.0.1:8765**.

**Frontend dev server (hot reload)**

```sh
cd frontend
npm run dev            # http://127.0.0.1:5173, proxies /api → http://127.0.0.1:8765
```

API docs (OpenAPI/Swagger) are available at http://127.0.0.1:8765/docs when the backend is running.

### First run

1. Open the app → **Projects → Import project** and drop `examples/sample-python-api` (create
   `frontend/e2e/fixtures/sample-python-api.zip` with `python scripts/make_sample_zip.py` or upload the folder/files).
2. Without an AI key you can already: explore files, analyse the repository, inspect the skill plan, run the
   Auditor on pasted Markdown, browse templates, manage backups and review history.
3. To generate documents: **Connections → AI Providers → Configure** a provider with your API key, test it, pick a
   model and mark it as default (or set a project default). Then open **Studio → Plan → Generate → review
   transmission → confirm**. Pick the document language next to the template (it defaults to your saved preference).

---

## Configuration

All runtime settings use the `READSAGE_` prefix and can be set as environment variables or in `backend/.env`
(see [`.env.example`](.env.example)). Defaults are safe for local use.

| Variable | Default | Purpose |
| --- | --- | --- |
| `READSAGE_DATA_DIR` | platform user-data dir | SQLite DB, imported snapshots, generated files, fallback credential files |
| `READSAGE_HOST` / `READSAGE_PORT` | `127.0.0.1` / `8765` | Expected local address (the uvicorn CLI flags control the actual bind) |
| `READSAGE_LOG_LEVEL` | `INFO` | Backend log level; logs redact secrets |
| `READSAGE_DISABLE_KEYRING` | `false` | Use the Fernet-encrypted local file fallback instead of the OS keyring |
| `READSAGE_GITHUB_CLIENT_ID` | *(empty)* | Enables GitHub OAuth device flow when set to your own OAuth App client ID |
| `READSAGE_GITHUB_CLIENT_SECRET` | *(empty)* | Reserved for OAuth app configuration |
| `READSAGE_MAX_UPLOAD_BYTES` | `104857600` | Max archive upload size (100 MiB) |
| `READSAGE_MAX_EXTRACTED_BYTES` | `524288000` | Max extracted/import total (500 MiB) |
| `READSAGE_MAX_FILE_COUNT` | `20000` | Max files per import |
| `READSAGE_MAX_FILES_FOR_AI` | `40` | Default evidence file budget for AI |
| `READSAGE_MAX_FILE_BYTES_FOR_AI` | `60000` | Default per-file character/byte budget for evidence |

Per-user preferences are stored in the database and edited in **Settings**: `excluded_paths`, `ai_max_files`,
`ai_max_file_chars`, `default_template`, `default_doc_language`.

---

## API overview

Every endpoint is served under `http://127.0.0.1:8765/api`. Interactive OpenAPI docs are at
[http://127.0.0.1:8765/docs](http://127.0.0.1:8765/docs) and the schema at `/openapi.json`. Errors use a structured
JSON envelope with a stable `code`; state-changing requests are protected by the origin guard.

| Area | Endpoints |
| --- | --- |
| Meta | `GET /api/health`, `GET /api/catalog/stats`, `GET /api/doc-types`, `GET /api/languages`, `GET /api/templates`, `GET /api/templates/{template_id}` |
| Projects | `POST /api/projects/import`, `POST /api/projects/github`, `GET /api/projects`, `GET/PATCH/DELETE /api/projects/{project_id}`, `GET /api/projects/{project_id}/tree`, `GET /api/projects/{project_id}/file`, `POST /api/projects/{project_id}/analyze`, `GET /api/projects/{project_id}/analysis`, `GET /api/projects/{project_id}/documents` |
| Planning & generation | `POST /api/projects/{project_id}/skills/plan`, `POST /api/projects/{project_id}/generate/preview`, `POST /api/projects/{project_id}/generate`, `POST /api/projects/{project_id}/generate/stream` (SSE), `POST /api/projects/{project_id}/improve`, `POST /api/projects/{project_id}/regenerate-section` |
| Verification & audit | `POST /api/projects/{project_id}/verify`, `POST /api/projects/{project_id}/audit`, `GET /api/projects/{project_id}/audits` |
| Documents | `GET/PUT/DELETE /api/documents/{document_id}`, `GET /api/documents/{document_id}/versions/{version_id}`, `POST /api/documents/{document_id}/versions/{version_id}/restore`, `POST /api/documents/{document_id}/save-to-project`, `GET /api/documents/{document_id}/download` |
| History | `GET /api/history`, `GET/DELETE /api/history/{generation_id}`, `POST /api/history/{generation_id}/restore`, `GET /api/history/{generation_id}/export` |
| Providers | `GET/POST /api/providers`, `PATCH/DELETE /api/providers/{provider}`, `DELETE /api/providers/{provider}/key`, `POST /api/providers/{provider}/test`, `GET /api/providers/{provider}/models` |
| GitHub | `GET /api/github/status`, `POST /api/github/connect`, `POST /api/github/device/start`, `POST /api/github/device/poll`, `POST /api/github/disconnect`, `GET /api/github/repositories`, `GET /api/github/repos/{owner}/{repo}`, `GET /api/github/repos/{owner}/{repo}/branches`, `POST /api/github/push-preview`, `POST /api/github/push` |
| Settings | `GET/PATCH /api/settings`, `GET /api/settings/backup`, `POST /api/settings/restore`, `POST /api/settings/reset` |

GitHub push preview/push accept optional `owner`/`repo` fields to target another repository; they are validated and
default to the project's source repository. Project summaries expose `import_stats` diagnostics (`failure_count`,
`failures`, `truncated`, `skipped`, `partial`, `import_method`, `fallback_reason`).

Plan, preview, generate, improve and regenerate-section requests accept an optional `language` code (`en`, `tr`,
`de`, `fr`, `es`, `pt`, `it`, `pl`, `nl`). When omitted, new documents use `default_doc_language` from settings and
edits to an existing document keep that document's language.

---

## Using ReadSage

### Workflow

1. **Import** — dashboard → *Import project* → ZIP / Folder / Files / GitHub; optional custom project name.
2. **Analyse** — automatic on import; re-run from the project workspace. Inspect the detected stack, env vars, scripts,
   routes, docs, secrets and prompt-injection flags.
3. **Explore** — Repository Explorer (opened from the project workspace) for read-only source inspection.
4. **Plan** — Studio *Plan* (or the Studio **Skills** tab) to see specialists, sequential stages, constraints and the
   document language.
5. **Preview evidence** — Studio *Generate* opens the transmission preview. Check the provider, model, document
   language, files, characters, redactions, excluded paths and stages, then tick the confirmation box.
6. **Generate** — streamed sequential pipeline with per-stage progress; on completion the document is saved as a new
   version and recorded in History. Without a configured provider the backend refuses cleanly (`409`,
   `details.action = configure_provider`) and nothing is sent.
7. **Edit & refine** — Monaco editor, live preview, reorder sections, regenerate a single section, audit and
   *Improve with AI*, restore earlier versions, save.
8. **Verify & audit** — static claim verification and evidence-based scoring with explicit disclaimers.
9. **Publish** — copy/download Markdown, write into `generated/`, or push to GitHub after reviewing the diff.

### Document types

| Type | Filename | Focus |
| --- | --- | --- |
| `readme` | `README.md` | Project overview, setup, usage (uses the selected template) |
| `contributing` | `CONTRIBUTING.md` | Development workflow, conventions, PR process |
| `changelog` | `CHANGELOG.md` | Change history grounded in repository evidence |
| `security` | `SECURITY.md` | Security policy, reporting, supported versions |
| `code_of_conduct` | `CODE_OF_CONDUCT.md` | Community standards |
| `api` | `API.md` | HTTP/programmatic interfaces from detected routes/specs |
| `installation` | `INSTALLATION.md` | Grounded install and environment setup |

### Verification and audit semantics

- `verified` — repository evidence directly supports the claim/command/path.
- `partially_verified` — some evidence exists, with gaps.
- `unverified` — no repository evidence either way (for example runtime-only behaviour). This is not a failure claim.
- `contradicted` — repository evidence directly conflicts with the claim.
- Audit findings are classified as `verified_error`, `potential_issue` or `recommendation`; the score is a heuristic
  indicator, not a guarantee. See the disclaimer shown in the Auditor.

---

## AI providers, privacy and credentials

### Provider adapters

| Provider | Key | Notes |
| --- | --- | --- |
| OpenRouter | `openrouter` | OpenAI-compatible API, live model discovery, streaming |
| DeepSeek | `deepseek` | OpenAI-compatible API, live model discovery, streaming |
| OpenAI | `openai` | Live model discovery, streaming |
| Google Gemini | `gemini` | Live model discovery, streaming |
| Anthropic Claude | `anthropic` | Live model discovery, streaming |

Resolution order is deterministic: request override → project default → global default. ReadSage never silently
switches providers or models. API keys are sent only to that provider's API over HTTPS. Model identifiers are discovered
from the provider at runtime; the only static provider metadata is adapter routing info and documentation URLs.

### Credential storage

- Primary: the operating system keyring via `keyring` (with a startup/availability probe).
- Fallback (or when `READSAGE_DISABLE_KEYRING=true`): Fernet-encrypted local files (`credentials.enc` and a key file),
  restricted to the current user where the OS supports it.
- Account names: `provider:<key>` for provider API keys, `github:token` for GitHub.
- Keys are **never** returned by any API (only `has_api_key` and a masked hint), never included in backups, and are
  redacted from logs.

### What is sent to AI

Only the evidence package listed in the transmission preview: selected repository files after user exclusions,
secret redaction, prompt-injection line removal, truncation to configured limits, plus the document type, template and
specialist instructions. Nothing is sent until you confirm the preview. Without a configured provider, no AI request
is made.

---

## Security model

- **Loopback only:** intended to run on `127.0.0.1`; CORS allows only `localhost`/`127.0.0.1` dev and app origins.
- **Origin guard:** state-changing `/api` requests with a foreign `Origin` or `Sec-Fetch-Site: cross-site` are rejected
  with `403 forbidden_origin`.
- **Security headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
  restrictive `Permissions-Policy`; the SPA response sets a Content-Security-Policy that only allows same-origin
  scripts/workers (Monaco is bundled locally) and same-origin API connections.
- **No repository execution:** ReadSage never runs installs, scripts, tests, containers or repository code. Analysis,
  verification and auditing are static reads.
- **Safe imports:** ZIP traversal and absolute paths are rejected; file count and size limits are enforced; `.env`
  files and excluded directories are skipped; binary files are detected and not shown as text.
- **Path safety:** file reads and writes use path containment checks (`safe_join` / `is_within`).
- **Secret handling:** API keys are masked in responses and redacted in logs; repository evidence is scanned and
  secret-like values are redacted before AI transmission; backups never include credentials.
- **Prompt-injection mitigation:** repository lines that resemble instructions to an AI model are flagged in analysis
  and stripped from the transmitted evidence; the transmission preview reports how many lines were removed.
- **Safe Markdown:** AI and repository Markdown is sanitised with `rehype-sanitize` (no raw HTML scripts, iframes,
  event handlers or `javascript:` URLs); links open with `rel="noreferrer noopener nofollow"`.
- **Explicit confirmations:** AI transmission requires the preview confirmation checkbox; GitHub push requires a
  reviewed diff and confirmation plus the expected remote SHA; workspace reset requires typing `DELETE`.

See [SECURITY.md](SECURITY.md) and [docs/SECURITY.md](docs/SECURITY.md) for the threat model and reporting process.

---

## Testing

All commands below were **actually run** in the build environment (Windows, Python 3.11 virtualenv, Node/npm with the
versions in `frontend/package-lock.json`) on **2026-12-24**.

### Backend

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m ruff check app tests
.\.venv\Scripts\python.exe -m mypy app --ignore-missing-imports
```

| Check | Result |
| --- | --- |
| `pytest -q` | **210 passed**, 1 warning (Starlette `TestClient`/`httpx` deprecation from FastAPI) |
| `ruff check app tests` | **All checks passed** |
| `mypy app --ignore-missing-imports` | **Success: no issues found in 64 source files** |

Backend tests cover security (origin guard, ZIP traversal, path safety, Markdown/log redaction), imports, provider
adapters (request shapes, streaming, model discovery, error mapping via `httpx.MockTransport`), provider default and
key lifecycle rules, the Dynamic Skill Engine, static verification, the auditor, the full generation flow with a fake
adapter (brief → draft → review, revision, section regeneration, improve), document-language persistence and the
`/api/languages` catalog, GitHub (PAT, device flow, zipball-first import with blob fallback, partial failures, push
preview/push targets and rules, client retries/rate limits/pagination), backup/restore validation and rollback,
settings, history restore guards, streaming cleanup/session isolation and UTC timestamp serialization.

### Frontend

```sh
cd frontend
npx tsc -b --pretty false      # or: npm run typecheck
npx eslint .                   # or: npm run lint
npx vitest run                 # or: npm test
npm run build                  # tsc -b && vite build
```

| Check | Result |
| --- | --- |
| TypeScript (`tsc -b`) | **clean** |
| ESLint | **0 errors, 0 warnings** |
| Vitest | **15 files, 68 tests passed** |
| Vite production build | **built** (`frontend/dist`); warning: Monaco chunk ≈ 3.35 MB (862 kB gzip), separate lazy-friendly chunk |

Frontend tests (Vitest + Testing Library, jsdom) cover: Markdown parsing/section/reorder/diff helpers; Markdown preview
sanitisation (scripts, event handlers, `javascript:` URLs, GFM tables); UTC-safe date/relative-time helpers; the API
client (errors, network failures, SSE parsing across chunks); the Providers page (masked key only, live test,
configure via JSON body, explicit `is_default: false`, error state); the Studio flow (transmission preview →
confirmation required → SSE stream → rendered result; missing-provider error; skill plan; project-switch reset);
the Projects import flow (dialog tabs, GitHub import request/error, list rendering, partial-import warning badge);
the project workspace (all languages shown, detailed import warnings); GitHub push target payloads and project
switching; Auditor and Explorer project-switch resets; History (list, detail tabs, restore, error/empty states);
the Settings page (theme switching, default document language, interface language switching with persistence); the
Monaco-per-theme mapping; and the i18n runtime (key parity and placeholder parity across all 9 languages,
interpolation, fallback, theme/language store mapping).

### Live smoke test against the real backend + production build

```sh
# terminal 1
cd backend
READSAGE_DATA_DIR=/tmp/readsage-smoke READSAGE_DISABLE_KEYRING=true \
  .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
# terminal 2
backend/.venv/Scripts/python.exe scripts/smoke_test.py   # Windows path; any Python with httpx works
```

Result: **18/18 checks passed** — health, SPA `index.html` and security headers, SPA fallback route `/studio`, hashed
asset delivery, 12 templates + 7 document types, 5 providers, sample ZIP import, tree/file reads, static analysis
(FastAPI, 5 routes), skill plan (10 specialists, 3 stages), clean `409` when no provider is configured, audit, static
verification, settings runtime, backup JSON, `403` for cross-origin state-changing request, structured API 404, and
project cleanup. No AI key or GitHub token is required.

### Browser E2E (Playwright, real Chromium)

```sh
cd frontend
npm run build
npx playwright test
```

Result: **1 test passed** (≈17 s) against the real FastAPI backend serving `frontend/dist` with an isolated data
directory: dashboard, ZIP import through the dialog, auto-analysis, re-analysis, Explorer tree + locally bundled Monaco
(worker requested from `/assets`, no CDN), Studio skill plan and clean no-provider error, Auditor on pasted Markdown,
empty History (Studio → History tab), Connections → AI Providers, Templates live preview, Settings persistence across
reload, theme switching (White → Navy), and command palette navigation — with zero uncaught page errors.

> Environment note: `npx playwright install chromium` for the installed Playwright version (1.66.1) was not run here
> because no matching browser build was cached. The test was executed by pointing `PLAYWRIGHT_CHROMIUM_EXECUTABLE` at
> a preinstalled Chromium build (see `playwright.config.ts`); on a clean machine run `npx playwright install chromium`
> first and do not set that variable. In CI this is handled by `.github/workflows/ci.yml`.

### Tested API coverage and third-party mocks

- **ReadSage REST API — tested.** Every endpoint is covered by the 210-test pytest suite over ASGI and by the 18/18
  live smoke test against the running backend; the main user flows are also exercised by the Playwright E2E run
  against the production build.
- **AI provider integration — tested with mocked transport.** Request/response shapes, streaming and model discovery
  for OpenRouter, DeepSeek, OpenAI, Gemini and Anthropic are verified with `httpx.MockTransport`; the generation
  pipeline is verified with a fake adapter. Live calls to the external provider APIs with real keys were not exercised
  in the build environment.
- **GitHub integration — tested with mocked HTTP.** PAT connection, repository listing, branches, push preview, push
  requirements and the device-flow state machine are verified with mocked GitHub HTTP responses. Real calls to the
  GitHub API with a real account were not exercised in the build environment.
- **Full AI generation inside the browser E2E:** the UI streaming path is covered by the frontend Vitest test with
  mocked HTTP/SSE, and the backend pipeline is covered by pytest with a fake adapter.
- **Backup restore / workspace reset in the browser:** the endpoints and UI logic are covered by backend tests and
  component logic; the click-through is not part of the E2E script.

---

## Project structure

```text
ReadSage/
├─ backend/
│  ├─ app/
│  │  ├─ api/routes/        health (+ catalog, templates, languages), projects, documents, history, providers, github, settings
│  │  ├─ auditor/           evidence-based heuristics, categories, findings, disclaimer
│  │  ├─ core/              config, errors, logging/redaction, security helpers
│  │  ├─ database/          SQLAlchemy engine/session/base
│  │  ├─ documentation/     7 doc-type definitions, 12 README templates, output languages, generator/orchestrator helpers
│  │  ├─ github/            REST client, OAuth device flow, service
│  │  ├─ models/            Project, ProjectFile, Document, DocumentVersion, Generation, AuditRun, ProviderConfig, AppSetting…
│  │  ├─ providers/         base adapter + OpenRouter, DeepSeek, OpenAI, Gemini, Anthropic
│  │  ├─ repository/        safe importer, ZIP/text extraction, static analyzer, evidence builder
│  │  ├─ schemas/           Pydantic request/response models
│  │  ├─ services/          project/provider/credential/app-settings services
│  │  ├─ skills/            profiles (10 specialists), planner, orchestrator
│  │  ├─ verification/      static commands/paths/claims verifier
│  │  └─ main.py            FastAPI app, origin guard, security headers, SPA serving
│  ├─ alembic/              migration environment + 0001_initial
│  ├─ tests/                pytest suite (210 tests)
│  ├─ pyproject.toml · requirements.txt · alembic.ini
├─ frontend/
│  ├─ src/
│  │  ├─ app/               router, query client, root
│  │  ├─ components/ui/     button, badge, card, dialog, input/select/textarea/switch, tabs, feedback/toaster…
│  │  ├─ components/layout/ AppShell (sidebar, status bar, shortcuts) + command palette
│  │  ├─ components/shared/ MarkdownPreview, CodeEditor (Monaco), DiffView, StatusBadge, ProjectPicker, StatCard
│  │  ├─ hooks/             TanStack Query hooks; toast, theme/language sync, shortcuts and debounce helpers
│  │  ├─ i18n/              9 interface languages: en fragments + 8 locale JSON files, translate/useTranslation
│  │  ├─ lib/               api client (incl. SSE), markdown helpers, Monaco local setup, utils
│  │  ├─ pages/             feature pages (incl. Connections) + tests
│  │  ├─ stores/            Zustand UI store (theme, language, sidebar, toasts, active project)
│  │  ├─ test/              Vitest setup, fixtures, render/mock helpers
│  │  └─ types/             shared TypeScript interfaces
│  ├─ e2e/                  Playwright spec, server launcher, generated ZIP fixture
│  ├─ public/logo.png · src/index.css · vite.config.ts · playwright.config.ts
├─ examples/sample-python-api/   fixture FastAPI project used by tests and smoke imports
├─ scripts/                 start.ps1, start.sh, smoke_test.py, make_sample_zip.py
├─ docs/                    ARCHITECTURE.md, SECURITY.md, AI_SKILLS.md, LIMITATIONS.md, logo.png
├─ AGENTS.md                coding-agent guide: architecture, commands, i18n and safety rules
├─ .github/                 CI workflow, issue templates, PR template
├─ README.md · LICENSE · CONTRIBUTING.md · CODE_OF_CONDUCT.md · SECURITY.md · CHANGELOG.md
├─ .env.example · .gitignore · Makefile
```

---

## Known limitations & honest status

- **Third-party live calls were not exercised in this environment.** ReadSage's own API is covered by the backend
  suite, live smoke test and Playwright E2E, and outbound provider/GitHub HTTP behaviour is covered by mocked
  transport tests. Real external API behaviour (rate limits, provider-specific streaming quirks, model availability,
  GitHub token scopes or OAuth app configuration) has not been observed live; treat first live use as a shakedown.
- **Desktop packaging is not included.** ReadSage runs as a local web application served from `127.0.0.1:8765`
  (with launcher scripts). There is no Electron/Tauri installer, auto-update or native menu.
- **Static heuristics, not ground truth.** Language/framework/route detection, verification and audit scores are
  deterministic static heuristics. They can miss dynamically registered routes, unusual layouts or runtime-only
  behaviour; `unverified` means "not decidable from the snapshot", not "false". The audit score is explicitly a
  heuristic indicator, not a guarantee.
- **Sequential pipeline, not parallel agents.** Stages run in order and one may recover from failure (brief/review)
  while the draft is required. Section regeneration is a single targeted call plus a merge, not a full re-plan.
- **Skill specialists are built-in.** The 10 profiles are internal capabilities selected by evidence; there is no UI
  for authoring custom skills/plugins.
- **GitHub device flow is opt-in only.** It stays disabled until you supply your own OAuth App client ID via
  `READSAGE_GITHUB_CLIENT_ID`; polling is manual ("I have authorised — check"). PAT is the primary path.
- **Single-user, local SQLite.** No multi-user accounts, collaboration, sync or concurrent writer coordination.
- **Backup scope.** Backups include database records (projects metadata, documents, versions, generations, audits) but
  not imported repository snapshots or the generated files on disk; restore reports projects whose snapshots are
  missing and skips unusable records.
- **Monaco bundle size.** Monaco is bundled locally (no CDN) with editor/JSON/TypeScript workers; the monaco chunk is
  large (~3.35 MB minified, ~862 kB gzipped), which is a deliberate trade-off for offline operation.
- **Interface translations are static dictionaries.** All 9 UI languages are bundled with the app
  (`frontend/src/i18n/locales/`); a missing key falls back to English and the test suite checks key parity and
  placeholder integrity. The 8 non-English dictionaries were produced with machine translation and then given
  hand-written overrides for navigation, buttons, themes and verification statuses; native-speaker review is welcome
  (issues/PRs against `frontend/src/i18n/locales/<code>.json`). Generated documents are written by the selected AI
  model, so non-English quality depends on that model's language ability. Static verification and audit checks remain
  language-agnostic heuristics.
- **E2E environment quirk.** The Playwright run used a preinstalled Chromium build via `PLAYWRIGHT_CHROMIUM_EXECUTABLE`
  because the browser revision matching Playwright 1.66.1 was not downloaded here (see [Testing](#testing)).
- **No live AI keys are stored.** Fresh data directories start with zero configured providers; the UI clearly reports
  this rather than faking generation.

---

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, data model, storage layout, request flow, design choices
- [docs/AI_SKILLS.md](docs/AI_SKILLS.md) — specialists, evidence-based selection, sequential pipeline, recovery rules
- [docs/SECURITY.md](docs/SECURITY.md) — threat model and controls
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md) - heuristic caveats and third-party integration test coverage
- [CONTRIBUTING.md](CONTRIBUTING.md) — development setup, checks and PR expectations
- [AGENTS.md](AGENTS.md) — guide for AI coding agents (Codex, Claude Code, Cursor, …)
- [CHANGELOG.md](CHANGELOG.md) — release notes
- [SECURITY.md](SECURITY.md) — vulnerability reporting

---

## License

[MIT](LICENSE) © 2026 ReadSage contributors
