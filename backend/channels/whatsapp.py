"""WhatsApp channel adapter — Twilio WhatsApp Business.

Config shape::

    {"twilio_account_sid": "ACxxxx",
     "twilio_auth_token_enc": "<Fernet(auth_token)>",
     "from_number": "whatsapp:+14155238886",
     "to_number": "whatsapp:+15555550123",
     "approval_template_sid": "HX...",  # optional pre-approved template
     "webhook_secret_enc": "<Fernet(shared_secret)>"}

Outbound interactive approval uses a WhatsApp template message with
two quick-reply buttons (``Approve`` / ``Deny``). Twilio relays the
user's button tap back as an inbound message whose ``ButtonPayload``
is set to whichever button label fired; we parse that field.

Signature verification
----------------------
Twilio signs every webhook with ``X-Twilio-Signature``. The expected
signature is base64-HMAC-SHA1 over ``url`` + sorted form-encoded
parameters. We verify against the channel's auth token. Additionally
we require the shared ``webhook_secret`` in the URL query string so a
leaked auth token alone can't replay payloads.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
from typing import Any
from urllib.parse import parse_qs, urlencode

import httpx
from fastapi import Request

from channels.base import ChannelAdapter, InteractiveReply, register_adapter
from encryption import decrypt_value
from models import Escalation, EscalationChannel

logger = logging.getLogger(__name__)


class WhatsAppAdapter:
    kind = "whatsapp"
    supports_interactive = True

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str:
        cfg = channel.config or {}
        sid = cfg.get("twilio_account_sid")
        auth = _get_secret(channel, "twilio_auth_token")
        from_ = cfg.get("from_number")
        to = cfg.get("to_number")
        if not all([sid, auth, from_, to]):
            raise ValueError("whatsapp channel missing twilio creds or numbers")

        body = _render_body(esc)
        # If the user has a pre-approved template SID, use it so the
        # message can reach a non-session user. Otherwise fall back to
        # a plain text message (only works inside the 24h session
        # window).
        template_sid = cfg.get("approval_template_sid")
        form: dict[str, Any] = {"From": from_, "To": to, "Body": body}
        if template_sid:
            form = {
                "From": from_,
                "To": to,
                "ContentSid": template_sid,
                "ContentVariables": '{"1": "' + (esc.agent_name or esc.agent_id[:12]) +
                '", "2": "' + esc.action_type + '", "3": "' + esc.id + '"}',
            }

        url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
        auth_tuple = (sid, auth)
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, data=form, auth=auth_tuple)
        if resp.status_code >= 300:
            raise RuntimeError(
                f"twilio whatsapp send returned {resp.status_code}: {resp.text[:200]}"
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

        # Twilio's signing basis is the full request URL + sorted
        # form params concatenated as key+value.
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
            # Also require the per-channel shared secret in ?secret= so
            # a leaked auth token alone cannot drive the endpoint.
            if request.query_params.get("secret") != shared:
                return False
        return True

    async def parse_interactive_reply(
        self, body: bytes, headers: dict[str, str]
    ) -> InteractiveReply:
        form = parse_qs(body.decode("utf-8"))

        def _first(key: str) -> str:
            val = form.get(key) or []
            return val[0] if val else ""

        # Twilio sends ButtonPayload for quick-reply taps, or the plain
        # message body for free-text replies. Parse either.
        payload = _first("ButtonPayload") or _first("Body")
        payload = payload.strip()

        action = None
        escalation_id = ""
        # ButtonPayload format (our template): "approve:<id>" / "deny:<id>"
        if ":" in payload:
            head, escalation_id = payload.split(":", 1)
            if head.lower() in ("approve", "deny"):
                action = head.lower()
        if action is None:
            # Free-text fallback: "APPROVE <id>" / "DENY <id>"
            upper = payload.upper()
            if upper.startswith("APPROVE "):
                action = "approve"
                escalation_id = payload[len("APPROVE "):].strip()
            elif upper.startswith("DENY "):
                action = "deny"
                escalation_id = payload[len("DENY "):].strip()
        if action is None or not escalation_id:
            raise ValueError(f"unparseable whatsapp reply: {payload!r}")

        sender = _first("From")
        return InteractiveReply(
            escalation_id=escalation_id.strip(),
            action=action,
            approver_identity=f"whatsapp:{sender}",
            raw_redacted={"MessageSid": _first("MessageSid")},
        )

    async def send_test(self, channel: EscalationChannel) -> None:
        cfg = channel.config or {}
        sid = cfg.get("twilio_account_sid")
        auth = _get_secret(channel, "twilio_auth_token")
        from_ = cfg.get("from_number")
        to = cfg.get("to_number")
        if not all([sid, auth, from_, to]):
            raise ValueError("whatsapp channel missing twilio creds or numbers")
        url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
        form = {"From": from_, "To": to, "Body": "Stryda test notification ✅"}
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, data=form, auth=(sid, auth))
        if resp.status_code >= 300:
            raise RuntimeError(f"whatsapp test failed: {resp.status_code} {resp.text[:200]}")


def _render_body(esc: Escalation) -> str:
    agent = esc.agent_name or esc.agent_id[:12]
    return (
        f"Stryda approval needed: agent {agent} wants to "
        f"{esc.action_type}. Reply APPROVE {esc.id} or DENY {esc.id}."
    )


def _get_secret(channel: EscalationChannel, field: str) -> str:
    cfg = channel.config or {}
    enc = cfg.get(f"{field}_enc") or ""
    if enc:
        try:
            return decrypt_value(enc)
        except Exception:
            logger.warning("whatsapp secret decrypt failed, passing plaintext")
            return enc
    return cfg.get(field) or ""


register_adapter(WhatsAppAdapter())
