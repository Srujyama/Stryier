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


async def test_check_action_via_sdk_writes_ledger_row_with_sdk_source(
    app, db_session, api_user_and_key
):
    """An SDK-routed check_action must persist its AccountabilityLedger
    row with ``source_platform="sdk"``, not "mcp".

    Pre-fix, mcp/tools/governance.py:_check_action_handler hard-coded
    source="mcp" on the inner policy.evaluate call regardless of how
    the pipeline was reached. That meant every SDK call got mislabelled
    in the ledger column the compliance-export filter reads, even
    though the JWT correctly carried source="sdk". The pipeline now
    stashes ctx.source on the user so the inner handler can route the
    real source through.
    """
    from models import AccountabilityLedger

    user, api_key = api_user_and_key
    client = TestClient(app)

    resp = client.post(
        "/api/v1/check-action",
        headers={"x-api-key": api_key},
        json={
            "tool": "stripe.create_refund",
            "action_type": "payment_refund",
            "args": {"charge_id": "ch_src", "amount_cents": 100},
            "cost_estimate": 1.0,
            "agent_id": "billing-bot",
        },
    )
    assert resp.status_code == 200, resp.text

    rows = (await db_session.execute(
        select(AccountabilityLedger).where(AccountabilityLedger.user_id == user.id)
    )).scalars().all()
    assert rows, "expected at least one ledger row from the SDK check_action"
    sources = {r.source_platform for r in rows}
    assert sources == {"sdk"}, (
        f"SDK check_action wrote rows with source_platform={sources!r}; "
        f"expected only 'sdk'"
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


# ── Inner-attestation persistence (post-2026-04-25 fix) ───────────────


async def test_check_action_inner_attestation_persists_with_ledger_entry_id(
    app, db_session, api_user_and_key,
):
    """The JWT returned in the SDK response payload must also land in
    AttestationRecord with the right ledger_entry_id. Pre-fix, the
    inner attestation was returned to the caller but never persisted —
    only the outer meta-tool attestation (with empty ledger_entry_id)
    landed in the DB, so compliance exports were missing the binding.

    Drives a denied check_action (empty-state — no scope = no_scope
    hard rule fires, secure-by-default deny) and asserts the
    persisted row exists with the same JTI as the JWT in the response
    AND with the correct ledger_entry_id pointing at the engine's
    AccountabilityLedger row.
    """
    from models import AccountabilityLedger, AttestationRecord
    from sqlalchemy import select as _select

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
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["decision"] == "denied"
    assert body["check_id"], "check_id must be in the response"

    # ── The ledger row (from the engine) exists ──
    ledger_id = body["check_id"]
    ledger_row = (await db_session.execute(
        _select(AccountabilityLedger).where(AccountabilityLedger.id == ledger_id)
    )).scalar_one_or_none()
    assert ledger_row is not None, (
        "engine ledger row must exist; check_id is its id"
    )
    assert ledger_row.user_id == user.id

    # ── The INNER attestation (the JWT in the response) must be
    #    persisted as an AttestationRecord with this ledger_entry_id ──
    jwt_token = body["attestation"]["jwt"]
    # Decode unverified to get the JTI we need to look up. We trust
    # the signature elsewhere (PLAN #1 + JWKS); here we only need the
    # claim payload.
    import base64 as _b64
    import json as _json
    payload_b64 = jwt_token.split(".")[1]
    payload_b64 += "=" * (-len(payload_b64) % 4)
    claims = _json.loads(_b64.urlsafe_b64decode(payload_b64))
    inner_jti = claims["jti"]
    assert claims["ledger_entry_id"] == ledger_id, (
        "the JWT itself must claim the engine ledger_entry_id"
    )

    # The persisted row must exist AND bind to the same ledger.
    persisted = (await db_session.execute(
        _select(AttestationRecord).where(AttestationRecord.jti == inner_jti)
    )).scalar_one_or_none()
    assert persisted is not None, (
        "inner attestation must be persisted as AttestationRecord — "
        "this was the gap discovered while smoke-testing PLAN #5"
    )
    assert persisted.ledger_entry_id == ledger_id, (
        "persisted row must bind to the engine's ledger row, not be empty"
    )
    assert persisted.user_id == user.id
    # check_action persists the contract-decision form ("deny"/"allow"/
    # "escalate") not the engine form ("denied"/"authorized"/"escalated").
    # See _map_decision in mcp/tools/governance.py.
    assert persisted.decision == "deny"
    # The persisted JWT round-trips byte-for-byte with what we returned.
    assert persisted.jwt == jwt_token


async def test_check_action_persists_inner_attestation_for_authorized_too(
    app, db_session, api_user_and_key,
):
    """Same contract for the authorized branch — adding a wildcard
    auto_approve scope so the engine returns ``authorized`` instead
    of secure-by-default denying. The INNER attestation must still
    be persisted with the right ledger_entry_id.
    """
    from models import AccountabilityLedger, AttestationRecord, AuthorizationScope, new_id
    from sqlalchemy import select as _select

    user, api_key = api_user_and_key

    # Seed a wildcard auto_approve scope so the engine authorizes.
    db_session.add(AuthorizationScope(
        id=new_id(),
        user_id=user.id,
        name="default",
        is_default=True,
        rules=[{"action_type": "*", "permission": "auto_approve"}],
        cost_caps={},
    ))
    await db_session.commit()

    client = TestClient(app)
    resp = client.post(
        "/api/v1/check-action",
        headers={"x-api-key": api_key},
        json={
            "tool": "any.tool",
            "action_type": "harmless_thing",
            "args": {},
            "cost_estimate": 0.0,
            "agent_id": "any-bot",
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["decision"] == "authorized", body
    ledger_id = body["check_id"]

    # Persisted row with right ledger_entry_id.
    import base64 as _b64
    import json as _json
    jwt_token = body["attestation"]["jwt"]
    payload_b64 = jwt_token.split(".")[1]
    payload_b64 += "=" * (-len(payload_b64) % 4)
    inner_jti = _json.loads(_b64.urlsafe_b64decode(payload_b64))["jti"]

    persisted = (await db_session.execute(
        _select(AttestationRecord).where(AttestationRecord.jti == inner_jti)
    )).scalar_one_or_none()
    assert persisted is not None
    assert persisted.ledger_entry_id == ledger_id
    # Contract-decision form (see _map_decision).
    assert persisted.decision == "allow"


async def test_inner_attestation_helper_swallows_persistence_errors(
    db_session, api_user_and_key, monkeypatch,
):
    """The helper's contract: a downstream persistence failure is
    swallowed so the SDK call's response is unaffected. Compliance
    exports lose this row, but the re-issue endpoint can backfill.
    """
    from mcp.tools.governance import _persist_inner_attestation
    from mcp import attestations as a

    user, _ = api_user_and_key

    # Mint a real attestation so the helper has something to persist.
    att = a.issue_attestation(
        user_id=user.id,
        tool_name="test.tool",
        action_type="test_action",
        decision="authorized",
        ledger_entry_id="test-ledger-id",
    )

    # Monkeypatch the inner persister to raise.
    async def _exploding(*args, **kwargs):
        raise RuntimeError("simulated persistence failure")
    import mcp.pipeline as _pipeline
    monkeypatch.setattr(_pipeline, "_persist_attestation_on_ctx", _exploding)

    # Must NOT raise — helper swallows.
    await _persist_inner_attestation(
        db_session,
        att,
        user_id=user.id,
        tool_name="test.tool",
        action_type="test_action",
        decision="authorized",
        ledger_entry_id="test-ledger-id",
    )


# ── Cross-session durability of the SDK AuditLog row ──────────────────


async def test_record_outcome_audit_row_visible_in_fresh_session():
    """The AuditLog row that record_outcome's JWT references via
    ``audit_id`` / ``audit_integrity_hash`` must be durably committed —
    a fresh session opened *after* the request returns must see it.

    Pre-fix, ``record_outcome`` called ``log_audit`` (which only flushes)
    and skipped ``await db.commit()``, so ``get_db``'s session-close
    rolled the row back. The 200 response carried a JWT pointing at an
    audit_id that no fresh session could resolve, breaking the
    compliance-export binding called out in CLAUDE.md.

    The shared ``db_session`` fixture used by the rest of this file
    masks the bug because both the request and the assertion run on the
    same in-flight session. This test builds its own engine so we can
    close the request session and open a brand-new one for the read.
    """
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    import database as _database
    from database import Base
    import models  # noqa: F401 — registers tables

    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)

    # Make module-level async_session point at the same engine so dedicated-
    # session writers (mcp.audit) land in the DB this test reads from.
    original_async_session = _database.async_session
    _database.async_session = Session

    try:
        # Seed user + API key in their own session.
        async with Session() as setup:
            u = User(
                id=new_id(),
                email=f"sdk-cross-{new_id()[:8]}@example.com",
                hashed_password="!",
                name="SDK Cross-Session",
                plan="enterprise",
            )
            setup.add(u)
            raw = f"stryda_live_{new_id().replace('-', '')}"
            setup.add(PlatformApiKey(
                user_id=u.id,
                key_hash=hashlib.sha256(raw.encode()).hexdigest(),
                key_prefix=raw[:12],
            ))
            await setup.commit()
            user_id = u.id

        # App with a new session per request — production semantics.
        app = FastAPI()
        app.include_router(sdk_router)

        async def _per_request_session():
            async with Session() as s:
                yield s

        app.dependency_overrides[get_db] = _per_request_session
        client = TestClient(app)

        resp = client.post(
            "/api/v1/record-outcome",
            headers={"x-api-key": raw},
            json={
                "tool": "stripe.create_refund",
                "action_type": "payment_refund",
                "check_id": "led-cross-1",
                "outcome": "success",
                "provider_ref": "re_cross_1",
                "cost_usd": 1.0,
                "latency_ms": 10,
                "agent_id": "billing-bot",
            },
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        claimed_audit_id = body["attestation_claims"]["audit_id"]
        claimed_integrity = body["attestation_claims"]["audit_integrity_hash"]
        assert claimed_audit_id, "JWT must carry an audit_id claim"
        assert claimed_integrity, "JWT must carry an audit_integrity_hash claim"

        # Fresh session — this is what compliance exports do.
        async with Session() as fresh:
            row = (
                await fresh.execute(
                    select(AuditLog).where(AuditLog.id == claimed_audit_id)
                )
            ).scalar_one_or_none()

        assert row is not None, (
            f"audit row {claimed_audit_id} from JWT not found in fresh session — "
            f"record_outcome's session was never committed"
        )
        assert row.user_id == user_id
        assert row.action == "sdk_tool_call:success"
        assert (row.integrity_hash or "") == claimed_integrity, (
            "AuditLog.integrity_hash must match the JWT's audit_integrity_hash claim"
        )
    finally:
        _database.async_session = original_async_session
        await engine.dispose()
