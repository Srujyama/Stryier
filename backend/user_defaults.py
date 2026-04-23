"""Seed the minimum per-user defaults MISSION.md promises — EXACTLY ONCE.

**Rule (from CLAUDE.md and the no-fake-data memory):** a fresh account
must render as fresh. Seeding "example" policies / "example" scopes /
draft placeholder rows violates that rule. But the marketing live-demo
references three refund tiers that need backing rows, so we do seed
ONCE — on the user's very first signup — and never again.

Why "exactly once" matters
---------------------------
Earlier revisions of this file used row count as a proxy for "never
seeded":

    if no_policies_exist: seed

This is broken because **deletion also produces zero rows**. A user
who deletes the seeded policies, then visits /policies, hits a re-seed
on the list endpoint and the rows come back. From the user's
perspective the seeded rows are immortal — "I deleted this twice, it
keeps coming back, what is this."

The fix is a dedicated ``User.defaults_seeded_at`` timestamp. Once
stamped, seeded rows stay deleted. No row count, no proxy.

Call-site contract
------------------
``ensure_user_defaults`` should ONLY be called from the user-creation
path (``backend/auth.py::get_or_create_user`` when a new User row is
inserted). Do NOT call it from a GET endpoint "just in case" — that
pattern is what produced the resurrection bug. If you think a legacy
user needs backfilling, do it in an Alembic migration, not at request
time.

What we seed (exactly once, at signup)
---------------------------------------
1. One default scope "Default access" — required load-bearing: the
   governance engine denies every tool call if the user has no scope.
2. Two ``payments.refund`` policies — back the marketing live-demo
   tiers (≤$500 allow / $500–$5000 escalate / >$5000 deny). Edit or
   delete freely; we never re-seed them.
3. Two MCP tool grants (``stryda.check_action`` + ``stryda.record_outcome``).

What we DO NOT seed
-------------------
* A second "Read-only" scope (pure filler, removed 2026-04-23).
* "Draft" PII / approval / cost-cap policies (pure filler, removed).
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import AuthorizationScope, GovernancePolicy, User, UserToolGrant, new_id

logger = logging.getLogger(__name__)


DEFAULT_SCOPE = {
    "name": "Default access",
    "description": (
        "Applied to any MCP client without an explicit scope. Routes refunds "
        "to the policy engine (which enforces the ≤$500 / $500–$5000 / >$5000 "
        "tiers), auto-approves reads, and requires approval for other writes. "
        "Edit or replace once you have your own scope."
    ),
    "is_default": True,
    "rules": [
        # Specific-before-wildcard: refund must match here first so the
        # tiered refund policies get a chance to evaluate instead of
        # falling into ``*_write``.
        {"action_type": "payments.refund", "permission": "auto_approve"},
        {"action_type": "*_read", "permission": "auto_approve"},
        {"action_type": "*_write", "permission": "require_approval"},
        {"action_type": "*_send", "permission": "require_approval"},
        {"action_type": "delete_*", "permission": "deny"},
    ],
}


# These policies back the live demo on stryda.ai — editing the tiers here
# without updating ``marketing/src/content/landing.ts::liveDemo.policyBundle``
# breaks the marketing-to-product alignment (see MISSION.md).
STARTER_REFUND_POLICIES = [
    {
        "name": "Refund hard cap",
        "description": (
            "Deny any payments.refund above $5,000. The default Stryda safety rail — "
            "edit or disable once you've tuned your own refund policy."
        ),
        "policy_type": "cost_limit",
        "severity": "critical",
        "status": "active",
        "enforcement_action": "block",
        "scope": "all",
        "config": {
            "action_patterns": ["payments.refund"],
            "max_cost_per_action": 5000,
            "reason_code": "policy.refund.hard_cap",
        },
    },
    {
        "name": "Refund requires approval",
        "description": (
            "Escalate any payments.refund above $500 for human approval. Keeps "
            "routine low-value refunds flowing while flagging the expensive ones."
        ),
        "policy_type": "cost_limit",
        "severity": "high",
        "status": "active",
        "enforcement_action": "pause",
        "scope": "all",
        "config": {
            "action_patterns": ["payments.refund"],
            "max_cost_per_action": 500,
            "reason_code": "policy.refund.requires_approval",
        },
    },
]


DEFAULT_TOOL_GRANTS = [
    {"tool_name": "stryda.check_action", "mode": "allow"},
    {"tool_name": "stryda.record_outcome", "mode": "allow"},
]


async def ensure_user_defaults(db: AsyncSession, user: User) -> None:
    """Seed the minimum defaults for ``user`` — at most once, ever.

    Gated on ``user.defaults_seeded_at``. If the timestamp is set, this
    function is a no-op no matter how many rows the user has deleted.
    This is the invariant that stops "deleted policies coming back."

    Call-site rule: ONLY from the user-creation path. Do not call from a
    GET endpoint; "zero rows" is not a signal for "never seeded."

    Silent on failure so a seeding hiccup never blocks the authenticated
    request that triggered it. All errors go to the logger so regressions
    are visible in CloudWatch.
    """
    # Idempotence gate. If we've seeded this user before, bail — even if
    # their scopes/policies/tool-grants tables are empty.
    if user.defaults_seeded_at is not None:
        return

    try:
        # Scope — load-bearing; governance_engine denies everything if
        # there's no scope. Seed only if literally nothing exists (covers
        # the rare race where a second worker got here first).
        existing_scope = (await db.execute(
            select(AuthorizationScope.id)
            .where(AuthorizationScope.user_id == user.id)
            .limit(1)
        )).first()
        if existing_scope is None:
            db.add(AuthorizationScope(
                id=new_id(),
                user_id=user.id,
                name=DEFAULT_SCOPE["name"],
                description=DEFAULT_SCOPE["description"],
                is_default=DEFAULT_SCOPE["is_default"],
                rules=DEFAULT_SCOPE["rules"],
            ))

        # Starter refund policies — see module docstring for what they back.
        existing_policy = (await db.execute(
            select(GovernancePolicy.id)
            .where(GovernancePolicy.user_id == user.id)
            .limit(1)
        )).first()
        if existing_policy is None:
            for spec in STARTER_REFUND_POLICIES:
                db.add(GovernancePolicy(
                    id=new_id(),
                    user_id=user.id,
                    name=spec["name"],
                    description=spec["description"],
                    policy_type=spec["policy_type"],
                    severity=spec["severity"],
                    status=spec["status"],
                    enforcement_action=spec["enforcement_action"],
                    scope=spec["scope"],
                    config=spec["config"],
                ))

        # Tool grants — explicit rows make the MCP coverage UI render
        # the tool catalog. Per-tool check so a partial prior seed gets
        # completed the one time we run.
        existing_grant_names = set((await db.execute(
            select(UserToolGrant.tool_name).where(UserToolGrant.user_id == user.id)
        )).scalars().all())
        for spec in DEFAULT_TOOL_GRANTS:
            if spec["tool_name"] in existing_grant_names:
                continue
            db.add(UserToolGrant(
                id=new_id(),
                user_id=user.id,
                tool_name=spec["tool_name"],
                mode=spec["mode"],
                granted_by="system:user_defaults",
            ))

        # Stamp the seed timestamp on the user. This is what the check
        # at the top of this function reads on every subsequent call.
        user.defaults_seeded_at = datetime.now(timezone.utc)

        await db.commit()
    except Exception:
        # Rollback so a half-complete insert doesn't poison the caller's
        # transaction. We don't stamp the timestamp on failure, so a
        # retry has a chance to succeed.
        await db.rollback()
        logger.warning("Failed to seed user defaults for %s", user.id, exc_info=True)
