"""Slack channel adapter — wraps the existing slack_integration module.

Config shape::

    {"webhook_url": "https://hooks.slack.com/services/T.../B.../xxxx",
     "channel": "#ai-ops"}

``webhook_url`` is Fernet-encrypted at write time by
``routes_channels.create_channel`` so a DB dump doesn't leak the URL.
We decrypt on send.

The existing ``backend/routes_slack.py::/interact`` endpoint still
handles interactive button clicks for legacy ``SlackConfig`` rows
(pre-2026-04-23 signups) AND the new ``EscalationChannel`` rows — the
resolved escalation_id is the same, and the resume path is the same
``_replay_escalation`` helper. This adapter therefore only implements
the outbound half + provides the signature-verification helper re-used
by the new ``routes_channel_webhooks`` module.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import time

from fastapi import Request

from channels.base import ChannelAdapter, InteractiveReply, register_adapter
from encryption import decrypt_value
from models import Escalation, EscalationChannel
from slack_integration import send_escalation_to_slack, send_test_message

logger = logging.getLogger(__name__)

_SLACK_SIG_WINDOW = 60 * 5


def _signing_secret() -> str:
    return (os.getenv("SLACK_SIGNING_SECRET") or "").strip()


class SlackAdapter:
    kind = "slack"
    supports_interactive = True

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str:
        config = channel.config or {}
        webhook_url = _decrypt_if_needed(config.get("webhook_url_enc") or config.get("webhook_url") or "")
        if not webhook_url:
            raise ValueError("slack channel has no webhook_url configured")

        ok = await send_escalation_to_slack(
            escalation_id=esc.id,
            agent_name=esc.agent_name or esc.agent_id,
            action_type=esc.action_type,
            action_detail=esc.action_detail or {},
            reason=esc.reason or "",
            cost_usd=0.0,
            webhook_url=webhook_url,
        )
        if not ok:
            raise RuntimeError("slack webhook post failed")
        # Slack incoming webhooks return "ok" with no message id; use
        # a synthetic id composed of (escalation_id, timestamp) for
        # dedup purposes on the inbound side.
        return f"slack:{esc.id}:{int(time.time())}"

    def verify_signature(self, request: Request, body: bytes) -> bool:
        secret = _signing_secret()
        if not secret:
            # Dev-mode bypass — routes_slack already warns about this.
            return True
        ts = request.headers.get("X-Slack-Request-Timestamp", "")
        sig = request.headers.get("X-Slack-Signature", "")
        try:
            ts_int = int(ts)
        except ValueError:
            return False
        if abs(int(time.time()) - ts_int) > _SLACK_SIG_WINDOW:
            return False
        base = f"v0:{ts}:".encode("utf-8") + body
        expected = "v0=" + hmac.new(secret.encode("utf-8"), base, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, sig)

    async def parse_interactive_reply(
        self, body: bytes, headers: dict[str, str]
    ) -> InteractiveReply:
        # Slack posts application/x-www-form-urlencoded with a single
        # "payload" field; decode the body once.
        from urllib.parse import parse_qs

        form = parse_qs(body.decode("utf-8"))
        payload_str = (form.get("payload") or [""])[0]
        payload = json.loads(payload_str)

        actions = payload.get("actions") or []
        if not actions:
            raise ValueError("slack interact payload has no actions")
        action = actions[0]
        action_id = action.get("action_id") or ""
        escalation_id = action.get("value") or ""
        if not escalation_id or action_id not in ("escalation_approve", "escalation_reject"):
            raise ValueError(f"unexpected slack action {action_id}/{escalation_id}")
        approver = (payload.get("user") or {}).get("username") or (payload.get("user") or {}).get("id", "")

        return InteractiveReply(
            escalation_id=escalation_id,
            action="approve" if action_id == "escalation_approve" else "deny",
            approver_identity=f"slack:{approver}" if approver else "slack:unknown",
            raw_redacted={
                "channel": (payload.get("channel") or {}).get("name"),
                "team": (payload.get("team") or {}).get("domain"),
            },
        )

    async def send_test(self, channel: EscalationChannel) -> None:
        config = channel.config or {}
        webhook_url = _decrypt_if_needed(
            config.get("webhook_url_enc") or config.get("webhook_url") or ""
        )
        if not webhook_url:
            raise ValueError("slack channel has no webhook_url configured")
        ok = await send_test_message(webhook_url)
        if not ok:
            raise RuntimeError("slack test send failed")


def _decrypt_if_needed(value: str) -> str:
    """Decrypt a Fernet blob; pass through plaintext for dev mode."""
    if not value:
        return ""
    # Fernet ciphertext always starts with 'gAAAA' after base64-encoding.
    if value.startswith("gAAAA"):
        try:
            return decrypt_value(value)
        except Exception:
            logger.warning("Slack webhook decryption failed; treating as plaintext.")
            return value
    return value


register_adapter(SlackAdapter())
