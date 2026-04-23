"""Public JWKS + attestation verification endpoints.

The JWKS at ``/api/.well-known/jwks.json`` is intentionally unauthenticated
— it publishes only public keys and is the standard entry point auditors
use to verify Stryda's signed attestations without calling back into the
platform.

Two verify endpoints exist on purpose:

* ``POST /api/attestations/verify`` — authenticated convenience for
  Stryda-side callers. Returns the decoded claims on the happy path,
  or raises 400 with a reason on failure.
* ``POST /api/attestations/public/verify`` — UN-authenticated, rate-limited.
  The target is the external auditor who wants to paste a JWT into a
  curl call without first signing up for an account. JWTs are already
  cryptographically self-verifying; exposing the decode as a service
  only saves the auditor from fetching JWKS and wiring an EdDSA verifier
  themselves. Rate-limited hard because it's a tempting scraping target.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from auth import get_current_user_or_api_key as get_current_user
from mcp import attestations as attestations_mod
from mcp.attestations import AttestationVerificationError
from models import User
from rate_limit import rate_limit

logger = logging.getLogger(__name__)


public_router = APIRouter(tags=["attestations"])
router = APIRouter(prefix="/api/attestations", tags=["attestations"])


@public_router.get("/api/.well-known/jwks.json")
async def jwks_document():
    """Serve the active + previous public keys in JWKS format.

    Caching is short (5 minutes) — long enough to absorb per-request
    traffic from auditors, short enough that a key rotation propagates
    quickly. Downstream reverse proxies can override.
    """
    jwks = attestations_mod.public_jwks()
    headers = {"Cache-Control": "public, max-age=300"}

    return JSONResponse(jwks, headers=headers)


@public_router.get("/api/.well-known/jwks.json/at")
async def jwks_document_at(timestamp: str):
    """JWKS as it was at ``timestamp`` (ISO-8601).

    Serves the historical key set an auditor needs when verifying an
    older attestation — e.g. after a key rotation the active JWKS no
    longer includes the kid that signed rows six months ago. We read
    from the JWKSArchiveKey table populated by the pipeline at issue
    time; pre-persistence kids fall through to the live JWKS.
    """
    from database import async_session
    from compliance_export import jwks_snapshot_at

    try:
        at = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Invalid timestamp; expected ISO-8601 (e.g. 2026-04-15T00:00:00Z)",
        )
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    async with async_session() as db:
        jwks = await jwks_snapshot_at(db, at=at)
    # Short cache — historical snapshots are stable per timestamp, but we
    # don't want a bug here to live forever in CDN caches.
    headers = {"Cache-Control": "public, max-age=300"}
    return JSONResponse(jwks, headers=headers)


class _VerifyRequest(BaseModel):
    jwt: str


@router.post("/verify")
async def verify_attestation_endpoint(
    body: _VerifyRequest,
    user: User = Depends(get_current_user),
):
    """Decode and verify a JWT against the local JWKS.

    Returns the payload on success; raises 400 on any verification
    failure with a reason so the caller can distinguish expiry from a
    bogus signature."""
    try:
        payload = attestations_mod.verify_attestation(body.jwt)
    except AttestationVerificationError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True, "claims": payload}


# ── Public (un-authenticated) verify endpoint ─────────────────────────


def _classify_failure(message: str) -> str:
    """Map ``AttestationVerificationError.str`` → a short reason code.

    Callers pattern-match on the code; the full message stays in the
    ``message`` field for humans. Codes stay stable across patches so
    downstream tooling doesn't regex the human string.

    Order matters. "Signature does not verify against kid <...>" contains
    both "signature" and "kid", and a bad-signature verdict is more useful
    to callers than the kid trivia — so check signature BEFORE kid.
    """
    m = (message or "").lower()
    if "expired" in m:
        return "expired"
    if "not yet valid" in m or " nbf" in m:
        return "not_yet_valid"
    if "signature" in m:
        return "bad_signature"
    if "unknown kid" in m or "kid" in m:
        return "unknown_kid"
    if "malformed" in m or "not valid json" in m or "not a valid" in m:
        return "malformed"
    if "audience" in m:
        return "unexpected_audience"
    if "unsupported header" in m:
        return "unsupported_header"
    return "invalid"


def _iso_or_none(unix_seconds: Any) -> str | None:
    """Render a JWT timestamp claim as ISO-8601 UTC, or None when absent.

    Keeps the endpoint's output easy to eyeball in curl without forcing
    the caller to do a second ``datetime.fromtimestamp`` pass."""
    try:
        if unix_seconds is None:
            return None
        return datetime.fromtimestamp(int(unix_seconds), tz=timezone.utc).isoformat()
    except Exception:
        return None


@public_router.post(
    "/api/attestations/public/verify",
    dependencies=[Depends(rate_limit("attestations_verify_public", 60, 60))],
)
async def verify_attestation_public(body: _VerifyRequest):
    """Verify a JWT against the active JWKS — no auth, rate-limited.

    Rate: 60 requests / 60 seconds / IP. That's enough for an auditor
    stepping through a dozen attestations manually, hard enough that a
    drive-by scraper pointed at the endpoint gets 429'd fast.

    Returns a flat ``{valid, kid, issued_at, expires_at, claims, reason}``
    envelope — callers never have to catch exceptions or parse error
    strings. ``reason`` is a stable short code (see ``_classify_failure``)
    with a human message in ``message``."""
    try:
        claims = attestations_mod.verify_attestation(body.jwt)
    except AttestationVerificationError as e:
        message = str(e)
        return {
            "valid": False,
            "reason": _classify_failure(message),
            "message": message,
            "kid": None,
            "issued_at": None,
            "expires_at": None,
            "claims": None,
        }
    except Exception as e:  # noqa: BLE001 — treat any hiccup as a verify failure
        logger.warning("attestations/public/verify fell through to generic handler: %s", e)
        return {
            "valid": False,
            "reason": "malformed",
            "message": "Malformed JWT",
            "kid": None,
            "issued_at": None,
            "expires_at": None,
            "claims": None,
        }

    # Pull the kid from the unverified header — the signature already
    # matched so we trust it — by re-splitting the JWT. Cheaper than
    # round-tripping through ``_split_jwt`` again.
    kid = None
    try:
        import base64
        import json as _json
        header_b64 = body.jwt.split(".")[0]
        pad = "=" * (-len(header_b64) % 4)
        kid = _json.loads(base64.urlsafe_b64decode(header_b64 + pad)).get("kid")
    except Exception:
        kid = None

    return {
        "valid": True,
        "reason": None,
        "message": "OK",
        "kid": kid,
        "issued_at": _iso_or_none(claims.get("iat")),
        "expires_at": _iso_or_none(claims.get("exp")),
        "claims": claims,
    }
