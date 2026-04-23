"""Seed the minimum per-user defaults MISSION.md promises.

**Rule (from CLAUDE.md and user_feedback_no_fake_data memory):** a fresh
account must render as fresh. Seeding "example" policies / "example"
scopes / draft placeholder rows violates that rule — users read
un-configured rows on their Policies and Scopes page as authoritative
governance and get confused.

What we *do* seed (and why each is load-bearing):

1. **One default scope — "Default access".** The governance engine denies
   every tool call if the user has no scope at all (see
   ``governance_engine.evaluate_action``: "No scope at all → deny by
   default"). This scope is the permission envelope that lets
   ``payments.refund`` reach the policy engine where the tiered decisions
   below actually run. Without it, every ``stryda.check_action`` returns
   ``deny`` and the marketing live-demo is broken.

2. **Two ``payments.refund`` policies** backing the marketing live-demo
   (≤$500 allow / $500–$5000 escalate / >$5000 deny). The three tiers
   appear verbatim on the marketing homepage (see
   ``marketing/src/content/landing.ts::liveDemo.policyBundle``); if they
   weren't seeded, a new user's first ``stryda.check_action`` would see
   no policy match. This is the "clearly-framed demo sandbox" exception
   to the fake-data rule — edit or disable freely.

3. **Two MCP tool grants** (``stryda.check_action`` + ``stryda.record_outcome``).
   Missing rows default to ``allow`` but explicit rows are what makes the
   MCP coverage UI render correctly.

What we DO NOT seed anymore (removed 2026-04-23, VISION_AUDIT post-deploy):

* A second "Read-only" scope — that was example filler.
* Three "draft" policies (Per-run cost cap, Redact PII, Approval for
  external sends). They rendered as 5-paused on the Policies page
  alongside the 2 active refund policies and made users think their
  governance was misconfigured.

Invariant: ``ensure_user_defaults`` is idempotent — only inserts rows
the user doesn't already have. If the user deleted the seeded default
scope or policies, we respect that and don't re-seed.
"""

from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import AuthorizationScope, GovernancePolicy, User, UserToolGrant, new_id

logger = logging.getLogger(__name__)


# ── Default scope (required — see module docstring) ────────────────────────
# The governance engine denies everything if the user has no scope. This one
# scope opens the door for ``payments.refund`` to evaluate against the
# policies below. Rules are specific-before-wildcard — ``find_matching_rule``
# returns the first match, so the specific ``payments.refund: auto_approve``
# must land before the ``*_write: require_approval`` wildcard or the tiered
# refund policies would never run.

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
        # tiered refund policies (see STARTER_REFUND_POLICIES below) get
        # a chance to evaluate instead of falling into ``*_write``.
        {"action_type": "payments.refund", "permission": "auto_approve"},
        {"action_type": "*_read", "permission": "auto_approve"},
        {"action_type": "*_write", "permission": "require_approval"},
        {"action_type": "*_send", "permission": "require_approval"},
        {"action_type": "delete_*", "permission": "deny"},
    ],
}


# ── Starter refund bundle (active, enforcing) ──────────────────────────────
# Two policies that together carve ``payments.refund`` into three tiers:
#
#   ≤ $500          → no policy fires, scope auto-approves     → allow
#   $500 – $5000    → "Refund requires approval" escalates     → escalate
#   > $5000         → "Refund hard cap" blocks                 → deny
#
# The deny policy is marked ``critical`` severity so the (severity DESC)
# ordering in :func:`governance_engine.evaluate_policies` runs it before the
# escalate policy. Without that ordering two overlapping policies racing at
# $6000 could produce either outcome on different evaluations.
#
# Both policies filter by ``config.action_patterns`` so they fire ONLY for
# ``payments.refund`` and leave the rest of the user's traffic alone.
#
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


# ── Default per-user tool grants ────────────────────────────────────────────
# Missing rows in ``UserToolGrant`` default to ``allow`` — but explicit rows
# make the Coverage / Tool-grants UI render the tool catalog on a fresh
# account instead of showing an empty list with "nothing granted yet".

DEFAULT_TOOL_GRANTS = [
    {"tool_name": "stryda.check_action", "mode": "allow"},
    {"tool_name": "stryda.record_outcome", "mode": "allow"},
]


async def ensure_user_defaults(db: AsyncSession, user: User) -> None:
    """Idempotently seed the minimum defaults for ``user``.

    Silent on failure so a seeding hiccup never blocks the authenticated
    request that triggered it. All errors go to the logger so regressions
    are visible in CloudWatch.
    """
    try:
        # Scope: only seed if the user has no scopes at all. If they deleted
        # the default and added their own, we respect that.
        existing_scopes = (await db.execute(
            select(AuthorizationScope.id).where(AuthorizationScope.user_id == user.id).limit(1)
        )).first()
        if existing_scopes is None:
            db.add(AuthorizationScope(
                id=new_id(),
                user_id=user.id,
                name=DEFAULT_SCOPE["name"],
                description=DEFAULT_SCOPE["description"],
                is_default=DEFAULT_SCOPE["is_default"],
                rules=DEFAULT_SCOPE["rules"],
            ))

        # Policies: only seed the refund bundle if the user has no policies
        # at all. If they deleted the refund bundle or added their own, we
        # respect that — no re-seed.
        existing_policies = (await db.execute(
            select(GovernancePolicy.id).where(GovernancePolicy.user_id == user.id).limit(1)
        )).first()
        if existing_policies is None:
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

        # Tool grants — insert rows the user doesn't already have. Per-tool
        # check so a partial prior seed (e.g. added check_action but not
        # record_outcome) gets completed on the next call.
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

        await db.commit()
    except Exception:
        # Rollback so this half-complete insert doesn't poison the caller's
        # transaction. Caller will reopen their own.
        await db.rollback()
        logger.warning("Failed to seed user defaults for %s", user.id, exc_info=True)
