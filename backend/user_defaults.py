"""Seed per-user defaults so sidebar pages aren't empty for new users.

The pain point this solves: Scopes, Policies, Compliance frameworks, and
Risk categories are all event-driven — the tables stay empty until the
user explicitly creates rows. Launch-week testers were hitting every page
and seeing nothing, which read as "the product is broken" even though
every endpoint was behaving correctly.

Since the MCP-native pivot the seed also carries a concrete **starter
governance bundle** for ``payments.refund`` so a brand-new user can fire
``stryda.check_action`` and see a real allow / escalate / deny decision
inside the first 10 minutes. The three tiers (≤$500 allow, $500–$5000
escalate, >$5000 deny) exercise every branch of the pipeline and the
ledger they land in is what an evaluator watches light up.

Invariant: ``ensure_user_defaults`` is idempotent. Call it whenever you
want, it only inserts rows the user doesn't already have.
"""

from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import AuthorizationScope, GovernancePolicy, User, UserToolGrant, new_id

logger = logging.getLogger(__name__)


# ── Default scopes ──────────────────────────────────────────────────────────
# One safe default scope the user can assign to new agents without thinking.
# The ``payments.refund`` rule MUST sit before the ``*_write`` / ``delete_*``
# wildcards — ``find_matching_rule`` returns the first match — so the tiered
# refund policy below can evaluate on a permission of ``auto_approve`` instead
# of being short-circuited by the wildcard. The actual tiering lives in the
# governance policies, not the scope.

DEFAULT_SCOPES = [
    {
        "name": "Full access",
        "description": (
            "Default scope assigned on signup. Allows refund checks through to the "
            "policy engine, auto-approves reads, requires approval for writes, "
            "denies deletes."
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
    },
    {
        "name": "Read-only",
        "description": "Agents assigned this scope can look but not touch. Useful for monitoring and analysis agents.",
        "is_default": False,
        "rules": [
            {"action_type": "*_read", "permission": "auto_approve"},
            {"action_type": "*", "permission": "deny"},
        ],
    },
]


# ── Default policy templates (draft — discoverable, not enforcing) ──────────
# Seeded in ``draft`` state — visible on the Policies page but not enforced.
# User activates them when they're ready. "Seed, don't enforce" avoids
# surprising users on day 1 with blocked actions they didn't consent to.

DEFAULT_POLICIES = [
    {
        "name": "Per-run cost cap",
        "description": "Block any agent run that would exceed its per-run dollar budget.",
        "policy_type": "cost_limit",
        "severity": "high",
        "status": "draft",
        "enforcement_action": "block",
        "scope": "agents",
        "config": {"threshold_usd": 5.0, "window": "per_run"},
    },
    {
        "name": "Redact PII in outputs",
        "description": "Scan agent outputs for emails, phone numbers, and SSNs before they leave Stryda; redact on match.",
        "policy_type": "pii_handling",
        "severity": "critical",
        "status": "draft",
        "enforcement_action": "block",
        "scope": "all",
        "config": {"patterns": ["email", "phone", "ssn"], "action": "redact"},
    },
    {
        "name": "Approval for external sends",
        "description": "Require human approval before an agent sends email, Slack messages, or makes outbound API calls.",
        "policy_type": "approval",
        "severity": "medium",
        "status": "draft",
        "enforcement_action": "pause",
        "scope": "agents",
        "config": {"triggers": ["email_send", "slack_post", "http_request"]},
    },
]


# ── Starter refund bundle (active, enforcing) ───────────────────────────────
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
    """Idempotently create the default scope + policy rows for ``user``.

    Silent on failure so a seeding hiccup never blocks the authenticated
    request that triggered it. All errors go to the logger so regressions
    are visible in CloudWatch.
    """
    try:
        # Scopes: only insert if the user has none at all. If they deleted
        # the default and added their own, we respect that — no re-seed.
        existing_scopes = (await db.execute(
            select(AuthorizationScope.id).where(AuthorizationScope.user_id == user.id).limit(1)
        )).first()
        if existing_scopes is None:
            for spec in DEFAULT_SCOPES:
                db.add(AuthorizationScope(
                    id=new_id(),
                    user_id=user.id,
                    name=spec["name"],
                    description=spec["description"],
                    is_default=spec["is_default"],
                    rules=spec["rules"],
                ))

        # Policies: same logic for the discoverable drafts. Seeded in draft
        # so they're visible without changing enforcement on day 1.
        existing_policies = (await db.execute(
            select(GovernancePolicy.id).where(GovernancePolicy.user_id == user.id).limit(1)
        )).first()
        if existing_policies is None:
            for spec in DEFAULT_POLICIES:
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

            # Starter refund bundle — active and enforcing, keyed on name
            # so we don't duplicate on re-seed. Only seeded when the policy
            # table was empty above; once the user has ANY policy row we
            # assume they're managing it and leave their list alone.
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
