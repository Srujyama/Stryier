"""Reproduce the production /api/governance/dashboard 500.

The seeded user has: a default scope, a registered MCP client (in
AISystemRegistry), several ledger rows, escalations on some of those
rows. /api/governance/dashboard returns 500 for them in production.
This test mirrors that data shape and runs the handler — it must NOT
raise.
"""

from __future__ import annotations

import pytest
from datetime import datetime, timezone


@pytest.mark.asyncio
async def test_governance_dashboard_with_ledger_and_escalations(db_session):
    """Mirrors the seeded production user: scope + MCP client registered
    + a handful of ledger rows + at least one escalation."""
    from models import (
        User, AuthorizationScope, AISystemRegistry,
        AccountabilityLedger, Escalation,
    )
    from routes_audit import governance_dashboard

    u = User(id="seeded-like", email="s@e.co", hashed_password="x", name="S")
    db_session.add(u)

    scope = AuthorizationScope(
        id="scope-default",
        user_id=u.id,
        name="default",
        description="",
        is_default=True,
        rules=[{"action_type": "*_read", "permission": "auto_approve"}],
    )
    db_session.add(scope)

    sys_reg = AISystemRegistry(
        id="sys-1",
        user_id=u.id,
        name="agent-x",
        description="MCP client",
        system_type="mcp_client",
        risk_level="low",
    )
    db_session.add(sys_reg)

    # A handful of ledger rows — both authorized and one that escalated.
    now = datetime.now(timezone.utc)
    rows = []
    prev_hash = "0" * 64
    for i in range(3):
        h = f"{i:064x}"
        led = AccountabilityLedger(
            id=f"led-{i}",
            user_id=u.id,
            agent_id="mcp:abc-123",
            agent_name="agent-x",
            run_id="",
            action_type="crm_read",
            action_detail={"tool": "crm.lookup", "args": {"id": str(i)}},
            authorization_result="authorized" if i < 2 else "escalated",
            authorization_reason="ok",
            scope_id=scope.id,
            policy_id=None,
            cost_usd=0.0,
            tokens_used=0,
            duration_ms=10,
            input_hash=f"sha256:{i:064x}",
            output_hash="",
            integrity_hash=h,
            previous_hash=prev_hash,
            policy_evidence={"schema_version": 1, "matched": True},
            payload_version=2,
            source_platform="mcp",
            ip_address="",
            created_at=now,
        )
        rows.append(led)
        db_session.add(led)
        prev_hash = h

    # The escalated row also produces an Escalation record.
    esc = Escalation(
        id="esc-1",
        user_id=u.id,
        ledger_entry_id="led-2",
        agent_id="mcp:abc-123",
        action_type="crm_read",
        status="pending",
    )
    db_session.add(esc)

    await db_session.commit()

    # Should not raise. Should return honest counts based on the seeded shape.
    out = await governance_dashboard(user=u, db=db_session)
    assert out["active_scopes"] == 1
    assert out["total_ai_systems"] == 1
    assert out["agents_registered"] == 1
    assert out["ledger_count"] == 3
    assert out["pending_escalations"] == 1


@pytest.mark.asyncio
async def test_account_budget_synthetic_id_fits_column(db_session):
    """``get_or_create_account_budget`` builds id=``account-<uuid>``
    which is 44 chars. The Budget.id column must be wide enough to
    accept it without raising ``StringDataRightTruncationError`` on
    Postgres. See migration 0008_widen_budget_id."""
    from models import User
    from budget_service import get_or_create_account_budget

    u = User(id="budget-id-fit", email="b@e.co", hashed_password="x", name="B")
    db_session.add(u)
    await db_session.commit()

    account = await get_or_create_account_budget(db_session, u.id)
    expected_id = f"account-{u.id}"
    assert account.id == expected_id
    # The column must hold the full synthetic id without truncation.
    # Re-fetching proves the row landed cleanly (no asyncpg overflow).
    from sqlalchemy import select
    from models import Budget
    refetched = (await db_session.execute(
        select(Budget).where(Budget.id == expected_id)
    )).scalar_one()
    assert refetched.id == expected_id  # full string round-trips
