"""Notification channels & rules routes — configure multi-channel notification delivery."""

import logging
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, NotificationChannel, NotificationRule, new_id
from auth import get_current_user
from notification_service import send_test_to_channel, send_notification

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/notification-channels", tags=["notification-channels"])

# ── Validation constants ──
VALID_CHANNEL_TYPES = {"email", "sms", "slack", "webhook", "push"}
VALID_TRIGGER_EVENTS = {
    "workflow_completed", "workflow_failed", "workflow_started",
    "approval_needed", "approval_decided",
    "budget_alert", "budget_exceeded",
    "agent_completed", "agent_failed",
    "deployment_active", "deployment_failed",
    "custom",
}
MAX_NAME_LENGTH = 200
MAX_TEMPLATE_LENGTH = 5000
MAX_CHANNEL_IDS = 20

# Required config keys per channel type
_REQUIRED_CONFIG: dict[str, list[str]] = {
    "email": ["recipient"],
    "slack": ["webhook_url"],
    "webhook": ["url"],
    "sms": ["phone_number"],
    "push": [],
}


def _validate_channel_config(channel_type: str, config: dict) -> None:
    """Validate that required config keys are present for the channel type."""
    if not isinstance(config, dict):
        raise HTTPException(status_code=400, detail="config must be a JSON object")
    required = _REQUIRED_CONFIG.get(channel_type, [])
    for key in required:
        if not config.get(key):
            raise HTTPException(status_code=400, detail=f"config.{key} is required for {channel_type} channels")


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
    if channel_type not in VALID_CHANNEL_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid channel_type. Must be one of: {', '.join(sorted(VALID_CHANNEL_TYPES))}")
    config = req.get("config", {})
    _validate_channel_config(channel_type, config)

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
    search: str | None = Query(None, description="Search by channel name"),
    channel_type: str | None = Query(None, description="Filter by channel type (email, slack, webhook, discord, teams)"),
    is_enabled: bool | None = Query(None, description="Filter by enabled status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List notification channels with search, filter, and pagination."""
    q = select(NotificationChannel).where(NotificationChannel.user_id == user.id)
    count_q = select(func.count(NotificationChannel.id)).where(NotificationChannel.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        q = q.where(NotificationChannel.name.ilike(pattern))
        count_q = count_q.where(NotificationChannel.name.ilike(pattern))
    if channel_type:
        q = q.where(NotificationChannel.channel_type == channel_type)
        count_q = count_q.where(NotificationChannel.channel_type == channel_type)
    if is_enabled is not None:
        q = q.where(NotificationChannel.is_enabled == is_enabled)
        count_q = count_q.where(NotificationChannel.is_enabled == is_enabled)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(NotificationChannel.created_at.desc()).limit(limit).offset(offset))
    return {"channels": [_channel_to_dict(ch) for ch in result.scalars().all()], "total": total}


@router.post("/bulk-delete")
async def bulk_delete_channels(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple notification channels by ID."""
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 50:
        raise HTTPException(status_code=400, detail="Maximum 50 channels per request")
    str_ids = [str(i) for i in ids]
    # Delete rules referencing these channels first
    await db.execute(
        delete(NotificationRule).where(NotificationRule.channel_id.in_(str_ids))
    )
    result = await db.execute(
        delete(NotificationChannel).where(
            NotificationChannel.id.in_(str_ids),
            NotificationChannel.user_id == user.id,
        )
    )
    await db.commit()
    return {"deleted": result.rowcount}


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

    if "channel_type" in req:
        if req["channel_type"] not in VALID_CHANNEL_TYPES:
            raise HTTPException(status_code=400, detail=f"Invalid channel_type. Must be one of: {', '.join(sorted(VALID_CHANNEL_TYPES))}")
    if "config" in req:
        ct = req.get("channel_type", channel.channel_type)
        _validate_channel_config(ct, req["config"])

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
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Name must be {MAX_NAME_LENGTH} characters or fewer")
    if not trigger_event:
        raise HTTPException(status_code=400, detail="'trigger_event' is required")
    if trigger_event not in VALID_TRIGGER_EVENTS:
        raise HTTPException(status_code=400, detail=f"Invalid trigger_event. Must be one of: {', '.join(sorted(VALID_TRIGGER_EVENTS))}")
    channel_ids = req.get("channel_ids", [])
    if not isinstance(channel_ids, list):
        raise HTTPException(status_code=400, detail="channel_ids must be a list")
    if len(channel_ids) > MAX_CHANNEL_IDS:
        raise HTTPException(status_code=400, detail=f"channel_ids cannot exceed {MAX_CHANNEL_IDS} entries")
    message_template = req.get("message_template", "")
    if len(message_template) > MAX_TEMPLATE_LENGTH:
        raise HTTPException(status_code=400, detail=f"message_template must be {MAX_TEMPLATE_LENGTH} characters or fewer")

    rule = NotificationRule(
        id=new_id(),
        user_id=user.id,
        name=name,
        trigger_event=trigger_event,
        channel_ids=channel_ids,
        conditions=req.get("conditions", {}),
        message_template=message_template,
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
    total = (await db.execute(
        select(func.count(NotificationRule.id)).where(NotificationRule.user_id == user.id)
    )).scalar() or 0
    result = await db.execute(
        select(NotificationRule)
        .where(NotificationRule.user_id == user.id)
        .order_by(NotificationRule.created_at.desc())
    )
    return {"rules": [_rule_to_dict(r) for r in result.scalars().all()], "total": total}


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

    if "name" in req:
        n = (req["name"] or "").strip()
        if not n:
            raise HTTPException(status_code=400, detail="Name cannot be empty")
        if len(n) > MAX_NAME_LENGTH:
            raise HTTPException(status_code=400, detail=f"Name must be {MAX_NAME_LENGTH} characters or fewer")
    if "trigger_event" in req and req["trigger_event"] not in VALID_TRIGGER_EVENTS:
        raise HTTPException(status_code=400, detail=f"Invalid trigger_event. Must be one of: {', '.join(sorted(VALID_TRIGGER_EVENTS))}")
    if "channel_ids" in req:
        if not isinstance(req["channel_ids"], list):
            raise HTTPException(status_code=400, detail="channel_ids must be a list")
        if len(req["channel_ids"]) > MAX_CHANNEL_IDS:
            raise HTTPException(status_code=400, detail=f"channel_ids cannot exceed {MAX_CHANNEL_IDS} entries")
    if "message_template" in req and len(req["message_template"]) > MAX_TEMPLATE_LENGTH:
        raise HTTPException(status_code=400, detail=f"message_template must be {MAX_TEMPLATE_LENGTH} characters or fewer")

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
