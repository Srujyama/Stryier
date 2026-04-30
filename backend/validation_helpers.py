"""Pure validation helpers extracted from route handlers.

These are side-effect-free, fully unit-testable primitives. Each returns the
normalised value on success and raises :class:`ValidationError` (from
``backend.exceptions``) on failure so every caller produces a consistent JSON
error shape through the FastAPI handler.

Two more primitives in this module enforce input-size limits at the request
boundary — ``MAX_REQUEST_BODY_BYTES`` (256 KB) and ``MAX_JSON_DEPTH`` (16) —
and the corresponding ASGI middleware lives at the bottom of the file. They
are wired into the FastAPI app from ``main.py``.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any, Iterable, Optional
from urllib.parse import urlparse

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from exceptions import ValidationError

logger = logging.getLogger(__name__)

__all__ = [
    "validate_optional_filter",
    "validate_redirect_url",
    "validate_enum_field",
    "validate_id_format",
    "validate_pagination",
    "escape_like",
    "MAX_REQUEST_BODY_BYTES",
    "MAX_JSON_DEPTH",
    "json_depth",
    "RequestSizeAndDepthMiddleware",
]


def escape_like(value: str) -> str:
    """Escape SQL LIKE/ILIKE wildcards so user input is treated as literal.

    Without escaping, a user passing ``%`` or ``_`` in a search query forces
    the database to match anything — turning a "starts-with" filter into a
    full scan or letting a search box match across columns it wasn't meant to.
    Pair this with ``ilike(pattern, escape='\\\\')`` at the call site.
    """
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# ── Request-size + JSON-depth limits ────────────────────────────────────────
# 256 KB matches the §3 S4 spec. JSON depth > 16 catches "billion laughs"-
# style nesting attacks before the parser walks the whole tree.

MAX_REQUEST_BODY_BYTES = 256 * 1024
MAX_JSON_DEPTH = 16


def json_depth(value: Any, _depth: int = 0) -> int:
    """Return the maximum nesting depth of a parsed JSON value.

    Empty containers count as depth 1 — a leaf scalar is depth 0. Used by the
    middleware below and by the schema-validation tests; safe to call on any
    parsed value (dict, list, scalar)."""
    if isinstance(value, dict):
        if not value:
            return _depth + 1
        return max(json_depth(v, _depth + 1) for v in value.values())
    if isinstance(value, list):
        if not value:
            return _depth + 1
        return max(json_depth(v, _depth + 1) for v in value)
    return _depth


class RequestSizeAndDepthMiddleware(BaseHTTPMiddleware):
    """Reject oversize bodies and pathological JSON at the edge.

    Runs before route handlers see the request, so a 300 KB body is a clean
    413 with a JSON error payload instead of a ``json.loads`` blowing up
    inside a handler. Rules:

    * Any request larger than ``MAX_REQUEST_BODY_BYTES`` → 413.
    * Any application/json body whose parsed depth exceeds ``MAX_JSON_DEPTH``
      → 400. Bodies that are not valid JSON are passed through unchanged so
      callers that legitimately POST text/plain or form data are unaffected.

    Bypassed for paths that need raw stream access (file uploads, health) so
    we don't block on the size of binary payloads we already cap elsewhere.
    """

    BYPASS_PREFIXES = (
        "/api/files/",        # file uploads — handled with their own size cap
        "/api/embed/upload",  # embed uploads — same
        "/health",
        "/metrics",
    )

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if any(path.startswith(p) for p in self.BYPASS_PREFIXES):
            return await call_next(request)

        if request.method in ("GET", "HEAD", "OPTIONS", "DELETE"):
            return await call_next(request)

        # Trust ``Content-Length`` when set — every legitimate client sends
        # it, and reading the full body just to measure defeats the point of
        # rejecting at the edge. Fall back to actual byte count otherwise.
        try:
            content_length = int(request.headers.get("content-length") or 0)
        except (TypeError, ValueError):
            content_length = 0

        body = b""
        if content_length and content_length > MAX_REQUEST_BODY_BYTES:
            return _too_large()
        if not content_length:
            body = await request.body()
            if len(body) > MAX_REQUEST_BODY_BYTES:
                return _too_large()

        content_type = (request.headers.get("content-type") or "").lower()
        if "json" in content_type:
            if not body:
                body = await request.body()
                if len(body) > MAX_REQUEST_BODY_BYTES:
                    return _too_large()
            if body:
                try:
                    parsed = json.loads(body)
                except Exception:
                    # Malformed JSON falls through — handlers reject with
                    # their own 400 carrying a parser-specific message.
                    parsed = None
                if parsed is not None and json_depth(parsed) > MAX_JSON_DEPTH:
                    return JSONResponse(
                        {
                            "error": {
                                "code": "json_depth_exceeded",
                                "message": (
                                    f"JSON nesting depth exceeds limit of {MAX_JSON_DEPTH}"
                                ),
                            }
                        },
                        status_code=400,
                    )

            # We've already drained the stream; replace request.receive so
            # downstream handlers can still read the body via ``request.body()``.
            if body:
                async def _replay():
                    return {"type": "http.request", "body": body, "more_body": False}
                request._receive = _replay  # type: ignore[attr-defined]

        return await call_next(request)


def _too_large() -> JSONResponse:
    return JSONResponse(
        {
            "error": {
                "code": "payload_too_large",
                "message": (
                    f"Request body exceeds limit of {MAX_REQUEST_BODY_BYTES} bytes"
                ),
            }
        },
        status_code=413,
    )


# Accepts both our 36-char UUIDs (models.new_id) and the shorter 12–36 char
# alphanumeric IDs some legacy tables use. Hex + "-" + alnum is plenty — we
# never generate other characters server-side.
_ID_RE = re.compile(r"^[A-Za-z0-9_\-]{8,64}$")


def validate_optional_filter(
    value: Optional[str],
    field: str,
    valid_set: Optional[Iterable[str]] = None,
) -> Optional[str]:
    """Normalise an optional query-string filter.

    Empty strings collapse to ``None`` (so ``?status=`` behaves like the filter
    was omitted). When ``valid_set`` is given the value must match one of the
    entries or :class:`ValidationError` is raised.
    """
    if value is None:
        return None
    trimmed = value.strip()
    if trimmed == "":
        return None
    if valid_set is not None and trimmed not in valid_set:
        raise ValidationError(
            f"Invalid value for '{field}'",
            details={"field": field, "value": trimmed, "valid": sorted(valid_set)},
        )
    return trimmed


def validate_redirect_url(url: str, allowed_origins: Iterable[str]) -> str:
    """Validate an OAuth/return redirect URL against an origin allowlist.

    Accepts a raw string; rejects anything that is not an absolute http(s)
    URL whose origin is present in ``allowed_origins``. Guarding redirects is
    the first line of defence against open-redirect phishing — there is no
    "allow-all" mode here on purpose.
    """
    if not isinstance(url, str) or not url:
        raise ValidationError("redirect URL is required", details={"field": "redirect_url"})

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValidationError(
            "redirect URL must be absolute http(s)",
            details={"field": "redirect_url", "value": url},
        )

    origin = f"{parsed.scheme}://{parsed.netloc}"
    allow = {o.rstrip("/") for o in allowed_origins if o}
    if origin.rstrip("/") not in allow:
        raise ValidationError(
            "redirect URL origin is not allowed",
            details={"field": "redirect_url", "origin": origin},
        )
    return url


def validate_enum_field(value: str, valid_options: Iterable[str], field: str) -> str:
    """Enforce that ``value`` is one of ``valid_options`` (case-sensitive)."""
    opts = list(valid_options)
    if value not in opts:
        raise ValidationError(
            f"Invalid value for '{field}'",
            details={"field": field, "value": value, "valid": opts},
        )
    return value


def validate_id_format(id_str: str) -> str:
    """Ensure an identifier matches our accepted shape before using it in a query."""
    if not isinstance(id_str, str) or not _ID_RE.match(id_str):
        raise ValidationError(
            "invalid identifier format",
            details={"value": id_str if isinstance(id_str, str) else str(type(id_str))},
        )
    return id_str


def validate_pagination(
    limit: Optional[int],
    offset: Optional[int],
    *,
    default_limit: int = 50,
    max_limit: int = 500,
) -> tuple[int, int]:
    """Clamp paging params to a sane range.

    Missing values fall back to (``default_limit``, 0). Negatives raise. The
    upper bound on ``limit`` exists so a stray request can't scan the whole
    table — adjust ``max_limit`` per-route when an endpoint has a legitimate
    reason to need more.
    """
    final_limit = default_limit if limit is None else int(limit)
    final_offset = 0 if offset is None else int(offset)

    if final_limit < 1:
        raise ValidationError(
            "'limit' must be >= 1",
            details={"field": "limit", "value": final_limit},
        )
    if final_limit > max_limit:
        raise ValidationError(
            f"'limit' must be <= {max_limit}",
            details={"field": "limit", "value": final_limit, "max": max_limit},
        )
    if final_offset < 0:
        raise ValidationError(
            "'offset' must be >= 0",
            details={"field": "offset", "value": final_offset},
        )
    return final_limit, final_offset
