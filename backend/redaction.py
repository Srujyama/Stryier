"""Schema-driven payload redaction for the audit/ledger boundary.

The redactor produces a copy of an input payload with sensitive fields
replaced by ``"[REDACTED:<kind>]"``. Two passes:

1. **Schema-driven** — fields explicitly marked ``x-sensitive: true`` in a tool's
   JSON Schema are replaced. The optional ``x-sensitive-kind`` annotation
   becomes the redaction tag (defaults to ``"sensitive"``).
2. **Fallback regex** — for any remaining string the redactor scans for common
   PII shapes (email, phone, SSN, PANs, JWT-shaped tokens, API-key prefixes).
   These are applied even on fields the schema does not name, so a stray PAN
   forwarded in a free-text field still gets scrubbed.

Adapter calls receive the **raw** args. Redaction is a one-line hook in
:mod:`backend.mcp.pipeline`, applied only to the audit/ledger copy. Mixing the
two is a regression — see the audit-boundary comment in ``pipeline.run``.
"""

from __future__ import annotations

import re
from typing import Any

__all__ = ["redact_payload", "redact_value", "REDACTION_PATTERNS"]


# ── Fallback regex pack ─────────────────────────────────────────────────────
#
# Order matters — the most specific shapes go first so a PAN doesn't match
# the generic api-key pattern by accident. Each tuple is
# ``(kind, compiled_regex)``.

REDACTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    # 13–19 digit PANs with optional spaces/dashes (Visa/MC/Amex/Discover).
    ("pan", re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)")),
    # US SSN. Loose match — three-two-four with separators.
    ("ssn", re.compile(r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)")),
    # Email — RFC-pragmatic, not RFC-literal.
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    # Phone — generous. International or NA formats, 10+ digits.
    ("phone", re.compile(r"(?<!\d)\+?\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?!\d)")),
    # JWT (three base64url segments separated by dots).
    ("jwt", re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")),
    # Stripe live secret keys.
    ("stripe_secret", re.compile(r"sk_live_[A-Za-z0-9]{16,}")),
    # Generic api-key-looking prefixes ("sk-…", "pk_…", "stryda_live_…", "AKIA…").
    ("api_key", re.compile(
        r"\b(?:sk[-_][A-Za-z0-9]{16,}|pk_[A-Za-z0-9]{16,}|stryda_live_[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16})\b"
    )),
]


def _redact_string(value: str) -> str:
    """Apply the fallback regex pack to a single string."""
    for kind, pattern in REDACTION_PATTERNS:
        value = pattern.sub(f"[REDACTED:{kind}]", value)
    return value


def _walk(
    value: Any,
    *,
    schema: dict | None,
    path: tuple[str, ...] = (),
) -> Any:
    """Recursively walk a payload alongside its schema.

    Schema-marked fields short-circuit to ``"[REDACTED:<kind>]"``. Anything
    else falls through to the fallback regex pack on the way down so PII
    embedded in free-text bodies still gets caught.
    """
    if isinstance(value, dict):
        props = (schema or {}).get("properties") or {}
        out: dict[str, Any] = {}
        for k, v in value.items():
            sub_schema = props.get(k) if isinstance(props.get(k), dict) else None
            if sub_schema and sub_schema.get("x-sensitive") is True:
                kind = sub_schema.get("x-sensitive-kind") or "sensitive"
                out[k] = f"[REDACTED:{kind}]"
                continue
            out[k] = _walk(v, schema=sub_schema, path=path + (k,))
        return out

    if isinstance(value, list):
        items_schema = (schema or {}).get("items")
        items_schema = items_schema if isinstance(items_schema, dict) else None
        return [_walk(v, schema=items_schema, path=path + (str(i),)) for i, v in enumerate(value)]

    if isinstance(value, str):
        return _redact_string(value)

    return value


def redact_payload(payload: dict, schema: dict | None = None) -> dict:
    """Return a redacted deep-copy of ``payload`` suitable for audit/ledger writes.

    ``schema`` is the tool's JSON Schema. ``None`` falls back to regex-only
    redaction — still useful for callers that don't have a schema in scope
    (legacy webhook ingestion, free-form notes).
    """
    if not isinstance(payload, dict):
        return payload  # nothing to do; preserve shape for callers
    return _walk(payload, schema=schema if isinstance(schema, dict) else None)


def redact_value(value: Any, schema: dict | None = None) -> Any:
    """Same as ``redact_payload`` but accepts any JSON value (not just dicts)."""
    return _walk(value, schema=schema if isinstance(schema, dict) else None)
