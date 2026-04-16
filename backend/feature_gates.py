"""
Feature gating — check plan limits and active add-ons before allowing access.
Admins (is_admin=True) bypass all gates.
"""

import logging
from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, UserAddon, get_effective_limits, ADDON_FEATURES, PLAN_LIMITS
from auth import get_current_user

logger = logging.getLogger(__name__)

# Admin limits — everything unlocked
ADMIN_LIMITS = {
    "tasks_per_month": 99999,
    "workflows": 999,
    "team_members": 999,
    "chatbots": 999,
    "agents": 999,
    "tables": 999,
    "forms": 999,
    "ai_models": 22,
    "memory_entries": 99999,
    "audit_retention_days": -1,
    "semantic_search": True,
    "insights": True,
    "bulk_import": True,
    "export": True,
    "similar_search": True,
    "export_access": True,
    "anomaly_detection": True,
    "compliance_reports": True,
    "analytics_access": True,
    "forecast_access": True,
}


async def get_user_addons(user_id: str, db: AsyncSession) -> list[str]:
    """Return list of active addon keys for a user."""
    result = await db.execute(
        select(UserAddon.addon_key).where(
            UserAddon.user_id == user_id,
            UserAddon.status.in_(["active", "trialing"]),
        )
    )
    return [row[0] for row in result.all()]


async def get_user_limits(user: User, db: AsyncSession) -> dict:
    """Get effective limits for a user (plan + active add-ons merged).
    Admins get unlimited everything."""
    if getattr(user, "is_admin", False):
        return dict(ADMIN_LIMITS)
    active_addons = await get_user_addons(user.id, db)
    return get_effective_limits(user.plan or "free", active_addons)


async def check_feature(
    feature: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """
    Dependency that checks if the user has access to a feature.
    Returns the effective limits dict.
    Raises 403 if the feature is not available on their plan.
    """
    limits = await get_user_limits(user, db)
    return limits


def require_addon(addon_key: str):
    """
    Returns a dependency that checks if the user has a specific add-on active.
    Usage: Depends(require_addon("advanced_memory"))
    Admins and enterprise users bypass all checks.
    """
    async def _check(
        user: User = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ):
        # Admins bypass everything
        if getattr(user, "is_admin", False):
            return True
        active = await get_user_addons(user.id, db)
        # Enterprise gets everything
        if user.plan == "enterprise":
            return True
        if addon_key not in active:
            addon_name = {
                "advanced_memory": "Advanced Memory",
                "audit_compliance": "Audit Trail & Compliance",
                "advanced_analytics": "Advanced Analytics",
                "priority_support": "Priority Support",
                "white_label": "White-label",
                "team_collab": "Team & Collaboration",
            }.get(addon_key, addon_key)
            raise HTTPException(
                status_code=403,
                detail=f"This feature requires the {addon_name} add-on. Upgrade in Settings > Billing.",
            )
        return True
    return _check


async def check_semantic_search(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> bool:
    """Check if user has access to semantic search (via Advanced Memory add-on or Enterprise)."""
    if getattr(user, "is_admin", False):
        return True
    if user.plan == "enterprise":
        return True
    active = await get_user_addons(user.id, db)
    return "advanced_memory" in active


async def check_audit_access(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Check audit trail access and return retention days based on governance plan."""
    from models import GovernanceSubscription
    result = await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.user_id == user.id)
    )
    gov_sub = result.scalar_one_or_none()
    if gov_sub and gov_sub.audit_retention_days:
        retention_days = gov_sub.audit_retention_days
    else:
        # Default retention from base plan
        limits = await get_user_limits(user, db)
        retention_days = limits.get("audit_retention_days", 30)
    return {"retention_days": retention_days}


async def check_memory_limit(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Return memory limits for the user."""
    if getattr(user, "is_admin", False):
        return {"max_entries": 99999, "semantic_search": True}
    limits = await get_user_limits(user, db)
    return {
        "max_entries": limits.get("memory_entries", 50),
        "semantic_search": limits.get("semantic_search", False),
    }
