"""Beveiliging: gedeeld geheim + rate limiting + lockout bij foute pogingen."""

from __future__ import annotations

import hmac
import threading
import time
from collections import defaultdict, deque


def client_ip(headers: dict[str, str], fallback: str) -> str:
    """Bepaal het IP van de aanvrager, ook achter Cloudflare/Tailscale."""
    for key in ("cf-connecting-ip", "x-forwarded-for", "x-real-ip"):
        value = headers.get(key)
        if value:
            return value.split(",")[0].strip()
    return fallback


def secret_ok(provided: str | None, expected: str) -> bool:
    if not provided:
        return False
    if provided.lower().startswith("bearer "):
        provided = provided[7:]
    return hmac.compare_digest(provided.strip().encode(), expected.encode())


class RateLimiter:
    """Sliding window per sleutel (IP). Thread-safe."""

    def __init__(self, limit: int, window: float = 60.0, clock=time.monotonic):
        self.limit = limit
        self.window = window
        self.clock = clock
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = self.clock()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] > self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return False
            hits.append(now)
            return True

    def retry_after(self, key: str) -> int:
        with self._lock:
            hits = self._hits.get(key)
            if not hits:
                return 1
            return max(1, int(self.window - (self.clock() - hits[0])) + 1)


class AuthGuard:
    """Blokkeert een IP 15 minuten na te veel foute geheimen."""

    def __init__(self, max_failures: int, lockout: float = 900.0, clock=time.monotonic):
        self.max_failures = max_failures
        self.lockout = lockout
        self.clock = clock
        self._failures: dict[str, list[float]] = defaultdict(list)
        self._locked_until: dict[str, float] = {}
        self._lock = threading.Lock()

    def is_locked(self, key: str) -> bool:
        with self._lock:
            until = self._locked_until.get(key)
            if until and until > self.clock():
                return True
            if until:
                del self._locked_until[key]
            return False

    def fail(self, key: str) -> None:
        now = self.clock()
        with self._lock:
            recent = [t for t in self._failures[key] if now - t < self.lockout]
            recent.append(now)
            self._failures[key] = recent
            if len(recent) >= self.max_failures:
                self._locked_until[key] = now + self.lockout
                self._failures[key] = []

    def success(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)
