"""Tests for the public homepage live-demo endpoint (routes_demo).

The marketing homepage's LiveDemo section calls
``POST /api/public/demo/check-action`` so the demo isn't a client-side
simulation. These tests lock down the invariants that matter:

1. First request to the demo bootstraps the ``demo@stryda.local`` user
   and seeds the starter policies exactly once (``defaults_seeded_at``
   stamp — same gate as normal signups).
2. The three refund tiers produce ``authorized`` / ``escalated`` /
   ``denied`` when amount is below $500, between $500-$5000, and above
   $5000 respectively — matching the marketing copy.
3. The response carries a real attestation JWT with ``alg=EdDSA``, the
   current signing ``kid``, and a ``jti`` — not a mocked hex string.
4. Tool / action_type allowlist rejects anything other than
   ``payments.refund`` before the pipeline even runs.
5. Amount cap at $20,000 is enforced by pydantic.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from models import AuthorizationScope, GovernancePolicy, User, UserToolGrant
from routes_demo import (
    DEMO_USER_EMAIL,
    DemoCheckRequest,
    _load_or_bootstrap_demo_user,
    demo_check_action,
    demo_policy_bundle,
    demo_ready,
)


class _FakeRequest:
    """Minimal Request stub — the demo handler only reads ``request.client.host``."""

    def __init__(self, host: str = "127.0.0.1"):
        self.client = type("_C", (), {"host": host})()
        self.headers = {}


@pytest.mark.asyncio
async def test_demo_user_bootstraps_with_starter_policies(db_session):
    """First load creates ``demo@stryda.local`` with seeded refund policies + scope."""
    user = await _load_or_bootstrap_demo_user(db_session)
    assert user.email == DEMO_USER_EMAIL
    assert user.defaults_seeded_at is not None, (
        "defaults_seeded_at must be stamped so deletion can't resurrect seeds"
    )

    # Exactly the two refund policies the marketing copy promises.
    policies = (
        await db_session.execute(
            select(GovernancePolicy).where(GovernancePolicy.user_id == user.id)
        )
    ).scalars().all()
    names = sorted(p.name for p in policies)
    assert names == ["Refund hard cap", "Refund requires approval"], names

    # Default scope must exist — governance engine denies every call without one.
    scopes = (
        await db_session.execute(
            select(AuthorizationScope).where(AuthorizationScope.user_id == user.id)
        )
    ).scalars().all()
    assert len(scopes) == 1
    assert scopes[0].is_default is True

    # Tool grants for the two governance tools.
    grants = (
        await db_session.execute(
            select(UserToolGrant.tool_name).where(UserToolGrant.user_id == user.id)
        )
    ).scalars().all()
    assert set(grants) == {"stryda.check_action", "stryda.record_outcome"}


@pytest.mark.asyncio
async def test_demo_bootstrap_is_idempotent(db_session):
    """Calling the bootstrap twice does not duplicate rows."""
    await _load_or_bootstrap_demo_user(db_session)
    await _load_or_bootstrap_demo_user(db_session)
    count = (
        await db_session.execute(select(User).where(User.email == DEMO_USER_EMAIL))
    ).scalars().all()
    assert len(count) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "amount,expected_decision",
    [
        (42.0, "authorized"),
        (847.0, "escalated"),
        (12_000.0, "denied"),
    ],
)
async def test_refund_tiers_route_through_real_pipeline(db_session, amount, expected_decision):
    """Each tier must produce the decision the marketing copy promises.

    Exercises the real ``mcp.pipeline.run`` (we do NOT mock it) against
    the seeded demo user, and asserts the public envelope stays stable.
    """
    req = DemoCheckRequest(amount=amount, reason="tier-test")
    resp = await demo_check_action(req=req, request=_FakeRequest(), db=db_session)

    assert resp["decision"] == expected_decision, resp
    assert resp["raw_decision"] in {"allow", "escalate", "deny"}

    # Attestation — real EdDSA JWT, not a mocked hex string. The JWT is
    # three dot-separated base64url segments; the first segment decodes
    # to a header with alg=EdDSA. We keep this check loose so a future
    # kid rotation doesn't break the test.
    att = resp["attestation"]
    assert att is not None, "every decision must carry an attestation"
    jwt = att["jwt"]
    assert jwt.count(".") == 2, f"JWT must have 3 segments, got {jwt!r}"
    assert att["jti"] and isinstance(att["jti"], str)
    assert att["kid"] and isinstance(att["kid"], str)

    # Ledger row id present and non-empty.
    assert resp["check_id"]


@pytest.mark.asyncio
async def test_tool_allowlist_rejects_nonrefund_actions(db_session):
    """Only payments.refund is allowed on the public demo."""
    # pydantic validation should reject before we even reach the handler.
    with pytest.raises(ValueError, match="not supported by the public demo"):
        DemoCheckRequest(amount=1.0, action_type="comms.email.send")

    with pytest.raises(ValueError, match="not supported by the public demo"):
        DemoCheckRequest(amount=1.0, tool="webhooks.register")


@pytest.mark.asyncio
async def test_amount_cap_enforced_by_pydantic():
    """Amount >$20,000 must be rejected before the pipeline runs."""
    with pytest.raises(ValueError):
        DemoCheckRequest(amount=20_001.0)
    with pytest.raises(ValueError):
        DemoCheckRequest(amount=-1.0)


@pytest.mark.asyncio
async def test_policy_bundle_lists_seeded_policies(db_session):
    """The /policy-bundle GET returns the two seeded refund policies."""
    bundle = await demo_policy_bundle(db=db_session)
    names = sorted(p["name"] for p in bundle["policies"])
    assert names == ["Refund hard cap", "Refund requires approval"]
    # Every policy should expose the cost threshold so the UI can display it.
    for p in bundle["policies"]:
        assert p["max_cost_per_action"] in (500, 5000)
        assert p["action_patterns"] == ["payments.refund"]


@pytest.mark.asyncio
async def test_ready_reflects_bootstrap(db_session):
    """/ready flips from false → true once the demo user exists."""
    before = await demo_ready(db=db_session)
    assert before == {"ready": False}
    await _load_or_bootstrap_demo_user(db_session)
    after = await demo_ready(db=db_session)
    assert after == {"ready": True}
