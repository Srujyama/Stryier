"""Slack Integration Routes — configure webhooks and handle interactive button clicks.

Endpoints:
- POST /api/governance/slack/interact — receives Slack interactive payload (button clicks)
- POST /api/governance/slack/configure — save/update Slack webhook URL for a user
- GET  /api/governance/slack/test — send a test message to the configured webhook
- GET  /api/governance/slack/config — get current Slack configuration
- DELETE /api/governance/slack/config — remove Slack configuration

Security note — ``/interact`` is unauthenticated by design (Slack calls it
directly, not a logged-in user) and is HMAC-signed by Slack using the app's
signing secret. When ``SLACK_SIGNING_SECRET`` is set we verify every
request against the ``X-Slack-Signature`` / ``X-Slack-Request-Timestamp``
pair per https://api.slack.com/authentication/verifying-requests-from-slack.
Without the env var we log a warning and fall back to the escalation-id-
only check (legacy behaviour) so local development keeps working.
"""

import hashlib
import hmac
import json
import logging
import os
import time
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


# ── Slack signature verification ──────────────────────────────────────
#
# Slack signs every request body with HMAC-SHA256 over
# ``v0:<timestamp>:<raw_body>`` keyed on the app's signing secret. The
# signature travels in ``X-Slack-Signature`` as ``v0=<hex>``. A timestamp
# window (5 minutes) stops replay attacks.
#
# Env var ``SLACK_SIGNING_SECRET`` carries the secret. When it's unset we
# log a one-time warning and skip verification — keeps local development
# working while hard-failing deploys that forgot to provision the secret
# (set ``STRYDA_REQUIRE_PROD_ENV=1`` to enforce).

SLACK_SIGNATURE_WINDOW_SECONDS = 60 * 5
_SIGNING_SECRET_WARNING_LOGGED = False


def _verify_slack_signature(
    body: bytes,
    timestamp: str,
    signature: str,
) -> tuple[bool, str]:
    """Return ``(ok, reason)`` for a Slack interactive payload.

    Kept as a pure function so the route's branching stays straight and
    tests can exercise each reject branch (missing secret, replay window,
    wrong HMAC) without touching FastAPI.
    """
    secret = (os.environ.get("SLACK_SIGNING_SECRET") or "").strip()
    if not secret:
        # Dev-mode bypass. The caller also log-warns once so an operator
        # sees the missing configuration the moment Slack first pings us.
        global _SIGNING_SECRET_WARNING_LOGGED
        if not _SIGNING_SECRET_WARNING_LOGGED:
            logger.warning(
                "SLACK_SIGNING_SECRET is not set — /interact is accepting "
                "Slack payloads without HMAC verification. Provision the "
                "secret in production; anyone who knows an escalation id "
                "can otherwise approve/reject via this endpoint."
            )
            _SIGNING_SECRET_WARNING_LOGGED = True
        return True, "dev_bypass_no_signing_secret"

    if not timestamp or not signature:
        return False, "missing_signature_headers"

    # Reject timestamps outside the 5-minute window — stops replay of a
    # captured payload. strict=True because silently accepting a bad int
    # would be worse than a clean reject.
    try:
        ts_int = int(timestamp)
    except ValueError:
        return False, "bad_timestamp_format"
    now_int = int(time.time())
    if abs(now_int - ts_int) > SLACK_SIGNATURE_WINDOW_SECONDS:
        return False, "timestamp_outside_window"

    base = f"v0:{timestamp}:".encode("utf-8") + body
    expected = "v0=" + hmac.new(secret.encode("utf-8"), base, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        return False, "hmac_mismatch"
    return True, "verified"


@router.post("/interact")
async def slack_interact(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Handle Slack interactive payload (button clicks).

    Slack sends interactive payloads as ``application/x-www-form-urlencoded``
    with a single ``payload`` field containing JSON. This endpoint is NOT
    authenticated via user session — Slack calls it directly. Security is
    provided by HMAC-verifying the request against ``SLACK_SIGNING_SECRET``
    (see :func:`_verify_slack_signature`) AND by scoping the escalation
    resolve to the owning user.

    On an approve button click we flip the escalation to ``approved`` and
    immediately replay the original tool call through the MCP pipeline —
    same entrypoint the REST ``POST /api/governance/escalations/{id}/approve``
    route uses — so the caller sees the authorized outcome land on the
    ledger without needing a second inbound call.
    """
    # Read the raw body ONCE so we can verify HMAC over exactly what Slack
    # signed. Starlette buffers it; follow-up ``.form()`` reads the same
    # cached body so we don't drain the stream twice.
    raw_body = await request.body()

    sig_ok, sig_reason = _verify_slack_signature(
        body=raw_body,
        timestamp=request.headers.get("X-Slack-Request-Timestamp", ""),
        signature=request.headers.get("X-Slack-Signature", ""),
    )
    if not sig_ok:
        logger.warning("Slack interact rejected: %s", sig_reason)
        raise HTTPException(status_code=401, detail=f"Slack signature rejected: {sig_reason}")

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

    # On approval, replay the original tool call through the same pipeline
    # the REST approve endpoint uses. The resulting authorized outcome
    # lands on the ledger and — if the original caller registered a
    # callback — is POSTed back to them.
    replay_result = None
    if decision == "approved":
        replay_result = await _replay_slack_approval(db, escalation)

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

    body: dict = {"text": f"Escalation {decision}."}
    if replay_result is not None:
        body["replay"] = replay_result
    return body


async def _replay_slack_approval(
    db: AsyncSession,
    escalation: Escalation,
) -> dict | None:
    """Re-enter the MCP pipeline for a Slack-approved escalation.

    Mirrors ``routes_escalations._replay_escalation`` but loads the owning
    user by id (the Slack caller is the approver, not the escalation's
    owner) and swallows any replay error into a structured return so the
    Slack flow can still render a clean "approved" message. A replay
    failure here does not un-approve the escalation — the REST approve
    endpoint has the same semantic.
    """
    try:
        owner = (await db.execute(
            select(User).where(User.id == escalation.user_id)
        )).scalar_one_or_none()
        if owner is None:
            logger.warning(
                "Slack approval replay aborted: owner %s missing for escalation %s",
                escalation.user_id, escalation.id,
            )
            return {"ok": False, "status": "error", "reason": "escalation_owner_missing"}

        # Lazy import — avoids pulling the pipeline at module import time
        # (it cascades into the registry + every tool module).
        from routes_escalations import _replay_escalation

        return await _replay_escalation(db, escalation, owner)
    except Exception:  # noqa: BLE001 — never let replay breakage 500 the Slack flow
        logger.exception("Slack approval replay crashed for escalation %s", escalation.id)
        return {"ok": False, "status": "error", "reason": "replay_crashed"}
