"""Starter templates — opinionated bundles users can opt into.

A user picks a template either through the UI (Onboarding > Templates)
or via API (``POST /api/templates/apply``) using their API key. Each
template inserts a small set of scopes + policies + tool grants under
the user's account. Same stamping rules as the legacy autoseed:
templates are applied imperatively (idempotent on a per-template basis
via the ``applied_at`` table), so they don't resurrect after deletion.

Authoring rules
---------------
* Every template names exactly the rows it ships and cites the
  marketing claim it backs (or "internal-only" if it doesn't).
* Templates are pure data; the apply function is the only mutator.
* No auto-apply on signup — the user chooses, every time.

Adding a template
-----------------
1. Append a ``Template`` entry to ``TEMPLATES`` below.
2. Make sure rule patterns referenced in policies match action_type
   strings the agents will actually send (snake_case, dot-namespaced).
3. If the template references a marketing tier (refund tiers, etc.),
   keep the live-demo content honest: cite the marketing source-of-
   truth in the template's ``backed_by`` field.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import (
    AuthorizationScope,
    GovernancePolicy,
    User,
    UserToolGrant,
    new_id,
)


@dataclass(frozen=True)
class Template:
    """A bundle of scopes + policies + tool grants the user can apply."""

    id: str
    name: str
    description: str
    backed_by: str  # marketing source of truth or "internal-only"
    scopes: list[dict] = field(default_factory=list)
    policies: list[dict] = field(default_factory=list)
    tool_grants: list[dict] = field(default_factory=list)


# ── Templates ──────────────────────────────────────────────────────────


TEMPLATES: list[Template] = [
    Template(
        id="starter-readonly",
        name="Read-only sandbox",
        description=(
            "A safe template for evaluating Stryda. Auto-approves "
            "*_read tool calls, denies everything that writes or "
            "sends. No refund policies, no escalations — just "
            "structured receipts on your reads."
        ),
        backed_by="internal-only — onboarding default for evaluators",
        scopes=[
            {
                "name": "Read-only",
                "description": (
                    "Auto-approve any tool whose action_type matches "
                    "*_read; deny everything else by default."
                ),
                "is_default": True,
                "rules": [
                    {"action_type": "*_read", "permission": "auto_approve"},
                ],
            }
        ],
        policies=[],
        tool_grants=[
            {"tool_name": "stryda.check_action", "mode": "allow"},
            {"tool_name": "stryda.record_outcome", "mode": "allow"},
        ],
    ),
    Template(
        id="refund-tiers",
        name="Refund tiers (live-demo policies)",
        description=(
            "The three refund tiers Stryda's marketing live-demo "
            "references: ≤$500 auto-approve, $500–$5,000 require "
            "human approval, >$5,000 hard deny."
        ),
        backed_by="marketing/src/content/landing.ts::liveDemo.policyBundle",
        scopes=[
            {
                "name": "Refund-routing scope",
                "description": (
                    "Routes payments.refund to the policy engine; "
                    "auto-approves reads; requires approval for "
                    "non-refund writes."
                ),
                "is_default": True,
                "rules": [
                    {"action_type": "payments.refund", "permission": "auto_approve"},
                    {"action_type": "*_read", "permission": "auto_approve"},
                    {"action_type": "*_write", "permission": "require_approval"},
                ],
            }
        ],
        policies=[
            {
                "name": "Refund hard cap",
                "description": "Deny any payments.refund above $5,000.",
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
                    "Escalate any payments.refund above $500 for "
                    "human approval."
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
        ],
        tool_grants=[
            {"tool_name": "stryda.check_action", "mode": "allow"},
            {"tool_name": "stryda.record_outcome", "mode": "allow"},
        ],
    ),
    Template(
        id="email-cap",
        name="Outbound email cap",
        description=(
            "Cap outbound email_send to a per-day budget. Useful "
            "when an agent has Gmail/Resend credentials and you "
            "want a hard ceiling."
        ),
        backed_by="internal-only — common fintech ICP request",
        scopes=[
            {
                "name": "Email-send scope",
                "description": (
                    "Auto-approve email_send up to the policy cap; "
                    "deny anything else by default."
                ),
                "is_default": True,
                "rules": [
                    {"action_type": "email_send", "permission": "auto_approve"},
                    {"action_type": "*_read", "permission": "auto_approve"},
                ],
            }
        ],
        policies=[
            {
                "name": "Email volume cap",
                "description": (
                    "Block when an agent has sent more than 100 "
                    "emails in the last 24h."
                ),
                "policy_type": "rate_limit",
                "severity": "high",
                "status": "active",
                "enforcement_action": "block",
                "scope": "all",
                "config": {
                    "action_patterns": ["email_send"],
                    "max_per_window": 100,
                    "window_seconds": 86400,
                    "reason_code": "policy.email.volume_cap",
                },
            },
        ],
        tool_grants=[
            {"tool_name": "stryda.check_action", "mode": "allow"},
            {"tool_name": "stryda.record_outcome", "mode": "allow"},
        ],
    ),
    Template(
        id="finance-strict",
        name="Finance — every transaction requires human approval",
        description=(
            "Strictest policy for financial automation. Every "
            "payments.refund, payments.create, payments.transfer, "
            "and payment_refund call is escalated to a human, no "
            "matter the amount. Reads still auto-approve so dashboard "
            "and reporting agents work normally. Use this when "
            "compliance forbids any automated dollar movement."
        ),
        backed_by="internal-only — fintech / regulated-vertical default",
        scopes=[
            {
                "name": "Finance-strict scope",
                "description": (
                    "Auto-approve reads; route every payment-shaped "
                    "tool call to the policy engine which always "
                    "escalates."
                ),
                "is_default": True,
                "rules": [
                    {"action_type": "*_read", "permission": "auto_approve"},
                    {"action_type": "payments.*", "permission": "require_approval"},
                    {"action_type": "payment_*", "permission": "require_approval"},
                ],
            }
        ],
        policies=[
            {
                "name": "Finance always-escalate",
                "description": (
                    "Every payment-shaped tool call requires a human "
                    "approver, regardless of amount. Cannot be "
                    "bypassed by setting cost_estimate=0."
                ),
                "policy_type": "approval",
                "severity": "critical",
                "status": "active",
                "enforcement_action": "pause",
                "scope": "all",
                "config": {
                    "action_patterns": [
                        "payments.refund", "payments.create",
                        "payments.transfer", "payment_refund",
                        "payment_send", "payment_create",
                    ],
                    # No cost cap — match every call regardless of amount.
                    "always_escalate": True,
                    "reason_code": "policy.finance.always_escalate",
                },
            },
        ],
        tool_grants=[
            {"tool_name": "stryda.check_action", "mode": "allow"},
            {"tool_name": "stryda.record_outcome", "mode": "allow"},
        ],
    ),
]


def list_templates() -> list[dict]:
    """Public-API view of available templates (for /api/templates)."""
    return [
        {
            "id": t.id,
            "name": t.name,
            "description": t.description,
            "backed_by": t.backed_by,
            "summary": {
                "scopes": len(t.scopes),
                "policies": len(t.policies),
                "tool_grants": len(t.tool_grants),
            },
        }
        for t in TEMPLATES
    ]


def get_template(template_id: str) -> Template | None:
    for t in TEMPLATES:
        if t.id == template_id:
            return t
    return None


async def apply_template(
    db: AsyncSession, *, user: User, template_id: str
) -> dict[str, Any]:
    """Insert the template's rows under ``user``. Idempotent per template
    on (user_id, name) for scopes + policies — a re-apply is a no-op.

    Returns counts so the UI can show a confirmation toast.
    """
    t = get_template(template_id)
    if t is None:
        return {"ok": False, "error": f"unknown template '{template_id}'"}

    inserted_scopes = 0
    inserted_policies = 0
    inserted_grants = 0

    # Scopes — dedup on (user_id, name)
    for spec in t.scopes:
        existing = (
            await db.execute(
                select(AuthorizationScope.id).where(
                    AuthorizationScope.user_id == user.id,
                    AuthorizationScope.name == spec["name"],
                )
            )
        ).first()
        if existing is not None:
            continue
        db.add(
            AuthorizationScope(
                id=new_id(),
                user_id=user.id,
                name=spec["name"],
                description=spec["description"],
                is_default=spec.get("is_default", False),
                rules=spec["rules"],
            )
        )
        inserted_scopes += 1

    # Policies — dedup on (user_id, name)
    for spec in t.policies:
        existing = (
            await db.execute(
                select(GovernancePolicy.id).where(
                    GovernancePolicy.user_id == user.id,
                    GovernancePolicy.name == spec["name"],
                )
            )
        ).first()
        if existing is not None:
            continue
        db.add(
            GovernancePolicy(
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
            )
        )
        inserted_policies += 1

    # Tool grants — dedup on (user_id, tool_name)
    existing_grant_names = set(
        (
            await db.execute(
                select(UserToolGrant.tool_name).where(
                    UserToolGrant.user_id == user.id
                )
            )
        )
        .scalars()
        .all()
    )
    for spec in t.tool_grants:
        if spec["tool_name"] in existing_grant_names:
            continue
        db.add(
            UserToolGrant(
                id=new_id(),
                user_id=user.id,
                tool_name=spec["tool_name"],
                mode=spec["mode"],
                granted_by=f"template:{t.id}",
            )
        )
        inserted_grants += 1

    await db.commit()
    return {
        "ok": True,
        "template_id": t.id,
        "applied_at": datetime.now(timezone.utc).isoformat(),
        "inserted": {
            "scopes": inserted_scopes,
            "policies": inserted_policies,
            "tool_grants": inserted_grants,
        },
    }
