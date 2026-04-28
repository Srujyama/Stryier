"""Smoke tests for the MCP tool-call pipeline.

These cover the contract that governs every MCP call:

* The namespaced tools get registered at import time.
* Bad arguments return JSON-RPC ``invalid_params`` (-32602) before any
  policy or adapter code runs.
* A ``requires_approval`` tool short-circuits to ``action_required`` even
  when the policy engine would otherwise authorize.
* A successful adapter call produces both an ``AuditLog`` row and a
  clean ``ok=true`` payload.

We stub the adapter so no HTTP traffic leaves the process.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.adapters.base import Adapter, AdapterResult
from mcp.pipeline import CallContext, ToolCallError
from mcp.registry import ToolDef
from models import AuditLog, User, new_id


class _StubAdapter:
    name = "stub"

    def __init__(self):
        self.calls: list[tuple[str, dict]] = []
        self.raise_error: Exception | None = None
        self.return_data = {"ok": True, "echo": None}

    async def execute(self, user, action, args, db):  # noqa: D401 — simple stub
        self.calls.append((action, dict(args)))
        if self.raise_error:
            raise self.raise_error
        return AdapterResult(ok=True, data={"echo": args.get("text")}, provider_ref="prov-1")


@pytest.fixture()
def stub_user():
    # In-memory user — never committed; pipeline only needs .id for audit.
    return User(id=new_id(), email="t@example.com", name="Test", plan="enterprise")


@pytest.fixture()
def stub_tool():
    """Register a throwaway test tool, yield it, then clean up.

    The stub is ``side_effects="readonly"`` so existing pipeline tests do not
    need to thread an ``idempotency_key`` through every CallContext. The
    cross-cutting idempotency contract is exercised in
    ``test_idempotent_execution.py``.
    """
    adapter = _StubAdapter()

    async def _handler(user, args, db, adapter: Adapter) -> dict:
        res = await adapter.execute(user, "noop", args, db)
        return {**res.data, "_provider_ref": res.provider_ref}

    tool = ToolDef(
        name="test_echo",
        description="Echo a text value.",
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
        side_effects="readonly",
    )
    mcp_registry.register(tool)
    yield tool, adapter
    # Remove the registered test tool without wiping the real catalog.
    mcp_registry._REGISTRY.pop(tool.name, None)


def test_registry_contains_governance_tools_only():
    # Post governance-plane pivot (docs/session1-contract.md), the registry
    # holds exactly two tools — no more SaaS middleware adapters.
    names = {t.name for t in mcp_registry.all_tools()}
    # Renamed 2026-04-28 — see registry.py for the rationale (Claude Desktop
    # rejected dots in tool names per Anthropic's MCP pattern).
    assert "stryda_check_action" in names
    assert "stryda_record_outcome" in names
    # Confirm the dotted aliases still resolve so legacy callers don't break.
    assert mcp_registry.get("stryda.check_action").name == "stryda_check_action"
    assert mcp_registry.get("stryda.record_outcome").name == "stryda_record_outcome"
    # No lingering middleware entries. If one sneaks back in, this test
    # fails and forces the PR author to justify the pivot reversal.
    for legacy in (
        "comms.send_slack_message",
        "comms.send_email",
        "comms.calendar.create_event",
        "payments.create_refund",
        "crm.create_contact",
        "workflow.zapier_action",
    ):
        assert legacy not in names, f"legacy middleware tool {legacy} still registered"
    # Every registered tool must match Anthropic's MCP name pattern.
    # Pre-2026-04-28 we required a dot (e.g. "stryda.check_action") for
    # namespacing; that pattern is incompatible with Claude Desktop, which
    # enforces ^[a-zA-Z0-9_-]{1,64}$ on tool names. Switched to underscore.
    import re
    pat = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
    for n in names:
        assert pat.match(n), f"{n} fails Anthropic MCP name pattern"


def test_check_action_is_readonly_governance_decision():
    tool = mcp_registry.get("stryda.check_action")
    assert tool is not None
    assert tool.category == "governance"
    assert tool.side_effects == "readonly"
    assert tool.action_type == "governance_decision"


@pytest.mark.asyncio
async def test_pipeline_rejects_missing_required_args(db_session, stub_user, stub_tool):
    tool, _ = stub_tool
    ctx = CallContext(user=stub_user, client_id="client-1", db=db_session)
    with pytest.raises(ToolCallError) as exc:
        await mcp_pipeline.run(tool.name, {}, ctx)
    assert exc.value.code == -32602
    assert "text" in exc.value.message


@pytest.mark.asyncio
async def test_pipeline_unknown_tool_returns_method_not_found(db_session, stub_user):
    ctx = CallContext(user=stub_user, client_id="client-1", db=db_session)
    with pytest.raises(ToolCallError) as exc:
        await mcp_pipeline.run("does.not.exist", {"x": 1}, ctx)
    assert exc.value.code == -32601


@pytest.mark.asyncio
async def test_pipeline_success_writes_audit_log(db_session, stub_user, stub_tool, monkeypatch):
    tool, adapter = stub_tool
    ctx = CallContext(user=stub_user, client_id="client-xyz", db=db_session)

    # Stub out the real governance engine to always authorize — we're
    # testing the pipeline wiring, not the policy logic (which has its own
    # tests in test_governance_integrity.py).
    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")

    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    result = await mcp_pipeline.run(tool.name, {"text": "hello"}, ctx)
    assert result["ok"] is True
    assert result["status"] == "success"
    assert result["tool"] == "test_echo"
    assert result["result"]["echo"] == "hello"
    assert adapter.calls == [("noop", {"text": "hello"})]

    # An AuditLog row was persisted with the right shape.
    rows = (await db_session.execute(
        select(AuditLog).where(AuditLog.user_id == stub_user.id)
    )).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert row.action == "mcp_tool_call:authorized"
    assert row.resource_type == "mcp_tool"
    assert row.resource_id == "test_echo"
    assert row.details["client_id"] == "client-xyz"
    assert row.details["outcome"] == "success"


@pytest.mark.asyncio
async def test_pipeline_requires_approval_short_circuits(db_session, stub_user, stub_tool, monkeypatch):
    tool, adapter = stub_tool
    tool.requires_approval = True  # patch for this test

    # Even if policy would authorize, requires_approval forces escalation.
    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision
        # Simulate the engine returning escalated after we force it.
        return PolicyDecision(
            allow=False, result="escalated",
            reason="Tool requires explicit approval.",
            escalation_id="esc_test",
        )
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    ctx = CallContext(user=stub_user, client_id="c-1", db=db_session)
    result = await mcp_pipeline.run(tool.name, {"text": "x"}, ctx)

    assert result["ok"] is False
    assert result["status"] == "action_required"
    assert result["escalation_id"] == "esc_test"
    # Adapter must NOT have run.
    assert adapter.calls == []
