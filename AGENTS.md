# AGENTS.md

Guidance for AI coding agents (Codex, Claude Code, Cursor, …) working in this repository. Read this before
changing code. Human contributor guidance lives in [CONTRIBUTING.md](CONTRIBUTING.md).

## What ReadSage is

ReadSage is a local-first web application (FastAPI + SQLite backend, React + TypeScript + Vite frontend) that
imports a repository snapshot, statically analyses it, lets a deterministic Dynamic Skill Engine pick specialist
profiles and sequential pipeline stages, shows the exact evidence package that will be sent to an AI provider, and
then generates, verifies, audits and saves documentation.

Repository code is **never executed**, and the backend binds to `127.0.0.1` only.

## Non-negotiable rules

1. **Never execute repository content.** Import, analysis, verification and audit stay static reads. Do not run
   installs, scripts, tests, containers or commands found inside imported snapshots.
2. **Never expose, log or return credentials.** Provider keys and GitHub tokens live only in the OS credential store
   (or the encrypted local fallback). Return masked hints only; keep them out of logs, error messages and backups.
3. **Be honest in code and copy.** Heuristic results must be labelled as heuristic; do not claim behaviour the code
   does not have; do not invent live API results, model catalogs or GitHub client IDs.
4. **Stay local-only.** New routes inherit the origin guard and loopback assumptions in `app/main.py`; do not add
   telemetry, CDNs or remote fonts. Monaco is bundled locally on purpose.
5. **Keep the 9-language contract.** Any new or changed UI string must be added to the English fragments, all 8
   locale files and pass `src/i18n/i18n.test.ts` (key parity + placeholder parity). Never hardcode user-facing text.
6. **Do not commit generated artifacts or secrets.** No `.venv`, `node_modules`, `frontend/dist`, `test-results`,
   data directories, `.env`, SQLite files or API keys.

## Repository layout

```text
backend/
  app/
    api/routes/       health (+ catalog/templates/languages), projects, documents, history, providers, github, settings
    auditor/          evidence-based heuristic scoring, categories, findings
    core/             config, structured errors, logging/redaction, security helpers, UTC time helpers
    database/         SQLAlchemy engine/session/base
    documentation/    doc-type definitions, 12 README templates, output languages, generator helpers
    github/           GitHub REST client, OAuth device flow, service layer
    models/           SQLAlchemy models (Project, Document, Generation, ProviderConfig, AppSetting, …)
    providers/        provider adapter interface + OpenRouter, DeepSeek, OpenAI, Gemini, Anthropic
    repository/       safe importer (ZIP/folder/files), ZIP traversal guards, static analyzer, evidence builder
    schemas/          Pydantic request/response models
    services/         project, provider/credential and app-settings services
    skills/           10 specialist profiles, planner, sequential orchestrator
    verification/     static claim/command/path verification
    main.py           FastAPI app, origin guard, security headers, SPA serving
  alembic/            migration environment + revisions (0001_initial, …)
  tests/              pytest suite (210 tests) with fake adapters and httpx.MockTransport
frontend/
  src/
    app/              router (6 nav routes + legacy redirects), query client, root
    components/ui/    button, badge, card, dialog, input/select/textarea/switch, tabs, feedback/toaster
    components/layout/ AppShell (sidebar, status bar, shortcuts) + CommandPalette
    components/shared/ MarkdownPreview, CodeEditor (Monaco), DiffView, StatusBadge, ProjectPicker, StatCard
    features/         feature components grouped by area (auditor, dashboard, documentation, explorer, github,
                      history, projects, providers, settings, skills, templates)
    hooks/            TanStack Query hooks; toast, theme/language sync, shortcuts, debounce
    i18n/             language registry, translate/useTranslation, English fragments + 8 locale JSON files
    lib/              API client (incl. SSE), markdown helpers, Monaco local setup, utils
    pages/            Dashboard, Projects, ProjectDetail, Explorer, Studio, Auditor, Connections, Settings + tests
    stores/           Zustand UI store (theme, interface language, sidebar, toasts, active project)
    test/             Vitest setup, fixtures, render/mock helpers
    types/            shared TypeScript interfaces
  e2e/                Playwright spec, isolated server launcher, generated ZIP fixture
docs/                 ARCHITECTURE.md, SECURITY.md, AI_SKILLS.md, LIMITATIONS.md, logo.png
scripts/              start.ps1, start.sh, smoke_test.py, make_sample_zip.py
examples/sample-python-api/   fixture project used by tests, E2E and smoke test
```

## Commands

Run from the repository root unless noted. Windows paths are shown for the local virtualenv; on Linux/macOS use
`backend/.venv/bin/python`.

```powershell
# Backend (cd backend)
.\.venv\Scripts\python.exe -m pytest -q                       # all backend tests
.\.venv\Scripts\python.exe -m ruff check app tests            # lint (line length 100, py311)
.\.venv\Scripts\python.exe -m mypy app --ignore-missing-imports

# Frontend (cd frontend)
npx tsc -b --pretty false      # or: npm run typecheck
npx eslint .                   # or: npm run lint
npx vitest run                 # or: npm test (single file: npx vitest run src/i18n/i18n.test.ts)
npm run build                  # tsc -b && vite build -> frontend/dist

# Browser E2E (needs `npm run build` first; starts its own isolated backend on 127.0.0.1:8765)
npx playwright test

# Run the app locally (builds/installs if needed, opens http://127.0.0.1:8765)
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

Useful test environment variables: `READSAGE_DISABLE_KEYRING=true` (skip OS keyring),
`READSAGE_DATA_DIR=<dir>` (isolated data directory). Tests set these themselves; set them for manual runs.

## What to verify before finishing

| Change area | Required checks |
| --- | --- |
| Backend Python | `pytest -q`, `ruff check app tests`, `mypy app --ignore-missing-imports` |
| Frontend TS/TSX | `tsc -b --pretty false`, `eslint .`, `vitest run`, `npm run build` (if the bundle is affected) |
| Navigation, routes, Studio tabs, E2E fixtures | `npm run build` then `npx playwright test` |
| UI strings / i18n | `npx vitest run src/i18n/i18n.test.ts` and all locale JSON files updated |
| Version bump | See "Version and docs" below |
| API surface | Update the API overview table in `README.md` when adding/changing routes |

If a check cannot be run in your environment, say so explicitly in your report instead of claiming success.

## Backend conventions

- Python 3.11+, full type hints, `from __future__ import annotations` where present. Follow ruff rules
  (`E,F,I,UP,B,SIM`, line length 100, `B008`/`E501` ignored) and keep mypy clean.
- Organise routes under `app/api/routes/` and register them in `app/api/router.py`. Add Pydantic schemas in
  `app/schemas/` and raise typed errors from `app/core/errors.py` so responses keep the
  `{ "error": { "code", "message", "details" } }` envelope.
- Secrets are write-only through the API: store via the provider/credential service, return only masked hints, and
  never put credentials in responses, logs, backups or exception text.
- New database columns need an Alembic revision under `backend/alembic/versions/` plus SQLAlchemy model updates;
  migrations run automatically on startup.
- Document language support: `app/documentation/languages.py` is the single source of truth; plan, preview,
  generate, improve and regenerate-section accept `language`, and improve/regenerate keep the existing document's
  language unless explicitly overridden. Settings persist `default_doc_language`.
- Providers must stream where supported and discover models live; tests use `httpx.MockTransport` and the fakes in
  `backend/tests/fakes.py`. Do not replace runtime discovery with a hardcoded catalog.
- Skills: 10 profiles in `app/skills/profiles.py`, evidence-based selection in `planner.py`, sequential execution in
  `orchestrator.py`. The pipeline is sequential (brief → review → draft), not parallel autonomous agents; keep
  selection reasons evidence-based and the stage recovery rules intact.
- Add backend tests for every route/behaviour change, including success, validation and error paths.

## Frontend conventions

- React 18 + TypeScript strict + Vite + Tailwind + TanStack Query + Zustand. Use the primitives in
  `src/components/ui/` and existing hooks instead of ad-hoc equivalents.
- Routes: `/` Dashboard, `/projects` Projects, `/projects/:projectId` workspace (opens the Explorer from there),
  `/explorer` Repository Explorer, `/studio` Studio (tabs Generate/History/Skills/Templates via `?tab=`), `/auditor`
  Auditor, `/connections` (tabs AI Providers/GitHub), `/settings` Settings. Legacy paths (`/providers`, `/github`,
  `/history`, `/skills`, `/templates`) redirect to the new locations. Sidebar has exactly these 6 destinations:
  Dashboard, Projects, Studio, Auditor, Connections, Settings.
- Studio header actions are shown only on the Generate tab.
- Themes are applied to `<html>` as `theme-navy` (default), `theme-black`, `theme-white` (only light theme),
  `theme-darkred`; styling uses the CSS variables in `src/index.css` (unconditional top-level rules, safelisted in
  `tailwind.config.js`). There is no header theme toggle. Monaco themes are registered in
  `src/components/shared/monacoThemes.ts` and mapped per app theme (`readsage-navy`, `readsage-black`,
  `readsage-darkred`, `readsage-light`). Legacy `dark`/`light` preferences migrate to `navy`/`white` in
  `src/stores/ui.ts`.
- All user-facing strings go through `useTranslation()` / `t()`; see `src/i18n/README.md`.
  - English keys live in `src/i18n/locales/fragments/<area>.json` (merged by `en.ts`).
  - The 8 other locales are flat `src/i18n/locales/<code>.json` files (`tr`, `de`, `fr`, `es`, `pt`, `it`, `pl`,
    `nl`). They must contain the same keys and identical `{named}` placeholders as English.
  - Never translate brand names/acronyms or tokens listed in `src/i18n/README.md`. For a new key, add English first,
    then translation entries for all 8 locales (keeping the parity test green).
  - `translate(language, key, params)` is pure; `t()` is for non-React helpers; errors use `toastError(error, …)`.
- Keep tests in English (default language). Test setup resets theme and language after each test
  (`src/test/setup.ts`); mock HTTP with the helpers in `src/test/`.
- Avoid adding heavy dependencies; Monaco is deliberately bundled locally and lazy-loaded.

## Design and UX expectations

- Evidence over guesswork: show what will be sent before sending, mark heuristic scores as heuristic, and keep
  empty/error states honest (no fake demo data).
- Copy is plain, concise and complete; buttons/labels short; no exclamation marketing tone.
- Keep accessibility: labelled controls for icon-only buttons, dialogs with titles/descriptions, keyboard shortcuts
  (Ctrl/Cmd+K command palette, Escape closes dialogs).
- Any destructive action (workspace reset, backup restore, delete) needs explicit confirmation; workspace reset
  requires typing `DELETE`.

## Version and docs

- Version `0.1.2` is duplicated in: `backend/app/__init__.py`, `backend/app/core/config.py`,
  `backend/pyproject.toml`, `frontend/package.json`, `frontend/package-lock.json` (root and package entry), plus
  test fixtures/assertions in `backend/tests/` and `frontend/src/lib/api.test.ts` / `frontend/src/test/fixtures.ts`.
  Bump all of them together.
- Update `CHANGELOG.md` (Keep a Changelog format), the Testing section of `README.md` with real command results,
  and relevant `docs/` pages when behaviour, configuration or limitations change.
- Keep documentation in English. The README test counts and command outputs must reflect runs actually performed.
- Commit messages: concise imperative summary, e.g. `Release v0.1.2: bug-fix sweep, GitHub import and theme fixes`.

## Common pitfalls

- Adding a UI string only to English breaks `i18n.test.ts`; adding/renaming a placeholder in one locale breaks
  placeholder parity.
- Forgetting the legacy redirects or the 6-item nav when moving pages.
- Returning provider secrets or including them in error details/logs.
- Treating generated or hallucinated model output as verified fact: verification status comes only from
  `app/verification/`; `unverified` means "not decidable from the snapshot".
- Editing code under `frontend/dist` (generated) or committing build output.
- Changing theme classes without updating `src/stores/ui.ts`, `src/index.css`, `tailwind.config.js` safelist and
  the Monaco theme mapping.
- Using naive `datetime.now()` / `.isoformat()` in API payloads; use `app/core/time.py` (`now_iso`, `to_iso_utc`,
  `parse_iso_utc`). The frontend parses timestamps with `parseUtcDate` / `formatDate` / `timeAgo` in `src/lib/utils.ts`.
