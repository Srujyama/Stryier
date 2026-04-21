"""Public JWKS + attestation verification endpoints.

The JWKS at ``/api/.well-known/jwks.json`` is intentionally unauthenticated
— it publishes only public keys and is the standard entry point auditors
use to verify Stryda's signed attestations without calling back into the
platform.

A companion ``POST /api/attestations/verify`` accepts a JWT body and
returns the decoded claims on success. That path is authenticated since
it's a convenience for Stryda-side callers; external verifiers are
expected to rely on the JWKS and off-the-shelf JWT libraries.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import get_current_user_or_api_key as get_current_user
from mcp import attestations as attestations_mod
from mcp.attestations import AttestationVerificationError
from models import User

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
    from fastapi.responses import JSONResponse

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
