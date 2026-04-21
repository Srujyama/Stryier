"""Rate limiting primitives.

This module exposes three layers that do not share state:

1. **IP/user global middleware** — a circuit breaker at the edge. Trips on
   absolute abuse (e.g. a single IP blasting 100 req/s). Applied to every
   request in ``GlobalRateLimitMiddleware``.
2. **Per-tenant rate buckets** — per ``(client_id, user_id)`` fixed-window
   counters used inside authenticated API paths (MCP tool calls, webhook
   dispatch, anything with a known tenant identity). Backed by Redis if
   available; falls back to in-process state otherwise.
3. **Per-tenant concurrency caps** — per-client and per-user in-flight
   counters (``INCR``/``DECR`` Redis or ``asyncio.Semaphore`` in-process),
   used to protect the adapter pool from single-tenant over-subscription.

The three layers are deliberately independent. A runaway client that trips
(1) is an IP-level abuse. A tenant that trips (2) is burning their own
allotment. A tenant that trips (3) is holding too many long requests open.
We don't collapse them because conflating abuse vs. legitimate-but-bursty
traffic generates the wrong alerts.
"""
from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import AsyncIterator, Callable, Deque

from fastapi import HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, Response

import redis_service

logger = logging.getLogger(__name__)

# bucket -> ip -> deque of recent hit timestamps (monotonic)
_buckets: dict[str, dict[str, Deque[float]]] = defaultdict(lambda: defaultdict(deque))


def _trusted_proxy_networks() -> list[ipaddress._BaseNetwork]:
    """Networks whose direct peer IP we'll accept as a trusted proxy.

    Defaults to standard private/loopback ranges (covers the typical
    nginx-in-front-of-uvicorn deploy and ELB/ALB targets that also live in
    private subnets). Override with a comma-separated list of CIDRs in
    ``TRUSTED_PROXY_CIDRS`` if your edge proxy lives elsewhere.
    """
    raw = os.getenv("TRUSTED_PROXY_CIDRS", "").strip()
    if raw:
        nets: list[ipaddress._BaseNetwork] = []
        for cidr in raw.split(","):
            cidr = cidr.strip()
            if not cidr:
                continue
            try:
                nets.append(ipaddress.ip_network(cidr, strict=False))
            except ValueError:
                logger.warning("Ignoring invalid TRUSTED_PROXY_CIDRS entry: %r", cidr)
        if nets:
            return nets
    # Defaults: loopback + private + link-local. Anything outside these is
    # treated as untrusted, so its X-Forwarded-For is ignored.
    return [
        ipaddress.ip_network("127.0.0.0/8"),
        ipaddress.ip_network("10.0.0.0/8"),
        ipaddress.ip_network("172.16.0.0/12"),
        ipaddress.ip_network("192.168.0.0/16"),
        ipaddress.ip_network("169.254.0.0/16"),
        ipaddress.ip_network("::1/128"),
        ipaddress.ip_network("fc00::/7"),
        ipaddress.ip_network("fe80::/10"),
    ]


_TRUSTED_PROXIES_CACHE: list[ipaddress._BaseNetwork] | None = None


def _is_trusted_proxy(host: str) -> bool:
    global _TRUSTED_PROXIES_CACHE
    if _TRUSTED_PROXIES_CACHE is None:
        _TRUSTED_PROXIES_CACHE = _trusted_proxy_networks()
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(ip in net for net in _TRUSTED_PROXIES_CACHE)


def _client_ip(request: Request) -> str:
    """Return the rate-limit key for this request.

    Hardened against header-spoofing bypass: ``X-Forwarded-For`` is honoured
    **only** when the direct peer IP is one of our trusted proxies. A
    malicious client connecting directly cannot evade per-IP caps by setting
    XFF to a different value each request — we always fall back to the real
    peer address. Multiple hops are also rejected: we take the first hop
    (the original client) on a trusted XFF and ignore the rest.
    """
    peer = request.client.host if request.client else ""
    if peer and _is_trusted_proxy(peer):
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd:
            first = fwd.split(",")[0].strip()
            if first:
                return first
    return peer or "unknown"


def _reset_trusted_proxies_cache() -> None:
    """Test helper — clears the trusted-proxy CIDR cache so env changes apply."""
    global _TRUSTED_PROXIES_CACHE
    _TRUSTED_PROXIES_CACHE = None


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


# ── Per-tenant rate buckets and concurrency caps (S5) ──────────────────
# Fixed-window counters keyed by ``(client_id, user_id)``. Isolated from
# the global IP/user caps above so a single tenant can't starve another
# and neither can evict the edge circuit breaker.

DEFAULT_CLIENT_RATE = 120          # req/min per MCP client
DEFAULT_USER_RATE = 600            # req/min per user (aggregated across clients)
DEFAULT_WINDOW_S = 60

# Concurrency (in-flight) caps. Chosen to be tighter than the adapter pool
# so one tenant can't drain connections from the others. The spec names
# 8/16 as defaults — keep those as hard floors.
MAX_IN_FLIGHT_PER_CLIENT = 8
MAX_IN_FLIGHT_PER_USER = 16

# Safety TTL on Redis concurrency counters — if a process dies between
# INCR and DECR we'd leak forever. 5 minutes is longer than any legitimate
# adapter call and short enough that a leaked slot is only briefly painful.
INFLIGHT_SAFETY_TTL_S = 300


@dataclass
class RateLimitDecision:
    allowed: bool
    limit: int
    remaining: int
    retry_after: int = 0
    scope: str = ""

    def raise_if_blocked(self) -> None:
        if self.allowed:
            return
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded for {self.scope}",
            headers={
                "Retry-After": str(max(1, self.retry_after)),
                "X-RateLimit-Limit": str(self.limit),
                "X-RateLimit-Remaining": "0",
                "X-RateLimit-Scope": self.scope,
            },
        )


def _tenant_bucket_key(kind: str, scope: str, ident: str, window_id: int) -> str:
    return f"rl:{kind}:{scope}:{ident}:{window_id}"


def _check_fixed_window(
    scope: str, ident: str, limit: int, window_s: int
) -> RateLimitDecision:
    """Fixed-window counter for ``scope:ident``. Redis-preferred, in-process fallback.

    Returns a :class:`RateLimitDecision`; call ``raise_if_blocked()`` from
    the caller when the HTTP path wants a 429 automatically.
    """
    if limit <= 0:
        return RateLimitDecision(True, limit, limit, 0, scope)

    # Redis path — durable across workers.
    if redis_service.available():
        window_id = int(time.time() // window_s)
        key = _tenant_bucket_key("rate", scope, ident, window_id)
        value = redis_service.incr_with_expiry(key, window_s)
        if value is None:
            # Redis flaked — silent fall-through to the in-process path
            # so we never hard-deny on a broken upstream.
            pass
        else:
            remaining = max(0, limit - value)
            if value > limit:
                # Approximate retry — until the current window ends.
                window_end = (window_id + 1) * window_s
                retry_after = max(1, window_end - int(time.time()))
                return RateLimitDecision(False, limit, 0, retry_after, scope)
            return RateLimitDecision(True, limit, remaining, 0, scope)

    # In-process fallback — single-process only. Documented limitation.
    now = time.monotonic()
    q = _buckets[f"tenant:{scope}"][ident]
    cutoff = now - window_s
    while q and q[0] < cutoff:
        q.popleft()
    if len(q) >= limit:
        retry_after = max(1, int(window_s - (now - q[0])))
        return RateLimitDecision(False, limit, 0, retry_after, scope)
    q.append(now)
    return RateLimitDecision(True, limit, max(0, limit - len(q)), 0, scope)


def check_tenant_rate(
    *,
    client_id: str | None,
    user_id: str | None,
    client_limit: int = DEFAULT_CLIENT_RATE,
    user_limit: int = DEFAULT_USER_RATE,
    window_s: int = DEFAULT_WINDOW_S,
) -> RateLimitDecision:
    """Enforce per-client and per-user fixed-window limits.

    Returns the **first** decision that blocks, or a successful decision
    carrying the tighter of the two remaining values so callers can
    surface accurate X-RateLimit-* headers. Both counters are incremented
    on every call (including over-limit ones) so a client that keeps
    hitting the API gets the same answer until the window rolls.
    """
    decisions: list[RateLimitDecision] = []
    if client_id:
        d = _check_fixed_window("client", client_id, client_limit, window_s)
        if not d.allowed:
            return d
        decisions.append(d)
    if user_id:
        d = _check_fixed_window("user", user_id, user_limit, window_s)
        if not d.allowed:
            return d
        decisions.append(d)

    if not decisions:
        return RateLimitDecision(True, client_limit, client_limit, 0, "tenant")

    tightest = min(decisions, key=lambda x: x.remaining)
    return tightest


# ── Concurrency caps ──────────────────────────────────────────────────
# ``_inflight_local`` is keyed by (scope, ident). An ``asyncio.Semaphore``
# per key is allocated on first access. We never shrink the dict — a
# long-lived worker will accumulate one entry per unique tenant, which is
# bounded by tenancy and cheap enough to ignore.

_inflight_local: dict[tuple[str, str], asyncio.Semaphore] = {}
_inflight_local_counts: dict[tuple[str, str], int] = defaultdict(int)
_inflight_local_lock = asyncio.Lock()


def _inflight_key(scope: str, ident: str) -> str:
    return f"inflight:{scope}:{ident}"


async def _acquire_slot(scope: str, ident: str, limit: int) -> bool:
    """Try to reserve an in-flight slot for ``scope:ident``. Returns True on success.

    Redis path: INCR and compare. If over, DECR back immediately so we
    don't leak a slot.  In-process path: non-blocking Semaphore acquire.
    """
    if limit <= 0:
        return True

    if redis_service.available():
        key = _inflight_key(scope, ident)
        # Seed a safety TTL the first time we touch the key. NX makes this
        # a no-op on subsequent calls so we don't keep resetting the TTL.
        redis_service.set_if_absent(key, "0", INFLIGHT_SAFETY_TTL_S)
        value = redis_service.incr(key)
        if value is None:
            # Redis flaked — fall through to in-process.
            pass
        elif value > limit:
            redis_service.decr(key)
            return False
        else:
            return True

    # In-process fallback.
    async with _inflight_local_lock:
        count = _inflight_local_counts[(scope, ident)]
        if count >= limit:
            return False
        _inflight_local_counts[(scope, ident)] = count + 1
        return True


async def _release_slot(scope: str, ident: str) -> None:
    if redis_service.available():
        key = _inflight_key(scope, ident)
        value = redis_service.decr(key)
        if value is not None:
            return
    async with _inflight_local_lock:
        count = _inflight_local_counts.get((scope, ident), 0)
        if count > 0:
            _inflight_local_counts[(scope, ident)] = count - 1


@asynccontextmanager
async def tenant_slot(
    *,
    client_id: str | None,
    user_id: str | None,
    client_cap: int = MAX_IN_FLIGHT_PER_CLIENT,
    user_cap: int = MAX_IN_FLIGHT_PER_USER,
) -> AsyncIterator[None]:
    """Acquire in-flight slots for client and user for the duration of a call.

    Raises HTTPException(429) with ``Retry-After`` if either cap is saturated.
    Both slots release on exit even if the wrapped block raises.
    """
    acquired: list[tuple[str, str]] = []
    try:
        if client_id:
            ok = await _acquire_slot("client", client_id, client_cap)
            if not ok:
                raise HTTPException(
                    status_code=429,
                    detail=f"Too many in-flight requests for client {client_id}",
                    headers={
                        "Retry-After": "1",
                        "X-RateLimit-Scope": "client-inflight",
                        "X-RateLimit-Limit": str(client_cap),
                        "X-RateLimit-Remaining": "0",
                    },
                )
            acquired.append(("client", client_id))
        if user_id:
            ok = await _acquire_slot("user", user_id, user_cap)
            if not ok:
                raise HTTPException(
                    status_code=429,
                    detail=f"Too many in-flight requests for user {user_id}",
                    headers={
                        "Retry-After": "1",
                        "X-RateLimit-Scope": "user-inflight",
                        "X-RateLimit-Limit": str(user_cap),
                        "X-RateLimit-Remaining": "0",
                    },
                )
            acquired.append(("user", user_id))
        yield
    finally:
        # Release in reverse order so a user slot acquired second doesn't
        # leak if the client slot release raises first.
        for scope, ident in reversed(acquired):
            try:
                await _release_slot(scope, ident)
            except Exception:
                logger.debug(
                    "failed to release inflight slot %s:%s", scope, ident, exc_info=True
                )


def inflight_snapshot(scope: str, ident: str) -> int:
    """Inspect the current in-flight count — test helper and observability.

    Reads from Redis if available, otherwise the in-process counter. Returns
    0 on any failure so a broken limiter never surfaces as a UI error.
    """
    if redis_service.available():
        v = redis_service.get_int(_inflight_key(scope, ident))
        if v is not None:
            return max(0, v)
    return max(0, _inflight_local_counts.get((scope, ident), 0))


def _reset_local_state() -> None:
    """Testing helper — wipe in-process buckets and concurrency counters."""
    _buckets.clear()
    _inflight_local.clear()
    _inflight_local_counts.clear()
    _reset_trusted_proxies_cache()


__all__ = [
    "rate_limit",
    "GlobalRateLimitMiddleware",
    "check_tenant_rate",
    "tenant_slot",
    "inflight_snapshot",
    "RateLimitDecision",
    "DEFAULT_CLIENT_RATE",
    "DEFAULT_USER_RATE",
    "MAX_IN_FLIGHT_PER_CLIENT",
    "MAX_IN_FLIGHT_PER_USER",
]
