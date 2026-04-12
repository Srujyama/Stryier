"""Notification routes — list, mark read, mark all read."""

import re
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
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


@router.get("", response_model=list[NotificationOut])
async def list_notifications(
    unread_only: bool = False,
    limit: int = DEFAULT_LIMIT,
    offset: int = 0,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List notifications for the current user, newest first."""
    if limit < 1 or limit > MAX_LIMIT:
        raise HTTPException(status_code=400, detail=f"limit must be between 1 and {MAX_LIMIT}")
    if offset < 0:
        raise HTTPException(status_code=400, detail="offset must be >= 0")

    query = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        query = query.where(Notification.is_read == False)
    query = query.order_by(Notification.created_at.desc()).offset(offset).limit(limit)
    result = await db.execute(query)
    return [NotificationOut.model_validate(n, from_attributes=True) for n in result.scalars().all()]


@router.get("/unread-count")
async def unread_count(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get count of unread notifications."""
    from sqlalchemy import func
    result = await db.execute(
        select(func.count()).where(Notification.user_id == user.id, Notification.is_read == False)
    )
    return {"count": result.scalar() or 0}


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
