"""Notification channels & rules routes — configure multi-channel notification delivery."""

import logging
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, NotificationChannel, NotificationRule, new_id
from auth import get_current_user
from notification_service import send_test_to_channel, send_notification

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/notification-channels", tags=["notification-channels"])


# ────────────────────────────────────────────────────────
# Channels
# ────────────────────────────────────────────────────────

@router.post("")
async def create_channel(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a notification channel (email, sms, slack, webhook, push)."""
    channel_type = req.get("channel_type", "").strip()
    if channel_type not in ("email", "sms", "slack", "webhook", "push"):
        raise HTTPException(status_code=400, detail="Invalid channel_type. Must be: email, sms, slack, webhook, push")

    channel = NotificationChannel(
        id=new_id(),
        user_id=user.id,
        channel_type=channel_type,
        config=req.get("config", {}),
        is_active=req.get("is_active", True),
    )
    db.add(channel)
    await db.commit()
    await db.refresh(channel)
    return _channel_to_dict(channel)


@router.get("")
async def list_channels(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all notification channels for the current user."""
    result = await db.execute(
        select(NotificationChannel)
        .where(NotificationChannel.user_id == user.id)
        .order_by(NotificationChannel.created_at.desc())
    )
    return [_channel_to_dict(ch) for ch in result.scalars().all()]


@router.put("/{channel_id}")
async def update_channel(
    channel_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update a notification channel."""
    result = await db.execute(
        select(NotificationChannel).where(
            NotificationChannel.id == channel_id,
            NotificationChannel.user_id == user.id,
        )
    )
    channel = result.scalar_one_or_none()
    if not channel:
        raise HTTPException(status_code=404, detail="Channel not found")

    for field in ("channel_type", "config", "is_active"):
        if field in req:
            setattr(channel, field, req[field])

    await db.commit()
    await db.refresh(channel)
    return _channel_to_dict(channel)


@router.delete("/{channel_id}")
async def delete_channel(
    channel_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a notification channel."""
    result = await db.execute(
        select(NotificationChannel).where(
            NotificationChannel.id == channel_id,
            NotificationChannel.user_id == user.id,
        )
    )
    channel = result.scalar_one_or_none()
    if not channel:
        raise HTTPException(status_code=404, detail="Channel not found")
    await db.delete(channel)
    await db.commit()
    return {"status": "deleted"}


@router.post("/{channel_id}/test")
async def test_channel(
    channel_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send a test notification to verify channel configuration."""
    result = await db.execute(
        select(NotificationChannel).where(
            NotificationChannel.id == channel_id,
            NotificationChannel.user_id == user.id,
        )
    )
    channel = result.scalar_one_or_none()
    if not channel:
        raise HTTPException(status_code=404, detail="Channel not found")

    try:
        test_result = await send_test_to_channel(channel)
        return {"status": "ok", "result": test_result}
    except Exception as e:
        return {"status": "error", "error": str(e)}


# ────────────────────────────────────────────────────────
# Rules
# ────────────────────────────────────────────────────────

@router.post("/rules")
async def create_rule(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a notification rule that triggers on specific events."""
    name = req.get("name", "").strip()
    trigger_event = req.get("trigger_event", "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="'name' is required")
    if not trigger_event:
        raise HTTPException(status_code=400, detail="'trigger_event' is required")

    rule = NotificationRule(
        id=new_id(),
        user_id=user.id,
        name=name,
        trigger_event=trigger_event,
        channel_ids=req.get("channel_ids", []),
        conditions=req.get("conditions", {}),
        message_template=req.get("message_template", ""),
        is_active=req.get("is_active", True),
    )
    db.add(rule)
    await db.commit()
    await db.refresh(rule)
    return _rule_to_dict(rule)


@router.get("/rules")
async def list_rules(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all notification rules."""
    result = await db.execute(
        select(NotificationRule)
        .where(NotificationRule.user_id == user.id)
        .order_by(NotificationRule.created_at.desc())
    )
    return [_rule_to_dict(r) for r in result.scalars().all()]


@router.put("/rules/{rule_id}")
async def update_rule(
    rule_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update a notification rule."""
    result = await db.execute(
        select(NotificationRule).where(
            NotificationRule.id == rule_id,
            NotificationRule.user_id == user.id,
        )
    )
    rule = result.scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=404, detail="Rule not found")

    for field in ("name", "trigger_event", "channel_ids", "conditions", "message_template", "is_active"):
        if field in req:
            setattr(rule, field, req[field])

    await db.commit()
    await db.refresh(rule)
    return _rule_to_dict(rule)


@router.delete("/rules/{rule_id}")
async def delete_rule(
    rule_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a notification rule."""
    result = await db.execute(
        select(NotificationRule).where(
            NotificationRule.id == rule_id,
            NotificationRule.user_id == user.id,
        )
    )
    rule = result.scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=404, detail="Rule not found")
    await db.delete(rule)
    await db.commit()
    return {"status": "deleted"}


@router.post("/rules/{rule_id}/test")
async def test_rule(
    rule_id: str,
    req: dict | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Test a notification rule by firing it with sample data."""
    result = await db.execute(
        select(NotificationRule).where(
            NotificationRule.id == rule_id,
            NotificationRule.user_id == user.id,
        )
    )
    rule = result.scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=404, detail="Rule not found")

    # Use provided test data or generate defaults
    test_data = (req or {}).get("data", {})
    if not test_data:
        test_data = {
            "workflow_name": "Test Workflow",
            "workflow_id": "test-123",
            "cost": 0.50,
            "status": "completed",
            "test": True,
        }

    results = await send_notification(
        user_id=user.id,
        event=rule.trigger_event,
        data=test_data,
        db=db,
    )
    return {"status": "ok", "dispatches": results}


# ────────────────────────────────────────────────────────
# Serializers
# ────────────────────────────────────────────────────────

def _channel_to_dict(ch: NotificationChannel) -> dict:
    return {
        "id": ch.id,
        "user_id": ch.user_id,
        "channel_type": ch.channel_type,
        "config": ch.config,
        "is_active": ch.is_active,
        "created_at": ch.created_at.isoformat() if ch.created_at else None,
    }


def _rule_to_dict(r: NotificationRule) -> dict:
    return {
        "id": r.id,
        "user_id": r.user_id,
        "name": r.name,
        "trigger_event": r.trigger_event,
        "channel_ids": r.channel_ids,
        "conditions": r.conditions,
        "message_template": r.message_template,
        "is_active": r.is_active,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }
