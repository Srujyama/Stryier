"""PLAN #5 — success-path atomicity invariants.

The 2026-04-25 forensics found that the success path can return
``ok=true`` while the AuditLog row is missing (audit dedicated session
failed) or while the AttestationRecord row is missing (persistence
failure swallowed). Both violate the implicit contract every
downstream consumer relies on: ``ok=true`` ⇒ all expected rows exist
in the DB by the time the response is sent.

This file pins the post-PLAN-#5 contract:

  1. Happy path — ledger + attestation + audit + idempotency all
     committed before the response is sent. Response is ``ok=true``.

  2. Audit atomic write fails — request transaction rolls back,
     attestation row is NOT persisted (was staged on the same
     transaction), idempotency row is marked failed via a recovery
     session. Response is ``ok=false, status="commit_failed"``,
     carrying ``ledger_entry_id`` so the client can re-fetch.

  3. Attestation persistence fails (strict mode) — same shape:
     transaction rolls back, ``commit_failed`` returned with the
     ledger entry id, the durable ledger row is intact.

  4. Re-issue endpoint mints a fresh attestation against a row that
     doesn't have one. Idempotent: second call returns the same JWT.
     Tenant isolated: returns 404 for a row owned by another user.

The ledger row stays durable in every failure case — it committed
earlier in ``governance_engine._finalize`` and is the authoritative
record of the decision. The atomic contract is about the OBSERVABLE
state at response time, not about ledger commit timing.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from database import get_db
from auth import get_current_user_or_api_key
from mcp import audit as audit_mod
from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.adapters.base import Adapter, AdapterResult
from mcp.pipeline import CallContext
from models import (
    AccountabilityLedger,
    AttestationRecord,
    AuditLog,
    IdempotentExecution,
    User,
    new_id,
)


@pytest.fixture(autouse=True)
def _reset_state():
    import rate_limit
    rate_limit._reset_local_state()
    from mcp import attestation_keys
    attestation_keys.reset_cache()
    yield
    rate_limit._reset_local_state()
    attestation_keys.reset_cache()


@pytest.fixture
async def stub_user(db_session):
    u = User(
        id=new_id(),
        email=f"atom-{new_id()[:8]}@test.local",
        hashed_password="!",
        name="atom",
        plan="enterprise",
    )
    db_session.add(u)
    await db_session.commit()
    await db_session.refresh(u)
    return u


class _StubAdapter:
    name = "stub"

    def __init__(self):
        self.calls = 0

    async def execute(self, user, action, args, db):
        self.calls += 1
        return AdapterResult(
            ok=True,
            data={"echo": args.get("text"), "_provider_ref": "prov-x", "_cost_usd": 0.01},
            provider_ref="prov-x",
        )


@pytest.fixture
def stub_tool():
    """A WRITE-side tool so the budget+attestation+audit pipeline runs."""
    adapter = _StubAdapter()

    async def _handler(user, args, db, adapter: Adapter) -> dict:
        res = await adapter.execute(user, "noop", args, db)
        return res.data

    tool = mcp_registry.ToolDef(
        name="test_atom_echo",
        description="Echo for atomicity tests.",
        input_schema={
            "type": "object",
            "properties": {"text": {"type": "string"}},
            "required": ["text"],
        },
        handler=_handler,
        adapter=adapter,
        category="native",
        risk="low",
        action_type="api_call",
        side_effects="write",
    )
    mcp_registry.register(tool)
    yield tool, adapter
    mcp_registry._REGISTRY.pop(tool.name, None)


async def _seed_authorize_scope(db_session, user):
    """Seed a wildcard auto_approve scope so the real governance engine
    runs and writes a real ledger row. Atomicity tests need a durable
    ledger row to assert against — stubbing policy.evaluate skips
    governance_engine._finalize and so skips the ledger write."""
    from models import AuthorizationScope
    s = AuthorizationScope(
        id=new_id(), user_id=user.id, name="default", is_default=True,
        rules=[{"action_type": "*", "permission": "auto_approve"}],
        cost_caps={},
    )
    db_session.add(s)
    await db_session.commit()
    return s


# ── 1. Happy path ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_success_writes_ledger_and_audit_and_attestation(
    db_session, stub_user, stub_tool,
):
    """The post-#5 contract: every ``ok=true`` response has a
    matching AuditLog row + AttestationRecord row + AccountabilityLedger
    row durable in the DB before the response is sent."""
    tool, _ = stub_tool
    await _seed_authorize_scope(db_session, stub_user)

    ctx = CallContext(
        user=stub_user, client_id="cli-happy", db=db_session,
        idempotency_key=f"idem-{new_id()}",
    )
    out = await mcp_pipeline.run(tool.name, {"text": "hi"}, ctx)
    assert out["ok"] is True
    assert out["status"] == "success"

    audits = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.user_id == stub_user.id,
            AuditLog.action == "mcp_tool_call:authorized",
        )
    )).scalars().all()
    assert len(audits) == 1, "audit row must exist before ok=true is returned"

    atts = (await db_session.execute(
        select(AttestationRecord).where(AttestationRecord.user_id == stub_user.id)
    )).scalars().all()
    assert len(atts) == 1, "attestation row must exist before ok=true is returned"

    ledger = (await db_session.execute(
        select(AccountabilityLedger).where(AccountabilityLedger.user_id == stub_user.id)
    )).scalars().all()
    assert len(ledger) == 1, "ledger row must exist before ok=true is returned"


# ── 2. Audit atomic write fails → commit_failed ──────────────────────


@pytest.mark.asyncio
async def test_audit_atomic_failure_returns_commit_failed(
    db_session, stub_user, stub_tool, monkeypatch,
):
    """Force the atomic audit write to raise. The success path must
    catch the AuditAtomicWriteError, roll back the request transaction,
    and return ``ok=false, status="commit_failed"`` with the
    ledger_entry_id so the caller can re-fetch the attestation."""
    tool, _ = stub_tool
    await _seed_authorize_scope(db_session, stub_user)

    async def _exploding_record_atomic(db, rec):
        raise audit_mod.AuditAtomicWriteError("simulated audit DB outage")
    monkeypatch.setattr(
        "mcp.pipeline.audit_mod.record_atomic", _exploding_record_atomic,
    )

    ctx = CallContext(
        user=stub_user, client_id="cli-audit-fail", db=db_session,
        idempotency_key=f"idem-{new_id()}",
    )
    user_id = stub_user.id  # capture before pipeline mutates session state
    out = await mcp_pipeline.run(tool.name, {"text": "x"}, ctx)

    # ── Response shape ──
    assert out["ok"] is False
    assert out["status"] == "commit_failed"
    assert out["tool"] == tool.name
    assert out["ledger_entry_id"], "ledger_entry_id must be in the failure payload"

    # The pipeline rolled back the request session. Open a fresh session
    # to read the durable state.
    from database import async_session as _async_session
    async with _async_session() as fresh:
        ledger = (await fresh.execute(
            select(AccountabilityLedger).where(AccountabilityLedger.user_id == user_id)
        )).scalars().all()
        assert len(ledger) == 1, "ledger row must stay durable across rollback"
        assert ledger[0].id == out["ledger_entry_id"]

        atts = (await fresh.execute(
            select(AttestationRecord).where(AttestationRecord.user_id == user_id)
        )).scalars().all()
        assert len(atts) == 0, (
            "AttestationRecord must be rolled back when audit atomic write fails"
        )

        audits = (await fresh.execute(
            select(AuditLog).where(
                AuditLog.user_id == user_id,
                AuditLog.action == "mcp_tool_call:authorized",
            )
        )).scalars().all()
        assert len(audits) == 0


# ── 3. Attestation persist fails (strict) → commit_failed ────────────


@pytest.mark.asyncio
async def test_attestation_persist_failure_returns_commit_failed(
    db_session, stub_user, stub_tool, monkeypatch,
):
    """Force strict attestation persistence to raise. Same response
    shape as the audit failure case."""
    tool, _ = stub_tool
    await _seed_authorize_scope(db_session, stub_user)

    async def _exploding_persist(*args, **kwargs):
        raise mcp_pipeline.AttestationPersistError("simulated attestation persist failure")
    monkeypatch.setattr(
        "mcp.pipeline._issue_and_persist_attestation", _exploding_persist,
    )

    user_id = stub_user.id
    ctx = CallContext(
        user=stub_user, client_id="cli-att-fail", db=db_session,
        idempotency_key=f"idem-{new_id()}",
    )
    out = await mcp_pipeline.run(tool.name, {"text": "y"}, ctx)

    assert out["ok"] is False
    assert out["status"] == "commit_failed"
    assert out["ledger_entry_id"]

    # Read durable state on a fresh session — the request session
    # was rolled back during the failure path.
    from database import async_session as _async_session
    async with _async_session() as fresh:
        ledger = (await fresh.execute(
            select(AccountabilityLedger).where(AccountabilityLedger.user_id == user_id)
        )).scalars().all()
        assert len(ledger) == 1, "ledger row must stay durable across rollback"
        atts = (await fresh.execute(
            select(AttestationRecord).where(AttestationRecord.user_id == user_id)
        )).scalars().all()
        assert len(atts) == 0


# ── 4. Failure paths still use dedicated audit session ───────────────


@pytest.mark.asyncio
async def test_failure_path_audit_still_uses_dedicated_session(
    db_session, stub_user, stub_tool, monkeypatch,
):
    """The denied path must NOT call record_atomic — it should keep
    using the dedicated-session record() so audit-survives-rollback
    holds for failure responses. This guards against an over-eager
    refactor that would convert all audit calls to atomic mode."""
    tool, _ = stub_tool

    async def _deny(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(
            allow=False, result="denied", reason="policy says no",
            policy_evidence={
                "schema_version": 1, "matched": True,
                "matched_by": "scope_rule", "rule_id": "scope:test:deny",
                "rule_name": "deny test", "expression": "always",
                "decision": "denied", "decision_reason": "policy says no",
                "inspected_inputs": {}, "scope_id": None, "scope_name": "default",
            },
        )
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _deny)

    atomic_calls: list[bool] = []
    real_atomic = audit_mod.record_atomic

    async def _spy_atomic(db, rec):
        atomic_calls.append(True)
        return await real_atomic(db, rec)
    monkeypatch.setattr("mcp.pipeline.audit_mod.record_atomic", _spy_atomic)

    ctx = CallContext(
        user=stub_user, client_id="cli-deny", db=db_session,
        idempotency_key=f"idem-{new_id()}",
    )
    out = await mcp_pipeline.run(tool.name, {"text": "x"}, ctx)
    assert out["status"] == "denied"
    assert atomic_calls == [], (
        "denied path must NOT call record_atomic — only the success path uses atomic mode"
    )


# ── 5. Re-issue endpoint ──────────────────────────────────────────────


@pytest.fixture
async def reissue_app(db_session, stub_user):
    """Mount routes_ledger with auth wired to stub_user so we can
    POST to /api/governance/ledger/{id}/attestation."""
    from routes_ledger import router as ledger_router

    app = FastAPI()
    app.include_router(ledger_router)

    async def _override_get_db():
        yield db_session

    async def _override_get_user():
        return stub_user

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_current_user_or_api_key] = _override_get_user
    return app


async def _seed_ledger_row(db_session, stub_user, *, with_attestation: bool):
    """Insert one ledger row + optionally an attestation, returns the id."""
    # Use the engine path so the row gets a real integrity_hash + chain.
    from governance_engine import evaluate_action
    from models import AuthorizationScope
    s = AuthorizationScope(
        id=new_id(), user_id=stub_user.id, name="default", is_default=True,
        rules=[{"action_type": "*", "permission": "auto_approve"}], cost_caps={},
    )
    db_session.add(s)
    await db_session.commit()

    out = await evaluate_action(
        agent_id=f"mcp:{new_id()}",
        action_type="harmless_thing",
        action_detail={},
        cost_estimate=0.0,
        user_id=stub_user.id,
        db=db_session,
    )
    assert out["result"] == "authorized"

    if with_attestation:
        from mcp import attestations as a
        att = a.issue_attestation(
            user_id=stub_user.id,
            tool_name="harmless_thing",
            action_type="harmless_thing",
            decision="authorized",
            ledger_entry_id=out["ledger_entry_id"],
        )
        db_session.add(AttestationRecord(
            user_id=stub_user.id, jti=att.jti, kid=att.kid, jwt=att.jwt,
            hash_sha256=att.hash_sha256,
            ledger_entry_id=out["ledger_entry_id"],
            decision="authorized",
            tool_name="harmless_thing",
            action_type="harmless_thing",
        ))
        await db_session.commit()

    return out["ledger_entry_id"]


@pytest.mark.asyncio
async def test_reissue_mints_fresh_attestation_for_orphaned_row(
    db_session, stub_user, reissue_app,
):
    """A row with no AttestationRecord — re-issue mints one and
    returns it. Reissued=true on the response."""
    entry_id = await _seed_ledger_row(db_session, stub_user, with_attestation=False)

    client = TestClient(reissue_app)
    resp = client.post(f"/api/governance/ledger/{entry_id}/attestation")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["reissued"] is True
    assert body["ledger_entry_id"] == entry_id
    assert body["attestation"]["jwt"].count(".") == 2
    assert body["attestation"]["jti"]
    assert body["attestation"]["kid"]

    # Verify the JWT actually verifies against the JWKS.
    from mcp.attestations import verify_attestation
    claims = verify_attestation(body["attestation"]["jwt"])
    assert claims["sub"] == stub_user.id
    assert claims["ledger_entry_id"] == entry_id

    # Persisted in the DB now.
    rows = (await db_session.execute(
        select(AttestationRecord).where(
            AttestationRecord.ledger_entry_id == entry_id,
        )
    )).scalars().all()
    assert len(rows) == 1


@pytest.mark.asyncio
async def test_reissue_is_idempotent(
    db_session, stub_user, reissue_app,
):
    """A row that already has an attestation — re-issue returns the
    same row, not a duplicate. Reissued=false signals the existing one."""
    entry_id = await _seed_ledger_row(db_session, stub_user, with_attestation=True)

    client = TestClient(reissue_app)
    resp = client.post(f"/api/governance/ledger/{entry_id}/attestation")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["reissued"] is False
    assert body["ledger_entry_id"] == entry_id

    # Still exactly one row in the DB.
    rows = (await db_session.execute(
        select(AttestationRecord).where(
            AttestationRecord.ledger_entry_id == entry_id,
        )
    )).scalars().all()
    assert len(rows) == 1


@pytest.mark.asyncio
async def test_reissue_404_for_unknown_row(
    db_session, stub_user, reissue_app,
):
    client = TestClient(reissue_app)
    resp = client.post(f"/api/governance/ledger/{new_id()}/attestation")
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_reissue_404_for_other_user_row(
    db_session, stub_user, reissue_app,
):
    """Tenant isolation: POSTing to another user's row returns 404
    (not 403) so we don't leak existence information across tenants."""
    # Create a second user + their ledger row.
    other = User(
        id=new_id(), email=f"other-{new_id()[:8]}@t.local",
        hashed_password="!", name="other", plan="enterprise",
    )
    db_session.add(other)
    await db_session.commit()
    other_entry_id = await _seed_ledger_row(db_session, other, with_attestation=False)

    client = TestClient(reissue_app)
    resp = client.post(f"/api/governance/ledger/{other_entry_id}/attestation")
    assert resp.status_code == 404
