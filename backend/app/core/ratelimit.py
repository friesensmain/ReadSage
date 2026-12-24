"""Simple in-memory rate limiter for local API endpoints.

ReadSage binds to localhost, but a browser tab or a misbehaving script can
still hammer the process. Limits are deliberately generous for human use.
"""

from __future__ import annotations

import threading
import time
from collections import deque


class SlidingWindowLimiter:
    def __init__(self, limit: int = 120, window_seconds: int = 60) -> None:
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            bucket = self._hits.setdefault(key, deque())
            while bucket and now - bucket[0] > self.window:
                bucket.popleft()
            if len(bucket) >= self.limit:
                return False
            bucket.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


# Generation calls are expensive; keep a tighter budget.
generation_limiter = SlidingWindowLimiter(limit=20, window_seconds=60)
default_limiter = SlidingWindowLimiter(limit=300, window_seconds=60)
