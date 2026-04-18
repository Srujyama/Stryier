"""``/health`` endpoint — fast liveness + dependency probe.

Checks four external dependencies in parallel with tight timeouts so the whole
endpoint stays well under 500ms even when one dep is slow:

* SQLite (``SELECT 1`` through the async session).
* Firebase admin (cached project-ID reachability; no per-call network hit).
* Stripe (cheap ``Account.retrieve`` against the configured key, cached).
* Resend (HEAD to the API origin; cached).

Any failure downgrades the response to HTTP 503 and names the failing
component. Loadbalancers should route on this.
"""
from __future__ import annotations

import asyncio
import logging
import os
import time
from typing import Any

import httpx
from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

logger = logging.getLogger(__name__)

router = APIRouter(tags=["health"])

# Per-check deadlines. These have to fit under the overall 500ms budget.
_CHECK_TIMEOUT_S = 0.35
# Cache successful external checks so /health doesn't hammer Stripe/Resend on
# every loadbalancer poll (ALB default is 30s).
_CACHE_TTL_S = 30.0
_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def _cached(name: str) -> dict[str, Any] | None:
    entry = _cache.get(name)
    if entry is None:
        return None
    ts, value = entry
    if time.monotonic() - ts > _CACHE_TTL_S:
        return None
    return value


def _store(name: str, value: dict[str, Any]) -> None:
    _cache[name] = (time.monotonic(), value)


async def _check_db() -> dict[str, Any]:
    try:
        from database import async_session

        async with async_session() as session:
            await asyncio.wait_for(session.execute(text("SELECT 1")), timeout=_CHECK_TIMEOUT_S)
        return {"status": "ok"}
    except asyncio.TimeoutError:
        return {"status": "error", "error": "timeout"}
    except Exception as e:
        return {"status": "error", "error": type(e).__name__}


async def _check_firebase() -> dict[str, Any]:
    # Reachability is a cheap boolean: is firebase-admin importable and an app
    # initialized? No outbound call — the one-time cert fetch happens at boot.
    cached = _cached("firebase")
    if cached is not None:
        return cached
    try:
        import firebase_admin  # type: ignore

        ok = bool(firebase_admin._apps)  # noqa: SLF001 — internal API, stable across versions we use
        result = {"status": "ok" if ok else "skipped", "reason": None if ok else "not_initialized"}
    except Exception as e:
        result = {"status": "skipped", "reason": type(e).__name__}
    _store("firebase", result)
    return result


async def _check_stripe() -> dict[str, Any]:
    cached = _cached("stripe")
    if cached is not None:
        return cached

    api_key = os.getenv("STRIPE_SECRET_KEY", "") or os.getenv("STRIPE_API_KEY", "")
    if not api_key:
        result = {"status": "skipped", "reason": "no_api_key"}
        _store("stripe", result)
        return result
    try:
        # Tiny authenticated GET — 200 means the key is valid and reachable.
        async with httpx.AsyncClient(timeout=_CHECK_TIMEOUT_S) as client:
            resp = await client.get(
                "https://api.stripe.com/v1/balance",
                headers={"Authorization": f"Bearer {api_key}"},
            )
        ok = resp.status_code == 200
        result = {"status": "ok" if ok else "error", "http_status": resp.status_code}
    except Exception as e:
        result = {"status": "error", "error": type(e).__name__}
    _store("stripe", result)
    return result


async def _check_resend() -> dict[str, Any]:
    cached = _cached("resend")
    if cached is not None:
        return cached

    api_key = os.getenv("RESEND_API_KEY", "")
    if not api_key:
        result = {"status": "skipped", "reason": "no_api_key"}
        _store("resend", result)
        return result
    try:
        async with httpx.AsyncClient(timeout=_CHECK_TIMEOUT_S) as client:
            # /domains is lightweight + authenticated — 200 is the healthy shape.
            resp = await client.get(
                "https://api.resend.com/domains",
                headers={"Authorization": f"Bearer {api_key}"},
            )
        ok = resp.status_code in (200, 401)  # 401 still means the service is up
        result = {
            "status": "ok" if resp.status_code == 200 else ("error" if not ok else "degraded"),
            "http_status": resp.status_code,
        }
    except Exception as e:
        result = {"status": "error", "error": type(e).__name__}
    _store("resend", result)
    return result


@router.get("/health")
async def health() -> JSONResponse:
    """Aggregated health endpoint for loadbalancers + uptime checks.

    Returns 200 with ``status=ok`` when every non-skipped dependency is
    healthy, 503 otherwise. ``skipped`` checks (missing API keys in dev) do
    NOT degrade the overall status — they report their reason so operators
    can tell misconfiguration from outage.
    """
    started = time.perf_counter()
    db, firebase, stripe_, resend_ = await asyncio.gather(
        _check_db(),
        _check_firebase(),
        _check_stripe(),
        _check_resend(),
        return_exceptions=False,
    )

    checks = {"database": db, "firebase": firebase, "stripe": stripe_, "resend": resend_}
    degraded = [name for name, result in checks.items() if result.get("status") == "error"]
    status = "ok" if not degraded else "degraded"

    body = {
        "status": status,
        "checks": checks,
        "degraded": degraded,
        "duration_ms": round((time.perf_counter() - started) * 1000.0, 1),
        "version": os.environ.get("GIT_SHA", "dev"),
    }
    return JSONResponse(body, status_code=200 if status == "ok" else 503)


__all__ = ["router"]
