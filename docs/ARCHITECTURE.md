# Architecture

ReadSage is a local-first, single-user web application. The FastAPI backend owns all state and all outbound network
calls; the React single-page app talks to it over `/api` on `127.0.0.1`. In production the backend also serves the built
SPA from `frontend/dist`.

## Process and storage layout

```text
Browser (React SPA, bundled Monaco)
   │  same-origin /api requests
   ▼
FastAPI app (backend/app/main.py)  ── 127.0.0.1:8765
   │
   ├── SQLite  <READSAGE_DATA_DIR>/readsage.db   (SQLAlchemy 2 + Alembic 0001_initial)
   ├── Snapshots  <READSAGE_DATA_DIR>/projects/<project_id>/files/
   ├── Generated  <READSAGE_DATA_DIR>/projects/<project_id>/generated/
   ├── Credentials  OS keyring  or  Fernet-encrypted local files
   └── Outbound HTTPS: selected AI provider, GitHub API, GitHub archive download
```

The default data directory comes from `platformdirs.user_data_dir("ReadSage", "ReadSage")` and is overridable with
`READSAGE_DATA_DIR`. Data directories are created with user-only permissions where supported.

### Database entities

| Entity | Purpose |
| --- | --- |
| `Project` | Imported repository metadata: name, source (`zip`/`folder`/`files`/`github`), source URL/branch, description, default provider/model, `last_analyzed_at`, import stats |
| `ProjectFile` | Indexed snapshot file rows (path, size, language, binary flag) for fast tree queries |
| `Analysis` | Immutable analysis snapshots (JSON data + text summary), with history |
| `Document` | A saved documentation file per project and doc type (filename, title, template, current version, last generation id) |
| `DocumentVersion` | Immutable saved content snapshots (version number, label, source, content) |
| `Generation` | Record of an AI run: task, provider, model, status (`streaming`/`completed`/`failed`), content, verification JSON, executed stages, tokens, skill plan, specialists, analysis metadata, error |
| `AuditRun` | Audit result JSON, score, optional document reference |
| `ProviderConfig` | Non-secret provider settings (default model, default flag, adapter settings) and credential presence; API keys live in the credential store |
| `AppSetting` | Key/value JSON preferences (`preferences`: `excluded_paths`, `ai_max_files`, `ai_max_file_chars`, `default_template`) |

Secrets are never stored in SQLite.

## Backend modules

| Package | Responsibility |
| --- | --- |
| `app/api/routes` | HTTP endpoints: `health`, `projects`, `documents`, `history`, `providers`, `github`, `settings` |
| `app/core` | Settings (`READSAGE_*`), error types with JSON envelope, logging with redaction, path/secret security helpers |
| `app/repository` | ZIP/archive extraction, upload storage, file walking/indexing, static analyzer, evidence builder |
| `app/skills` | Specialist profiles, deterministic planner, prompt/stage orchestration helpers |
| `app/documentation` | Doc-type definitions, 12 README templates with previews, section helpers, generation orchestration |
| `app/verification` | Static verification of commands, paths, claims and links against repository evidence |
| `app/auditor` | Weighted category scoring, classified findings, disclaimer, audit summary |
| `app/providers` | Shared adapter interface and five implementations (OpenRouter, DeepSeek, OpenAI, Gemini, Anthropic) plus registry/service |
| `app/services` | Project lifecycle (create/import/analyse/delete), provider configuration, credential storage, app settings |
| `app/github` | REST client, OAuth device flow helpers, GitHub connection/repository/push service |
| `app/database` / `app/models` / `app/schemas` | SQLAlchemy base/session, ORM models, Pydantic request models |

### Request pipeline highlights

- **Origin guard (`main.py`):** for `/api` state-changing methods (`POST`, `PUT`, `PATCH`, `DELETE`), a present `Origin`
  not in `allowed_origins` or `Sec-Fetch-Site: cross-site` returns `403 forbidden_origin` before routing.
- **Security headers:** every response gets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. SPA HTML responses also
  set a Content-Security-Policy limiting scripts/workers/connections.
- **Error envelope:** all handled errors return `{"error": {"code", "message", "details"}}`; validation errors are
  normalised to `validation_error` (422) with redacted messages.
- **SPA serving:** `/assets/*` is served from `frontend/dist/assets`; other non-API GET paths fall back to
  `index.html`; unknown `/api/*` paths return a structured JSON 404 (not HTML).

### Import and static analysis

1. **ZIP** uploads are size-limited, then extracted with `extract_zip_bytes`, which rejects absolute paths and `..`
   traversal, enforces extracted size and file-count limits, and skips excluded directories, excluded files and unsafe
   members.
2. **Folder / files** uploads are stored via `save_uploaded_files` using the client-supplied relative paths after
   sanitisation. Browser folder uploads share a common root segment which is stripped so paths match the repository
   root.
3. The snapshot is indexed (`ProjectFile` rows) and analysed (`analyze_repository`) with pure file reading:
   languages, frameworks, package managers/build tools, manifests, scripts, entry points, Docker/Compose, CI, tests,
   env examples/references, license, API routes/specs, docs, secret-like hits and prompt-injection-like lines.
4. `run_analysis` stores the analysis and refreshes `last_analyzed_at`, description and (when no custom name was
   supplied) the project name.

`.env` files are never imported; only examples/templates (e.g. `.env.example`) are. No discovered command, script or
container file is ever executed.

### Generation pipeline

The backend exposes:

- `POST /api/projects/{id}/skills/plan` — local deterministic plan (no AI call).
- `POST /api/projects/{id}/generate/preview` — resolves provider/model and returns the evidence package (files,
  characters, redactions, injection lines removed, user exclusions, stages, specialists) plus a notice. Refuses with
  `409 conflict` and `details.action = configure_provider` when no provider is configured.
- `POST /api/projects/{id}/generate` — non-streaming JSON generation.
- `POST /api/projects/{id}/generate/stream` — SSE generation with `stage_start`, `delta`, `stage_complete`,
  `warning`, `complete`, `result` and `error` events.
- `POST /api/projects/{id}/improve` — generate an improved draft, optionally driven by an `audit_id`.
- `POST /api/projects/{id}/regenerate-section` — regenerate one H2 section and merge it into the saved document.

The orchestrator runs stages sequentially: **brief** (JSON, recoverable), **draft** (streamed Markdown, fatal on
failure), **review** (JSON, recoverable) and an optional **revision** only when the review reports high-severity
issues. Evidence is collected from the snapshot using the exclusions and limits, secret values are redacted and
prompt-injection-like lines are removed before any provider request.

### Documents, versions and history

- Saving an edit creates a new `DocumentVersion` when content changes (`unchanged: true` otherwise).
- Generation auto-creates or updates the `Document` for its doc type and records a `Generation` row alongside the new
  version.
- Restoring a version (from the Studio or a generation from History) saves the restored content as a new version and
  reports which version it was restored from. History restore accepts only full-document generations; section
  regenerations and AI improvements are edits to the saved document and are rejected with `409`.
- Deleting a generation removes its history row and stored content, not the saved document version.

### GitHub

- PAT connect validates the token against GitHub and stores it under credential account `github:token`.
- Device flow is available only with a configured OAuth App client ID; polls are explicit HTTP requests from the UI.
- Repository import fetches the branch archive (zipball) in one request and extracts it with `extract_zip_bytes`; if
  the archive download/extraction fails it falls back to listing the git tree and downloading blobs individually.
  Results expose failed, truncated, skipped and fallback diagnostics through `import_stats`.
- Push preview compares local document content with the remote file and returns a unified diff, status and the remote
  SHA. Preview and push accept optional `owner`/`repo`/`branch` overrides (validated against GitHub name rules) and
  default to the project's source repository and branch. Push requires `confirm: true` and the reviewed
  `expected_remote_sha`.

### Settings, backup, restore, reset

- Preferences are validated server-side (relative exclusion patterns, no traversal, length limits; positive numeric
  limits; known template id; known document language code).
- Generated-document language: `language` may be supplied on plan, preview, generate, improve and regenerate-section
  requests; when omitted, new documents use `default_doc_language` from settings and edits to an existing document keep
  the language recorded on that document. `GET /api/languages` lists the 9 supported codes.
- Backup is a JSON export of projects, documents/versions, generations and audits — never API keys or GitHub tokens.
- Restore validates field types, identifier formats, filename rules, enum values, record counts and timestamps before
  inserting, preserves original timestamps, loads records for projects that still exist and reports
  `projects_missing` / `skipped` counts. Invalid backups roll back without partial writes.
- Backend timestamp helpers in `app/core/time.py` serialize UTC timestamps with an explicit `Z` and parse incoming ISO
  strings to naive UTC for SQLite storage.
- Reset requires `{"confirm": "DELETE"}` and removes projects, snapshots, documents, history, audits, settings and
  stored credentials.

## Frontend structure

| Area | Files |
| --- | --- |
| App bootstrap | `src/main.tsx`, `src/app/Root.tsx`, `src/app/router.tsx`, `src/app/query.ts` |
| Layout | `src/components/layout/AppShell.tsx` (six-item sidebar nav, health indicator, local-only status bar), `CommandPalette.tsx` |
| UI primitives | `src/components/ui/*` (button, badge, card, dialog/confirm, input/select/textarea/switch, tabs, feedback/toaster) |
| Shared components | `MarkdownPreview` (react-markdown + remark-gfm + rehype-sanitize), `CodeEditor` (Monaco), `DiffView`, `StatusBadge`, `ProjectPicker`, `StatCard` |
| State | TanStack Query for server state (keys in `src/app/query.ts`), Zustand store for theme/language/sidebar/palette/active project/toasts (browser preferences in `localStorage`) |
| i18n | `src/i18n/` — `languages.ts` (9 languages, browser detection), `translate.ts` (dictionaries, interpolation, English fallback), `index.ts` (`useTranslation`, imperative `t`), `locales/fragments/*.json` (English source strings) and `locales/<code>.json` (other 8 languages) |
| API client | `src/lib/api.ts` — typed fetch wrapper, `ApiError` envelope parsing, manual SSE parser for POST streams |
| Monaco | `src/lib/monaco-setup.ts` imports `monaco-editor` locally, configures `@monaco-editor/react`'s loader and Vite `?worker` modules |
| Pages | Dashboard, Projects (import dialog), Project detail, Repository Explorer, Documentation Studio (Generate / History / Skills / Templates tabs), Documentation Auditor, Connections (AI Providers / GitHub tabs), Settings, Not Found |

Each page owns its layout via `PageHeader`; pages that act on a repository share the globally active project
(`ProjectPicker` backed by Zustand) so selections persist across Explorer/Studio/Auditor/Skills. Legacy routes
(`/history`, `/skills`, `/templates`, `/providers`, `/github`) redirect to the matching tab.

### Themes and interface languages

- Themes are applied as `theme-navy` (default), `theme-black`, `theme-white` or `theme-darkred` on `<html>`; CSS
  variables live in `src/index.css`. `theme-white` is the only light theme and is the only one that sets
  `color-scheme: light`. Legacy `dark`/`light` preferences migrate to `navy`/`white`.
- Interface language is stored in `localStorage` (`readsage.language`); on first visit the browser language is used when
  supported, otherwise English. `<html lang>` follows the selection. English is the typed source dictionary
  (`TranslationKey`); every other locale is checked for key and placeholder parity by `src/i18n/i18n.test.ts` and falls
  back to English at runtime if a key is missing.
- The document language selector in the Studio and the default document language in Settings use the same 9 codes as
  the backend (`backend/app/documentation/languages.py`); the interface language and document language are independent.

### Key UI flows

- **Studio generation:** pick the document language (defaults to the saved preference) → *Generate* →
  `POST generate/preview` → confirmation dialog (provider, model, document language, notice, files, redaction counts,
  excluded paths, stages) → checkbox → `streamGeneration()` → stage progress and streaming text → `result` event
  populates editor/baseline/verification/plan and invalidates queries; `error` events and HTTP errors show toasts and
  inline errors.
- **Sections:** content is split into a header and H2 sections by `src/lib/markdown.ts` (fence-aware), reordered
  without dropping unknown sections, removed, or regenerated through the backend and merged.
- **Markdown safety:** all rendered Markdown passes through `rehype-sanitize` with a GitHub-based schema extended only
  with safe elements/classes; links get `target="_blank"` and `rel="noreferrer noopener nofollow"`.

## Design choices and trade-offs

- **Local web app rather than desktop shell:** simplest portable delivery; the backend binds loopback only. Packaging
  as a desktop app is out of scope for this version.
- **SQLite + Alembic:** zero-configuration local persistence with migrations applied at startup (fallback to
  `metadata.create_all` only if Alembic configuration is unavailable).
- **Deterministic planning:** specialist selection is rule-based and inspectable; no hidden "agent" decides what is
  sent. The AI provider only performs the brief/draft/review stages on the confirmed evidence package.
- **Monaco bundled locally:** keeps the editor offline-capable and CSP-compliant at the cost of a large JS chunk.
- **Static checks over execution:** verification and auditing deliberately never run project code, accepting that
  runtime-only claims remain unverified.
