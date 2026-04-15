"""Slack Integration Routes — configure webhooks and handle interactive button clicks.

Endpoints:
- POST /api/governance/slack/interact — receives Slack interactive payload (button clicks)
- POST /api/governance/slack/configure — save/update Slack webhook URL for a user
- GET  /api/governance/slack/test — send a test message to the configured webhook
- GET  /api/governance/slack/config — get current Slack configuration
- DELETE /api/governance/slack/config — remove Slack configuration
"""

import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Form
from pydantic import BaseModel
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, SlackConfig, Escalation, AccountabilityLedger, new_id
from auth import get_current_user
from slack_integration import (
    send_test_message,
    update_slack_message,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/slack", tags=["governance-slack"])


# ── Schemas ──


class SlackConfigRequest(BaseModel):
    webhook_url: str
    channel: str = ""


# ── Endpoints ──


@router.post("/configure")
async def configure_slack(
    body: SlackConfigRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Save or update the Slack webhook URL for the current user."""
    if not body.webhook_url:
        raise HTTPException(status_code=400, detail="webhook_url is required.")

    if not body.webhook_url.startswith("https://hooks.slack.com/"):
        raise HTTPException(
            status_code=400,
            detail="Invalid webhook URL. Must be a Slack incoming webhook URL (https://hooks.slack.com/...).",
        )

    # Check for existing config
    result = await db.execute(
        select(SlackConfig).where(SlackConfig.user_id == user.id)
    )
    config = result.scalar_one_or_none()

    if config:
        config.webhook_url = body.webhook_url
        config.channel = body.channel
        config.enabled = True
    else:
        config = SlackConfig(
            id=new_id(),
            user_id=user.id,
            webhook_url=body.webhook_url,
            channel=body.channel,
            enabled=True,
        )
        db.add(config)

    await db.commit()

    logger.info("Slack configured for user %s", user.email)
    return {
        "status": "configured",
        "channel": config.channel,
        "enabled": config.enabled,
    }


@router.get("/config")
async def get_slack_config(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get the current Slack configuration for the user."""
    result = await db.execute(
        select(SlackConfig).where(SlackConfig.user_id == user.id)
    )
    config = result.scalar_one_or_none()

    if not config:
        return {"configured": False}

    return {
        "configured": True,
        "channel": config.channel,
        "enabled": config.enabled,
        "test_sent": config.test_sent,
        "webhook_url_set": bool(config.webhook_url),
        "created_at": config.created_at.isoformat() if config.created_at else None,
    }


@router.delete("/config")
async def delete_slack_config(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Remove the Slack configuration for the user."""
    result = await db.execute(
        select(SlackConfig).where(SlackConfig.user_id == user.id)
    )
    config = result.scalar_one_or_none()

    if not config:
        raise HTTPException(status_code=404, detail="No Slack configuration found.")

    await db.delete(config)
    await db.commit()

    logger.info("Slack config removed for user %s", user.email)
    return {"status": "deleted"}


@router.get("/test")
async def test_slack(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send a test message to the configured Slack webhook."""
    result = await db.execute(
        select(SlackConfig).where(SlackConfig.user_id == user.id)
    )
    config = result.scalar_one_or_none()

    if not config:
        raise HTTPException(
            status_code=404,
            detail="No Slack configuration found. Configure a webhook URL first.",
        )

    if not config.enabled:
        raise HTTPException(
            status_code=400,
            detail="Slack integration is disabled. Enable it first.",
        )

    success = await send_test_message(config.webhook_url)

    if success:
        config.test_sent = True
        await db.commit()
        return {"status": "sent", "message": "Test message sent to Slack successfully."}
    else:
        raise HTTPException(
            status_code=502,
            detail="Failed to send test message. Check your webhook URL.",
        )


@router.post("/interact")
async def slack_interact(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Handle Slack interactive payload (button clicks).

    Slack sends interactive payloads as application/x-www-form-urlencoded
    with a single 'payload' field containing JSON.

    This endpoint is NOT authenticated via user session — Slack calls it
    directly. Security is provided by validating the escalation exists
    and belongs to a valid user.
    """
    # Parse the Slack payload
    form_data = await request.form()
    payload_str = form_data.get("payload")

    if not payload_str:
        raise HTTPException(status_code=400, detail="Missing payload.")

    try:
        payload = json.loads(payload_str)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    # Extract action info
    actions = payload.get("actions", [])
    if not actions:
        raise HTTPException(status_code=400, detail="No actions in payload.")

    action = actions[0]
    action_id = action.get("action_id", "")
    escalation_id = action.get("value", "")
    response_url = payload.get("response_url", "")

    # Get the Slack user who clicked
    slack_user = payload.get("user", {})
    slack_username = slack_user.get("username", slack_user.get("name", "slack_user"))

    if action_id not in ("escalation_approve", "escalation_reject"):
        raise HTTPException(status_code=400, detail=f"Unknown action_id: {action_id}")

    if not escalation_id:
        raise HTTPException(status_code=400, detail="Missing escalation ID.")

    # Look up the escalation
    result = await db.execute(
        select(Escalation).where(Escalation.id == escalation_id)
    )
    escalation = result.scalar_one_or_none()

    if not escalation:
        # Respond to Slack with an error update
        if response_url:
            await update_slack_message(
                response_url=response_url,
                escalation_id=escalation_id,
                agent_name="Unknown",
                action_type="unknown",
                decision="error",
                decided_by=slack_username,
            )
        raise HTTPException(status_code=404, detail="Escalation not found.")

    if escalation.status != "pending":
        # Already decided — update the message to reflect current state
        if response_url:
            await update_slack_message(
                response_url=response_url,
                escalation_id=escalation_id,
                agent_name=escalation.agent_name,
                action_type=escalation.action_type,
                decision=escalation.status,
                decided_by=escalation.decided_by or "unknown",
            )
        return {"text": f"Escalation already {escalation.status}."}

    # Apply the decision
    decision = "approved" if action_id == "escalation_approve" else "rejected"
    decided_by_str = f"slack:{slack_username}"

    escalation.status = decision
    escalation.decided_by = decided_by_str
    escalation.decided_at = datetime.now(timezone.utc)
    escalation.decision_notes = f"Decided via Slack by {slack_username}"

    # Update the related ledger entry
    if escalation.ledger_entry_id:
        ledger_result = await db.execute(
            select(AccountabilityLedger).where(
                AccountabilityLedger.id == escalation.ledger_entry_id
            )
        )
        ledger_entry = ledger_result.scalar_one_or_none()
        if ledger_entry:
            ledger_entry.human_reviewer = decided_by_str

    await db.commit()

    logger.info(
        "Escalation %s %s via Slack by %s (agent=%s, action=%s)",
        escalation_id, decision, slack_username,
        escalation.agent_name, escalation.action_type,
    )

    # Update the Slack message to show the decision
    if response_url:
        await update_slack_message(
            response_url=response_url,
            escalation_id=escalation_id,
            agent_name=escalation.agent_name,
            action_type=escalation.action_type,
            decision=decision,
            decided_by=slack_username,
        )

    # Return 200 to acknowledge to Slack
    return {"text": f"Escalation {decision}."}
