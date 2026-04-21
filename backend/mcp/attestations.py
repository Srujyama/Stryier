"""Signed attestations for governed actions.

Every governance decision emitted by the MCP pipeline is paired with a
compact EdDSA JWT that encodes:

* ``iss``     — the issuing Stryda instance
* ``aud``     — ``mcp-governance`` (constant; room for per-tenant audiences)
* ``sub``     — user id whose action was governed
* ``iat`` / ``nbf`` / ``exp`` — issued-at, not-before, short expiry
* ``jti``     — unique attestation id; matches the audit-row linkback
* ``decision`` — ``authorized`` | ``escalated`` | ``denied``
* ``tool``    — namespaced MCP tool name (``comms.send_slack_message``)
* ``action_type`` — governance action key (``email_send``)
* ``input_hash`` — SHA-256 of the redacted input that the audit row stores
* ``ledger_entry_id`` — governance-engine ledger id when policy wrote a row
* ``escalation_id``   — escalation id for ``action_required`` outcomes
* ``policy_reason``   — human-readable reason surfaced to the agent

The JWT itself is handed back to the MCP client as part of every
``stryda.check_action`` response and as ``attestation`` in the
structured tool-call result. The audit row stores the SHA-256 of the
serialized JWT plus the ``kid`` that signed it; rotated keys stay in
JWKS so historical hashes still verify after key rotation.

Deliberately small implementation: we sign/verify EdDSA JWTs directly
against :mod:`cryptography` rather than pulling in PyJWT — EdDSA is a
single ``sign(message)`` call and the header/payload are flat JSON, so
a dependency is not worth the attack surface.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Optional

from cryptography.exceptions import InvalidSignature

from . import attestation_keys as keys_mod

logger = logging.getLogger(__name__)


ATTESTATION_AUDIENCE = "mcp-governance"
DEFAULT_ISSUER = "stryda"
ATTESTATION_TTL_SECONDS = int(os.environ.get("STRYDA_ATTESTATION_TTL", "600"))


# ── base64url helpers ───────────────────────────────────────────────────


def _b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def _b64u_json(obj: dict) -> str:
    return _b64u(json.dumps(obj, separators=(",", ":"), sort_keys=True).encode("utf-8"))


# ── Attestation envelope ────────────────────────────────────────────────


@dataclass
class Attestation:
    """Structured view of an issued attestation."""

    jwt: str
    kid: str
    jti: str
    hash_sha256: str
    claims: dict = field(default_factory=dict)


def _issuer() -> str:
    return os.environ.get("STRYDA_ATTESTATION_ISSUER", DEFAULT_ISSUER)


def issue_attestation(
    *,
    user_id: str,
    tool_name: str,
    action_type: str,
    decision: str,
    input_hash: str = "",
    policy_reason: str = "",
    ledger_entry_id: Optional[str] = None,
    escalation_id: Optional[str] = None,
    client_id: str = "",
    extra: Optional[dict] = None,
    ttl_seconds: Optional[int] = None,
) -> Attestation:
    """Sign an EdDSA JWT describing a single governance decision.

    Raises ``RuntimeError`` only if the active key is somehow missing its
    private half — that should never happen outside of a misconfigured
    verify-only deployment, and signalling it loudly is the right move
    since a missing attestation breaks the compliance story.
    """
    key = keys_mod.active_key()
    if not key.can_sign:
        raise RuntimeError("Active attestation key has no private material — cannot sign.")

    now = int(time.time())
    ttl = int(ttl_seconds or ATTESTATION_TTL_SECONDS)
    jti = uuid.uuid4().hex

    claims: dict[str, Any] = {
        "iss": _issuer(),
        "aud": ATTESTATION_AUDIENCE,
        "sub": user_id,
        "iat": now,
        "nbf": now,
        "exp": now + ttl,
        "jti": jti,
        "decision": decision,
        "tool": tool_name,
        "action_type": action_type,
    }
    if input_hash:
        claims["input_hash"] = input_hash
    if policy_reason:
        # Clip to keep JWTs bounded — the full reason lives in the audit row.
        claims["policy_reason"] = policy_reason[:500]
    if ledger_entry_id:
        claims["ledger_entry_id"] = ledger_entry_id
    if escalation_id:
        claims["escalation_id"] = escalation_id
    if client_id:
        claims["client_id"] = client_id
    if extra:
        for k, v in extra.items():
            # Never let extras clobber the core claims we just set.
            claims.setdefault(k, v)

    header = {"alg": "EdDSA", "typ": "JWT", "kid": key.kid}
    signing_input = f"{_b64u_json(header)}.{_b64u_json(claims)}".encode("ascii")
    signature = key.private.sign(signing_input)  # type: ignore[union-attr]
    jwt = signing_input.decode("ascii") + "." + _b64u(signature)

    return Attestation(
        jwt=jwt,
        kid=key.kid,
        jti=jti,
        hash_sha256=hashlib.sha256(jwt.encode("utf-8")).hexdigest(),
        claims=claims,
    )


# ── Verification ────────────────────────────────────────────────────────


class AttestationVerificationError(Exception):
    """Raised when a JWT cannot be verified against any known key."""


def _split_jwt(jwt: str) -> tuple[dict, dict, bytes, bytes]:
    parts = jwt.split(".")
    if len(parts) != 3:
        raise AttestationVerificationError("Malformed JWT — expected 3 segments")
    header_b64, payload_b64, signature_b64 = parts
    try:
        header = json.loads(_b64u_decode(header_b64))
        payload = json.loads(_b64u_decode(payload_b64))
    except Exception as e:  # noqa: BLE001
        raise AttestationVerificationError(f"JWT segments are not valid JSON/base64url: {e}")
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    try:
        signature = _b64u_decode(signature_b64)
    except Exception as e:  # noqa: BLE001
        raise AttestationVerificationError(f"Invalid JWT signature encoding: {e}")
    return header, payload, signing_input, signature


def verify_attestation(
    jwt: str,
    *,
    expected_audience: str = ATTESTATION_AUDIENCE,
    now: Optional[int] = None,
    leeway_seconds: int = 30,
) -> dict:
    """Verify a JWT against the local JWKS. Returns the payload on success.

    Raises :class:`AttestationVerificationError` with a clear reason on
    any failure. The leeway window absorbs small clock drift between
    the signing process and an external auditor."""
    header, payload, signing_input, signature = _split_jwt(jwt)

    if header.get("alg") != "EdDSA" or header.get("typ") != "JWT":
        raise AttestationVerificationError(
            f"Unsupported header: alg={header.get('alg')} typ={header.get('typ')}"
        )

    kid = header.get("kid", "")
    key = keys_mod.find_key(kid)
    if key is None:
        raise AttestationVerificationError(f"Unknown kid '{kid}'")

    try:
        key.public.verify(signature, signing_input)
    except InvalidSignature:
        raise AttestationVerificationError("Signature does not verify against kid " + kid)

    ts = int(now if now is not None else time.time())
    nbf = int(payload.get("nbf") or 0)
    exp = int(payload.get("exp") or 0)
    if nbf and ts + leeway_seconds < nbf:
        raise AttestationVerificationError("Attestation not yet valid (nbf)")
    if exp and ts - leeway_seconds > exp:
        raise AttestationVerificationError("Attestation expired (exp)")
    if expected_audience and payload.get("aud") != expected_audience:
        raise AttestationVerificationError(
            f"Unexpected audience: {payload.get('aud')} (want {expected_audience})"
        )

    return payload


# ── JWKS publication ────────────────────────────────────────────────────


def _public_to_jwk(key: keys_mod.AttestationKey) -> dict:
    from cryptography.hazmat.primitives import serialization

    raw = key.public.public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    return {
        "kty": "OKP",
        "crv": "Ed25519",
        "alg": "EdDSA",
        "use": "sig",
        "kid": key.kid,
        "x": _b64u(raw),
    }


def public_jwks() -> dict:
    """Return the JWKS document served at ``/api/.well-known/jwks.json``.

    The active key is listed first so naive verifiers that stop at the
    first match still hit the common case; rotated-out keys follow so
    historical attestations continue to verify.
    """
    return {"keys": [_public_to_jwk(k) for k in keys_mod.all_keys()]}
