"""Escalation fan-out + approval resume helpers.

``dispatch_escalation`` is called from the MCP pipeline's escalation
creation path. It fans out to every matching channel for the user
without blocking the pipeline — channel failures log and are retried
by the worker, they never surface to the agent.

``resume_from_channel_reply`` is the inbound-reply path:
1. Look up the channel message by ``external_message_id`` (where
   available) so interactive replies map cleanly to the originating
   escalation.
2. Check the approver is in ``channel.approver_user_ids`` (when the
   list is non-empty).
3. Mutate ``ChannelMessage.state`` to ``"replied"`` *only if* it's
   currently ``"sent"`` — a second reply for the same message is a
   no-op.
4. Call ``routes_escalations._replay_escalation`` with the escalation
   + approver user so the pipeline re-enters through the same
   idempotency path the REST approve endpoint uses.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from channels.base import (
    InteractiveReply,
    UnauthorizedApproverError,
    get_adapter,
)
from models import (
    EscalationChannel,
    EscalationChannelMessage,
    Escalation,
    User,
    new_id,
)

logger = logging.getLogger(__name__)


async def dispatch_escalation(
    db: AsyncSession, escalation: Escalation, severity: str = "medium"
) -> list[dict[str, Any]]:
    """Fan out a new escalation to every matching channel.

    ``severity`` is used for the severity-filter check. Channels with
    an empty ``severity_filters`` list receive everything.

    Returns a per-channel result list so callers can log which
    channels fired and which errored, but swallows exceptions so a
    broken channel never propagates into the MCP pipeline.
    """
    result = await db.execute(
        select(EscalationChannel).where(
            EscalationChannel.user_id == escalation.user_id,
            EscalationChannel.active.is_(True),
        )
    )
    channels = result.scalars().all()
    outcomes: list[dict[str, Any]] = []
    for channel in channels:
        filters = channel.severity_filters or []
        if filters and severity not in filters:
            outcomes.append(
                {"channel_id": channel.id, "kind": channel.kind, "skipped": "severity_filter"}
            )
            continue

        try:
            adapter = get_adapter(channel.kind)
        except KeyError:
            logger.warning("unknown channel kind %s; skipping channel %s", channel.kind, channel.id)
            outcomes.append(
                {"channel_id": channel.id, "kind": channel.kind, "skipped": "unknown_kind"}
            )
            continue

        try:
            external_id = await adapter.send_escalation(channel, escalation)
            state = "sent"
        except Exception as e:  # noqa: BLE001 — fan-out must not crash pipeline
            logger.warning(
                "channel send failed (%s/%s): %s", channel.kind, channel.id, e
            )
            external_id = ""
            state = "failed"

        db.add(
            EscalationChannelMessage(
                id=new_id(),
                channel_id=channel.id,
                escalation_id=escalation.id,
                external_message_id=external_id,
                state=state,
                reply_payload_redacted={} if state == "sent" else {"error": "send_failed"},
            )
        )
        outcomes.append(
            {"channel_id": channel.id, "kind": channel.kind, "state": state}
        )
    await db.commit()
    return outcomes


async def resume_from_channel_reply(
    db: AsyncSession,
    channel: EscalationChannel,
    reply: InteractiveReply,
) -> dict[str, Any]:
    """Apply an inbound interactive reply and replay the pipeline.

    Returns the same shape ``routes_escalations._replay_escalation``
    returns, plus a ``channel_message`` key for observability.
    """
    if channel.approver_user_ids:
        if reply.approver_identity not in channel.approver_user_ids:
            raise UnauthorizedApproverError(
                f"{reply.approver_identity} is not an authorized approver"
            )

    # Resolve the escalation (scoped to the channel's owner so a
    # cross-tenant id doesn't leak).
    esc_row = (await db.execute(
        select(Escalation).where(
            Escalation.id == reply.escalation_id,
            Escalation.user_id == channel.user_id,
        )
    )).scalar_one_or_none()
    if esc_row is None:
        return {
            "ok": False,
            "status": "error",
            "reason": "escalation_not_found_or_cross_tenant",
        }

    # Mutate the ChannelMessage state to 'replied' only if it was 'sent'.
    # This is how we enforce single-reply per channel message even when
    # the user clicks the button twice.
    now = datetime.now(timezone.utc)
    cas = await db.execute(
        update(EscalationChannelMessage)
        .where(
            EscalationChannelMessage.channel_id == channel.id,
            EscalationChannelMessage.escalation_id == reply.escalation_id,
            EscalationChannelMessage.state == "sent",
        )
        .values(
            state="replied",
            replied_at=now,
            reply_payload_redacted=dict(reply.raw_redacted),
        )
    )
    channel_message_claimed = cas.rowcount > 0

    if not channel_message_claimed:
        # Already replied from this channel — still let the escalation's
        # own status machine decide. If it's already resolved, the
        # escalation route will idempotently report the current state;
        # if it's pending but another channel already replied, the CAS
        # inside _replay_escalation dedups anyway.
        logger.info(
            "channel %s already had a reply recorded for escalation %s; "
            "escalation status is authoritative",
            channel.id, reply.escalation_id,
        )

    # If the reply is a deny, route through the escalations reject path
    # so the status machine flips to ``rejected`` — that's what the
    # /api/governance/escalations/<id>/reject endpoint does.
    if reply.action == "deny":
        await db.execute(
            update(Escalation)
            .where(
                Escalation.id == reply.escalation_id,
                Escalation.user_id == channel.user_id,
                Escalation.status.in_(("pending", "partially_approved")),
            )
            .values(
                status="rejected",
                decided_by=reply.approver_identity,
                decided_at=now,
                decision_notes=f"Denied via {channel.kind}",
            )
        )
        await db.commit()
        return {"ok": True, "status": "rejected"}

    # Approve path — go through the existing replay helper so the
    # pipeline's idempotency key enforces "exactly one execution".
    owner = (await db.execute(
        select(User).where(User.id == channel.user_id)
    )).scalar_one_or_none()
    if owner is None:
        return {"ok": False, "status": "error", "reason": "owner_missing"}

    # Mark the escalation approved via atomic CAS first — mirrors the
    # REST /approve handler so we never double-flip.
    cas2 = await db.execute(
        update(Escalation)
        .where(
            Escalation.id == reply.escalation_id,
            Escalation.user_id == channel.user_id,
            Escalation.status.in_(("pending", "partially_approved")),
        )
        .values(
            status="approved",
            decided_by=reply.approver_identity,
            decided_at=now,
            decision_notes=f"Approved via {channel.kind}",
        )
    )
    if cas2.rowcount == 0:
        await db.commit()
        return {"ok": True, "status": "already_resolved"}
    await db.commit()
    await db.refresh(esc_row)

    # Lazy import to avoid pulling mcp.pipeline at module import time.
    from routes_escalations import _replay_escalation

    replay = await _replay_escalation(db, esc_row, owner)
    return {"ok": True, "status": "approved", "replay": replay}
