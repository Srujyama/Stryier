"""Telegram channel adapter — Bot-API send with inline-keyboard buttons.

Config shape::

    {"bot_token_enc": "<Fernet(bot_token)>",
     "chat_id": "-100...",
     "webhook_secret_enc": "<Fernet(random_secret)>"}

Each customer brings their own bot (from @BotFather) — we never run a
shared Stryda bot. The customer provides the bot token; we
Fernet-encrypt it at rest.

Signature verification
---------------------
Telegram's ``setWebhook`` supports a ``secret_token`` which it echoes
back as the ``X-Telegram-Bot-Api-Secret-Token`` header on every
incoming update. We generate that secret at channel-create time,
attach it via ``setWebhook``, and verify it on every inbound call.

Inline-keyboard button ``callback_data`` is
``"stryda:approve:<escalation_id>"`` / ``"stryda:deny:<escalation_id>"``.
Answer the ``callbackQuery`` with a short ack, then resume the
pipeline via the shared dispatch.
"""

from __future__ import annotations

import hmac
import json
import logging
from typing import Any

import httpx
from fastapi import Request

from channels.base import ChannelAdapter, InteractiveReply, register_adapter
from encryption import decrypt_value
from models import Escalation, EscalationChannel

logger = logging.getLogger(__name__)

_TIMEOUT = 15.0


class TelegramAdapter:
    kind = "telegram"
    supports_interactive = True

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str:
        bot_token = _get_secret(channel, "bot_token")
        chat_id = (channel.config or {}).get("chat_id")
        if not bot_token or not chat_id:
            raise ValueError("telegram channel missing bot_token or chat_id")

        text = _render_text(esc)
        buttons = {
            "inline_keyboard": [
                [
                    {
                        "text": "Approve",
                        "callback_data": f"stryda:approve:{esc.id}",
                    },
                    {
                        "text": "Deny",
                        "callback_data": f"stryda:deny:{esc.id}",
                    },
                ]
            ]
        }
        url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(
                url,
                json={
                    "chat_id": chat_id,
                    "text": text,
                    "parse_mode": "Markdown",
                    "reply_markup": buttons,
                },
            )
        if resp.status_code != 200:
            raise RuntimeError(
                f"telegram sendMessage returned {resp.status_code}: {resp.text[:200]}"
            )
        data = resp.json()
        if not data.get("ok"):
            raise RuntimeError(f"telegram API error: {data}")
        return str(data["result"]["message_id"])

    def verify_signature(self, request: Request, body: bytes) -> bool:
        expected = _get_secret_from_request_channel(request)
        header = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")
        if not expected or not header:
            return False
        return hmac.compare_digest(expected, header)

    async def parse_interactive_reply(
        self, body: bytes, headers: dict[str, str]
    ) -> InteractiveReply:
        payload = json.loads(body.decode("utf-8") or "{}")
        callback = payload.get("callback_query") or {}
        data = callback.get("data") or ""
        if not data.startswith("stryda:"):
            raise ValueError(f"unexpected telegram callback_data: {data!r}")
        _, action_word, escalation_id = data.split(":", 2)
        if action_word not in ("approve", "deny"):
            raise ValueError(f"unexpected telegram action {action_word}")
        user = callback.get("from") or {}
        approver = str(user.get("id") or user.get("username") or "telegram:unknown")
        return InteractiveReply(
            escalation_id=escalation_id,
            action=action_word,
            approver_identity=f"telegram:{approver}",
            raw_redacted={
                "update_id": payload.get("update_id"),
                "callback_query_id": callback.get("id"),
            },
        )

    async def send_test(self, channel: EscalationChannel) -> None:
        bot_token = _get_secret(channel, "bot_token")
        chat_id = (channel.config or {}).get("chat_id")
        if not bot_token or not chat_id:
            raise ValueError("telegram channel missing bot_token or chat_id")
        url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(
                url,
                json={"chat_id": chat_id, "text": "Stryda test notification 🎯"},
            )
        if resp.status_code != 200 or not resp.json().get("ok"):
            raise RuntimeError(f"telegram test failed: {resp.text[:200]}")


def _render_text(esc: Escalation) -> str:
    agent = esc.agent_name or esc.agent_id[:12]
    reason = esc.reason or "(no reason)"
    return (
        f"*Stryda approval needed*\n\n"
        f"Agent: `{agent}`\n"
        f"Action: `{esc.action_type}`\n"
        f"Reason: {reason}"
    )


def _get_secret(channel: EscalationChannel, field: str) -> str:
    cfg = channel.config or {}
    enc = cfg.get(f"{field}_enc") or ""
    if enc:
        return decrypt_value(enc)
    return cfg.get(field) or ""


def _get_secret_from_request_channel(request: Request) -> str:
    """Pull the channel's webhook secret out of request state.

    routes_channel_webhooks sets ``request.state.channel`` before
    dispatching to ``verify_signature``. Kept as a request-state read
    so this adapter doesn't know about DB sessions.
    """
    channel = getattr(request.state, "channel", None)
    if channel is None:
        return ""
    return _get_secret(channel, "webhook_secret")


register_adapter(TelegramAdapter())
