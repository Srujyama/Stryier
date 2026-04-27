"""Integration tests for MCP ↔ existing tracking surfaces.

The MCP pipeline writes through three tables that other UI features query:

* ``AccountabilityLedger`` — canonical ledger for every policy decision.
* ``AgentDataLake``         — analytics mirror (Data Explorer).
* ``AuditLog``              — ops log with per-call latency / cost.

These tests lock down the contract so refactors can't silently break the
dashboard, audit page, cost control, or the budget gate.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.adapters.base import Adapter, AdapterResult
from mcp.pipeline import CallContext
from mcp.registry import ToolDef
from models import AccountabilityLedger, AuditLog, Budget, User, new_id
from routes_audit import VALID_ACTIONS, VALID_RESOURCE_TYPES


class _StubAdapter:
    name = "stub"

    async def execute(self, user, action, args, db):  # noqa: D401
        return AdapterResult(ok=True, data={"echo": args.get("text")}, provider_ref="r", cost_usd=0.03)


@pytest.fixture()
def stub_user():
    return User(id=new_id(), email="t@example.com", name="Test", plan="enterprise")


@pytest.fixture()
def stub_tool():
    adapter = _StubAdapter()

    async def _handler(user, args, db, adapter: Adapter) -> dict:
        res = await adapter.execute(user, "noop", args, db)
        return {**res.data, "_provider_ref": res.provider_ref, "_cost_usd": res.cost_usd}

    tool = ToolDef(
        name="test.tracked",
        description="Tracked test tool.",
        input_schema={"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]},
        handler=_handler,
        adapter=adapter,
        action_type="api_call",
    )
    mcp_registry.register(tool)
    yield tool
    mcp_registry._REGISTRY.pop(tool.name, None)


# ── 1. Audit filter whitelists accept MCP rows ─────────────────────────────


def test_audit_whitelist_allows_mcp_filter():
    """Audit UI filter ``?resource_type=mcp_tool`` must pass validation."""
    assert "mcp_tool" in VALID_RESOURCE_TYPES


def test_audit_whitelist_allows_mcp_action_filter():
    """``?action=mcp_tool_call:authorized`` must pass validation for all three outcomes."""
    for decision in ("authorized", "escalated", "denied"):
        assert f"mcp_tool_call:{decision}" in VALID_ACTIONS


# ── 2. Synthetic agent_id fits the 36-char column ──────────────────────────


@pytest.mark.asyncio
async def test_mcp_call_writes_ledger_row_within_column_width(db_session, stub_user, stub_tool):
    """``AccountabilityLedger.agent_id`` is String(36). A UUID-shaped client_id
    should land in the ledger without truncation.

    We intentionally run the real governance engine with no scope configured
    so we get a denied ledger row — the point is to confirm the agent_id
    column held the full UUID, not that the policy authorized. A denied
    row still exercises the same write path.

    ``idempotency_key`` is required because ``stub_tool`` is a write-side
    tool (the S3 default). The specific value doesn't matter here — we're
    not exercising replay semantics, just getting past the idempotency
    gate so the call lands on the policy path we're locking down.
    """
    client_id = new_id()  # 36 chars, exactly column width

    ctx = CallContext(
        user=stub_user, client_id=client_id, db=db_session,
        idempotency_key=f"ledger-width-{new_id()}",
    )
    await mcp_pipeline.run(stub_tool.name, {"text": "hi"}, ctx)

    rows = (await db_session.execute(
        select(AccountabilityLedger).where(AccountabilityLedger.user_id == stub_user.id)
    )).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    # Policy prefixes the synthetic agent_id with ``mcp:`` so audit consumers
    # can tell MCP calls from real Agent rows at a glance. The UUID must
    # round-trip intact inside that wrapper — a truncated store would drop
    # characters off the end and break cross-referencing with the client.
    assert row.agent_id == f"mcp:{client_id}"
    assert row.source_platform == "mcp"


# ── 3. Audit row shape stays stable ────────────────────────────────────────


@pytest.mark.asyncio
async def test_successful_mcp_call_writes_audit_and_ledger(db_session, stub_user, stub_tool, monkeypatch):
    # Stub the policy engine to always authorize — this test is locking down
    # the audit row shape on success, not re-testing policy logic.
    async def _fake_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_eval)

    ctx = CallContext(
        user=stub_user, client_id="client-audit", db=db_session,
        idempotency_key=f"audit-shape-{new_id()}",
    )
    await mcp_pipeline.run(stub_tool.name, {"text": "ok"}, ctx)

    audit_rows = (await db_session.execute(
        select(AuditLog).where(AuditLog.user_id == stub_user.id)
    )).scalars().all()
    assert len(audit_rows) == 1
    a = audit_rows[0]
    assert a.resource_type == "mcp_tool"
    assert a.resource_id == "test.tracked"
    assert a.action == "mcp_tool_call:authorized"
    assert a.details["outcome"] == "success"
    assert a.details["cost_usd"] == pytest.approx(0.03)
    assert a.details["client_id"] == "client-audit"


# ── 4. Budget gate blocks MCP calls when account cap is exhausted ──────────


@pytest.mark.asyncio
async def test_budget_gate_blocks_mcp_when_account_exceeded(db_session, stub_user, stub_tool, monkeypatch):
    # Stub policy to authorize so we can exercise the budget gate that
    # runs after policy. A denied-for-no-scope response would mask the
    # contract this test is locking down.
    async def _fake_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_eval)

    # Seed an account-scope budget of $0.01 with hard_stop + a ledger entry
    # already at $1 so the sum is over cap. The pipeline should short-circuit
    # before adapter runs.
    db_session.add(Budget(
        id=new_id(),
        user_id=stub_user.id,
        scope="account",
        scope_id=stub_user.id,
        amount=0.01,
        alert_threshold_pct=80,
        enforcement_action="hard_stop",
        reset_cadence="monthly",
    ))
    # F23: only governance_record rows count toward budget spend now
    # (planning estimates from check_action are not debits). Write the
    # ledger row as if a record_outcome landed it.
    db_session.add(AccountabilityLedger(
        id=new_id(),
        user_id=stub_user.id,
        agent_id="whoever",
        action_type="governance_record",
        action_detail={},
        authorization_result="authorized",
        cost_usd=1.00,
        integrity_hash="x",
        input_hash="y",
    ))
    await db_session.commit()

    ctx = CallContext(
        user=stub_user, client_id="client-budget", db=db_session,
        idempotency_key=f"budget-gate-{new_id()}",
    )
    result = await mcp_pipeline.run(stub_tool.name, {"text": "blocked"}, ctx)

    assert result["ok"] is False
    assert result["status"] == "denied"
    assert "budget" in result["reason"].lower()

    # The denial still produced an audit row tagged with the budget gate.
    rows = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.user_id == stub_user.id,
            AuditLog.resource_id == stub_tool.name,
        )
    )).scalars().all()
    assert len(rows) == 1
    assert rows[0].action == "mcp_tool_call:denied"
    assert rows[0].details.get("gate") == "budget"
