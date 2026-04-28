"""Tests for signed attestations + JWKS publication [SESSION-2].

The acceptance bar: we can mint a JWT via :func:`mcp.attestations.issue_attestation`,
parse it, and verify the signature against the JWKS document served at
``/api/.well-known/jwks.json`` without relying on any library other than
the :mod:`cryptography` primitives the backend already depends on.

A second-tier test exercises the full ``stryda.check_action`` pipeline
exit path so we catch regressions where the attestation makes it into
the tool response but not the audit row (or vice versa).
"""

from __future__ import annotations

import base64
import hashlib
import json
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from mcp import attestation_keys
from mcp import attestations
from mcp.attestations import AttestationVerificationError
from models import AuditLog, User, new_id


# ── Helpers ────────────────────────────────────────────────────────────


def _b64u_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def _split_jwt(jwt: str) -> tuple[dict, dict, str]:
    header_b64, payload_b64, _ = jwt.split(".")
    return (
        json.loads(_b64u_decode(header_b64)),
        json.loads(_b64u_decode(payload_b64)),
        jwt,
    )


@pytest.fixture(autouse=True)
def _reset_key_cache():
    """Each test gets a fresh keypair — reset the module cache to
    re-read env vars (which conftest sets to dev-mode defaults)."""
    attestation_keys.reset_cache()
    yield
    attestation_keys.reset_cache()


# ── Mint + parse + verify ──────────────────────────────────────────────


def test_issue_attestation_produces_valid_jwt():
    att = attestations.issue_attestation(
        user_id="user-1",
        tool_name="comms.send_slack_message",
        action_type="slack.send",
        decision="allow",
        input_hash="sha256:abc",
        policy_reason="within scope",
        client_id="client-xyz",
    )

    assert att.jwt.count(".") == 2
    assert att.kid
    assert att.jti
    # The persisted hash is the SHA-256 of the serialized JWT — this is
    # the value the audit row stores (not the JWT itself).
    assert att.hash_sha256 == hashlib.sha256(att.jwt.encode("utf-8")).hexdigest()

    header, payload, _ = _split_jwt(att.jwt)
    assert header["alg"] == "EdDSA"
    assert header["typ"] == "JWT"
    assert header["kid"] == att.kid
    assert payload["sub"] == "user-1"
    assert payload["tool"] == "comms.send_slack_message"
    assert payload["decision"] == "allow"
    assert payload["action_type"] == "slack.send"
    assert payload["input_hash"] == "sha256:abc"
    assert payload["jti"] == att.jti
    # Expiration is in the future, nbf in the past (or equal to now).
    now = int(time.time())
    assert payload["nbf"] <= now + 1
    assert payload["exp"] > now


def test_verify_attestation_against_local_jwks():
    att = attestations.issue_attestation(
        user_id="user-1",
        tool_name="comms.send_slack_message",
        action_type="slack.send",
        decision="allow",
        input_hash="sha256:abc",
    )

    claims = attestations.verify_attestation(att.jwt)
    assert claims["jti"] == att.jti
    assert claims["decision"] == "allow"


def test_tampered_jwt_fails_verification():
    att = attestations.issue_attestation(
        user_id="user-1",
        tool_name="comms.send_slack_message",
        action_type="slack.send",
        decision="allow",
    )

    header_b64, payload_b64, signature_b64 = att.jwt.split(".")
    payload = json.loads(_b64u_decode(payload_b64))
    payload["decision"] = "deny"
    tampered_payload_b64 = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    ).rstrip(b"=").decode("ascii")
    tampered_jwt = f"{header_b64}.{tampered_payload_b64}.{signature_b64}"

    with pytest.raises(AttestationVerificationError):
        attestations.verify_attestation(tampered_jwt)


def test_unknown_kid_fails_verification():
    att = attestations.issue_attestation(
        user_id="user-1",
        tool_name="comms.send_slack_message",
        action_type="slack.send",
        decision="allow",
    )
    header_b64, payload_b64, signature_b64 = att.jwt.split(".")
    # Replace the kid in the header and re-encode.
    header = json.loads(_b64u_decode(header_b64))
    header["kid"] = "ghost"
    forged_header_b64 = base64.urlsafe_b64encode(
        json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    ).rstrip(b"=").decode("ascii")
    with pytest.raises(AttestationVerificationError):
        attestations.verify_attestation(
            f"{forged_header_b64}.{payload_b64}.{signature_b64}"
        )


def test_expired_attestation_fails_verification():
    att = attestations.issue_attestation(
        user_id="user-1",
        tool_name="comms.send_slack_message",
        action_type="slack.send",
        decision="allow",
        ttl_seconds=-3600,  # signed "1 hour ago"
    )
    # Use a small leeway so the expired attestation is clearly out of
    # range. The verifier applies leeway in both directions, so picking 1
    # keeps the expiry check meaningful.
    with pytest.raises(AttestationVerificationError):
        attestations.verify_attestation(att.jwt, leeway_seconds=1)


# ── JWKS publication ───────────────────────────────────────────────────


def test_public_jwks_contains_active_key_as_okp_ed25519():
    jwks = attestations.public_jwks()
    assert "keys" in jwks
    assert jwks["keys"], "JWKS should never be empty"
    first = jwks["keys"][0]
    assert first["kty"] == "OKP"
    assert first["crv"] == "Ed25519"
    assert first["alg"] == "EdDSA"
    assert first["use"] == "sig"
    assert first["kid"] == attestation_keys.active_key().kid
    # Raw-32-byte public key, base64url-encoded.
    raw = _b64u_decode(first["x"])
    assert len(raw) == 32


def test_jwks_endpoint_serves_document_unauthenticated():
    """Hit the actual FastAPI route so we exercise router wiring too."""
    # Importing ``main`` builds the full app; doing it lazily keeps
    # per-test import cost off the common path.
    from fastapi.testclient import TestClient
    from routes_attestations import public_router

    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(public_router)
    client = TestClient(app)

    resp = client.get("/api/.well-known/jwks.json")
    assert resp.status_code == 200
    body = resp.json()
    assert body["keys"]
    assert body["keys"][0]["kid"] == attestation_keys.active_key().kid
    assert resp.headers.get("cache-control", "").startswith("public")


# ── End-to-end: stryda.check_action through the pipeline ───────────────


@pytest.fixture
async def governance_user(db_session):
    user = User(
        id=new_id(),
        email=f"att-{new_id()[:8]}@example.com",
        hashed_password="!",
        name="Att Test",
        plan="enterprise",
    )
    db_session.add(user)
    await db_session.commit()
    return user


@pytest.mark.asyncio
async def test_check_action_pipeline_attaches_attestation_and_writes_hash(
    db_session, governance_user, monkeypatch
):
    """End-to-end: call the pipeline, pick up both attestations, verify
    the one the agent cares about is both (a) signed, (b) reflected in
    the audit row as a hash + kid."""
    # Stub the real governance engine so we don't need scope/policy rows.
    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision

        return PolicyDecision(
            allow=True,
            result="authorized",
            reason="test",
            ledger_entry_id="led-1",
            details={"policy_id": None, "scope_id": None},
        )

    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)
    monkeypatch.setattr("mcp.tools.governance.policy_mod.evaluate", _fake_policy_eval)

    # Make sure the governance tool is registered.
    import mcp.tools  # noqa: F401  — side-effect registration
    from mcp import pipeline as mcp_pipeline
    from mcp.pipeline import CallContext

    ctx = CallContext(
        user=governance_user,
        client_id="client-att",
        db=db_session,
        idempotency_key="idem-1",
    )
    # Calling via the dotted alias intentionally — confirms registry alias
    # resolution still works. The canonical name (used in attestation
    # claims) is the underscored form post-2026-04-28 rename.
    response = await mcp_pipeline.run(
        "stryda.check_action",
        {
            "tool": "google_calendar.create_event",
            "action_type": "calendar.write",
            "args": {"title": "planning"},
        },
        ctx,
    )

    assert response["ok"] is True
    # Pipeline-level outer attestation
    outer = response.get("attestation")
    assert outer and outer.get("jwt")
    outer_claims = attestations.verify_attestation(outer["jwt"])
    assert outer_claims["tool"] == "stryda_check_action"

    # Inner attestation the agent cares about, inside ``result.attestation``.
    inner = response["result"]["attestation"]
    assert inner["jwt"] and inner["jwt"] != outer["jwt"]
    assert inner["algorithm"] == "EdDSA"
    inner_claims = attestations.verify_attestation(inner["jwt"])
    assert inner_claims["tool"] == "google_calendar.create_event"
    assert inner_claims["decision"] == "allow"
    # input_hash was bound to the canonical hash of the agent's args.
    from mcp.tools.governance import _args_hash

    assert inner_claims["input_hash"] == _args_hash({"title": "planning"})

    # The audit row stores the JWT hash (not the JWT itself) + kid.
    rows = (
        await db_session.execute(
            select(AuditLog).where(
                AuditLog.user_id == governance_user.id,
                AuditLog.action == "action_decided",
            )
        )
    ).scalars().all()
    assert len(rows) == 1
    details = rows[0].details
    assert details["attestation_jti"] == inner_claims["jti"]
    assert details["attestation_hash"] == hashlib.sha256(inner["jwt"].encode("utf-8")).hexdigest()
    assert details["attestation_kid"] == inner["kid"]
    # Defensively: the full JWT should not be persisted — keeps rows
    # small and keeps rotated-key recovery pivoting on the kid.
    assert "jwt" not in details
