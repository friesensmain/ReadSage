# Limitations and honest status

This page records what is implemented, what has been verified (including the ReadSage API surface), and what remains
heuristic or was only exercised against mocked third-party responses. It is meant to be read alongside the README's
*Testing* and *Known limitations* sections.

## Verified in the build environment

- Backend unit/integration suite: **210 tests passed** (fake providers over ASGI, `httpx.MockTransport` for provider
  and GitHub HTTP, fake AI adapter for the generation pipeline), including document-language persistence, provider
  defaults/credentials, UTC timestamps, backup/restore validation and rollback, GitHub zipball-first import/fallback,
  push targets, retries/pagination, stream cleanup and section-regeneration tests.
- Backend static checks: `ruff check app tests` clean; `mypy app --ignore-missing-imports` clean (64 files).
- Frontend checks: `tsc -b` clean; ESLint clean; Vitest suite passed (**15 files, 68 tests**, including i18n key-parity
  and placeholder-parity tests, UTC date helpers, Monaco theme mapping, project-switch resets, import warnings and
  language/theme mapping tests); Vite production build succeeded.
- UI translation coverage: all 9 interface languages (English + 8 translations) provide the same 913 keys with
  identical placeholders. The 8 non-English dictionaries were machine-translated and then given hand-written
  overrides for navigation, buttons, themes and verification statuses; they have **not** been proofread by native
  speakers, so wording may be improved in later releases.
- Live smoke test (`scripts/smoke_test.py`) against the running backend serving the production build: **18/18 checks**.
- Browser E2E (Playwright, Chromium): **1 end-to-end test passed** covering dashboard, ZIP import, auto-analysis,
  re-analysis, Explorer + locally bundled Monaco, Studio skill plan and missing-provider error, Auditor, Studio History
  tab, Connections → AI Providers, Studio Templates preview, Settings persistence and theme switching, and command
  palette navigation.

## Third-party live integrations (API itself is tested)

The ReadSage REST API is verified by the backend pytest suite, the 18/18 live smoke test and the browser E2E run. The
table below records which **third-party** live calls were not exercised because no real provider keys or GitHub
account were available; all of those calls are covered by mocked HTTP transport tests and fake adapters.

| Area | What is covered by tests | What was not exercised live |
| --- | --- | --- |
| AI providers (OpenRouter, DeepSeek, OpenAI, Gemini, Anthropic) | Adapter request/response shapes, SSE parsing, model discovery, error mapping with mocked HTTP; generation pipeline with a fake adapter; UI streaming via mocked SSE | Real API calls with real keys, provider-specific rate limits/errors, actual model responses |
| Full AI generation in a browser | Frontend Studio test drives preview → confirm → SSE → result; backend tests exercise the same endpoints | A browser run against a real provider |
| Generated-document languages | Plan/preview/generation requests and prompts carry the requested language; existing documents keep their language on improve/regenerate-section | Output quality of real models in the 8 non-English languages |
| GitHub PAT / repositories / branches | Connection and repository listing with mocked GitHub HTTP | A real token and account |
| GitHub device flow | Start/poll state machine with mocked OAuth responses; disabled-state guidance | Real OAuth App browser authorisation (requires user's own client ID) |
| GitHub import & push | Zipball-first download with blob fallback, partial failure stats, preview diff rules, owner/repo target validation, `confirm`/`expected_remote_sha` checks and commit payload with mocked HTTP | A real GitHub import or commit pushed to GitHub |
| Backup restore / reset in the browser | Backend restore/reset tests; settings UI logic | Click-through of restore upload and workspace reset in E2E (reset intentionally omitted to keep the E2E fixture intact) |

## Heuristic behaviour

- **Static analysis** reads files; it cannot see dynamically registered routes, runtime configuration, generated code
  or external services. Frameworks/package managers come from manifests and file patterns.
- **Verification** classifies claims as `verified`, `partially_verified`, `unverified` or `contradicted` using static
  evidence. `unverified` means not decidable from the snapshot, not false.
- **Audit scoring** is a weighted heuristic with an explicit disclaimer. Category applicability (for example API
  reference on projects without an API) is handled but still heuristic.
- **Secret detection** and **prompt-injection flagging** use pattern rules; they may miss novel formats or flag benign
  text. Redaction happens before transmission, but treat the evidence preview as the source of truth for what is sent.
- **Language handling** applies to generated prose. Verification and audit heuristics are language-agnostic, and the
  quality of non-English documents depends on the selected model's language ability.

## Product scope limits

- Local web application only — no desktop installer, tray app, auto-update or browser extension. Launchers are
  convenience scripts around `uvicorn`.
- Single user, local SQLite, no authentication layer beyond loopback/origin protections.
- Built-in specialists only; no user-editable skill packages.
- Sequential pipeline with one optional revision pass; no parallel agents or tool-using autonomy.
- Backups contain database records, not imported repository snapshots; restoring into a workspace without matching
  projects reports missing projects and skips orphaned records. Malformed or conflicting backups are rejected as a
  whole without partial writes.
- GitHub device flow is opt-in via your own `READSAGE_GITHUB_CLIENT_ID`; polling is manual.
- Generated documents live in the app's data directory; writing to the imported snapshot's `generated/` folder is an
  explicit per-document action. Pushing to GitHub is never automatic.
- Interface translations are static dictionaries shipped with the frontend (`frontend/src/i18n/locales/`); missing
  keys fall back to English. There is no runtime translation service.

## Environment notes from this build

- The Playwright E2E run used `PLAYWRIGHT_CHROMIUM_EXECUTABLE` pointing at a preinstalled Chromium build because the
  browser revision bundled with the installed Playwright version was not downloaded. On a clean machine run
  `npx playwright install chromium` and leave the variable unset.
- The Vite build warns about the Monaco chunk size (~3.35 MB minified / ~862 kB gzipped). This is expected for a
  locally bundled editor.
- `pytest` reports one Starlette deprecation warning about `httpx` in FastAPI's `TestClient`; it comes from the
  dependency, not application code.
