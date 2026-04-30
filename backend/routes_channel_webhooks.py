"""Inbound interactive-reply endpoints for every channel kind.

Endpoints
---------
``POST /api/governance/channels/telegram/webhook/{channel_id}``
``POST /api/governance/channels/whatsapp/webhook/{channel_id}``
``POST /api/governance/channels/sms/webhook/{channel_id}``
``POST /api/governance/channels/discord/webhook/{channel_id}``
``GET  /api/governance/channels/email/decide?token=…``

All routes resolve ``channel_id`` first, stash the
``EscalationChannel`` on ``request.state.channel`` so the adapter's
``verify_signature`` can read any per-channel secret, then call:

1. ``adapter.verify_signature(request, body)``
2. ``adapter.parse_interactive_reply(body, headers)``
3. ``channels.dispatch.resume_from_channel_reply``

The resume helper re-enters ``routes_escalations._replay_escalation``
which uses the pipeline's existing idempotency key — so "exactly one
execution" holds regardless of how many channels received the
escalation or how many times the user clicks approve.

Slack lives in ``backend/routes_slack.py::/interact`` — legacy path
kept for backward compatibility; new Slack channels reuse that route
via the channel router's URL. No duplication.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from channels.base import UnauthorizedApproverError, get_adapter
from channels.dispatch import resume_from_channel_reply
from channels.magic_link import verify_token
from database import get_db
from models import EscalationChannel, Escalation, User
from rate_limit import rate_limit

# Public webhook ingress — no auth, signature-verified inside _handle_inbound.
# Cap per IP to keep an attacker from burning CPU on signature verification.
_INBOUND_LIMIT = Depends(rate_limit("channel_webhook_inbound", 120, 60))
_DECIDE_LIMIT = Depends(rate_limit("channel_webhook_decide", 60, 60))

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/channels", tags=["governance-channel-webhooks"])


async def _load_channel_or_404(
    db: AsyncSession, channel_id: str, kind: str
) -> EscalationChannel:
    channel = (await db.execute(
        select(EscalationChannel).where(
            EscalationChannel.id == channel_id,
            EscalationChannel.kind == kind,
        )
    )).scalar_one_or_none()
    if channel is None:
        raise HTTPException(status_code=404, detail=f"{kind} channel not found")
    if not channel.active:
        raise HTTPException(status_code=404, detail=f"{kind} channel is not active")
    return channel


async def _handle_inbound(
    kind: str,
    channel_id: str,
    request: Request,
    db: AsyncSession,
) -> dict:
    channel = await _load_channel_or_404(db, channel_id, kind)
    request.state.channel = channel

    body = await request.body()
    adapter = get_adapter(kind)
    if not adapter.verify_signature(request, body):
        logger.warning("%s channel %s signature rejected", kind, channel_id)
        raise HTTPException(status_code=401, detail="Signature rejected")

    try:
        reply = await adapter.parse_interactive_reply(body, dict(request.headers))
    except Exception as e:
        logger.warning("%s channel %s parse failed: %s", kind, channel_id, e)
        raise HTTPException(status_code=400, detail=f"Cannot parse {kind} reply: {e}")

    try:
        return await resume_from_channel_reply(db, channel, reply)
    except UnauthorizedApproverError as e:
        # Ephemeral "not authorized" — 403 (not 401, the signature was
        # valid). The frontend + adapter are responsible for returning
        # an ephemeral message to the provider when present.
        raise HTTPException(status_code=403, detail=str(e))


@router.post("/telegram/webhook/{channel_id}", dependencies=[_INBOUND_LIMIT])
async def telegram_inbound(
    channel_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    result = await _handle_inbound("telegram", channel_id, request, db)
    # Telegram's Bot API expects a 200; send a minimal ack.
    return JSONResponse({"ok": True, **result})


@router.post("/whatsapp/webhook/{channel_id}", dependencies=[_INBOUND_LIMIT])
async def whatsapp_inbound(
    channel_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    result = await _handle_inbound("whatsapp", channel_id, request, db)
    # Twilio expects a TwiML response or empty 200; a plain ack is fine.
    return PlainTextResponse("<Response></Response>", media_type="application/xml")


@router.post("/sms/webhook/{channel_id}", dependencies=[_INBOUND_LIMIT])
async def sms_inbound(
    channel_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    result = await _handle_inbound("sms", channel_id, request, db)
    return PlainTextResponse("<Response></Response>", media_type="application/xml")


@router.post("/discord/webhook/{channel_id}", dependencies=[_INBOUND_LIMIT])
async def discord_inbound(
    channel_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    # Discord sends a PING {"type": 1} to verify the endpoint; we
    # must respond {"type": 1} without going through the full parse.
    body = await request.body()
    try:
        import json

        parsed = json.loads(body.decode("utf-8") or "{}")
        if parsed.get("type") == 1:
            # Still verify signature on pings — Discord does this
            # specifically to test that we do.
            channel = await _load_channel_or_404(db, channel_id, "discord")
            request.state.channel = channel
            adapter = get_adapter("discord")
            if not adapter.verify_signature(request, body):
                raise HTTPException(status_code=401, detail="Signature rejected")
            return JSONResponse({"type": 1})
    except HTTPException:
        raise
    except Exception:
        pass

    result = await _handle_inbound("discord", channel_id, request, db)
    # Discord expects {"type": 4, "data": {"content": "..."}} or similar;
    # an UPDATE_MESSAGE (type 7) keeps the UI tight.
    content = (
        "Approved ✅" if result.get("status") == "approved"
        else "Denied 🛑" if result.get("status") == "rejected"
        else "Already resolved"
    )
    return JSONResponse({"type": 7, "data": {"content": content, "components": []}})


@router.get("/email/decide", dependencies=[_DECIDE_LIMIT])
async def email_decide(
    token: str,
    db: AsyncSession = Depends(get_db),
):
    """GET endpoint the Approve / Deny email links hit.

    The token is an HMAC-signed magic link (see ``channels/magic_link.py``).
    Single-use: the channel_message state machine refuses a second
    ``"sent" → "replied"`` transition.
    """
    payload = verify_token(token)
    if payload is None:
        return HTMLResponse(
            _result_html("Link invalid or expired", "This link is invalid or has expired. "
                         "Approve / deny the escalation from the Stryda app instead."),
            status_code=400,
        )

    # Resolve the channel directly; magic-link tokens embed channel_id.
    channel = (await db.execute(
        select(EscalationChannel).where(
            EscalationChannel.id == payload.channel_id,
            EscalationChannel.active.is_(True),
        )
    )).scalar_one_or_none()
    if channel is None:
        return HTMLResponse(
            _result_html("Channel no longer active",
                         "The channel that sent this email has been deleted or paused."),
            status_code=404,
        )

    # Resolve escalation for the greeting; not strictly required but
    # lets us pre-validate the tenant match before dispatch.
    esc = (await db.execute(
        select(Escalation).where(
            Escalation.id == payload.escalation_id,
            Escalation.user_id == channel.user_id,
        )
    )).scalar_one_or_none()
    if esc is None:
        return HTMLResponse(
            _result_html("Escalation not found", "This approval link points at an "
                         "escalation that no longer exists."),
            status_code=404,
        )

    from channels.base import InteractiveReply

    # Email approvers don't carry a stable identity from the GET, so
    # we mark them with the channel's configured 'to' address.
    approver = (channel.config or {}).get("to", "email:unknown")
    reply = InteractiveReply(
        escalation_id=payload.escalation_id,
        action=payload.action,
        approver_identity=f"email:{approver}",
        raw_redacted={"via": "magic_link"},
    )
    try:
        result = await resume_from_channel_reply(db, channel, reply)
    except UnauthorizedApproverError:
        return HTMLResponse(
            _result_html("Not authorized",
                         f"{approver} is not in this channel's approver list."),
            status_code=403,
        )

    status = result.get("status", "unknown")
    headline = (
        "Approved" if status == "approved"
        else "Denied" if status == "rejected"
        else "Already resolved" if status == "already_resolved"
        else "Decision recorded"
    )
    body_text = (
        "The escalation has been approved and the pipeline resumed."
        if status == "approved"
        else "The escalation has been denied and the pipeline will not proceed."
        if status == "rejected"
        else "This escalation was already decided from another channel."
    )
    return HTMLResponse(_result_html(headline, body_text))


def _result_html(title: str, body: str) -> str:
    return f"""
<!doctype html>
<html><head><meta charset="utf-8"><title>{title} — Stryda</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{{font-family:-apple-system,sans-serif;background:#f9fafb;color:#111;margin:0;padding:48px 16px}}
.card{{max-width:480px;margin:0 auto;background:white;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,.08)}}
h1{{margin-top:0;font-size:22px}}
p{{color:#374151;line-height:1.6}}
a{{color:#3b82f6}}
</style></head><body>
<div class="card">
  <h1>{title}</h1>
  <p>{body}</p>
  <p><a href="https://stryda.ai/approvals">Open Stryda</a></p>
</div></body></html>
"""
