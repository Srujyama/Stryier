"""Seed per-user defaults so sidebar pages aren't empty for new users.

The pain point this solves: Scopes, Policies, Compliance frameworks, and
Risk categories are all event-driven — the tables stay empty until the
user explicitly creates rows. Launch-week testers were hitting every page
and seeing nothing, which read as "the product is broken" even though
every endpoint was behaving correctly.

Invariant: ``ensure_user_defaults`` is idempotent. Call it whenever you
want, it only inserts rows the user doesn't already have.
"""

from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import AuthorizationScope, GovernancePolicy, User, new_id

logger = logging.getLogger(__name__)


# ── Default scopes ──────────────────────────────────────────────────────────
# One safe default scope the user can assign to new agents without thinking.
# Keeps the Register Agent wizard from feeling broken on first run.

DEFAULT_SCOPES = [
    {
        "name": "Full access",
        "description": "Default scope assigned on signup. Allows all read actions, requires approval for writes, denies deletes.",
        "is_default": True,
        "rules": [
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


# ── Default policy templates ────────────────────────────────────────────────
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

        # Policies: same logic. Seeded in draft so they're discoverable
        # without changing enforcement behavior on day 1.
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

        await db.commit()
    except Exception:
        # Rollback so this half-complete insert doesn't poison the caller's
        # transaction. Caller will reopen their own.
        await db.rollback()
        logger.warning("Failed to seed user defaults for %s", user.id, exc_info=True)
