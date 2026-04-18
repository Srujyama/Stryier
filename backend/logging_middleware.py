"""Request/response logging + correlation-ID injection.

Bind this as the first ``BaseHTTPMiddleware`` (outermost) so every other piece
of the stack — including ``RequestLoggingMiddleware``, the rate limiter, and
the route handler itself — logs with a correlation ID attached.

Flow per request:

1. Read ``X-Request-ID`` from the incoming headers. If absent, generate a v4
   UUID. We accept the inbound value to preserve IDs emitted by upstream
   ALB/Cloudflare; sanitising it to ``[A-Za-z0-9_-]{<=64}`` keeps log fields
   safe.
2. Attach it (plus method/path) to the ``contextvars`` in ``logging_config``.
3. Best-effort populate ``user_id`` from Firebase/JWT without breaking the
   request if auth would otherwise reject — we do NOT validate the token here
   (``get_current_user`` still does that); we just peek at the ``sub`` claim.
4. Call the downstream handler, emit an access log, and echo the correlation
   ID back on the response as ``X-Request-ID``.
"""
from __future__ import annotations

import logging
import re
import time
import uuid

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware

from logging_config import bind_context, reset_context

_ACCESS_LOG = logging.getLogger("stryda.access")
_ID_SAFE = re.compile(r"[^A-Za-z0-9_\-]")


def _safe_id(value: str | None) -> str:
    """Normalise an inbound correlation ID. Falls back to a new UUID if empty
    or if the sanitised remnant is too short to be trustworthy."""
    if not value:
        return uuid.uuid4().hex
    cleaned = _ID_SAFE.sub("", value)[:64]
    return cleaned if len(cleaned) >= 8 else uuid.uuid4().hex


def _extract_user_id(request: Request) -> str:
    """Best-effort ``sub`` peek. Does not verify the token — that remains the
    job of ``auth.get_current_user``. Returns an empty string on any failure.
    """
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        return ""
    token = auth.split(" ", 1)[1].strip()
    parts = token.split(".")
    if len(parts) < 2:
        return ""
    try:
        import base64
        import json as _json

        payload = parts[1] + "=" * (-len(parts[1]) % 4)
        decoded = base64.urlsafe_b64decode(payload.encode("ascii"))
        data = _json.loads(decoded)
        sub = data.get("user_id") or data.get("sub") or data.get("uid") or ""
        return str(sub)[:64]
    except Exception:
        return ""


class CorrelationIdMiddleware(BaseHTTPMiddleware):
    """Outermost middleware — owns the request-scoped logging context."""

    HEADER_NAME = "X-Request-ID"

    async def dispatch(self, request: Request, call_next):
        corr_id = _safe_id(request.headers.get(self.HEADER_NAME))
        user_id = _extract_user_id(request)

        tokens = bind_context(
            correlation_id=corr_id,
            user_id=user_id,
            method=request.method,
            path=request.url.path,
        )

        # Stash on request.state so downstream code can read without touching
        # the contextvars module directly.
        request.state.correlation_id = corr_id
        request.state.peek_user_id = user_id

        start = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
            response.headers[self.HEADER_NAME] = corr_id
            return response
        finally:
            duration_ms = (time.perf_counter() - start) * 1000.0
            # Skip the access log for static/asset paths — the noise isn't worth it.
            path = request.url.path
            if path.startswith("/api/") or path.startswith("/hooks/") or path in ("/health", "/metrics"):
                level = logging.WARNING if status_code >= 500 else logging.INFO
                _ACCESS_LOG.log(
                    level,
                    "request_complete",
                    extra={
                        "status": status_code,
                        "duration_ms": round(duration_ms, 2),
                    },
                )
            reset_context(tokens)


__all__ = ["CorrelationIdMiddleware"]
