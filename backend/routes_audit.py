"""Audit trail routes — immutable activity logs for compliance, with feature gating."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, desc
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, AuditLog
from auth import get_current_user
from feature_gates import get_user_limits

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("")
async def list_audit_logs(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    resource_type: str | None = Query(None),
    action: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List audit logs for the current user, newest first."""
    # Check audit access — free users have 0 retention (no access)
    limits = await get_user_limits(user, db)
    retention_days = limits.get("audit_retention_days", 0)
    if retention_days == 0:
        raise HTTPException(
            status_code=403,
            detail="Audit trail requires a paid plan. Cloud plan includes 7-day retention. Add the Audit Trail & Compliance add-on for 365-day retention.",
        )

    q = select(AuditLog).where(AuditLog.user_id == user.id)

    # Enforce retention window
    if retention_days < 365:
        from datetime import datetime, timezone, timedelta
        cutoff = datetime.now(timezone.utc) - timedelta(days=retention_days)
        q = q.where(AuditLog.created_at >= cutoff)
    if resource_type:
        q = q.where(AuditLog.resource_type == resource_type)
    if action:
        q = q.where(AuditLog.action == action)
    q = q.order_by(desc(AuditLog.created_at)).offset(offset).limit(limit)

    result = await db.execute(q)
    logs = result.scalars().all()

    # Get total count
    count_q = select(func.count()).select_from(AuditLog).where(AuditLog.user_id == user.id)
    if resource_type:
        count_q = count_q.where(AuditLog.resource_type == resource_type)
    if action:
        count_q = count_q.where(AuditLog.action == action)
    total = (await db.execute(count_q)).scalar() or 0

    return {
        "logs": [{
            "id": log.id,
            "action": log.action,
            "resource_type": log.resource_type,
            "resource_id": log.resource_id,
            "resource_name": log.resource_name,
            "details": log.details,
            "created_at": log.created_at.isoformat() if log.created_at else None,
        } for log in logs],
        "total": total,
        "limit": limit,
        "offset": offset,
        "retention_days": retention_days,
    }


@router.get("/stats")
async def audit_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get audit summary stats."""
    from datetime import datetime, timezone, timedelta
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=7)

    total = (await db.execute(
        select(func.count()).select_from(AuditLog).where(AuditLog.user_id == user.id)
    )).scalar() or 0

    today = (await db.execute(
        select(func.count()).select_from(AuditLog).where(
            AuditLog.user_id == user.id, AuditLog.created_at >= today_start
        )
    )).scalar() or 0

    this_week = (await db.execute(
        select(func.count()).select_from(AuditLog).where(
            AuditLog.user_id == user.id, AuditLog.created_at >= week_start
        )
    )).scalar() or 0

    # Count by resource type
    by_type_q = select(AuditLog.resource_type, func.count()).where(
        AuditLog.user_id == user.id
    ).group_by(AuditLog.resource_type)
    by_type = {row[0]: row[1] for row in (await db.execute(by_type_q)).all()}

    # Count by action
    by_action_q = select(AuditLog.action, func.count()).where(
        AuditLog.user_id == user.id
    ).group_by(AuditLog.action)
    by_action = {row[0]: row[1] for row in (await db.execute(by_action_q)).all()}

    limits = await get_user_limits(user, db)
    retention_days = limits.get("audit_retention_days", 0)

    return {
        "total": total,
        "today": today,
        "this_week": this_week,
        "by_resource_type": by_type,
        "by_action": by_action,
        "retention_days": retention_days,
    }


# ── Helper to log audit events from other modules ──

async def log_audit(
    db: AsyncSession,
    user_id: str,
    action: str,
    resource_type: str,
    resource_id: str = "",
    resource_name: str = "",
    details: dict | None = None,
    ip_address: str = "",
    user_agent: str = "",
):
    """Create an immutable audit log entry."""
    entry = AuditLog(
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        resource_name=resource_name,
        details=details or {},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.add(entry)
    await db.flush()
    return entry
