# Changelog

All notable changes to ReadSage are documented here. The format follows Keep a Changelog, and versions use semantic
versioning.

## [0.1.2] - 2026-12-24 - "Lantern"

Bug-fix and hardening release covering the prioritized review findings plus the `generate_document_stream` database
session lifecycle risk. No new generation features were added.

### Added

- **Import diagnostics:** project `import_stats` now report `failures`/`failure_count`, `partial`, `import_method`
  and `fallback_reason` alongside files, bytes, skipped and truncated counts. A shared `ImportIssuesAlert` shows
  detailed warnings in the project workspace, and Projects flags projects with unfinished file coverage via an
  accessible warning badge. All new strings are translated in the 9 interface languages (913 keys, placeholder
  parity enforced by Vitest).
- **Four Monaco themes:** `readsage-navy`, `readsage-black`, `readsage-darkred` and `readsage-light` are registered in
  `src/components/shared/monacoThemes.ts` and follow the active app theme, so the editor matches every palette.
- **UTC timestamp module:** `app/core/time.py` (`now_iso`, `to_iso_utc`, `parse_iso_utc`) centralises UTC
  serialization and parsing; frontend `parseUtcDate`/`formatDate`/`timeAgo` treat naive ISO strings as UTC.

### Changed

- **GitHub import is zipball-first:** the branch archive is downloaded in one request and extracted through the
  existing hardened `extract_zip_bytes` path; if the archive is too large or fails, the service falls back to the git
  tree and per-file blob downloads. Partial blob failures are reported instead of being silently dropped, and
  successful imports with zero-byte files are counted correctly.
- **GitHub client hardening:** a persistent `httpx.AsyncClient` per client instance, retries with exponential backoff
  for transient errors/rate limits honouring `Retry-After`, `Link`-header pagination, single-request base64 file
  reads, guarded zipball download size, improved URL parsing (`/tree/`, `/blob/`, branch names with slashes, `.git`
  and SSH remotes) and package-name regex fixes.
- **GitHub push targets:** push preview and push accept optional `owner`/`repo` overrides with validation; the UI
  sends the selected repository, owner/repo and resolved branch explicitly. Remote SHA/deletion checks reject stale
  previews.
- **Provider defaults and credentials:** keyless or model-less providers are never resolved as defaults or reported as
  healthy; explicit `is_default: false` clears the default; removing an API key clears the default flag and test
  timestamp; deleting the default provider promotes another usable provider (or leaves no default) and deleting a
  missing provider no longer removes a credential first.
- **Backup restore is validated and atomic:** restore checks field types, identifiers, filenames, enums, numeric
  ranges, record counts and timestamps, preserves project/document/version/generation/audit timestamps, skips
  duplicates and rolls back on validation or database conflict.
- **History restore and verification:** restoring section-regeneration or improve-with-AI generations is rejected with
  `409`; verification without content selects the most recently updated saved document; document language is
  persisted with the document and reused by later improve/section runs.
- **Project analysis timestamps:** `run_analysis` flushes the new analysis row before copying its UTC timestamp to
  `project.last_analyzed_at`.

### Fixed

- **Theme CSS:** `.theme-white`, `.theme-black` and `.theme-darkred` variable blocks moved out of `@layer base` to
  unconditional top-level CSS and safelisted in Tailwind so all four themes apply in production builds.
- **Stale project state:** switching the active project now resets project-scoped state in Studio, Auditor, Explorer
  and GitHub, aborts an in-flight Studio stream, prevents auto-select/document query races and avoids re-applying a
  stale `?project=` param. Explorer validates the selected path against the current tree and Project Detail shows
  every detected language instead of truncating to eight.
- **Streaming DB session lifecycle:** `generate_document_stream` owns its session, waits for the generation task to
  finish (including cancellation) before rollback/close, and keeps concurrent streams isolated on separate sessions.
- **API timestamps:** all API responses now emit explicit UTC (`Z`) timestamps, eliminating timezone drift in the UI.
- **Settings UI:** provider default switch edits send the explicit boolean so the global default can be turned off.
- **Docs and screenshot:** README testing/status counts, architecture/security/limitations notes and
  `docs/screenshots/12-dark-red-dashboard.png` refreshed for the actual Dark red palette.

### Tests

- Backend: **210 pytest tests passed** (up from 183; new coverage for GitHub zipball/fallback/client retries and
  pagination/push targets, provider defaults/credentials, UTC helpers, backup validation/rollback, history restore
  guards, document-language persistence, stream cancellation/concurrency); `ruff check app tests` clean;
  `mypy app --ignore-missing-imports` clean (64 source files).
- Frontend: `tsc -b` clean; ESLint clean (0 errors, 0 warnings); **Vitest 15 files, 68 tests passed** (new UTC date,
  Monaco theme mapping, import warning, GitHub push/state reset, Studio/Auditor/Explorer project-switch and provider
  default tests); production build succeeded.
- Browser E2E (Playwright, Chromium): **1 test passed** against the isolated backend and production build.
- Live smoke test against an isolated `0.1.2` backend + production build: **18/18 checks passed**.

## [0.1.1] - 2026-12-22

Documentation quality, internationalization and interface refinements. No new generation features were added.

### Added

- **9 interface languages** — English, Türkçe, Deutsch, Français, Español, Português, Italiano, Polski and Nederlands.
  The interface follows the browser language on first visit (falling back to English) and can be switched at any time
  in **Settings → Appearance & language**. Menus, forms, toasts, empty states and error messages are translated.
  Each locale provides the same 907 keys with identical placeholders (enforced by Vitest). The 8 non-English
  dictionaries were produced with machine translation and hand-written overrides for navigation, buttons, themes and
  verification statuses; native-speaker review is welcome.
- **Generated-document language** — the AI can write documentation in any of the 9 languages. Choose a default in
  Settings or override it for a run in the Studio. `language` is accepted by the skill plan, transmission preview,
  generate, improve and regenerate-section endpoints; `default_doc_language` is stored in settings; `GET /api/languages`
  lists supported languages. Skill plans, previews, generation results and saved documents report the language used.
  Improving or regenerating a section of an existing document keeps that document's language unless overridden.
- **4 color themes** in Settings → Appearance: **Navy** (default), **Black**, **White** and **Dark red**. Changes apply
  immediately and persist per browser. Earlier `dark`/`light` preferences migrate to Navy/White.
- **Connections** page combining AI Providers and GitHub as tabs; **Studio** now hosts Generate, History, Skills and
  Templates as tabs.

### Changed

- **Simpler navigation** — the sidebar has six destinations: Dashboard, Projects, Studio, Auditor, Connections and
  Settings. Explorer opens from the project workspace; legacy URLs (`/providers`, `/github`, `/history`, `/skills`,
  `/templates`) redirect to their new tab.
- The header theme toggle was removed; theme and interface language are chosen in Settings. The command palette can
  still cycle themes.
- **All 10 specialist skill profiles** were rewritten with clearer checklists, quality bars and explicit output
  requirements.
- **All 12 README templates** were refined with stronger section guidance and template-specific instructions.
- README and `docs/LIMITATIONS.md` refreshed: corrected CI badge, documented API overview, configuration, launchers,
  the 6-item navigation, themes and languages.

### Fixed

- Monaco editor theme selection now follows the active color theme (the old `light`/`dark` check no longer matched
  after the theme rework).
- Studio header actions are hidden on non-generate tabs so Save/Generate no longer appear without a project workspace.
- `PATCH /api/settings` OpenAPI summary now mentions the default document language.

### Documentation

- Added `AGENTS.md`: a guide for AI coding agents covering architecture, commands, verification steps, i18n and
  safety rules.
- Added repository homepage/issue metadata to `frontend/package.json` and a quick links row (Repository, Issues,
  Releases, Changelog) to the README header.
- Clarified test-coverage wording in README and `docs/LIMITATIONS.md`: ReadSage's REST API is covered by the 183-test
  backend suite, the 18/18 live smoke test and the Playwright E2E run; only live third-party provider/GitHub calls
  were mocked because no real keys/accounts were available in the build environment.
- Added a Screenshots gallery to the README with 12 product screenshots under `docs/screenshots/` (Dashboard, project
  workspace, Explorer, Studio plan/preview/skills/templates, Auditor, Connections, Settings, Turkish UI with White
  theme and Dark red theme).

### Tests

- Backend: **183 pytest tests passed**; `ruff check app tests` clean; `mypy app --ignore-missing-imports` clean (63
  source files).
- Frontend: `tsc -b` clean; ESLint clean; **Vitest 9 files, 52 tests passed**; production build succeeded.
- Browser E2E (Playwright, Chromium): **1 test passed** covering the updated 6-item navigation, Studio tabs,
  Connections page, Settings theme switching and command palette.
- Live smoke test against the built frontend + backend: **18/18 checks passed**; `GET /api/languages` covered by the
  backend suite.

## [0.1.0] — 2026-12-19

First complete local-first release.

### Added

- **Backend (FastAPI, local-only on 127.0.0.1):** SQLAlchemy 2 + SQLite + Alembic `0001_initial`, Pydantic schemas and
  structured JSON error envelope; origin guard and security headers; SPA serving from `frontend/dist`.
- **Repository import & analysis:** ZIP, folder, files and GitHub sources; safe ZIP extraction (traversal rejection,
  size/count limits); static analyzer detecting languages, frameworks, package managers/build tools, manifests,
  scripts, entry points, Docker/Compose, CI, tests, env vars, licence, API routes/specs, docs, secret-like values and
  prompt-injection-like lines.
- **Repository Explorer:** nested tree, path filter, paginated flat files, text file reads, binary protection.
- **Dynamic Skill Engine:** 10 built-in specialist profiles; deterministic evidence-based planning; sequential
  pipeline (brief → draft → review + optional revision); plan, preview and streaming SSE generation endpoints;
  section regeneration; improve-with-audit.
- **Supported documentation:** 7 doc types (README, Contributing, Changelog, Security, Code of Conduct, API,
  Installation) and 12 README templates with live previews.
- **Static verification:** claim/command/path checks with `verified`, `partially_verified`, `unverified`,
  `contradicted` statuses and evidence.
- **Evidence-based auditor:** eight weighted categories, classified findings, score, disclaimer and audit history.
- **Provider adapters:** OpenRouter, DeepSeek, OpenAI, Gemini and Anthropic behind one interface; keyring credential
  storage with encrypted-file fallback; connectivity tests; live model discovery; deterministic provider resolution.
- **GitHub integration:** PAT connection, optional OAuth device flow (user-supplied client ID), repository/branch
  listing, push preview diff with remote SHA verification and explicitly confirmed pushes.
- **Documents, versions and history:** immutable document versions, restore with comparison, generation history with
  filters, detail view, restore, delete and Markdown export, backup/restore/reset.
- **Settings:** excluded paths, AI evidence limits, default template, runtime/privacy posture, typed-DELETE reset.
- **Frontend (React 18 + TypeScript + Vite + Tailwind):** dashboard, projects and import dialog, project workspace,
  explorer with locally bundled Monaco, Studio (editor/preview/sections/versions/verification/audit tabs, transmission
  confirmation dialog, streaming progress), Skill Engine, Auditor, Providers, GitHub, History, Templates, Settings;
  command palette, dark/light theme, collapsible sidebar, toasts, keyboard shortcuts.
- **Tests & tooling:** 173 backend pytest tests, Vitest/RTL suite, Playwright E2E, live smoke script, sample FastAPI
  fixture repository, launchers (`scripts/start.ps1`, `scripts/start.sh`), Makefile, CI workflow, issue/PR templates.

### Known limitations

- No live AI provider or live GitHub calls were exercised in the build environment; those paths are covered by mocked
  and fake-provider tests only.
- Static analysis, verification and audit scoring are heuristics; runtime-only claims remain unverified.
- Local web application only (no desktop packaging); single-user SQLite storage.
- Monaco is bundled locally and adds a large (~3.35 MB minified) chunk.
