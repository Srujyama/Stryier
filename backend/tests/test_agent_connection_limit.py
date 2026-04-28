"""Tests for the plan-tier agent-connection limit (F6.2 fix).

Marketing contract from `marketing/src/content/pricing.ts`:
  Starter    = 1 agent connection
  Governance = 5
  Compliance = unlimited

Backend at `routes_mcp_clients.py::_enforce_connection_limit` enforces
this. These tests pin the contract — drift between marketing and
backend trips immediately.
"""

from __future__ import annotations

import pytest


@pytest.mark.asyncio
async def test_starter_user_can_register_one_client(db_session):
    """Starter plan: registering the FIRST client succeeds."""
    from models import User
    from routes_mcp_clients import _enforce_connection_limit

    u = User(id="starter-1", email="s1@e.co", hashed_password="x", name="S1", plan="starter")
    db_session.add(u)
    await db_session.commit()

    # No prior connections — must succeed.
    await _enforce_connection_limit(u, db_session)


@pytest.mark.asyncio
async def test_starter_user_blocked_at_second_client(db_session):
    """Starter plan: registering a SECOND client must 402."""
    from fastapi import HTTPException
    from models import User, PlatformConnection
    from routes_mcp_clients import _enforce_connection_limit

    u = User(id="starter-2", email="s2@e.co", hashed_password="x", name="S2", plan="starter")
    db_session.add(u)
    db_session.add(PlatformConnection(
        id="conn-1", user_id=u.id, platform="claude", status="connected", config={},
    ))
    await db_session.commit()

    with pytest.raises(HTTPException) as exc:
        await _enforce_connection_limit(u, db_session)
    assert exc.value.status_code == 402
    assert exc.value.detail["error"] == "agent_connection_limit_reached"
    assert exc.value.detail["plan"] == "starter"
    assert exc.value.detail["limit"] == 1


@pytest.mark.asyncio
async def test_governance_user_blocked_at_sixth_client(db_session):
    """Governance plan: 5 connections allowed, 6th must 402."""
    from fastapi import HTTPException
    from models import User, PlatformConnection
    from routes_mcp_clients import _enforce_connection_limit

    u = User(id="gov-6", email="g6@e.co", hashed_password="x", name="G6", plan="governance")
    db_session.add(u)
    for i in range(5):
        db_session.add(PlatformConnection(
            id=f"conn-g-{i}", user_id=u.id, platform="claude", status="connected", config={},
        ))
    await db_session.commit()

    with pytest.raises(HTTPException) as exc:
        await _enforce_connection_limit(u, db_session)
    assert exc.value.status_code == 402
    assert exc.value.detail["limit"] == 5


@pytest.mark.asyncio
async def test_compliance_user_unlimited(db_session):
    """Compliance plan: ANY count of connections succeeds."""
    from models import User, PlatformConnection
    from routes_mcp_clients import _enforce_connection_limit

    u = User(id="comp-1", email="c1@e.co", hashed_password="x", name="C1", plan="compliance")
    db_session.add(u)
    for i in range(50):
        db_session.add(PlatformConnection(
            id=f"conn-c-{i}", user_id=u.id, platform="claude", status="connected", config={},
        ))
    await db_session.commit()

    # No exception, even at 50 connections.
    await _enforce_connection_limit(u, db_session)


@pytest.mark.asyncio
async def test_disconnected_clients_dont_count(db_session):
    """Only ACTIVE (status=='connected') connections count toward the cap."""
    from models import User, PlatformConnection
    from routes_mcp_clients import _enforce_connection_limit

    u = User(id="starter-d", email="sd@e.co", hashed_password="x", name="SD", plan="starter")
    db_session.add(u)
    # One connected, one disconnected — count = 1, NOT 2.
    db_session.add(PlatformConnection(
        id="conn-d-active", user_id=u.id, platform="claude", status="connected", config={},
    ))
    db_session.add(PlatformConnection(
        id="conn-d-gone", user_id=u.id, platform="claude", status="disconnected", config={},
    ))
    await db_session.commit()

    # At cap (1 active, limit 1) — must 402.
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        await _enforce_connection_limit(u, db_session)
    assert exc.value.status_code == 402


def test_marketing_pricing_table_matches_backend_limits():
    """The PLAN_AGENT_CONNECTION_LIMITS dict must agree with the
    pricing.ts compareRows table. Drift between the two is exactly
    the seed-honesty rule #1 violation CLAUDE.md prohibits.

    Naming note: the backend constant is still
    ``PLAN_AGENT_CONNECTION_LIMITS`` for legacy reasons (it appears in
    DB seed paths and Stripe price metadata). The marketing copy uses
    "MCP server connections" because that is the correct metering unit
    per CLAUDE.md (do-not-do list: never "connected agents"). The
    underlying integer limits are the same — only the display name
    differs."""
    import re
    from pathlib import Path
    from routes_mcp_clients import PLAN_AGENT_CONNECTION_LIMITS

    pricing_ts = Path(__file__).resolve().parent.parent.parent / "marketing" / "src" / "content" / "pricing.ts"
    text = pricing_ts.read_text()

    # The compareRows entry for "MCP server connections" looks like:
    #   { feature: 'MCP server connections', starter: '1', governance: '5', compliance: 'Unlimited' }
    m = re.search(
        r"feature:\s*'MCP server connections'[^}]*"
        r"starter:\s*'([^']+)'[^}]*"
        r"governance:\s*'([^']+)'[^}]*"
        r"compliance:\s*'([^']+)'",
        text,
    )
    assert m, "Could not find 'MCP server connections' row in pricing.ts compareRows"

    starter_str, gov_str, comp_str = m.group(1), m.group(2), m.group(3)

    def _to_limit(s: str) -> int:
        return -1 if s.lower() == "unlimited" else int(s)

    assert _to_limit(starter_str) == PLAN_AGENT_CONNECTION_LIMITS["starter"], (
        f"pricing.ts says Starter = {starter_str!r} but backend enforces "
        f"{PLAN_AGENT_CONNECTION_LIMITS['starter']}"
    )
    assert _to_limit(gov_str) == PLAN_AGENT_CONNECTION_LIMITS["governance"], (
        f"pricing.ts says Governance = {gov_str!r} but backend enforces "
        f"{PLAN_AGENT_CONNECTION_LIMITS['governance']}"
    )
    assert _to_limit(comp_str) == PLAN_AGENT_CONNECTION_LIMITS["compliance"], (
        f"pricing.ts says Compliance = {comp_str!r} but backend enforces "
        f"{PLAN_AGENT_CONNECTION_LIMITS['compliance']}"
    )
