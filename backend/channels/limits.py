"""Per-plan notification-channel caps + per-plan kind restrictions.

Starter: 1 channel total, email only.
Governance: up to 5 channels across any kinds.
Compliance: unlimited channels across any kinds.

Enforced at ``routes_channels.create_channel``. Exceeding the cap
returns HTTP 402 so the frontend can show an "Upgrade" CTA. The
check pulls the authoritative plan from either ``User.plan`` (main
billing) or ``GovernanceSubscription.plan`` (gov billing) — whichever
is set, preferring the gov plan because that's the product-purchase
for governance features.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models import EscalationChannel, GovernanceSubscription, User


@dataclass(frozen=True)
class PlanChannelPolicy:
    """Resolved policy for a given plan slug."""

    max_channels: int | None  # None = unlimited
    allowed_kinds: frozenset[str] | None  # None = all kinds


_ALL_KINDS = frozenset({
    "slack",
    "telegram",
    "whatsapp",
    "sms",
    "discord",
    "email",
    "webhook",
})

_PLAN_POLICY: dict[str, PlanChannelPolicy] = {
    "free": PlanChannelPolicy(max_channels=0, allowed_kinds=frozenset()),
    "starter": PlanChannelPolicy(max_channels=1, allowed_kinds=frozenset({"email"})),
    "governance": PlanChannelPolicy(max_channels=5, allowed_kinds=_ALL_KINDS),
    "compliance": PlanChannelPolicy(max_channels=None, allowed_kinds=_ALL_KINDS),
}


def resolve_plan_policy(plan: str) -> PlanChannelPolicy:
    """Return the policy for a plan slug; legacy slugs fall back to free."""
    return _PLAN_POLICY.get(plan or "free", _PLAN_POLICY["free"])


async def resolve_user_plan(db: AsyncSession, user: User) -> str:
    """Pick the plan slug to enforce against.

    Prefer ``GovernanceSubscription.plan`` — governance is the product
    that fans out escalations, so its ladder gates the channel caps.
    Fall back to ``User.plan`` for legacy accounts.
    """
    gov = (await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.user_id == user.id)
    )).scalar_one_or_none()
    if gov and gov.plan and gov.plan not in ("free", ""):
        return gov.plan
    return (user.plan or "free").lower()


async def count_active_channels(db: AsyncSession, user_id: str) -> int:
    result = await db.execute(
        select(func.count(EscalationChannel.id)).where(
            EscalationChannel.user_id == user_id,
            EscalationChannel.active.is_(True),
        )
    )
    return int(result.scalar() or 0)


async def assert_plan_allows_new_channel(
    db: AsyncSession, user: User, kind: str
) -> None:
    """Raise HTTPException(402) when the plan doesn't permit this channel.

    Two distinct errors:
    * kind not in ``allowed_kinds`` → "Your plan doesn't include this channel type"
    * count at cap → "Channel limit reached"

    Both surface as 402 so the SPA can render a single "Upgrade" path.
    """
    plan = await resolve_user_plan(db, user)
    policy = resolve_plan_policy(plan)

    if policy.allowed_kinds is not None and kind not in policy.allowed_kinds:
        raise HTTPException(
            status_code=402,
            detail=(
                f"The {plan} plan does not include {kind} channels. "
                "Upgrade to Governance to add Slack, Telegram, WhatsApp, "
                "SMS, Discord, or generic webhook channels."
            ),
        )

    if policy.max_channels is None:
        return

    current = await count_active_channels(db, user.id)
    if current >= policy.max_channels:
        raise HTTPException(
            status_code=402,
            detail=(
                f"The {plan} plan caps notification channels at "
                f"{policy.max_channels}. You have {current}. Upgrade to "
                "Governance (5) or Compliance (unlimited) to add more."
            ),
        )
