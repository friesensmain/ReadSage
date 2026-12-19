# ReadSage developer tasks (POSIX make). On Windows use scripts/start.ps1 or the
# equivalent commands documented in README.md and CONTRIBUTING.md.

ifeq ($(OS),Windows_NT)
PY := backend/.venv/Scripts/python.exe
else
PY := backend/.venv/bin/python
endif
NPM ?= npm
PYTHON ?= python3

.PHONY: help setup-backend setup-frontend backend frontend build test test-backend test-frontend \
        lint lint-backend lint-frontend typecheck typecheck-backend typecheck-frontend e2e smoke sample-zip clean

help:
	@echo "ReadSage targets:"
	@echo "  setup-backend     create backend/.venv and install runtime + dev dependencies"
	@echo "  setup-frontend    npm ci in frontend/"
	@echo "  backend           run FastAPI on http://127.0.0.1:8765 (serves frontend/dist if built)"
	@echo "  frontend          run Vite dev server on http://127.0.0.1:5173"
	@echo "  build             type-check and build the frontend into frontend/dist"
	@echo "  test              backend + frontend unit/integration tests"
	@echo "  lint              ruff + eslint"
	@echo "  typecheck         mypy + tsc"
	@echo "  e2e               build, then run Playwright against the real backend"
	@echo "  smoke             run scripts/smoke_test.py against a running backend"
	@echo "  sample-zip        create frontend/e2e/fixtures/sample-python-api.zip"
	@echo "  clean             remove caches and build outputs (keeps .venv and node_modules)"

setup-backend:
	$(PYTHON) -m venv backend/.venv
	$(PY) -m pip install --upgrade pip
	$(PY) -m pip install -r backend/requirements.txt pytest pytest-asyncio ruff mypy

setup-frontend:
	cd frontend && $(NPM) ci --no-audit --no-fund

backend:
	$(PY) -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765

frontend:
	cd frontend && $(NPM) run dev

build:
	cd frontend && $(NPM) run build

test: test-backend test-frontend

test-backend:
	cd backend && $(abspath $(PY)) -m pytest -q

test-frontend:
	cd frontend && $(NPM) test

lint: lint-backend lint-frontend

lint-backend:
	cd backend && $(abspath $(PY)) -m ruff check app tests

lint-frontend:
	cd frontend && $(NPM) run lint

typecheck: typecheck-backend typecheck-frontend

typecheck-backend:
	cd backend && $(abspath $(PY)) -m mypy app --ignore-missing-imports

typecheck-frontend:
	cd frontend && $(NPM) run typecheck

e2e: build
	cd frontend && $(NPM) run test:e2e

smoke:
	$(PY) scripts/smoke_test.py

sample-zip:
	$(PY) scripts/make_sample_zip.py

clean:
	rm -rf frontend/dist frontend/test-results frontend/playwright-report frontend/e2e/.tmp-data
	rm -rf backend/.pytest_cache backend/.mypy_cache backend/.ruff_cache
	find backend/app backend/tests -type d -name __pycache__ -prune -exec rm -rf {} +
