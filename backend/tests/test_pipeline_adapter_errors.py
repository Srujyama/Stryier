"""PLAN #3 — adapter-error paths must release reservation, audit, attest.

The 2026-04-25 audit flagged: existing pipeline tests stub policy but
never make the adapter raise. The adapter-error code paths
(``except AdapterError`` / ``except Exception``) are the most likely
place for a settlement bug or audit-write atomicity issue to hide
because they're only exercised under failure.

These tests pin the contract:

  1. AdapterError after a write-side budget reservation
     - reservation.status flips to "released" (NOT "settled")
     - attestation is still issued (the decision was authorized)
     - one AuditLog row, action="mcp_tool_call:authorized",
       outcome="error", carries policy_evidence + adapter_code.
     - response payload status="error", code passed through.
     - the caller never sees ok=true.

  2. Generic Exception (BLE001 path)
     - reservation.status flips to "released".
     - attestation is still issued.
     - audit row written.
     - ToolCallError(-32000) is raised so the MCP layer maps it to
       a JSON-RPC error.

  3. Adapter success → reservation settles, no release path fires.
     (Sanity check that the happy path didn't regress.)
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

import budget_service
from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.adapters.base import Adapter, AdapterError, AdapterResult
from mcp.pipeline import CallContext, ToolCallError
from mcp.registry import ToolDef
from models import (
    AccountabilityLedger,
    AttestationRecord,
    AuditLog,
    BudgetReservation,
    User,
    new_id,
)


@pytest.fixture(autouse=True)
def _reset_rate_limit_state():
    import rate_limit
    rate_limit._reset_local_state()
    yield
    rate_limit._reset_local_state()


@pytest.fixture
async def stub_user(db_session):
    """Committed user — required because budget_service.get_or_create_account_budget
    flushes a row that needs the FK target to exist on disk."""
    u = User(
        id=new_id(),
        email=f"adapt-{new_id()[:8]}@test.local",
        hashed_password="!",
        name="adapt-test",
        plan="enterprise",
    )
    db_session.add(u)
    await db_session.commit()
    await db_session.refresh(u)
    return u


class _FailingAdapter:
    """Adapter that raises whatever you set on `.exc`."""
    name = "failing-stub"

    def __init__(self):
        self.exc: Exception | None = None
        self.calls = 0

    async def execute(self, user, action, args, db):
        self.calls += 1
        if self.exc is not None:
            raise self.exc
        return AdapterResult(ok=True, data={"echo": args.get("text")}, provider_ref="prov-ok")


@pytest.fixture
def write_tool():
    """A WRITE-side tool so the budget-reservation path actually runs."""
    adapter = _FailingAdapter()

    async def _handler(user, args, db, adapter: Adapter) -> dict:
        res = await adapter.execute(user, "noop", args, db)
        return {**res.data, "_provider_ref": res.provider_ref, "_cost_usd": 0.42}

    tool = ToolDef(
        name="test.adapt_write",
        description="Write-side stub for adapter-error tests.",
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


def _patch_authorize(monkeypatch, evidence: dict | None = None):
    """Force policy.evaluate to authorize so the adapter actually runs."""
    async def _fake(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(
            allow=True,
            result="authorized",
            reason="ok",
            policy_evidence=evidence or {
                "schema_version": 1,
                "matched": True,
                "matched_by": "scope_rule",
                "rule_id": "scope:test:allow",
                "rule_name": "Test allow",
                "expression": "always",
                "decision": "authorized",
                "decision_reason": "ok",
                "inspected_inputs": {},
                "scope_id": None,
                "scope_name": "default",
            },
        )
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake)


# ── 1. AdapterError ────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_adapter_error_releases_reservation_and_audits(
    db_session, stub_user, write_tool, monkeypatch,
):
    tool, adapter = write_tool
    adapter.exc = AdapterError(
        message="Stripe returned 402",
        code="payment_failed",
    )
    _patch_authorize(monkeypatch)

    ctx = CallContext(
        user=stub_user, client_id="cli-adapt", db=db_session,
        idempotency_key=f"idem-{new_id()}",
    )
    out = await mcp_pipeline.run(tool.name, {"text": "x"}, ctx)

    # ── Response shape ──
    assert out["ok"] is False
    assert out["status"] == "error"
    assert out["code"] == "payment_failed"
    assert out["tool"] == tool.name

    # ── Reservation released, NOT settled ──
    rows = (await db_session.execute(
        select(BudgetReservation).where(BudgetReservation.user_id == stub_user.id)
    )).scalars().all()
    assert len(rows) == 1, "expected one reservation; got " + str(len(rows))
    assert rows[0].status == "released", (
        f"reservation must be released after AdapterError, was {rows[0].status!r}"
    )
    assert rows[0].settled_amount_usd is None

    # ── Attestation row was issued (decision was authorized BEFORE adapter) ──
    atts = (await db_session.execute(
        select(AttestationRecord).where(AttestationRecord.user_id == stub_user.id)
    )).scalars().all()
    assert len(atts) >= 1

    # ── AuditLog row carries the right shape ──
    audits = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.user_id == stub_user.id,
            AuditLog.action == "mcp_tool_call:authorized",
        )
    )).scalars().all()
    assert len(audits) == 1
    a = audits[0]
    assert a.details["outcome"] == "error"
    assert a.details["adapter_code"] == "payment_failed"
    # PLAN #1 evidence rides the failure path too — forensics must
    # always be able to answer "what rule said yes before this blew up?"
    assert a.details["policy_evidence"]["decision"] == "authorized"


# ── 2. Generic Exception (BLE001) ──────────────────────────────────────


@pytest.mark.asyncio
async def test_generic_exception_releases_reservation_and_raises_toolcallerror(
    db_session, stub_user, write_tool, monkeypatch,
):
    tool, adapter = write_tool
    adapter.exc = RuntimeError("kaboom — adapter raised something not in the contract")
    _patch_authorize(monkeypatch)

    ctx = CallContext(
        user=stub_user, client_id="cli-bang", db=db_session,
        idempotency_key=f"idem-{new_id()}",
    )

    with pytest.raises(ToolCallError) as exc_info:
        await mcp_pipeline.run(tool.name, {"text": "x"}, ctx)
    # Generic adapter exceptions surface as JSON-RPC -32000 (server error)
    # so the MCP layer can map them; the audit + reservation cleanup must
    # have already happened before the raise.
    assert exc_info.value.code == -32000
    assert "Tool execution failed" in exc_info.value.message

    # ── Reservation released ──
    rows = (await db_session.execute(
        select(BudgetReservation).where(BudgetReservation.user_id == stub_user.id)
    )).scalars().all()
    assert len(rows) == 1
    assert rows[0].status == "released"

    # ── AuditLog row written before the raise ──
    audits = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.user_id == stub_user.id,
            AuditLog.action == "mcp_tool_call:authorized",
        )
    )).scalars().all()
    assert len(audits) == 1
    assert audits[0].details["outcome"] == "error"
    assert "kaboom" in audits[0].details.get("error", "")


# ── 3. Sanity: success path settles, no regression ─────────────────────


@pytest.mark.asyncio
async def test_success_path_settles_reservation(
    db_session, stub_user, write_tool, monkeypatch,
):
    tool, adapter = write_tool
    adapter.exc = None
    _patch_authorize(monkeypatch)

    ctx = CallContext(
        user=stub_user, client_id="cli-ok", db=db_session,
        idempotency_key=f"idem-{new_id()}",
    )
    out = await mcp_pipeline.run(tool.name, {"text": "hi"}, ctx)
    assert out["ok"] is True
    assert out["status"] == "success"

    rows = (await db_session.execute(
        select(BudgetReservation).where(BudgetReservation.user_id == stub_user.id)
    )).scalars().all()
    assert len(rows) == 1
    assert rows[0].status == "settled"
    assert rows[0].settled_amount_usd == pytest.approx(0.42)
