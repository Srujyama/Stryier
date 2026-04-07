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

    # Try email notification (Resend first, SMTP fallback)
    if (config.RESEND_API_KEY or config.SMTP_HOST) and type in ("approval_required", "budget_alert", "run_completed"):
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
    """Send an email via Resend (primary) or SMTP (fallback)."""
    html = f"""
    <div style="font-family: -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #3b82f6; margin-bottom: 16px;">{subject}</h2>
        <p style="color: #52525b; line-height: 1.7; font-size: 15px;">{body}</p>
        <p style="margin-top: 24px;">
            <a href="https://stryda.ai/dashboard" style="background: #3b82f6; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 500;">
                Open Stryda
            </a>
        </p>
        <p style="margin-top: 32px; font-size: 12px; color: #9ca3af;">Stryda - AI Agent Workflow Platform</p>
    </div>
    """

    # Try Resend first
    if config.RESEND_API_KEY:
        import resend
        resend.api_key = config.RESEND_API_KEY
        import asyncio
        await asyncio.to_thread(
            resend.Emails.send,
            {
                "from": config.RESEND_FROM_EMAIL,
                "to": [to],
                "subject": f"[Stryda] {subject}",
                "html": html,
            }
        )
        return

    # Fallback to SMTP
    if config.SMTP_HOST:
        import smtplib
        from email.mime.text import MIMEText
        from email.mime.multipart import MIMEMultipart

        msg = MIMEMultipart("alternative")
        msg["Subject"] = f"[Stryda] {subject}"
        msg["From"] = config.SMTP_FROM
        msg["To"] = to
        msg.attach(MIMEText(body, "plain"))
        msg.attach(MIMEText(html, "html"))

        import asyncio
        def _send():
            with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT) as server:
                if config.SMTP_USER:
                    server.starttls()
                    server.login(config.SMTP_USER, config.SMTP_PASSWORD)
                server.sendmail(config.SMTP_FROM, to, msg.as_string())
        await asyncio.to_thread(_send)
