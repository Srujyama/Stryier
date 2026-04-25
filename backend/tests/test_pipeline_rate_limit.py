"""PLAN #2 — pipeline-internal rate limit must fire before validation.

Audit gap from 2026-04-25: webhook (L2) had `check_tenant_rate`, but
L1 (MCP) and L3 (SDK) callers were unbounded. An agent that loses its
mind and spams `tools/call` only hit the wall at the budget layer,
after spending CPU on validation + policy and growing the ledger with
each attempt. The pipeline gate closes that gap.

These tests pin:
  * Within-window calls succeed; the (N+1)th is rejected with
    `status="rate_limited"` and a `retry_after_seconds` hint.
  * The rejection writes exactly one AuditLog row (not zero, not N+1).
  * The audit row carries `policy_evidence` with `matched_by="rate_limit"`
    so the rejection is forensics-traceable.
  * The gate fires *before* the policy engine — no policy evaluation
    happens on a rate-limited call (proves it doesn't burn CPU on the
    rejected request).
  * Different users have independent buckets.
  * Governance meta-tools (stryda.check_action, stryda.record_outcome)
    are exempt — rate-limiting them would lock out compliance flows.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.adapters.base import AdapterResult
from mcp.pipeline import CallContext
from mcp.registry import ToolDef
from models import AuditLog, User, new_id


@pytest.fixture(autouse=True)
def _reset_rate_limit_state():
    """Each test starts with a fresh in-process bucket store."""
    import rate_limit
    rate_limit._reset_local_state()
    yield
    rate_limit._reset_local_state()


class _StubAdapter:
    name = "stub"

    def __init__(self):
        self.calls: list[tuple[str, dict]] = []

    async def execute(self, user, action, args, db):
        self.calls.append((action, dict(args)))
        return AdapterResult(ok=True, data={"echo": args.get("text")}, provider_ref="prov-1")


@pytest.fixture
def stub_user():
    return User(id=new_id(), email=f"rl-{new_id()[:8]}@t.local", name="rl", plan="enterprise")


@pytest.fixture
def stub_user_b():
    return User(id=new_id(), email=f"rl-b-{new_id()[:8]}@t.local", name="rl-b", plan="enterprise")


@pytest.fixture
def stub_tool():
    adapter = _StubAdapter()

    async def _handler(user, args, db, adapter):
        res = await adapter.execute(user, "noop", args, db)
        return {**res.data, "_provider_ref": res.provider_ref}

    tool = ToolDef(
        name="test.rl_echo",
        description="Echo for rate-limit tests.",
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
    mcp_registry._REGISTRY.pop(tool.name, None)


def _patch_tight_limit(monkeypatch, *, client_limit=3, user_limit=100):
    """Make the pipeline gate use a tight client-cap so tests can exercise
    the rejection in 4 calls instead of 121. We monkeypatch the symbol the
    pipeline imports inline (``from rate_limit import check_tenant_rate``)
    by intercepting ``rate_limit.check_tenant_rate`` itself — same target.
    """
    from rate_limit import check_tenant_rate as real
    import rate_limit

    def _wrapped(*, client_id, user_id, **kw):
        return real(
            client_id=client_id,
            user_id=user_id,
            client_limit=client_limit,
            user_limit=user_limit,
            window_s=60,
        )
    monkeypatch.setattr(rate_limit, "check_tenant_rate", _wrapped)


@pytest.mark.asyncio
async def test_within_limit_passes(db_session, stub_user, stub_tool, monkeypatch):
    _patch_tight_limit(monkeypatch, client_limit=5)
    tool, _ = stub_tool

    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    ctx = CallContext(user=stub_user, client_id="rl-client", db=db_session)
    for _ in range(5):
        out = await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
        assert out["ok"] is True


@pytest.mark.asyncio
async def test_n_plus_one_rejected(db_session, stub_user, stub_tool, monkeypatch):
    _patch_tight_limit(monkeypatch, client_limit=3)
    tool, _ = stub_tool

    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    ctx = CallContext(user=stub_user, client_id="rl-client", db=db_session)

    for _ in range(3):
        out = await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
        assert out["ok"] is True

    # 4th call must be rate-limited.
    out = await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
    assert out["ok"] is False
    assert out["status"] == "rate_limited"
    assert out["tool"] == tool.name
    assert out["retry_after_seconds"] >= 0
    assert "rate limit" in out["reason"].lower()


@pytest.mark.asyncio
async def test_rate_limit_writes_exactly_one_audit_row(db_session, stub_user, stub_tool, monkeypatch):
    _patch_tight_limit(monkeypatch, client_limit=2)
    tool, _ = stub_tool

    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    ctx = CallContext(user=stub_user, client_id="rl-once", db=db_session)
    for _ in range(2):
        await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
    out = await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
    assert out["status"] == "rate_limited"

    rows = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.user_id == stub_user.id,
            AuditLog.action == "mcp_tool_call:rate_limited",
        )
    )).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert row.details["outcome"] == "error"
    assert row.details["rate_limit_scope"] in ("client", "user")
    assert row.details["retry_after_seconds"] >= 0


@pytest.mark.asyncio
async def test_rate_limit_evidence_shape(db_session, stub_user, stub_tool, monkeypatch):
    """The audit row's policy_evidence must follow the canonical schema so
    the replay tool / compliance export can render rate-limit rejections
    with the same shape as policy denials.
    """
    _patch_tight_limit(monkeypatch, client_limit=1)
    tool, _ = stub_tool

    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    ctx = CallContext(user=stub_user, client_id="rl-ev", db=db_session)
    await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
    await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)  # this one rejects

    rows = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.user_id == stub_user.id,
            AuditLog.action == "mcp_tool_call:rate_limited",
        )
    )).scalars().all()
    assert len(rows) == 1
    ev = rows[0].details["policy_evidence"]
    assert isinstance(ev, dict)
    assert ev["matched_by"] == "rate_limit"
    assert ev["decision"] == "rate_limited"
    assert ev["rule_id"].startswith("rate_limit:")
    assert ev["inspected_inputs"]["client_id"] == "rl-ev"
    expected = {
        "schema_version", "matched", "matched_by", "rule_id", "rule_name",
        "expression", "decision", "decision_reason", "inspected_inputs",
        "scope_id", "scope_name",
    }
    assert expected.issubset(set(ev.keys()))


@pytest.mark.asyncio
async def test_rate_limit_fires_before_policy(db_session, stub_user, stub_tool, monkeypatch):
    """A rate-limited call must not invoke the policy engine. Without
    this, rate-limiting just shifts the load from the adapter to the
    policy evaluator — it doesn't actually relieve the system.
    """
    _patch_tight_limit(monkeypatch, client_limit=2)
    tool, _ = stub_tool

    policy_calls: list[dict] = []

    async def _fake_policy_eval(**kwargs):
        policy_calls.append(kwargs)
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    ctx = CallContext(user=stub_user, client_id="rl-cpu", db=db_session)
    for _ in range(2):
        await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
    assert len(policy_calls) == 2

    # Rate-limited call must NOT bump the policy counter.
    out = await mcp_pipeline.run(tool.name, {"text": "ok"}, ctx)
    assert out["status"] == "rate_limited"
    assert len(policy_calls) == 2, (
        "rate-limited call leaked through to policy engine — gate is in the wrong place"
    )


@pytest.mark.asyncio
async def test_rate_limit_buckets_isolated_per_user(db_session, stub_user, stub_user_b, stub_tool, monkeypatch):
    """User A burning their bucket must not affect user B."""
    # Tight client cap per (client_id, user_id), generous user cap.
    _patch_tight_limit(monkeypatch, client_limit=2, user_limit=100)
    tool, _ = stub_tool

    async def _fake_policy_eval(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _fake_policy_eval)

    ctx_a = CallContext(user=stub_user, client_id="cli-a", db=db_session)
    ctx_b = CallContext(user=stub_user_b, client_id="cli-b", db=db_session)

    # Burn user A's client bucket.
    for _ in range(2):
        await mcp_pipeline.run(tool.name, {"text": "a"}, ctx_a)
    out_a = await mcp_pipeline.run(tool.name, {"text": "a"}, ctx_a)
    assert out_a["status"] == "rate_limited"

    # User B is unaffected.
    out_b = await mcp_pipeline.run(tool.name, {"text": "b"}, ctx_b)
    assert out_b["ok"] is True


@pytest.mark.asyncio
async def test_governance_meta_tools_are_exempt(db_session, stub_user, monkeypatch):
    """Rate-limiting the governance meta-tools would lock out compliance
    flows — re-checking an action while diagnosing a denial is the
    *opposite* of abuse. The exemption is by tool.category, not name.
    """
    _patch_tight_limit(monkeypatch, client_limit=1)

    # Use the real check_action which is registered in the catalog.
    tool = mcp_registry.get("stryda.check_action")
    assert tool is not None and tool.category == "governance"

    # The handler will call into the engine + need a DB; bypass real
    # decision logic by stubbing the inner handler — this test only
    # cares that the rate-limit gate doesn't fire on category=governance.
    monkeypatch.setattr(
        tool, "handler",
        lambda *a, **kw: _async_return({"decision": "allow", "reason": "stub"}),
    )

    ctx = CallContext(user=stub_user, client_id="cli-gov", db=db_session)
    # Three calls in rapid succession; with client_limit=1 a non-governance
    # tool would reject the 2nd. Governance must allow all three.
    for i in range(3):
        out = await mcp_pipeline.run(
            tool.name,
            {
                "tool": "stripe.create_refund",
                "action_type": "payment_refund",
                "args": {"amount_cents": 100},
            },
            ctx,
        )
        # The handler is stubbed; we only assert the gate didn't fire.
        assert out.get("status") != "rate_limited", (
            f"governance meta-tool was rate-limited on call {i} — exemption broke"
        )


async def _async_return(value):
    return value
