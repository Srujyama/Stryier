"""Email escalation channel — signed magic-link Approve / Deny.

Config shape::

    {"to": "ops@example.com", "public_base_url": "https://stryda.ai"}

``public_base_url`` is stored on the row (not globally) so teams using
a white-label domain see their own brand in the approval link.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import Request

import email_service
from channels.base import ChannelAdapter, InteractiveReply, register_adapter
from channels.magic_link import make_token
from models import Escalation, EscalationChannel

logger = logging.getLogger(__name__)


class EmailAdapter:
    kind = "email"
    supports_interactive = True  # via signed magic link

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str:
        config = channel.config or {}
        to_addr = (config.get("to") or "").strip()
        if not to_addr:
            raise ValueError("email channel has no 'to' address configured")

        base_url = (
            config.get("public_base_url")
            or "https://stryda.ai"
        ).rstrip("/")

        approve_token = make_token(
            escalation_id=esc.id, action="approve", channel_id=channel.id
        )
        deny_token = make_token(
            escalation_id=esc.id, action="deny", channel_id=channel.id
        )
        approve_url = f"{base_url}/api/governance/channels/email/decide?token={approve_token}"
        deny_url = f"{base_url}/api/governance/channels/email/decide?token={deny_token}"

        subject = f"[Stryda] Approval needed — {esc.agent_name or esc.agent_id[:8]}"
        html = _render_email_html(
            agent_name=esc.agent_name or esc.agent_id,
            action_type=esc.action_type,
            reason=esc.reason,
            approve_url=approve_url,
            deny_url=deny_url,
        )
        text = (
            f"Stryda: the {esc.agent_name or esc.agent_id} agent asked to "
            f"{esc.action_type}. Reason: {esc.reason or '(no reason)'}.\n\n"
            f"Approve: {approve_url}\nDeny:    {deny_url}\n"
        )

        result = await email_service.send_email_resend(
            to=[to_addr], subject=subject, html=html, text=text
        )
        if result.get("error"):
            raise RuntimeError(f"email send failed: {result['error']}")
        return str(result.get("id") or "")

    def verify_signature(self, request: Request, body: bytes) -> bool:
        # Magic-link verification happens in the route handler; the
        # HTTP request itself has no HMAC header (GET with a signed
        # ?token=…) so we return True here and defer to the token.
        return True

    async def parse_interactive_reply(
        self, body: bytes, headers: dict[str, str]
    ) -> InteractiveReply:
        # The email flow's "reply" is a GET to /decide?token=…; routes
        # parse it directly and don't call this. Implemented for
        # interface symmetry.
        raise NotImplementedError("email replies flow through /decide?token=")

    async def send_test(self, channel: EscalationChannel) -> None:
        config = channel.config or {}
        to_addr = (config.get("to") or "").strip()
        if not to_addr:
            raise ValueError("email channel has no 'to' address configured")
        result = await email_service.send_email_resend(
            to=[to_addr],
            subject="Stryda — test notification",
            html=(
                "<p>This is a test message from your Stryda escalation "
                "channel. If you received this, inbound notifications "
                "are wired up correctly.</p>"
            ),
            text="Stryda test notification: inbound notifications are wired up correctly.",
        )
        if result.get("error"):
            raise RuntimeError(f"email test send failed: {result['error']}")


def _render_email_html(
    *,
    agent_name: str,
    action_type: str,
    reason: str,
    approve_url: str,
    deny_url: str,
) -> str:
    return f"""
<div style="font-family: -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #111827;">Approval needed</h2>
  <p style="color: #374151; line-height: 1.6;">
    The <strong>{agent_name}</strong> agent is asking to
    <code>{action_type}</code> and was paused for review.
  </p>
  <p style="color: #6b7280; line-height: 1.6;">
    Reason: {reason or "no reason provided"}
  </p>
  <p style="margin-top: 24px;">
    <a href="{approve_url}" style="background: #059669; color: white; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 500; margin-right: 12px;">Approve</a>
    <a href="{deny_url}" style="background: #dc2626; color: white; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 500;">Deny</a>
  </p>
  <p style="margin-top: 32px; font-size: 12px; color: #9ca3af;">
    Single-use links, valid for 7 days. Delivered by Stryda.
  </p>
</div>
"""


register_adapter(EmailAdapter())
