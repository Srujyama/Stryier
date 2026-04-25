"""Integration tests for the SDK surface — ``/api/v1/check-action`` +
``/api/v1/record-outcome``.

Covers the contract the SDK wrappers depend on:

* Empty-state ``check-action`` on a brand-new user (no scopes, no budget,
  no agents) returns ``denied`` with a readable reason — NOT a 500. This
  is the failure mode called out in CLAUDE.md §2 / §3.
* ``record-outcome`` mints a verifiable EdDSA JWT and writes a matching
  ``AuditLog`` row.
* The attestation round-trips through ``mcp.attestations.verify_attestation``
  so SDK callers can confirm tokens offline against the published JWKS.
"""

from __future__ import annotations

import hashlib

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from database import get_db
from mcp import attestation_keys, attestations
from models import AuditLog, PlatformApiKey, User, new_id
from routes_sdk import router as sdk_router


# ── Fixtures ────────────────────────────────────────────────────────────


@pytest.fixture(autouse=True)
def _reset_key_cache():
    """Match the pattern in test_attestations.py — each test gets a
    fresh signing keypair so verification is deterministic."""
    attestation_keys.reset_cache()
    yield
    attestation_keys.reset_cache()


@pytest.fixture
async def api_user_and_key(db_session):
    """Create a user + ``PlatformApiKey`` row, return the plaintext key.

    Empty state by design: no AuthorizationScope, no Agent, no budget —
    this is what a customer looks like right after signup.
    """
    user = User(
        id=new_id(),
        email=f"sdk-{new_id()[:8]}@example.com",
        hashed_password="!",
        name="SDK Test",
        plan="enterprise",
    )
    db_session.add(user)
    raw = f"stryda_live_{new_id().replace('-', '')}"
    key_hash = hashlib.sha256(raw.encode()).hexdigest()
    db_session.add(
        PlatformApiKey(user_id=user.id, key_hash=key_hash, key_prefix=raw[:12])
    )
    await db_session.commit()
    return user, raw


@pytest.fixture
def app(db_session):
    """Minimal FastAPI app wired with the SDK router + test DB override."""
    app = FastAPI()
    app.include_router(sdk_router)

    async def _override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    return app


# ── Tests ───────────────────────────────────────────────────────────────


async def test_check_action_empty_state_returns_denied_not_500(app, api_user_and_key):
    """A brand-new user with no scopes must get a clean ``denied`` from
    ``check_action``, not a 500. This is the #1 regression mode flagged in
    CLAUDE.md §2 (empty-state crash)."""
    user, api_key = api_user_and_key
    client = TestClient(app)

    resp = client.post(
        "/api/v1/check-action",
        headers={"x-api-key": api_key},
        json={
            "tool": "stripe.create_refund",
            "action_type": "payment_refund",
            "args": {"charge_id": "ch_test", "amount_cents": 500},
            "cost_estimate": 5.0,
            "agent_id": "billing-bot",
        },
    )

    # 200 OK with a structured denial — never a 500 on empty state.
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["decision"] == "denied"
    # Governance engine's "no scope" path fires. The exact reason string
    # is asserted loosely so a copy tweak doesn't break the test.
    assert "scope" in body["reason"].lower()
    assert "check_id" in body
    assert body["escalation_id"] is None


async def test_check_action_requires_api_key(app):
    """Missing x-api-key → 401, never 500."""
    client = TestClient(app)
    resp = client.post(
        "/api/v1/check-action",
        json={"tool": "x.y", "action_type": "tool_call"},
    )
    assert resp.status_code == 401


async def test_check_action_returns_policy_evidence(app, api_user_and_key):
    """PLAN #1.5/1.10 — the SDK response must surface matched-rule evidence
    so Layer-3 callers can log/forensics-replay without an extra round-trip
    to /api/governance/ledger. Asserted on the empty-state path because
    that's the path most likely to regress (no scope = no_scope hard
    rule, evidence still required).
    """
    _, api_key = api_user_and_key
    client = TestClient(app)

    resp = client.post(
        "/api/v1/check-action",
        headers={"x-api-key": api_key},
        json={
            "tool": "stripe.create_refund",
            "action_type": "payment_refund",
            "args": {"amount_cents": 500},
            "cost_estimate": 5.0,
            "agent_id": "billing-bot",
        },
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["decision"] == "denied"
    ev = body["policy_evidence"]
    assert ev is not None, (
        "policy_evidence must be present on every SDK decision response"
    )
    assert isinstance(ev, dict)
    assert ev["matched_by"] == "no_scope"
    assert ev["decision"] == "denied"
    # Schema completeness: all canonical keys present.
    expected = {
        "schema_version", "matched", "matched_by", "rule_id", "rule_name",
        "expression", "decision", "decision_reason", "inspected_inputs",
        "scope_id", "scope_name",
    }
    assert expected.issubset(set(ev.keys())), (
        f"missing keys in policy_evidence: {expected - set(ev.keys())}"
    )


async def test_record_outcome_writes_audit_and_signs_attestation(
    app, db_session, api_user_and_key
):
    """``record_outcome`` persists a matching AuditLog row AND hands back
    a JWT that verifies against the local JWKS."""
    user, api_key = api_user_and_key
    client = TestClient(app)

    resp = client.post(
        "/api/v1/record-outcome",
        headers={"x-api-key": api_key},
        json={
            "tool": "stripe.create_refund",
            "action_type": "payment_refund",
            "check_id": "led-fake-1",
            "outcome": "success",
            "provider_ref": "re_test_1",
            "cost_usd": 5.0,
            "latency_ms": 123,
            "agent_id": "billing-bot",
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()

    # ── Attestation shape ──
    assert body["attestation"].count(".") == 2
    assert body["attestation_kid"]
    assert body["attestation_jti"]
    claims = body["attestation_claims"]
    assert claims["tool"] == "stripe.create_refund"
    assert claims["sub"] == user.id
    assert claims["source"] == "sdk"
    assert claims["audit_id"] == body["audit_id"]

    # ── JWT actually verifies against the local JWKS ──
    verified = attestations.verify_attestation(body["attestation"])
    assert verified["jti"] == body["attestation_jti"]
    assert verified["sub"] == user.id

    # ── AuditLog row exists and matches ──
    rows = (
        await db_session.execute(
            select(AuditLog).where(
                AuditLog.user_id == user.id,
                AuditLog.action == "sdk_tool_call:success",
            )
        )
    ).scalars().all()
    assert len(rows) == 1
    details = rows[0].details
    assert details["tool"] == "stripe.create_refund"
    assert details["outcome"] == "success"
    assert details["provider_ref"] == "re_test_1"
    assert details["source"] == "sdk"
    # The audit_integrity_hash baked into the attestation must match what
    # the audit row carries — this is what ties the attestation back to
    # a tamper-evident row in the compliance export.
    assert claims["audit_integrity_hash"] == (rows[0].integrity_hash or "")


async def test_record_outcome_rejects_bad_outcome(app, api_user_and_key):
    """Pydantic regex catches a malformed ``outcome`` without hitting the DB."""
    _, api_key = api_user_and_key
    client = TestClient(app)
    resp = client.post(
        "/api/v1/record-outcome",
        headers={"x-api-key": api_key},
        json={"tool": "x.y", "outcome": "not-a-real-outcome"},
    )
    assert resp.status_code == 422
