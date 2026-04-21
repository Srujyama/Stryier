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

import base64
import binascii
import re
from typing import Any

__all__ = ["redact_payload", "redact_value", "REDACTION_PATTERNS"]

# Minimum length of a base64-looking blob we'll bother decoding to look for
# embedded secrets. Below this the false-positive rate on short tokens is
# too high to be worth the work.
_MIN_BASE64_PROBE_LEN = 24
_BASE64_RE = re.compile(r"^[A-Za-z0-9+/_=-]+$")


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


def _looks_like_base64(value: str) -> bool:
    """Heuristic: looks long enough and uses only base64 alphabet chars."""
    if len(value) < _MIN_BASE64_PROBE_LEN:
        return False
    # Strip surrounding whitespace; reject if it has internal whitespace.
    stripped = value.strip()
    if len(stripped) < _MIN_BASE64_PROBE_LEN:
        return False
    return bool(_BASE64_RE.match(stripped))


def _try_decode_base64(value: str) -> str | None:
    """Best-effort base64 decode. Returns the decoded UTF-8 string if it
    decodes cleanly and produces mostly-printable text, else None."""
    s = value.strip()
    # Pad to a multiple of 4 — many encoders strip padding.
    pad = (-len(s)) % 4
    candidate = s + ("=" * pad)
    for decoder in (base64.urlsafe_b64decode, base64.b64decode):
        try:
            raw = decoder(candidate)
        except (binascii.Error, ValueError):
            continue
        try:
            decoded = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        # Require mostly-printable to avoid scrubbing random binary blobs.
        printable = sum(1 for c in decoded if c.isprintable() or c in "\t\n\r")
        if printable / max(len(decoded), 1) < 0.85:
            continue
        return decoded
    return None


def _redact_string(value: str) -> str:
    """Apply the fallback regex pack to a single string.

    Also peeks at base64-looking blobs and replaces the *whole* blob if the
    decoded payload contains a known secret shape — base64-encoding a
    Stripe key or JWT must not slip past the audit boundary.
    """
    for kind, pattern in REDACTION_PATTERNS:
        value = pattern.sub(f"[REDACTED:{kind}]", value)

    # Second pass: catch base64-wrapped secrets. We replace any base64-looking
    # token whose decoded form trips the same pattern pack. Done after the
    # first pass so we don't double-tag already-redacted markers.
    def _maybe_redact_b64(match: re.Match[str]) -> str:
        token = match.group(0)
        if not _looks_like_base64(token):
            return token
        decoded = _try_decode_base64(token)
        if decoded is None:
            return token
        for kind, pattern in REDACTION_PATTERNS:
            if pattern.search(decoded):
                return f"[REDACTED:base64_{kind}]"
        return token

    # Token shape: long contiguous run of base64 alphabet chars.
    value = re.sub(
        r"[A-Za-z0-9+/_=-]{%d,}" % _MIN_BASE64_PROBE_LEN,
        _maybe_redact_b64,
        value,
    )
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
        # If the array's items schema marks the element as sensitive,
        # short-circuit each element. Without this an x-sensitive flag on
        # ``items`` was silently ignored.
        if items_schema and items_schema.get("x-sensitive") is True:
            kind = items_schema.get("x-sensitive-kind") or "sensitive"
            return [f"[REDACTED:{kind}]" for _ in value]
        return [_walk(v, schema=items_schema, path=path + (str(i),)) for i, v in enumerate(value)]

    # Tuples and sets aren't strict JSON, but adapter results sometimes hand
    # them through. Walk them like lists and return a list — the audit copy
    # is JSON-bound anyway.
    if isinstance(value, (tuple, set, frozenset)):
        return [_walk(v, schema=None, path=path + (str(i),)) for i, v in enumerate(value)]

    if isinstance(value, str):
        return _redact_string(value)

    # Bytes (and bytearray) frequently carry secrets — base64-decode-friendly
    # token blobs, raw API responses, etc. Decode best-effort and run the
    # string redactor over the result so they don't bypass the regex pack.
    if isinstance(value, (bytes, bytearray)):
        try:
            decoded = bytes(value).decode("utf-8")
        except UnicodeDecodeError:
            # Non-UTF-8 binary — drop the body, keep a placeholder shape so
            # downstream consumers don't crash on an unexpected type.
            return f"[REDACTED:bytes:{len(value)}b]"
        return _redact_string(decoded)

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
