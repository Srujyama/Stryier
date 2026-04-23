"""Tests for the un-authenticated ``POST /api/attestations/public/verify``.

The endpoint exists so an auditor can paste a JWT and get back a clean
verification result without signing up for an account. Contract covered:

* happy path — valid JWT returns ``valid=true`` with decoded claims
* expired JWT returns ``valid=false`` with ``reason=expired``
* tampered signature returns ``valid=false`` with ``reason=bad_signature``
* unknown kid returns ``valid=false`` with ``reason=unknown_kid``
* malformed body returns ``valid=false`` with ``reason=malformed``
* the whole thing works without an Authorization header

The endpoint is rate-limited at the middleware layer — we don't exercise
the 429 path here to keep the suite's per-test request count low.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from mcp import attestations as attestations_mod
from routes_attestations import public_router as attestations_public_router


pytestmark = pytest.mark.asyncio


def _build_app() -> FastAPI:
    app = FastAPI()
    app.include_router(attestations_public_router)
    return app


def _mint_attestation(**overrides) -> str:
    """Mint a real JWT via the signing path so verify isn't fighting a
    test-only shape. Any claim can be overridden via ``overrides`` — most
    useful for forcing a past ``exp`` in the expiry test."""
    attestation = attestations_mod.issue_attestation(
        user_id="test-user",
        tool_name="stripe.Refund.create",
        action_type="payments.refund",
        decision="allow",
        input_hash="sha256:0000",
        policy_reason="test",
        client_id="client-1",
        **overrides,
    )
    return attestation.jwt


async def test_public_verify_happy_path(db_session):
    """Valid JWT → valid=true, claims populated, no auth required."""
    app = _build_app()
    jwt = _mint_attestation()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/attestations/public/verify",
            json={"jwt": jwt},
        )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["valid"] is True
    assert body["reason"] is None
    assert body["kid"], "kid should surface for a valid JWT"
    assert body["issued_at"] is not None
    assert body["expires_at"] is not None
    assert body["claims"]["decision"] == "allow"
    assert body["claims"]["tool"] == "stripe.Refund.create"


async def test_public_verify_expired_jwt(db_session):
    """An expired JWT returns valid=false with a stable ``reason=expired``."""
    app = _build_app()
    jwt = _mint_attestation(ttl_seconds=-3600)  # already expired on creation

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/attestations/public/verify",
            json={"jwt": jwt},
        )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["valid"] is False
    assert body["reason"] == "expired", body


async def test_public_verify_bad_signature(db_session):
    """Flipping a byte of the signature must produce reason=bad_signature."""
    app = _build_app()
    jwt = _mint_attestation()
    # Flip the signature segment. Base64url-safe mutation so the JWT still
    # parses — we're simulating tampering, not corruption.
    header, payload, sig = jwt.split(".")
    tampered_sig = ("A" + sig[1:]) if sig[0] != "A" else ("B" + sig[1:])
    tampered = f"{header}.{payload}.{tampered_sig}"

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/attestations/public/verify",
            json={"jwt": tampered},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["valid"] is False
    assert body["reason"] == "bad_signature", body


async def test_public_verify_unknown_kid(db_session):
    """A JWT signed by an unknown kid must return reason=unknown_kid."""
    import base64
    import json as _json

    app = _build_app()
    jwt = _mint_attestation()
    header_b64, payload_b64, sig = jwt.split(".")
    pad = "=" * (-len(header_b64) % 4)
    header = _json.loads(base64.urlsafe_b64decode(header_b64 + pad))
    header["kid"] = "does-not-exist"
    new_header_b64 = base64.urlsafe_b64encode(
        _json.dumps(header, sort_keys=True, separators=(",", ":")).encode()
    ).rstrip(b"=").decode()
    # Reassemble with the doctored header. Signature was computed over the
    # ORIGINAL header so verification will fail either way — but it should
    # fail with unknown_kid FIRST because that check runs before signature
    # verification in ``mcp.attestations.verify_attestation``.
    tampered = f"{new_header_b64}.{payload_b64}.{sig}"

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/attestations/public/verify",
            json={"jwt": tampered},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["valid"] is False
    assert body["reason"] == "unknown_kid", body


async def test_public_verify_malformed_jwt(db_session):
    """Garbage input returns valid=false, reason=malformed."""
    app = _build_app()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/attestations/public/verify",
            json={"jwt": "not-a-jwt-at-all"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["valid"] is False
    assert body["reason"] == "malformed", body


async def test_public_verify_is_unauthenticated(db_session):
    """The endpoint must accept requests without an Authorization header.
    This is the whole point — auditors can curl it with no account."""
    app = _build_app()
    jwt = _mint_attestation()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # NO Authorization header at all.
        resp = await client.post(
            "/api/attestations/public/verify",
            json={"jwt": jwt},
        )

    # The authenticated variant lives at /api/attestations/verify and would
    # 401 here — the public path returns 200 with the verification result.
    assert resp.status_code == 200, resp.text
    assert resp.json()["valid"] is True
