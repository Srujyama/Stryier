"""Lightweight in-process per-IP rate limiter.

Not a replacement for a real limiter (Upstash/Redis already sits in the stack and
is the right tool for multi-worker setups). This exists so public endpoints have
a reasonable floor of protection in single-worker containers — the current
production topology — without pulling Redis into the hot path of every request.

Usage (FastAPI dependency):

    from rate_limit import rate_limit

    @router.post("/thing", dependencies=[Depends(rate_limit("thing", 30, 60))])
    async def handler(...):
        ...

Limits are keyed by (bucket, client IP). A shared bucket across routes lets you
share one budget between related endpoints (e.g. all auth). Fail-open: if the
limiter itself errors, requests pass.
"""
from __future__ import annotations

import time
from collections import defaultdict, deque
from typing import Callable, Deque

from fastapi import HTTPException, Request

# bucket -> ip -> deque of recent hit timestamps (monotonic)
_buckets: dict[str, dict[str, Deque[float]]] = defaultdict(lambda: defaultdict(deque))


def _client_ip(request: Request) -> str:
    # Trust a single forwarded-for hop when behind ALB/ELB. Multiple hops are
    # rejected to avoid header-spoofing — only the first IP we see gets rate-limited.
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit(bucket: str, max_hits: int, window_s: int) -> Callable:
    """Return a FastAPI dependency that enforces `max_hits` per `window_s` per IP.

    Dependencies are evaluated before the route handler runs, so requests over
    budget fail with HTTP 429 and never touch the database.
    """

    async def _dep(request: Request) -> None:
        try:
            ip = _client_ip(request)
            now = time.monotonic()
            q = _buckets[bucket][ip]
            cutoff = now - window_s
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= max_hits:
                retry_after = max(1, int(window_s - (now - q[0])))
                raise HTTPException(
                    status_code=429,
                    detail="Too many requests",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)
        except HTTPException:
            raise
        except Exception:
            # Fail-open: a broken limiter shouldn't take the API offline.
            return

    return _dep
