"""Discord channel adapter — incoming webhook outbound.

Config shape::

    {"webhook_url_enc": "<Fernet(discord_webhook_url)>",
     "app_public_key": "<ed25519_hex>",       # set only if the user
     "application_id": "<app_id>"}             # also installed a bot

If ``app_public_key`` is set, interactive buttons are supported via a
Discord application + the ``/api/governance/channels/discord/webhook``
Interactions endpoint. Without it, we ship outbound-only (no buttons)
— the approval still lands in Discord as a message with a magic link
to the Stryda SPA.

Signature verification
----------------------
Discord signs Interaction payloads with ed25519 over
``timestamp + body``. The ``X-Signature-Ed25519`` header carries the
signature; ``X-Signature-Timestamp`` carries the timestamp. We verify
with PyNaCl.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from urllib.parse import urlparse

import httpx
from fastapi import Request

from callback_client import CallbackUrlError, validate_callback_url
from channels.base import ChannelAdapter, InteractiveReply, register_adapter
from channels.magic_link import make_token
from encryption import decrypt_value
from models import Escalation, EscalationChannel

# Discord webhooks always live on these hosts. Pinning to the vendor
# domain blocks the entire SSRF class — even if the user types
# ``http://127.0.0.1/discord-look-alike``, we reject before sending.
_DISCORD_HOSTS = {"discord.com", "discordapp.com", "ptb.discord.com", "canary.discord.com"}


def _assert_discord_host(url: str) -> None:
    try:
        validate_callback_url(url)
    except CallbackUrlError as e:
        raise ValueError(f"discord webhook url rejected: {e}")
    host = (urlparse(url).hostname or "").lower()
    if host not in _DISCORD_HOSTS:
        raise ValueError(
            f"discord webhook host '{host}' is not a recognized discord domain"
        )

logger = logging.getLogger(__name__)

DISCORD_INTERACTION_PING = 1
DISCORD_INTERACTION_MSG_COMPONENT = 3


class DiscordAdapter:
    kind = "discord"
    supports_interactive = True  # via optional bot install

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str:
        cfg = channel.config or {}
        webhook_url = _decrypt(cfg.get("webhook_url_enc") or cfg.get("webhook_url") or "")
        if not webhook_url:
            raise ValueError("discord channel missing webhook_url")
        base_url = (cfg.get("public_base_url") or "https://stryda.ai").rstrip("/")

        content = (
            f"**Stryda approval needed**\n"
            f"Agent: `{esc.agent_name or esc.agent_id[:12]}`\n"
            f"Action: `{esc.action_type}`\n"
            f"Reason: {esc.reason or '(no reason)'}"
        )

        # If the user installed the bot we can render action-row buttons.
        # Without an app_public_key we fall back to magic-link fields in
        # an embed — still clickable.
        if cfg.get("app_public_key"):
            components = [
                {
                    "type": 1,  # Action Row
                    "components": [
                        {
                            "type": 2,
                            "style": 3,  # Success
                            "label": "Approve",
                            "custom_id": f"stryda:approve:{esc.id}",
                        },
                        {
                            "type": 2,
                            "style": 4,  # Danger
                            "label": "Deny",
                            "custom_id": f"stryda:deny:{esc.id}",
                        },
                    ],
                }
            ]
            payload = {"content": content, "components": components}
        else:
            approve_token = make_token(
                escalation_id=esc.id, action="approve", channel_id=channel.id
            )
            deny_token = make_token(
                escalation_id=esc.id, action="deny", channel_id=channel.id
            )
            embed = {
                "title": "Approval needed",
                "description": content,
                "fields": [
                    {
                        "name": "Approve",
                        "value": f"[Approve]({base_url}/api/governance/channels/email/decide?token={approve_token})",
                        "inline": True,
                    },
                    {
                        "name": "Deny",
                        "value": f"[Deny]({base_url}/api/governance/channels/email/decide?token={deny_token})",
                        "inline": True,
                    },
                ],
            }
            payload = {"embeds": [embed]}

        _assert_discord_host(webhook_url)
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
            resp = await client.post(f"{webhook_url}?wait=true", json=payload)
        if resp.status_code >= 300:
            raise RuntimeError(
                f"discord webhook returned {resp.status_code}: {resp.text[:200]}"
            )
        data = resp.json() if resp.text else {}
        return str(data.get("id") or f"discord:{esc.id}")

    def verify_signature(self, request: Request, body: bytes) -> bool:
        channel = getattr(request.state, "channel", None)
        if channel is None:
            return False
        public_key = (channel.config or {}).get("app_public_key") or ""
        if not public_key:
            # Outbound-only install — no inbound expected. Refuse
            # interactive calls so a rogue POST can't masquerade.
            return False
        timestamp = request.headers.get("X-Signature-Timestamp", "")
        signature = request.headers.get("X-Signature-Ed25519", "")
        if not timestamp or not signature:
            return False
        try:
            from nacl.exceptions import BadSignatureError
            from nacl.signing import VerifyKey

            verify_key = VerifyKey(bytes.fromhex(public_key))
            verify_key.verify(
                (timestamp + body.decode("utf-8")).encode("utf-8"),
                bytes.fromhex(signature),
            )
            return True
        except (BadSignatureError, ValueError):
            return False
        except Exception:
            logger.exception("discord ed25519 verify failed unexpectedly")
            return False

    async def parse_interactive_reply(
        self, body: bytes, headers: dict[str, str]
    ) -> InteractiveReply:
        payload = json.loads(body.decode("utf-8") or "{}")
        kind = payload.get("type")
        if kind == DISCORD_INTERACTION_PING:
            # Caller should detect this and respond with {"type": 1}.
            raise ValueError("ping interaction — respond with pong at route level")
        if kind != DISCORD_INTERACTION_MSG_COMPONENT:
            raise ValueError(f"unhandled discord interaction type: {kind}")
        data = payload.get("data") or {}
        custom_id = data.get("custom_id") or ""
        if not custom_id.startswith("stryda:"):
            raise ValueError(f"unexpected discord custom_id: {custom_id!r}")
        _, action_word, escalation_id = custom_id.split(":", 2)
        if action_word not in ("approve", "deny"):
            raise ValueError(f"unexpected discord action {action_word}")
        member = payload.get("member") or {}
        user = member.get("user") or payload.get("user") or {}
        approver = str(user.get("id") or user.get("username") or "discord:unknown")
        return InteractiveReply(
            escalation_id=escalation_id,
            action=action_word,
            approver_identity=f"discord:{approver}",
            raw_redacted={
                "guild_id": payload.get("guild_id"),
                "channel_id": payload.get("channel_id"),
            },
        )

    async def send_test(self, channel: EscalationChannel) -> None:
        cfg = channel.config or {}
        webhook_url = _decrypt(cfg.get("webhook_url_enc") or cfg.get("webhook_url") or "")
        if not webhook_url:
            raise ValueError("discord channel missing webhook_url")
        _assert_discord_host(webhook_url)
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            resp = await client.post(
                webhook_url, json={"content": "Stryda test notification ✅"}
            )
        if resp.status_code >= 300:
            raise RuntimeError(f"discord test failed: {resp.status_code}")


def _decrypt(value: str) -> str:
    if not value:
        return ""
    if value.startswith("gAAAA"):
        try:
            return decrypt_value(value)
        except Exception:
            logger.warning("discord webhook decrypt failed; treating as plaintext")
    return value


register_adapter(DiscordAdapter())
