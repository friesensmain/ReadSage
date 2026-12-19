# Changelog

All notable changes to ReadSage are documented here. The format follows Keep a Changelog, and versions use semantic
versioning.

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
