#!/usr/bin/env sh
# Build (if needed) and start ReadSage on http://127.0.0.1:8765.
# Environment overrides:
#   READSAGE_PORT=8765        local port (bound to 127.0.0.1 only)
#   READSAGE_SKIP_BUILD=1     reuse an existing frontend/dist build
#   READSAGE_NO_BROWSER=1     do not try to open a browser
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"
PORT="${READSAGE_PORT:-8765}"
VENV="$BACKEND/.venv"
PY="$VENV/bin/python"

if [ ! -x "$PY" ]; then
    echo "Creating backend virtual environment and installing requirements..."
    python3 -m venv "$VENV"
    "$PY" -m pip install --upgrade pip
    "$PY" -m pip install -r "$BACKEND/requirements.txt"
fi

if [ "${READSAGE_SKIP_BUILD:-0}" != "1" ]; then
    if ! command -v npm >/dev/null 2>&1; then
        echo "Node.js/npm is required to build the frontend. Install Node 20+, or set READSAGE_SKIP_BUILD=1 with an existing frontend/dist." >&2
        exit 1
    fi
    cd "$FRONTEND"
    if [ ! -d node_modules ]; then
        echo "Installing frontend dependencies..."
        if [ -f package-lock.json ]; then
            npm ci --no-audit --no-fund
        else
            npm install --no-audit --no-fund
        fi
    fi
    needs_build=0
    if [ ! -f dist/index.html ]; then
        needs_build=1
    elif [ -n "$(find src index.html package.json vite.config.ts tailwind.config.js -newer dist/index.html -type f 2>/dev/null | head -n 1)" ]; then
        needs_build=1
    fi
    if [ "$needs_build" = "1" ]; then
        echo "Building frontend..."
        npm run build
    fi
    cd "$ROOT"
fi

if [ ! -f "$FRONTEND/dist/index.html" ]; then
    echo "frontend/dist/index.html is missing. Run without READSAGE_SKIP_BUILD so the frontend can be built." >&2
    exit 1
fi

URL="http://127.0.0.1:$PORT"
export READSAGE_PORT="$PORT"
echo "ReadSage will be available at $URL  (press Ctrl+C to stop)"

if [ "${READSAGE_NO_BROWSER:-0}" != "1" ]; then
    (
        sleep 2
        if [ "$(uname)" = "Darwin" ] && command -v open >/dev/null 2>&1; then
            open "$URL" >/dev/null 2>&1 || true
        elif [ -n "${DISPLAY:-}" ] && command -v xdg-open >/dev/null 2>&1; then
            xdg-open "$URL" >/dev/null 2>&1 || true
        fi
    ) &
fi

cd "$BACKEND"
exec "$PY" -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT"
