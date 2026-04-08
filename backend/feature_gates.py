"""
Feature gating — check plan limits and active add-ons before allowing access.
"""

import logging
from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, UserAddon, get_effective_limits, ADDON_FEATURES
from auth import get_current_user

logger = logging.getLogger(__name__)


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
    """Get effective limits for a user (plan + active add-ons merged)."""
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
    """
    async def _check(
        user: User = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ):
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
    if user.plan == "enterprise":
        return True
    active = await get_user_addons(user.id, db)
    return "advanced_memory" in active


async def check_audit_access(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Check audit trail access and return retention days."""
    limits = await get_user_limits(user, db)
    retention_days = limits.get("audit_retention_days", 0)
    if retention_days == 0:
        raise HTTPException(
            status_code=403,
            detail="Audit trail requires the Audit Trail & Compliance add-on or a paid plan.",
        )
    return {"retention_days": retention_days}


async def check_memory_limit(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Return memory limits for the user."""
    limits = await get_user_limits(user, db)
    return {
        "max_entries": limits.get("memory_entries", 50),
        "semantic_search": limits.get("semantic_search", False),
    }
