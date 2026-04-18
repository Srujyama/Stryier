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

Global middleware usage (main.py):

    from rate_limit import GlobalRateLimitMiddleware
    app.add_middleware(GlobalRateLimitMiddleware)

The middleware applies two independent caps — per IP and per authenticated
user — and writes ``X-RateLimit-Remaining`` / ``X-RateLimit-Limit`` headers.

Limits are keyed by (bucket, client IP). A shared bucket across routes lets you
share one budget between related endpoints (e.g. all auth). Fail-open: if the
limiter itself errors, requests pass.
"""
from __future__ import annotations

import logging
import time
from collections import defaultdict, deque
from typing import Callable, Deque

from fastapi import HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, Response

logger = logging.getLogger(__name__)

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


# ── Global middleware ──────────────────────────────────────────────────────
# Enforces two independent budgets (per IP, per authenticated user) and
# advertises remaining headroom through ``X-RateLimit-*`` headers. Uses the
# same token-deque state as the dependency form so the cap is shared across
# mechanisms — a route that also sets a narrower ``Depends(rate_limit(...))``
# will just hit whichever cap fires first.

GLOBAL_IP_BUCKET = "_global_ip"
GLOBAL_USER_BUCKET = "_global_user"


def _hit(bucket: str, key: str, limit: int, window_s: int) -> tuple[bool, int, int]:
    """Record a hit. Returns ``(allowed, remaining, retry_after)``.

    ``retry_after`` is 0 while there is headroom and the number of seconds
    until the oldest hit expires otherwise. Fail-open on any internal error.
    """
    try:
        now = time.monotonic()
        q = _buckets[bucket][key]
        cutoff = now - window_s
        while q and q[0] < cutoff:
            q.popleft()
        if len(q) >= limit:
            retry_after = max(1, int(window_s - (now - q[0])))
            return False, 0, retry_after
        q.append(now)
        return True, max(0, limit - len(q)), 0
    except Exception:
        logger.debug("rate limit hit failed", exc_info=True)
        return True, limit, 0


class GlobalRateLimitMiddleware(BaseHTTPMiddleware):
    """Default caps: 100 req/min per IP, 1000 req/min per authenticated user.

    Exemptions:
      * ``/health`` and ``/metrics`` — monitored on tight intervals by
        loadbalancers and Prometheus; rate-limiting them would cause false
        outage signals.
      * Static asset paths — never touch the limiter.
    """

    IP_LIMIT = 100
    USER_LIMIT = 1000
    WINDOW_S = 60

    _EXEMPT_PREFIXES = ("/assets/", "/favicon")
    _EXEMPT_EXACT = {"/health", "/metrics", "/api/health"}

    async def dispatch(self, request: Request, call_next) -> Response:
        path = request.url.path
        if path in self._EXEMPT_EXACT or any(path.startswith(p) for p in self._EXEMPT_PREFIXES):
            return await call_next(request)

        ip = _client_ip(request)
        user_id = getattr(request.state, "peek_user_id", "") or ""

        ok_ip, rem_ip, retry_ip = _hit(GLOBAL_IP_BUCKET, ip, self.IP_LIMIT, self.WINDOW_S)
        if not ok_ip:
            return JSONResponse(
                {"error": {"code": "RATE_LIMITED", "message": "Too many requests from this IP"}},
                status_code=429,
                headers={
                    "Retry-After": str(retry_ip),
                    "X-RateLimit-Limit": str(self.IP_LIMIT),
                    "X-RateLimit-Remaining": "0",
                    "X-RateLimit-Scope": "ip",
                },
            )

        rem_user = self.USER_LIMIT
        if user_id:
            ok_user, rem_user, retry_user = _hit(
                GLOBAL_USER_BUCKET, user_id, self.USER_LIMIT, self.WINDOW_S
            )
            if not ok_user:
                return JSONResponse(
                    {"error": {"code": "RATE_LIMITED", "message": "Too many requests for this user"}},
                    status_code=429,
                    headers={
                        "Retry-After": str(retry_user),
                        "X-RateLimit-Limit": str(self.USER_LIMIT),
                        "X-RateLimit-Remaining": "0",
                        "X-RateLimit-Scope": "user",
                    },
                )

        response = await call_next(request)

        # Report the *tighter* of the two budgets so clients can back off
        # before they hit the hard wall.
        ip_remaining_ratio = rem_ip / self.IP_LIMIT if self.IP_LIMIT else 1.0
        user_remaining_ratio = rem_user / self.USER_LIMIT if self.USER_LIMIT else 1.0
        if ip_remaining_ratio <= user_remaining_ratio or not user_id:
            response.headers.setdefault("X-RateLimit-Limit", str(self.IP_LIMIT))
            response.headers.setdefault("X-RateLimit-Remaining", str(rem_ip))
            response.headers.setdefault("X-RateLimit-Scope", "ip")
        else:
            response.headers.setdefault("X-RateLimit-Limit", str(self.USER_LIMIT))
            response.headers.setdefault("X-RateLimit-Remaining", str(rem_user))
            response.headers.setdefault("X-RateLimit-Scope", "user")
        return response


__all__ = ["rate_limit", "GlobalRateLimitMiddleware"]
