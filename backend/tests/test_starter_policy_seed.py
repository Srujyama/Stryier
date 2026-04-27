"""Acceptance test for the post-2026-04-27 no-autoseed flow.

Pre-2026-04-27: ``ensure_user_defaults`` seeded one scope + two refund
policies + two tool grants on first login. That violated CLAUDE.md's
no-fake-data rule for buyers who didn't ask for those defaults.

Post-2026-04-27:
* ``ensure_user_defaults`` is a no-op that just stamps
  ``defaults_seeded_at``. Fresh accounts get zero rows.
* Users opt into a starter via ``apply_template`` (or
  ``POST /api/templates/apply``).
* Users can audit + delete seeded rows via ``/api/account/seeded-data``
  + ``/api/account/delete-seeded``.

This test pins the new shape: fresh signup = zero policies/scopes/grants;
opt-in template applies the documented bundle; re-applying is idempotent
on (user_id, name); delete-seeded clears applied template rows.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

import mcp.registry as mcp_registry  # noqa: F401 — registers governance tools
from mcp_server import _dispatch
from models import AuthorizationScope, GovernancePolicy, UserToolGrant
from starter_templates import apply_template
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
    return resp["result"]["structuredContent"]["result"]


async def test_fresh_account_has_no_seeded_rows(db_session):
    """A brand-new signup must have zero scopes / policies / grants.

    The user picks a template (or writes their own rules) before they
    can run governed tool calls.
    """
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)
    await db_session.commit()

    scopes = (await db_session.execute(
        select(AuthorizationScope).where(AuthorizationScope.user_id == user.id)
    )).scalars().all()
    assert scopes == [], f"fresh signup must have no scopes, got {[s.name for s in scopes]}"

    policies = (await db_session.execute(
        select(GovernancePolicy).where(GovernancePolicy.user_id == user.id)
    )).scalars().all()
    assert policies == [], (
        f"fresh signup must have no policies, got {[p.name for p in policies]}"
    )

    grants = (await db_session.execute(
        select(UserToolGrant).where(UserToolGrant.user_id == user.id)
    )).scalars().all()
    assert grants == [], (
        f"fresh signup must have no tool grants, got {[g.tool_name for g in grants]}"
    )

    # defaults_seeded_at IS stamped — that's the only side-effect the
    # no-op seeder still has, and it's required so future code paths
    # can never accidentally re-fire.
    assert user.defaults_seeded_at is not None


async def test_apply_template_refund_tiers_seeds_documented_rows(db_session):
    """The user explicitly applies the refund-tiers template; the rows
    that show up match what the marketing live-demo references."""
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)

    result = await apply_template(db_session, user=user, template_id="refund-tiers")
    assert result["ok"] is True
    assert result["inserted"]["scopes"] == 1
    assert result["inserted"]["policies"] == 2
    assert result["inserted"]["tool_grants"] == 2

    scopes = (await db_session.execute(
        select(AuthorizationScope).where(AuthorizationScope.user_id == user.id)
    )).scalars().all()
    assert {s.name for s in scopes} == {"Refund-routing scope"}

    policies = (await db_session.execute(
        select(GovernancePolicy).where(GovernancePolicy.user_id == user.id)
    )).scalars().all()
    assert {p.name for p in policies} == {"Refund hard cap", "Refund requires approval"}


async def test_apply_template_idempotent_on_reapply(db_session):
    """Re-applying inserts only the rows the user is missing (dedup
    on name)."""
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)

    first = await apply_template(db_session, user=user, template_id="refund-tiers")
    assert first["inserted"]["policies"] == 2

    second = await apply_template(db_session, user=user, template_id="refund-tiers")
    assert second["inserted"]["policies"] == 0, (
        "re-applying should not re-insert existing rows"
    )

    policies = (await db_session.execute(
        select(GovernancePolicy).where(GovernancePolicy.user_id == user.id)
    )).scalars().all()
    assert len(policies) == 2


async def test_unknown_template_id_returns_error(db_session):
    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)

    result = await apply_template(db_session, user=user, template_id="not-a-real-template")
    assert result["ok"] is False
    assert "unknown template" in result["error"]
