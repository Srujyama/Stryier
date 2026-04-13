"""Notification routes — list, mark read, mark all read."""

import re
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, update, delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Notification
from auth import get_current_user
from schemas import NotificationOut

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

# ── Validation constants ──────────────────────────────────────────────
MAX_LIMIT = 100
DEFAULT_LIMIT = 50
_ID_RE = re.compile(r"^[a-zA-Z0-9_\-]{1,64}$")


def _validate_id(value: str, field: str = "notification_id") -> str:
    """Validate that an ID is a safe, non-empty alphanumeric string."""
    value = (value or "").strip()
    if not value or not _ID_RE.match(value):
        raise HTTPException(status_code=400, detail=f"Invalid {field}: must be 1-64 alphanumeric/dash/underscore characters")
    return value


@router.get("")
async def list_notifications(
    unread_only: bool = Query(False, description="Show only unread notifications"),
    type: str | None = Query(None, description="Filter by notification type"),
    limit: int = Query(DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List notifications for the current user, newest first."""
    q = select(Notification).where(Notification.user_id == user.id)
    count_q = select(func.count(Notification.id)).where(Notification.user_id == user.id)

    if unread_only:
        q = q.where(Notification.is_read == False)
        count_q = count_q.where(Notification.is_read == False)
    if type:
        q = q.where(Notification.type == type)
        count_q = count_q.where(Notification.type == type)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(Notification.created_at.desc()).offset(offset).limit(limit)
    )
    items = [NotificationOut.model_validate(n, from_attributes=True) for n in result.scalars().all()]
    return {"items": items, "total": total}


@router.get("/unread-count")
async def unread_count(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get count of unread notifications."""
    result = await db.execute(
        select(func.count()).where(Notification.user_id == user.id, Notification.is_read == False)
    )
    return {"count": result.scalar() or 0}


@router.post("/bulk-delete")
async def bulk_delete_notifications(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple notifications by ID."""
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 200:
        raise HTTPException(status_code=400, detail="Maximum 200 notifications per request")
    str_ids = [str(i) for i in ids]
    result = await db.execute(
        delete(Notification).where(
            Notification.id.in_(str_ids),
            Notification.user_id == user.id,
        )
    )
    await db.commit()
    return {"deleted": result.rowcount}


@router.delete("/{notification_id}")
async def delete_notification(
    notification_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a single notification."""
    notification_id = _validate_id(notification_id)
    result = await db.execute(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == user.id,
        )
    )
    notif = result.scalar_one_or_none()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    await db.delete(notif)
    await db.commit()
    return {"status": "deleted"}


@router.post("/{notification_id}/read")
async def mark_read(
    notification_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark a single notification as read."""
    notification_id = _validate_id(notification_id)

    # Verify the notification exists and belongs to this user
    result = await db.execute(
        select(Notification.id).where(
            Notification.id == notification_id,
            Notification.user_id == user.id,
        )
    )
    if not result.scalar():
        raise HTTPException(status_code=404, detail="Notification not found")

    await db.execute(
        update(Notification)
        .where(Notification.id == notification_id, Notification.user_id == user.id)
        .values(is_read=True)
    )
    await db.commit()
    return {"status": "ok"}


@router.post("/read-all")
async def mark_all_read(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark all notifications as read."""
    await db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.is_read == False)
        .values(is_read=True)
    )
    await db.commit()
    return {"status": "ok"}
