"""Generic HMAC-signed webhook adapter — outbound fire-and-forget.

Config shape::

    {"url": "https://internal-ops.example.com/stryda/escalation",
     "secret_enc": "<Fernet(hmac_secret)>",
     "extra_headers": {"X-Tenant": "acme"}}

Outbound payload shape (JSON)::

    {
      "event": "escalation.created",
      "escalation_id": "...",
      "agent": "...",
      "action_type": "...",
      "reason": "...",
      "created_at": "ISO8601"
    }

Signature
---------
``X-Stryda-Signature: sha256=<hex>`` over the raw JSON body keyed on
the per-channel secret. ``X-Stryda-Timestamp`` carries an epoch
millisecond so receivers can enforce a replay window.

Not interactive — generic webhooks can't round-trip an approval. If a
user needs interactive approval they should add an email, Slack,
Telegram, WhatsApp, or Discord channel; the generic webhook is for
firing into internal tooling.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import time
from typing import Any

import httpx
from fastapi import Request

from callback_client import (
    CallbackUrlError,
    _is_private_ip,
    _pinned_resolver,
    _resolve_host,
    validate_callback_url,
)
from channels.base import ChannelAdapter, InteractiveReply, register_adapter
from encryption import decrypt_value
from models import Escalation, EscalationChannel
from urllib.parse import urlparse

logger = logging.getLogger(__name__)


class WebhookAdapter:
    kind = "webhook"
    supports_interactive = False

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str:
        cfg = channel.config or {}
        url = cfg.get("url") or ""
        if not url:
            raise ValueError("webhook channel missing url")
        secret = _get_secret(channel, "secret")

        body_obj = {
            "event": "escalation.created",
            "escalation_id": esc.id,
            "agent_id": esc.agent_id,
            "agent_name": esc.agent_name,
            "action_type": esc.action_type,
            "reason": esc.reason,
            "created_at": esc.created_at.isoformat() if esc.created_at else None,
        }
        body = json.dumps(body_obj, separators=(",", ":"), sort_keys=True).encode("utf-8")
        headers: dict[str, str] = {
            "Content-Type": "application/json",
            "User-Agent": "Stryda-Webhook/1.0",
            "X-Stryda-Timestamp": str(int(time.time() * 1000)),
        }
        extra = cfg.get("extra_headers") or {}
        if isinstance(extra, dict):
            for k, v in extra.items():
                headers[str(k)] = str(v)

        if secret:
            sig = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
            headers["X-Stryda-Signature"] = f"sha256={sig}"

        # Re-validate at send time + pin the resolver to the validated IPs.
        # This is the SSRF defense: a user-registered hostname could rebind
        # to 127.0.0.1 / 169.254.169.254 / a private CIDR between
        # registration and delivery (TTL=0 record). validate_callback_url
        # blocks the obvious SSRF targets, _pinned_resolver makes sure
        # httpx's own getaddrinfo can't land on a different IP.
        try:
            validate_callback_url(url)
        except CallbackUrlError as e:
            raise ValueError(f"webhook url rejected by ssrf validator: {e}")
        host = (urlparse(url).hostname or "").lower()
        addrs = _resolve_host(host)
        if not addrs or any(_is_private_ip(a) for a in addrs):
            raise ValueError(f"webhook url '{host}' resolves to a private/loopback ip")

        async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
            with _pinned_resolver(host, addrs):
                resp = await client.post(url, content=body, headers=headers)
        if resp.status_code >= 300:
            raise RuntimeError(
                f"webhook POST returned {resp.status_code}: {resp.text[:200]}"
            )
        return f"webhook:{esc.id}:{int(time.time())}"

    def verify_signature(self, request: Request, body: bytes) -> bool:
        # Generic webhook is outbound-only; no inbound path.
        return False

    async def parse_interactive_reply(
        self, body: bytes, headers: dict[str, str]
    ) -> InteractiveReply:
        raise NotImplementedError("generic webhook channel is outbound-only")

    async def send_test(self, channel: EscalationChannel) -> None:
        cfg = channel.config or {}
        url = cfg.get("url") or ""
        if not url:
            raise ValueError("webhook channel missing url")
        secret = _get_secret(channel, "secret")
        body = json.dumps({"event": "escalation.test", "ok": True}).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "User-Agent": "Stryda-Webhook/1.0",
            "X-Stryda-Timestamp": str(int(time.time() * 1000)),
        }
        if secret:
            headers["X-Stryda-Signature"] = (
                "sha256="
                + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
            )
        try:
            validate_callback_url(url)
        except CallbackUrlError as e:
            raise ValueError(f"webhook url rejected by ssrf validator: {e}")
        host = (urlparse(url).hostname or "").lower()
        addrs = _resolve_host(host)
        if not addrs or any(_is_private_ip(a) for a in addrs):
            raise ValueError(f"webhook url '{host}' resolves to a private/loopback ip")
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            with _pinned_resolver(host, addrs):
                resp = await client.post(url, content=body, headers=headers)
        if resp.status_code >= 300:
            raise RuntimeError(f"webhook test failed: {resp.status_code}")


def _get_secret(channel: EscalationChannel, field: str) -> str:
    cfg = channel.config or {}
    enc = cfg.get(f"{field}_enc") or ""
    if enc:
        try:
            return decrypt_value(enc)
        except Exception:
            return enc
    return cfg.get(field) or ""


register_adapter(WebhookAdapter())
