"""Integration test for the starter refund policy bundle.

Acceptance bar from the backend-ergonomics task: a brand-new signup plus
``ensure_user_defaults`` must leave ``payments.refund`` wired so
``stryda.check_action`` returns:

* ``decision=allow``     for amount ≤ $500
* ``decision=escalate``  for $500 < amount ≤ $5000
* ``decision=deny``      for amount > $5000, with the hard-cap reason code
  (``policy.refund.hard_cap``) surfaced to the agent.

We drive the MCP dispatcher directly so the test covers the full pipeline
(scope → policy → attestation → audit) rather than mocking the decision.
"""

from __future__ import annotations

import pytest

import mcp.registry as mcp_registry  # noqa: F401 — import registers governance tools
from mcp_server import _dispatch
from models import AuthorizationScope, GovernancePolicy, UserToolGrant
from sqlalchemy import select
from tests.harness.fixtures import make_user
from user_defaults import ensure_user_defaults


pytestmark = pytest.mark.asyncio


async def _check_action(db, user, *, amount: float) -> dict:
    """Issue an MCP ``tools/call`` for ``stryda.check_action`` at ``amount``."""
    object.__setattr__(user, "_mcp_client_id", user.id)
    resp = await _dispatch(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {
                "name": "stryda.check_action",
                "arguments": {
                    "tool": "stripe.Refund.create",
                    "action_type": "payments.refund",
                    "args": {"amount": amount, "customer_id": "cus_demo"},
                    "cost_estimate_usd": amount,
                },
            },
        },
        user,
        db,
    )
    assert resp is not None, "dispatcher returned None for a request with id"
    assert "error" not in resp, f"dispatcher returned JSON-RPC error: {resp.get('error')}"
    # The pipeline wraps handler output: structuredContent is
    # {ok, status, tool, result: <handler payload>, latency_ms, attestation}
    # where ``result`` is the CheckActionResult we care about.
    return resp["result"]["structuredContent"]["result"]


# ── Seed shape ────────────────────────────────────────────────────────


async def test_seed_creates_scope_policies_and_tool_grants(db_session):
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)

    # Exactly one default scope — the "Default access" envelope that lets
    # payments.refund reach the policy engine. The earlier seed shipped a
    # second "Read-only" example scope; it was removed 2026-04-23 because
    # it violated the no-fake-data rule (it had no callers and rendered as
    # invented governance on the Scopes page).
    scopes = (await db_session.execute(
        select(AuthorizationScope).where(AuthorizationScope.user_id == user.id)
    )).scalars().all()
    assert len(scopes) == 1, f"expected exactly one seeded scope, got {[s.name for s in scopes]}"
    default = scopes[0]
    assert default.name == "Default access"
    assert default.is_default is True

    # The default scope must put payments.refund before the wildcards.
    action_types = [r["action_type"] for r in default.rules]
    assert action_types.index("payments.refund") < action_types.index("*_write"), (
        f"payments.refund must match before the *_write wildcard, got {action_types}"
    )

    # Exactly the two starter refund policies — no drafts, no placeholders.
    policies = (await db_session.execute(
        select(GovernancePolicy).where(GovernancePolicy.user_id == user.id)
    )).scalars().all()
    policy_names = {p.name for p in policies}
    assert policy_names == {"Refund hard cap", "Refund requires approval"}, policy_names

    hard_cap = next(p for p in policies if p.name == "Refund hard cap")
    assert hard_cap.status == "active"
    assert hard_cap.enforcement_action == "block"
    assert hard_cap.severity == "critical"
    assert hard_cap.config["action_patterns"] == ["payments.refund"]
    assert hard_cap.config["max_cost_per_action"] == 5000

    grants = (await db_session.execute(
        select(UserToolGrant).where(UserToolGrant.user_id == user.id)
    )).scalars().all()
    assert {"stryda.check_action", "stryda.record_outcome"}.issubset(
        {g.tool_name for g in grants}
    )


async def test_seed_is_idempotent(db_session):
    """Re-running the seed must not duplicate rows — contract guarantee."""
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)
    await ensure_user_defaults(db_session, user)
    await ensure_user_defaults(db_session, user)

    scopes_count = (await db_session.execute(
        select(AuthorizationScope).where(AuthorizationScope.user_id == user.id)
    )).scalars().all()
    assert len(scopes_count) == 1, f"re-seed duplicated scopes: {[s.name for s in scopes_count]}"

    policies_count = (await db_session.execute(
        select(GovernancePolicy).where(GovernancePolicy.user_id == user.id)
    )).scalars().all()
    # Exactly the 2 starter refund policies, no more (no drafts seeded).
    assert len(policies_count) == 2, f"re-seed duplicated policies: {[p.name for p in policies_count]}"

    grants = (await db_session.execute(
        select(UserToolGrant).where(UserToolGrant.user_id == user.id)
    )).scalars().all()
    assert len(grants) == 2


# ── End-to-end decision tiers ─────────────────────────────────────────


async def test_refund_42_usd_is_allowed(db_session):
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)

    result = await _check_action(db_session, user, amount=42.0)
    assert result["decision"] == "allow", result


async def test_refund_1000_usd_escalates(db_session):
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)

    result = await _check_action(db_session, user, amount=1000.0)
    assert result["decision"] == "escalate", result
    # Escalation plumbing lit up — both the id and the polling URL.
    assert result["escalation_id"]
    assert result["next"]["approval_poll_url"], result


async def test_refund_above_hard_cap_is_denied(db_session):
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)

    result = await _check_action(db_session, user, amount=9999.0)
    assert result["decision"] == "deny", result
    # The reason carries the deny policy's own text — caller surfaces it to
    # their end user.
    assert "exceeds policy limit" in result["reason"].lower(), result["reason"]
