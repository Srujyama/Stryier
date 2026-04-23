"""SMS channel adapter — Twilio SMS, plain-text reply parsing.

Config shape::

    {"twilio_account_sid": "ACxxxx",
     "twilio_auth_token_enc": "<Fernet(auth_token)>",
     "from_number": "+14155551234",
     "to_number": "+15555550123",
     "webhook_secret_enc": "<Fernet(shared_secret)>"}

SMS has no structured replies. Outbound messages include a short code
``APPROVE <escalation_id>`` / ``DENY <escalation_id>`` that the
recipient texts back. The Twilio webhook verifies signature +
per-channel shared secret (same pattern as the WhatsApp adapter).

Why a short code instead of a numeric reply menu:
a random pending escalation's id is what makes the ACK unambiguous.
Accepting bare "APPROVE" would let a stale reply approve whatever is
currently pending. Requiring the id also makes the inbound payload
self-describing, not dependent on a last-active-message session.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
from urllib.parse import parse_qs

import httpx
from fastapi import Request

from channels.base import ChannelAdapter, InteractiveReply, register_adapter
from encryption import decrypt_value
from models import Escalation, EscalationChannel

logger = logging.getLogger(__name__)


class SmsAdapter:
    kind = "sms"
    supports_interactive = True  # via plain-text reply

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str:
        cfg = channel.config or {}
        sid = cfg.get("twilio_account_sid")
        auth = _get_secret(channel, "twilio_auth_token")
        from_ = cfg.get("from_number")
        to = cfg.get("to_number")
        if not all([sid, auth, from_, to]):
            raise ValueError("sms channel missing twilio creds")
        body = (
            f"Stryda: agent {(esc.agent_name or esc.agent_id[:12])} wants to "
            f"{esc.action_type}. Reply APPROVE {esc.id} or DENY {esc.id}."
        )
        url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                url,
                data={"From": from_, "To": to, "Body": body},
                auth=(sid, auth),
            )
        if resp.status_code >= 300:
            raise RuntimeError(
                f"twilio sms send returned {resp.status_code}: {resp.text[:200]}"
            )
        return str(resp.json().get("sid", ""))

    def verify_signature(self, request: Request, body: bytes) -> bool:
        channel = getattr(request.state, "channel", None)
        if channel is None:
            return False
        auth = _get_secret(channel, "twilio_auth_token")
        shared = _get_secret(channel, "webhook_secret")
        if not auth:
            return False
        url = str(request.url)
        form = parse_qs(body.decode("utf-8"), keep_blank_values=True)
        flat = sorted((k, v[0] if v else "") for k, v in form.items())
        basis = url + "".join(k + v for k, v in flat)
        expected = base64.b64encode(
            hmac.new(auth.encode("utf-8"), basis.encode("utf-8"), hashlib.sha1).digest()
        ).decode("ascii")
        provided = request.headers.get("X-Twilio-Signature", "")
        if not hmac.compare_digest(expected, provided):
            return False
        if shared:
            if request.query_params.get("secret") != shared:
                return False
        return True

    async def parse_interactive_reply(
        self, body: bytes, headers: dict[str, str]
    ) -> InteractiveReply:
        form = parse_qs(body.decode("utf-8"))
        text = (form.get("Body") or [""])[0].strip()
        sender = (form.get("From") or [""])[0]
        upper = text.upper()
        action = None
        escalation_id = ""
        if upper.startswith("APPROVE "):
            action = "approve"
            escalation_id = text[len("APPROVE "):].strip()
        elif upper.startswith("DENY "):
            action = "deny"
            escalation_id = text[len("DENY "):].strip()
        if action is None or not escalation_id:
            raise ValueError(f"sms reply must be 'APPROVE <id>' or 'DENY <id>', got: {text!r}")
        return InteractiveReply(
            escalation_id=escalation_id,
            action=action,
            approver_identity=f"sms:{sender}",
            raw_redacted={"MessageSid": (form.get("MessageSid") or [""])[0]},
        )

    async def send_test(self, channel: EscalationChannel) -> None:
        cfg = channel.config or {}
        sid = cfg.get("twilio_account_sid")
        auth = _get_secret(channel, "twilio_auth_token")
        from_ = cfg.get("from_number")
        to = cfg.get("to_number")
        if not all([sid, auth, from_, to]):
            raise ValueError("sms channel missing twilio creds")
        url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                url,
                data={"From": from_, "To": to, "Body": "Stryda SMS test OK"},
                auth=(sid, auth),
            )
        if resp.status_code >= 300:
            raise RuntimeError(f"sms test failed: {resp.status_code} {resp.text[:200]}")


def _get_secret(channel: EscalationChannel, field: str) -> str:
    cfg = channel.config or {}
    enc = cfg.get(f"{field}_enc") or ""
    if enc:
        try:
            return decrypt_value(enc)
        except Exception:
            return enc
    return cfg.get(field) or ""


register_adapter(SmsAdapter())
