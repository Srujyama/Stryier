"""Account-level utilities — delete seeded/demo data, reset budget.

Endpoints:

  * ``GET  /api/account/seeded-data`` — list rows that look like seeded
    or demo data so the user can review before deleting.
  * ``POST /api/account/delete-seeded`` — delete every seeded scope,
    policy, and tool grant on the caller's account. Idempotent.
  * ``POST /api/account/reset-budget`` — zero out the in-period spend
    accumulator on the caller's account-scope budget. Useful after a
    pre-fix ``cost_estimate_usd`` accumulation incident (F23).

All endpoints require auth — Firebase, SDK API key, or MCP token.
None of these endpoints touch the AccountabilityLedger chain itself
(that's append-only by contract). They only delete config rows
(scopes/policies/grants) and reset accounting counters that are not
part of the chain.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user_or_api_key
from database import get_db
from models import (
    AuthorizationScope,
    Budget,
    BudgetReservation,
    GovernancePolicy,
    PolicyViolation,
    User,
    UserToolGrant,
)


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/account", tags=["account"])


# Seeded-row signatures: anything that looks like it came from the
# legacy autoseed (pre-2026-04-27) or any starter template. Matched
# by exact name. We keep this list tight on purpose — false positives
# would delete real customer rows.
_SEEDED_SCOPE_NAMES = {
    "Default access",            # legacy autoseed
    "Read-only",                 # template "starter-readonly"
    "Refund-routing scope",      # template "refund-tiers"
    "Email-send scope",          # template "email-cap"
    "Finance-strict scope",      # template "finance-strict"
}
_SEEDED_POLICY_NAMES = {
    "Refund hard cap",
    "Refund requires approval",
    "Email volume cap",
    "Finance always-escalate",   # template "finance-strict"
}
_SEEDED_GRANT_AGENTS = {"system:user_defaults"}
_SEEDED_GRANT_PREFIXES = ("template:",)


def _is_seeded_grant(granted_by: str | None) -> bool:
    if not granted_by:
        return False
    if granted_by in _SEEDED_GRANT_AGENTS:
        return True
    return any(granted_by.startswith(p) for p in _SEEDED_GRANT_PREFIXES)


@router.get("/seeded-data")
async def list_seeded_data(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Return the rows on the caller's account that match a known
    seeded signature. The user can review before calling delete."""
    scopes = (
        await db.execute(
            select(AuthorizationScope).where(
                AuthorizationScope.user_id == user.id,
                AuthorizationScope.name.in_(list(_SEEDED_SCOPE_NAMES)),
            )
        )
    ).scalars().all()

    policies = (
        await db.execute(
            select(GovernancePolicy).where(
                GovernancePolicy.user_id == user.id,
                GovernancePolicy.name.in_(list(_SEEDED_POLICY_NAMES)),
            )
        )
    ).scalars().all()

    grants = (
        await db.execute(
            select(UserToolGrant).where(UserToolGrant.user_id == user.id)
        )
    ).scalars().all()
    seeded_grants = [g for g in grants if _is_seeded_grant(g.granted_by)]

    return {
        "scopes": [
            {"id": s.id, "name": s.name, "is_default": s.is_default}
            for s in scopes
        ],
        "policies": [
            {"id": p.id, "name": p.name, "status": p.status}
            for p in policies
        ],
        "tool_grants": [
            {"id": g.id, "tool_name": g.tool_name, "granted_by": g.granted_by}
            for g in seeded_grants
        ],
        "totals": {
            "scopes": len(scopes),
            "policies": len(policies),
            "tool_grants": len(seeded_grants),
        },
    }


@router.post("/delete-seeded")
async def delete_seeded_data(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Delete every seeded scope/policy/grant on the caller's account.

    Idempotent — re-running on an already-clean account just returns
    zero counts. Does NOT touch the chain ledger or any audit rows.
    """
    deleted_scopes = (
        await db.execute(
            delete(AuthorizationScope).where(
                AuthorizationScope.user_id == user.id,
                AuthorizationScope.name.in_(list(_SEEDED_SCOPE_NAMES)),
            )
        )
    ).rowcount or 0

    # F26.3: PolicyViolation FKs governance_policies.id ON DELETE NO
    # ACTION, so we have to drop dependent violations first or the
    # whole DELETE 500s. Pull the ids of seeded policies, then nuke
    # violations referencing them, then drop the policies. Same shape
    # used by /api/policies/{id} delete; centralising here would be
    # nicer but routes_account.py is the only seeded-cleanup caller.
    seeded_policy_ids_q = await db.execute(
        select(GovernancePolicy.id).where(
            GovernancePolicy.user_id == user.id,
            GovernancePolicy.name.in_(list(_SEEDED_POLICY_NAMES)),
        )
    )
    seeded_policy_ids = [pid for (pid,) in seeded_policy_ids_q.all()]
    deleted_violations = 0
    if seeded_policy_ids:
        deleted_violations = (
            await db.execute(
                delete(PolicyViolation).where(
                    PolicyViolation.user_id == user.id,
                    PolicyViolation.policy_id.in_(seeded_policy_ids),
                )
            )
        ).rowcount or 0

    deleted_policies = (
        await db.execute(
            delete(GovernancePolicy).where(
                GovernancePolicy.user_id == user.id,
                GovernancePolicy.name.in_(list(_SEEDED_POLICY_NAMES)),
            )
        )
    ).rowcount or 0

    # Tool grants — drop only template/seed-tagged ones, never user-created
    grants = (
        await db.execute(
            select(UserToolGrant).where(UserToolGrant.user_id == user.id)
        )
    ).scalars().all()
    seeded_grant_ids = [g.id for g in grants if _is_seeded_grant(g.granted_by)]
    deleted_grants = 0
    if seeded_grant_ids:
        deleted_grants = (
            await db.execute(
                delete(UserToolGrant).where(UserToolGrant.id.in_(seeded_grant_ids))
            )
        ).rowcount or 0

    await db.commit()
    return {
        "ok": True,
        "deleted": {
            "scopes": int(deleted_scopes),
            "policies": int(deleted_policies),
            "policy_violations": int(deleted_violations),
            "tool_grants": int(deleted_grants),
        },
    }


@router.post("/reset-budget")
async def reset_in_period_budget(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Mark all open BudgetReservations for the caller as ``expired``.

    Useful after a pre-F23 ``cost_estimate_usd`` accumulation incident
    where reservations got stuck at "held" without ever being settled
    or released. Does NOT change the configured Budget cap.

    Settled rows are NOT touched — they represent real (recorded)
    spend and follow the monthly window rollover automatically.
    """
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    expired = (
        await db.execute(
            update(BudgetReservation)
            .where(
                BudgetReservation.user_id == user.id,
                BudgetReservation.status == "held",
            )
            .values(status="expired", expires_at=now)
        )
    ).rowcount or 0

    await db.commit()
    return {
        "ok": True,
        "expired_reservations": int(expired),
    }
