# Contributing to ReadSage

Thanks for helping improve ReadSage. This project values evidence over guesswork: changes should keep behaviour
honest, local-first, and safe with untrusted repository content.

## Ground rules

- **Never execute repository code.** Analysis, verification and auditing must remain static reads.
- **Never expose credentials.** Do not return API keys or GitHub tokens from any endpoint, log them, or include them in
  backups or error messages.
- **No fabricated integrations.** Do not add hardcoded model catalogs as truth, invented GitHub client IDs, or
  simulated AI output presented as real.
- **Keep the documents honest.** If something is heuristic or untested, say so in code comments, UI copy and docs.
- **Local only by default.** New endpoints must stay within the existing origin guard and loopback assumptions.

## Development setup

Requirements: Python 3.11+, Node.js 20+ and npm.

```sh
# Backend
cd backend
python -m venv .venv
# Windows: .venv\Scripts\python.exe   Linux/macOS: .venv/bin/python
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m pip install pytest pytest-asyncio ruff mypy

# Frontend
cd ../frontend
npm ci
```

Run in development:

```sh
# terminal 1 — API on 127.0.0.1:8765
cd backend && .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8765

# terminal 2 — Vite dev server on 127.0.0.1:5173 (proxies /api)
cd frontend && npm run dev
```

Or build the SPA and let the backend serve it: `cd frontend && npm run build`, then open http://127.0.0.1:8765.

## Checks before opening a pull request

```sh
# Backend
cd backend
.venv/bin/python -m pytest -q
.venv/bin/python -m ruff check app tests
.venv/bin/python -m mypy app --ignore-missing-imports

# Frontend
cd frontend
npx tsc -b --pretty false
npx eslint .
npx vitest run
npm run build

# Optional: browser E2E and live smoke test
npx playwright install chromium     # first time only
npx playwright test
```

Useful environment variables for tests: `READSAGE_DISABLE_KEYRING=true` (avoid touching the OS keyring) and
`READSAGE_DATA_DIR` (isolated data directory). The test suite sets these itself; set them in your shell for manual
runs.

## Adding things

- **A new API route:** add Pydantic schemas, raise typed errors from `app/core/errors.py` (so responses use the
  `{error: {code, message, details}}` envelope), register the router in `app/api/router.py`, and add tests covering
  success, validation and error paths.
- **A provider adapter:** implement the shared interface in `app/providers/base.py`, register it in the provider
  registry/service, discover models from the provider at runtime, stream responses where supported, and add mocked
  transport tests including error mapping. Do not hardcode a model catalog as the source of truth.
- **A README template:** add it to `app/documentation/templates.py` with full metadata and a labelled example; the
  `/api/templates` preview is rendered from the template itself. Keep templates grounded — instruct omission over
  invention.
- **A specialist profile:** add it to `app/skills/profiles.py` with mission, concerns, avoidances and output focus, and
  update planner selection rules and tests so the reason for selection is evidence-based.
- **A frontend page:** register it in `src/app/router.tsx` and `src/components/layout/AppShell.tsx`, reuse the UI
  primitives in `src/components/ui`, keep server state in TanStack Query, and add Vitest coverage for key flows and
  error states.
- **Database changes:** add an Alembic revision under `backend/alembic/versions` and update the SQLAlchemy models;
  migrations run automatically on startup.

## Commit and PR style

- Keep commits focused; describe the behaviour change and the verification you ran.
- Update `README.md`, `CHANGELOG.md` and relevant `docs/` when behaviour, configuration or limitations change.
- Include tests for bug fixes and new features. UI copy must not claim capabilities the code does not have.
- By contributing you agree that your contributions are licensed under the repository's MIT License and that you will
  follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting bugs and security issues

- Bugs and feature requests: use the GitHub issue templates.
- Security vulnerabilities: follow [SECURITY.md](SECURITY.md) and do not open a public issue.
