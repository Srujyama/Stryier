"""Prometheus metrics: counters, histograms, gauges, and the scrape endpoint.

Every request is observed automatically via :class:`MetricsMiddleware`. Domain
code (engine, governance, billing) calls the ``record_*`` helpers to push
business metrics (cost, approval wait, active users).

We bucket the request path through a ``path_template`` helper so we never
explode cardinality with per-ID paths like ``/api/workflows/<uuid>``.
"""
from __future__ import annotations

import logging
import re
import time
from typing import Any, Awaitable, Callable

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

logger = logging.getLogger(__name__)

try:
    from prometheus_client import (  # type: ignore
        CONTENT_TYPE_LATEST,
        CollectorRegistry,
        Counter,
        Gauge,
        Histogram,
        generate_latest,
    )
    _HAS_PROMETHEUS = True
except Exception:  # pragma: no cover — app stays bootable without the dep
    _HAS_PROMETHEUS = False
    CONTENT_TYPE_LATEST = "text/plain; version=0.0.4; charset=utf-8"

    class _Stub:
        def labels(self, *a: Any, **kw: Any) -> "_Stub":
            return self

        def inc(self, *a: Any, **kw: Any) -> None:
            pass

        def observe(self, *a: Any, **kw: Any) -> None:
            pass

        def set(self, *a: Any, **kw: Any) -> None:
            pass

    Counter = Gauge = Histogram = lambda *a, **kw: _Stub()  # type: ignore
    CollectorRegistry = object  # type: ignore

    def generate_latest(_registry: Any = None) -> bytes:  # type: ignore
        return b"# prometheus_client not installed\n"


# Dedicated registry keeps our metrics isolated from anything the test runner
# or a sibling library might register on the default global.
REGISTRY = CollectorRegistry() if _HAS_PROMETHEUS else None

_registry_kw = {"registry": REGISTRY} if _HAS_PROMETHEUS else {}

requests_total = Counter(
    "stryda_requests_total",
    "Total HTTP requests handled by the API.",
    ["method", "path", "status"],
    **_registry_kw,
)

errors_total = Counter(
    "stryda_errors_total",
    "Unhandled errors grouped by exception type.",
    ["type"],
    **_registry_kw,
)

request_duration_seconds = Histogram(
    "stryda_request_duration_seconds",
    "Request latency end-to-end.",
    ["method", "path"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
    **_registry_kw,
)

cost_per_user_dollars = Histogram(
    "stryda_cost_per_user_dollars",
    "Per-call AI cost observed, bucketed for alerting on outliers.",
    ["user_id"],
    buckets=(0.001, 0.01, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 10.0),
    **_registry_kw,
)

approval_wait_seconds = Histogram(
    "stryda_approval_wait_seconds",
    "Wall-clock time approvals waited before a human decision.",
    buckets=(1, 10, 60, 300, 900, 3600, 14400, 86400),
    **_registry_kw,
)

active_users = Gauge(
    "stryda_active_users",
    "Users seen in the last 5 minutes (updated by middleware).",
    **_registry_kw,
)

# Audit retry-queue depth — refreshed on every /metrics scrape. A value
# above ~100 for more than a few minutes is a signal that DB writes are
# failing faster than the reconciler drains them.
audit_retry_queue_depth = Gauge(
    "stryda_audit_retry_queue_depth",
    "Rows queued in the MCP audit retry file (pending DB replay).",
    **_registry_kw,
)
audit_retry_queue_bytes = Gauge(
    "stryda_audit_retry_queue_bytes",
    "On-disk size of the MCP audit retry file.",
    **_registry_kw,
)


# ── Path templating ──
# Collapse anything that looks like an ID segment down to ``:id`` so Prometheus
# label cardinality stays bounded. Cheap heuristic, good enough for alerting.
_ID_SEGMENT = re.compile(
    r"/(?:[0-9a-fA-F]{8,}(?:-[0-9a-fA-F]{4,}){0,4}|\d{3,})(?=/|$)"
)


def path_template(path: str) -> str:
    return _ID_SEGMENT.sub("/:id", path)


# ── Active-user tracking ──
# We keep a small rolling set keyed by user_id / IP with a 5-minute expiry.
# ``active_users`` gauge is refreshed on every request.
_ACTIVE_WINDOW_S = 300.0
_seen: dict[str, float] = {}


def _observe_active(user_id: str) -> None:
    now = time.monotonic()
    if user_id:
        _seen[user_id] = now
    # Prune + republish. Cap work at 1k entries — if we ever cross that we
    # have bigger problems than a gauge.
    cutoff = now - _ACTIVE_WINDOW_S
    stale = [k for k, ts in _seen.items() if ts < cutoff]
    for k in stale[:1000]:
        _seen.pop(k, None)
    active_users.set(len(_seen))


# ── Business metric helpers (call from domain code) ──

def record_cost(user_id: str, dollars: float) -> None:
    try:
        cost_per_user_dollars.labels(user_id=user_id or "anon").observe(max(0.0, float(dollars)))
    except Exception:
        logger.debug("record_cost failed", exc_info=True)


def record_approval_wait(seconds: float) -> None:
    try:
        approval_wait_seconds.observe(max(0.0, float(seconds)))
    except Exception:
        logger.debug("record_approval_wait failed", exc_info=True)


def record_error(exc_type: str) -> None:
    try:
        errors_total.labels(type=exc_type or "Unknown").inc()
    except Exception:
        logger.debug("record_error failed", exc_info=True)


# ── Middleware ──

class MetricsMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable[[Request], Awaitable[Response]]):
        path = path_template(request.url.path)
        method = request.method

        started = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            return response
        except Exception as exc:
            record_error(type(exc).__name__)
            raise
        finally:
            duration = time.perf_counter() - started
            try:
                requests_total.labels(method=method, path=path, status=str(status)).inc()
                request_duration_seconds.labels(method=method, path=path).observe(duration)
            except Exception:
                logger.debug("metrics middleware label failed", exc_info=True)

            uid = getattr(request.state, "peek_user_id", "") or ""
            _observe_active(uid)


async def metrics_endpoint() -> Response:
    # Refresh file-backed gauges right before serialisation so a Prometheus
    # scrape always reflects the current queue state instead of a cached
    # value from the last tool call.
    try:
        from mcp.audit import retry_queue_depth, retry_queue_bytes
        audit_retry_queue_depth.set(float(retry_queue_depth()))
        audit_retry_queue_bytes.set(float(retry_queue_bytes()))
    except Exception:
        logger.debug("audit-queue gauge refresh failed", exc_info=True)
    payload = generate_latest(REGISTRY) if _HAS_PROMETHEUS else generate_latest()
    return Response(payload, media_type=CONTENT_TYPE_LATEST)


__all__ = [
    "MetricsMiddleware",
    "metrics_endpoint",
    "requests_total",
    "errors_total",
    "request_duration_seconds",
    "cost_per_user_dollars",
    "approval_wait_seconds",
    "active_users",
    "record_cost",
    "record_approval_wait",
    "record_error",
    "path_template",
]
