"""Notification service — sends alerts via in-app, Slack, and email."""

import logging
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from models import Notification, User
import config

logger = logging.getLogger(__name__)


async def create_notification(
    db: AsyncSession,
    user_id: str,
    type: str,
    title: str,
    body: str = "",
    link: str = "",
    metadata: dict | None = None,
) -> Notification:
    """Create an in-app notification and optionally send to Slack/email."""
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

    # Try Slack notification
    if config.SLACK_WEBHOOK_URL:
        try:
            await _send_slack(title, body, link)
        except Exception as e:
            logger.error(f"Slack notification failed for user {user_id}: {e}", exc_info=True)
            # Create an in-app notification about the delivery failure
            try:
                fail_notif = Notification(
                    user_id=user_id, type="notification_failure",
                    title="Slack notification delivery failed",
                    body=f"Could not deliver: {title}. Check Slack webhook configuration.",
                    extra_metadata={"original_type": type, "channel": "slack", "error": str(e)},
                )
                db.add(fail_notif)
                await db.flush()
            except Exception:
                logger.error("Failed to create failure notification record", exc_info=True)

    # Try email notification
    if config.SMTP_HOST and type in ("approval_required", "budget_alert"):
        try:
            from sqlalchemy import select
            result = await db.execute(select(User).where(User.id == user_id))
            user = result.scalar_one_or_none()
            if user and user.email and not user.email.endswith("@stryda.app"):
                await _send_email(user.email, title, body)
        except Exception as e:
            logger.error(f"Email notification failed for user {user_id}: {e}", exc_info=True)
            try:
                fail_notif = Notification(
                    user_id=user_id, type="notification_failure",
                    title="Email notification delivery failed",
                    body=f"Could not deliver: {title}. Check SMTP configuration.",
                    extra_metadata={"original_type": type, "channel": "email", "error": str(e)},
                )
                db.add(fail_notif)
                await db.flush()
            except Exception:
                logger.error("Failed to create failure notification record", exc_info=True)

    return notif


async def _send_slack(title: str, body: str, link: str = ""):
    """Send a message to Slack via incoming webhook."""
    import httpx
    text = f"*{title}*\n{body}"
    if link:
        text += f"\n<{link}|View in Stryda>"
    async with httpx.AsyncClient() as client:
        await client.post(
            config.SLACK_WEBHOOK_URL,
            json={"text": text},
            timeout=10,
        )


async def _send_email(to: str, subject: str, body: str):
    """Send an email via SMTP."""
    import smtplib
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"[Stryda] {subject}"
    msg["From"] = config.SMTP_FROM
    msg["To"] = to

    html = f"""
    <div style="font-family: -apple-system, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #7c3aed;">{subject}</h2>
        <p style="color: #52525b; line-height: 1.6;">{body}</p>
        <p style="margin-top: 20px;">
            <a href="https://stryda.ai/dashboard" style="background: #7c3aed; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none;">
                Open Stryda
            </a>
        </p>
    </div>
    """
    msg.attach(MIMEText(body, "plain"))
    msg.attach(MIMEText(html, "html"))

    # Run synchronous SMTP in a thread to avoid blocking the async event loop
    import asyncio
    def _send():
        with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT) as server:
            if config.SMTP_USER:
                server.starttls()
                server.login(config.SMTP_USER, config.SMTP_PASSWORD)
            server.sendmail(config.SMTP_FROM, to, msg.as_string())
    await asyncio.to_thread(_send)
