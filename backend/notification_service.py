"""Notification service — unified dispatcher for in-app, email, Slack, webhook, SMS, push."""

import logging
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from models import (
    Notification, NotificationChannel, NotificationRule, User, new_id, utcnow,
)
from email_service import send_email_resend, render_and_send, render_template
import config

logger = logging.getLogger(__name__)


# ── Direct in-app notification (with best-effort Slack + email fan-out) ─────
# Previously lived in notifications.py. Consolidated here so there is exactly
# one dispatcher for the whole app.

_EMAILED_TYPES = {"approval_required", "budget_alert", "run_completed"}


async def create_notification(
    db: AsyncSession,
    user_id: str,
    type: str,
    title: str,
    body: str = "",
    link: str = "",
    metadata: dict | None = None,
) -> Notification:
    """Create an in-app notification and best-effort fan out to Slack + email.

    Used by engine/team-invite flows that emit one-off alerts. Failures on the
    outbound channels are logged and recorded as secondary ``notification_failure``
    rows so the user sees delivery problems in-app.
    """
    notif = Notification(
        user_id=user_id,
        type=type,
        title=title,
        body=body,
        link=link,
        extra_metadata=metadata or {},
    )
    db.add(notif)
    await db.flush()

    # Slack fan-out
    if config.SLACK_WEBHOOK_URL:
        try:
            await _send_slack_webhook(config.SLACK_WEBHOOK_URL, title, body, link)
        except Exception as e:
            logger.error(f"Slack notification failed for user {user_id}: {e}", exc_info=True)
            await _record_failure(db, user_id, type, "slack", title, str(e))

    # Email fan-out (only for high-signal types, via Resend)
    if config.RESEND_API_KEY and type in _EMAILED_TYPES:
        try:
            result = await db.execute(select(User).where(User.id == user_id))
            user = result.scalar_one_or_none()
            if user and user.email and not user.email.endswith("@stryda.app"):
                await render_and_send(user.email, title, body)
        except Exception as e:
            logger.error(f"Email notification failed for user {user_id}: {e}", exc_info=True)
            await _record_failure(db, user_id, type, "email", title, str(e))

    return notif


async def _send_slack_webhook(webhook_url: str, title: str, body: str, link: str = "") -> None:
    """POST a formatted message to a Slack incoming webhook URL."""
    text = f"*{title}*\n{body}"
    if link:
        text += f"\n<{link}|View in Stryda>"
    async with httpx.AsyncClient(timeout=10) as client:
        await client.post(webhook_url, json={"text": text})


async def _record_failure(
    db: AsyncSession,
    user_id: str,
    original_type: str,
    channel: str,
    original_title: str,
    error: str,
) -> None:
    """Insert an in-app notification describing a delivery failure."""
    try:
        fail_notif = Notification(
            user_id=user_id,
            type="notification_failure",
            title=f"{channel.title()} notification delivery failed",
            body=f"Could not deliver: {original_title}. Check {channel} configuration.",
            extra_metadata={"original_type": original_type, "channel": channel, "error": error},
        )
        db.add(fail_notif)
        await db.flush()
    except Exception:
        logger.error("Failed to create failure notification record", exc_info=True)


async def send_notification(
    user_id: str,
    event: str,
    data: dict,
    db: AsyncSession,
) -> list[dict]:
    """Look up matching notification rules for the event and dispatch via configured channels.

    Args:
        user_id: The user who owns the notification rules.
        event: The trigger event name (e.g. 'workflow_completed', 'agent_error').
        data: Context data for the event (workflow_id, cost, error message, etc.).
        db: Database session.

    Returns:
        List of dispatch results, one per channel attempted.
    """
    # Find active rules matching the event
    result = await db.execute(
        select(NotificationRule).where(
            NotificationRule.user_id == user_id,
            NotificationRule.trigger_event == event,
            NotificationRule.is_active == True,
        )
    )
    rules = result.scalars().all()

    if not rules:
        logger.debug(f"No notification rules for event '{event}' (user {user_id})")
        return []

    dispatch_results: list[dict] = []

    for rule in rules:
        # Check conditions
        if not _check_conditions(rule.conditions, data):
            continue

        # Render message from template
        message = render_template(rule.message_template, data) if rule.message_template else _default_message(event, data)

        # Load channels
        channel_ids = rule.channel_ids or []
        if not channel_ids:
            continue

        ch_result = await db.execute(
            select(NotificationChannel).where(
                NotificationChannel.id.in_(channel_ids),
                NotificationChannel.user_id == user_id,
                NotificationChannel.is_active == True,
            )
        )
        channels = ch_result.scalars().all()

        for channel in channels:
            try:
                result_info = await _dispatch_to_channel(channel, event, message, data)
                dispatch_results.append({
                    "rule_id": rule.id,
                    "channel_id": channel.id,
                    "channel_type": channel.channel_type,
                    "status": "sent",
                    **result_info,
                })
            except Exception as e:
                logger.error(f"Failed to dispatch to channel {channel.id} ({channel.channel_type}): {e}")
                dispatch_results.append({
                    "rule_id": rule.id,
                    "channel_id": channel.id,
                    "channel_type": channel.channel_type,
                    "status": "failed",
                    "error": str(e),
                })

        # Also create an in-app notification
        notif = Notification(
            id=new_id(),
            user_id=user_id,
            type=event,
            title=_event_title(event),
            body=message,
            link=data.get("link", ""),
            extra_metadata=data,
        )
        db.add(notif)

    await db.commit()
    return dispatch_results


async def send_test_to_channel(channel: "NotificationChannel") -> dict:
    """Send a test notification to a single channel. Returns result dict."""
    test_message = "This is a test notification from Stryda."
    test_data = {"test": True, "timestamp": utcnow().isoformat()}
    return await _dispatch_to_channel(channel, "test", test_message, test_data)


async def _dispatch_to_channel(
    channel: "NotificationChannel",
    event: str,
    message: str,
    data: dict,
) -> dict:
    """Route a notification to the correct delivery mechanism."""
    ch_type = channel.channel_type
    config = channel.config or {}

    if ch_type == "email":
        return await _send_email_notification(config, event, message, data)
    elif ch_type == "slack":
        return await _send_slack_notification(config, message)
    elif ch_type == "webhook":
        return await _send_webhook_notification(config, event, message, data)
    elif ch_type == "sms":
        return _send_sms_notification(config, message)
    elif ch_type == "push":
        return {"info": "Push notifications not yet implemented — logged only"}
    else:
        return {"info": f"Unknown channel type: {ch_type}"}


async def _send_email_notification(config: dict, event: str, message: str, data: dict) -> dict:
    """Send notification via email using the email service."""
    email = config.get("email", "")
    if not email:
        return {"error": "No email configured in channel"}

    subject = f"Stryda Notification: {_event_title(event)}"
    html = f"<div style='font-family: sans-serif;'><p>{message}</p></div>"

    result = await send_email_resend(
        to=[email],
        subject=subject,
        html=html,
        text=message,
    )
    return result


async def _send_slack_notification(config: dict, message: str) -> dict:
    """Post a message to a Slack webhook URL."""
    webhook_url = config.get("slack_webhook", "")
    if not webhook_url:
        return {"error": "No Slack webhook URL configured"}

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                webhook_url,
                json={"text": message},
                headers={"Content-Type": "application/json"},
            )
            if resp.status_code == 200:
                return {"info": "Slack message sent"}
            else:
                return {"error": f"Slack webhook returned {resp.status_code}: {resp.text}"}
    except Exception as e:
        return {"error": f"Slack webhook failed: {e}"}


async def _send_webhook_notification(config: dict, event: str, message: str, data: dict) -> dict:
    """POST JSON payload to a custom webhook URL."""
    webhook_url = config.get("webhook_url", "")
    if not webhook_url:
        return {"error": "No webhook URL configured"}

    payload = {
        "event": event,
        "message": message,
        "data": data,
        "timestamp": utcnow().isoformat(),
    }

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                webhook_url,
                json=payload,
                headers={"Content-Type": "application/json"},
            )
            return {"info": f"Webhook responded with {resp.status_code}"}
    except Exception as e:
        return {"error": f"Webhook failed: {e}"}


def _send_sms_notification(config: dict, message: str) -> dict:
    """Send SMS — placeholder. Logs only unless Twilio key available."""
    phone = config.get("phone", "")
    if not phone:
        return {"error": "No phone number configured"}

    # Twilio integration would go here
    logger.info(f"SMS notification (placeholder) to {phone}: {message}")
    return {"info": f"SMS logged for {phone} — Twilio not configured"}


def _check_conditions(conditions: dict, data: dict) -> bool:
    """Check if event data matches the rule's conditions. Empty conditions always match."""
    if not conditions:
        return True

    for key, expected in conditions.items():
        if key == "min_cost":
            actual_cost = data.get("cost", 0) or data.get("total_cost", 0)
            if actual_cost < expected:
                return False
        elif key in data:
            if data[key] != expected:
                return False
    return True


def _event_title(event: str) -> str:
    """Convert event slug to a human-readable title."""
    titles = {
        "workflow_completed": "Workflow Completed",
        "workflow_failed": "Workflow Failed",
        "agent_error": "Agent Error",
        "budget_exceeded": "Budget Exceeded",
        "approval_needed": "Approval Needed",
        "deal_stage_changed": "Deal Stage Changed",
        "form_submitted": "Form Submitted",
        "test": "Test Notification",
    }
    return titles.get(event, event.replace("_", " ").title())


def _default_message(event: str, data: dict) -> str:
    """Generate a default notification message for an event."""
    title = _event_title(event)
    details = ""
    if "workflow_name" in data:
        details = f" for workflow '{data['workflow_name']}'"
    elif "agent_name" in data:
        details = f" for agent '{data['agent_name']}'"
    return f"{title}{details}"
