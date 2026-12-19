"""Tiny placeholder CLI entry point referenced by the console script."""

from __future__ import annotations

import sys


def main() -> int:
    print("TaskFlow API runs as an HTTP service. Start it with: uvicorn app.main:app")
    return 0


if __name__ == "__main__":
    sys.exit(main())
