"""Native SaaS adapters — Slack, Gmail, Stripe, HubSpot.

These reuse the existing ``Integration`` table (OAuth / API key, encrypted
tokens) and ``APP_CATALOG`` entries. Each adapter takes a short action key
(``send_message``, ``create_refund``…) and maps it to the real HTTP call.
Tokens are looked up via the same helper the workflow engine uses so there
is one source of truth.

Failure modes
-------------
* No integration → ``AdapterError("not_connected")`` — surfaced to the MCP
  client as a policy hint so the user sees "Connect Slack first".
* Provider 4xx    → ``AdapterError`` with the provider message.
* Network/5xx     → bubbles; the pipeline captures traceback in audit.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from models import User

from .base import Adapter, AdapterError, AdapterResult

logger = logging.getLogger(__name__)

_HTTP_TIMEOUT = 20.0


async def _creds(user_id: str, provider: str, db: AsyncSession) -> dict:
    """Decrypt the user's ``Integration`` token for ``provider`` or raise."""
    # Import lazily — engine.py is heavy and pulling it at import time slows
    # the whole process start.
    from engine import _get_integration_credentials

    creds = await _get_integration_credentials(user_id, provider, db)
    if not creds or not creds.get("access_token"):
        raise AdapterError(
            f"{provider} is not connected. Connect it under Tools → Integrations.",
            code="not_connected",
            data={"provider": provider},
        )
    return creds


class _SlackAdapter:
    name = "slack"

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession) -> AdapterResult:
        creds = await _creds(user.id, "slack", db)
        if action == "send_message":
            channel = (args.get("channel") or "").strip()
            text = (args.get("text") or "").strip()
            if not channel:
                raise AdapterError("channel is required", code="invalid_input")
            if not text:
                raise AdapterError("text is required", code="invalid_input")
            async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as client:
                resp = await client.post(
                    "https://slack.com/api/chat.postMessage",
                    headers={"Authorization": f"Bearer {creds['access_token']}"},
                    json={"channel": channel, "text": text},
                )
            body = resp.json() if resp.content else {}
            if not body.get("ok"):
                raise AdapterError(
                    body.get("error") or f"Slack API returned {resp.status_code}",
                    code="provider_error",
                    data=body,
                )
            return AdapterResult(
                ok=True,
                data={"channel": channel, "ts": body.get("ts")},
                provider_ref=body.get("ts", ""),
            )
        raise AdapterError(f"Unknown Slack action: {action}", code="unknown_action")


class _GmailAdapter:
    """Gmail — RFC 2822 message via the Google Gmail v1 API.

    We build the MIME envelope here (no mimelib dep) because Google accepts a
    base64url-encoded raw message which is simpler than OAuth-scoped APIs
    that require a more involved helper.
    """

    name = "gmail"

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession) -> AdapterResult:
        creds = await _creds(user.id, "gmail", db)
        if action != "send_email":
            raise AdapterError(f"Unknown Gmail action: {action}", code="unknown_action")

        to = (args.get("to") or "").strip()
        subject = (args.get("subject") or "").strip()
        body = (args.get("body") or "").strip()
        if not to or not subject or not body:
            raise AdapterError("to, subject, and body are all required", code="invalid_input")

        import base64

        raw = (
            f"To: {to}\r\n"
            f"Subject: {subject}\r\n"
            "Content-Type: text/plain; charset=UTF-8\r\n\r\n"
            f"{body}"
        )
        encoded = base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")

        async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as client:
            resp = await client.post(
                "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                headers={"Authorization": f"Bearer {creds['access_token']}"},
                json={"raw": encoded},
            )
        if resp.status_code >= 400:
            raise AdapterError(
                f"Gmail returned {resp.status_code}: {resp.text[:200]}",
                code="provider_error",
            )
        payload = resp.json()
        return AdapterResult(
            ok=True,
            data={"message_id": payload.get("id"), "thread_id": payload.get("threadId")},
            provider_ref=payload.get("id", ""),
        )


class _StripeAdapter:
    """Stripe refunds — the highest-risk tool in our initial set. Requires
    approval by default (tool registry flag), so the adapter itself never
    sees a call that hasn't been explicitly authorized."""

    name = "stripe"

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession) -> AdapterResult:
        creds = await _creds(user.id, "stripe", db)
        if action != "create_refund":
            raise AdapterError(f"Unknown Stripe action: {action}", code="unknown_action")

        charge_id = (args.get("charge_id") or "").strip()
        amount_cents = args.get("amount_cents")
        reason = args.get("reason") or "requested_by_customer"
        if not charge_id:
            raise AdapterError("charge_id is required", code="invalid_input")
        if amount_cents is not None and (not isinstance(amount_cents, int) or amount_cents <= 0):
            raise AdapterError("amount_cents must be a positive integer", code="invalid_input")

        form: dict[str, Any] = {"charge": charge_id, "reason": reason}
        if amount_cents is not None:
            form["amount"] = amount_cents

        async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as client:
            resp = await client.post(
                "https://api.stripe.com/v1/refunds",
                headers={"Authorization": f"Bearer {creds['access_token']}"},
                data=form,
            )
        body = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            raise AdapterError(
                (body.get("error") or {}).get("message") or f"Stripe returned {resp.status_code}",
                code="provider_error",
                data=body,
            )
        return AdapterResult(
            ok=True,
            data={
                "refund_id": body.get("id"),
                "amount": body.get("amount"),
                "currency": body.get("currency"),
                "status": body.get("status"),
            },
            cost_usd=0.0,  # Stripe doesn't charge for refund API calls
            provider_ref=body.get("id", ""),
        )


class _HubSpotAdapter:
    name = "hubspot"

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession) -> AdapterResult:
        creds = await _creds(user.id, "hubspot", db)
        if action != "create_contact":
            raise AdapterError(f"Unknown HubSpot action: {action}", code="unknown_action")

        email = (args.get("email") or "").strip()
        if not email:
            raise AdapterError("email is required", code="invalid_input")

        properties = {"email": email}
        for k in ("firstname", "lastname", "phone", "company"):
            v = args.get(k)
            if v:
                properties[k] = str(v)

        async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as client:
            resp = await client.post(
                "https://api.hubapi.com/crm/v3/objects/contacts",
                headers={
                    "Authorization": f"Bearer {creds['access_token']}",
                    "Content-Type": "application/json",
                },
                json={"properties": properties},
            )
        body = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            raise AdapterError(
                body.get("message") or f"HubSpot returned {resp.status_code}",
                code="provider_error",
                data=body,
            )
        return AdapterResult(
            ok=True,
            data={"contact_id": body.get("id"), "properties": body.get("properties", {})},
            provider_ref=body.get("id", ""),
        )


# ── Singletons used by tool modules ─────────────────────────────────────────
slack_adapter: Adapter = _SlackAdapter()
gmail_adapter: Adapter = _GmailAdapter()
stripe_adapter: Adapter = _StripeAdapter()
hubspot_adapter: Adapter = _HubSpotAdapter()
