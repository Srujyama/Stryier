"""Pure validation helpers extracted from route handlers.

These are side-effect-free, fully unit-testable primitives. Each returns the
normalised value on success and raises :class:`ValidationError` (from
``backend.exceptions``) on failure so every caller produces a consistent JSON
error shape through the FastAPI handler.

No routes are refactored in this pass — adoption is a separate follow-up (see
``# TODO(session-4-followup)`` markers dropped in the relevant route files).
"""
from __future__ import annotations

import re
from typing import Iterable, Optional
from urllib.parse import urlparse

from exceptions import ValidationError

__all__ = [
    "validate_optional_filter",
    "validate_redirect_url",
    "validate_enum_field",
    "validate_id_format",
    "validate_pagination",
]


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
