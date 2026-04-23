"""Per-kind adapter contract tests.

Each test verifies one of:
  * Signature / HMAC check rejects a forged inbound payload.
  * Interactive reply parser extracts the right action + escalation id.
  * Test-send actually calls the provider (mocked).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from channels.base import get_adapter
from channels.magic_link import make_token, verify_token


# ── Helpers ──────────────────────────────────────────────────────────


def _fake_request(headers=None, body=b"", query: dict | None = None, url: str = "https://stryda.test/webhook"):
    req = SimpleNamespace()
    req.headers = headers or {}
    req.query_params = query or {}
    req.url = url
    req.state = SimpleNamespace()
    return req


# ── Magic link (email) ───────────────────────────────────────────────


def test_magic_link_round_trips():
    token = make_token(escalation_id="esc-1", action="approve", channel_id="ch-1")
    payload = verify_token(token)
    assert payload is not None
    assert payload.escalation_id == "esc-1"
    assert payload.action == "approve"
    assert payload.channel_id == "ch-1"


def test_magic_link_rejects_tampered_action():
    token = make_token(escalation_id="esc-1", action="approve", channel_id="ch-1")
    parts = token.split(".")
    tampered = ".".join(["esc-1", "deny", *parts[2:]])
    assert verify_token(tampered) is None


def test_magic_link_rejects_expired(monkeypatch):
    """A token whose expiry is in the past must not verify.

    Rather than sleep, we call make_token then fast-forward time by
    monkeypatching time.time. This keeps the test deterministic and
    sub-millisecond.
    """
    token = make_token(
        escalation_id="e", action="approve", channel_id="c", ttl_seconds=10
    )
    future = int(time.time()) + 3600  # 1h in the future

    import channels.magic_link as m

    monkeypatch.setattr(m.time, "time", lambda: future)
    assert verify_token(token) is None


# ── Telegram ──────────────────────────────────────────────────────────


def test_telegram_signature_accepts_correct_header():
    adapter = get_adapter("telegram")
    channel = MagicMock()
    # The adapter reads request.state.channel → returns the webhook_secret.
    channel.config = {"webhook_secret": "tg-shared-secret"}
    req = _fake_request(headers={"X-Telegram-Bot-Api-Secret-Token": "tg-shared-secret"})
    req.state.channel = channel
    assert adapter.verify_signature(req, body=b"{}") is True


def test_telegram_signature_rejects_wrong_header():
    adapter = get_adapter("telegram")
    channel = MagicMock()
    channel.config = {"webhook_secret": "tg-shared-secret"}
    req = _fake_request(headers={"X-Telegram-Bot-Api-Secret-Token": "not-the-secret"})
    req.state.channel = channel
    assert adapter.verify_signature(req, body=b"{}") is False


@pytest.mark.asyncio
async def test_telegram_parses_approve_callback():
    adapter = get_adapter("telegram")
    body = json.dumps(
        {
            "update_id": 42,
            "callback_query": {
                "id": "cbq-1",
                "data": "stryda:approve:esc-abc",
                "from": {"id": 12345, "username": "alice"},
            },
        }
    ).encode("utf-8")
    reply = await adapter.parse_interactive_reply(body, headers={})
    assert reply.escalation_id == "esc-abc"
    assert reply.action == "approve"
    assert reply.approver_identity == "telegram:12345"


# ── Slack ─────────────────────────────────────────────────────────────


def test_slack_signature_rejects_without_secret(monkeypatch):
    adapter = get_adapter("slack")
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "slack-sign-secret")
    # Wrong signature
    req = _fake_request(
        headers={
            "X-Slack-Request-Timestamp": str(int(time.time())),
            "X-Slack-Signature": "v0=deadbeef",
        }
    )
    assert adapter.verify_signature(req, body=b"payload=%7B%7D") is False


def test_slack_signature_accepts_correct_hmac(monkeypatch):
    adapter = get_adapter("slack")
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "slack-sign-secret")
    ts = str(int(time.time()))
    body = b"payload=%7B%7D"
    base = f"v0:{ts}:".encode() + body
    sig = "v0=" + hmac.new(b"slack-sign-secret", base, hashlib.sha256).hexdigest()
    req = _fake_request(
        headers={"X-Slack-Request-Timestamp": ts, "X-Slack-Signature": sig}
    )
    assert adapter.verify_signature(req, body=body) is True


@pytest.mark.asyncio
async def test_slack_parse_interactive_reply_action():
    adapter = get_adapter("slack")
    payload = {
        "actions": [
            {"action_id": "escalation_approve", "value": "esc-xyz"}
        ],
        "user": {"username": "alice"},
    }
    body = f"payload={json.dumps(payload)}".encode("utf-8")
    reply = await adapter.parse_interactive_reply(body, headers={})
    assert reply.escalation_id == "esc-xyz"
    assert reply.action == "approve"
    assert reply.approver_identity == "slack:alice"


# ── WhatsApp / Twilio signature ──────────────────────────────────────


def _twilio_signature(auth: str, url: str, form: dict[str, str]) -> str:
    flat = sorted(form.items())
    basis = url + "".join(k + v for k, v in flat)
    return base64.b64encode(
        hmac.new(auth.encode(), basis.encode(), hashlib.sha1).digest()
    ).decode("ascii")


def test_whatsapp_signature_accepts_correct():
    adapter = get_adapter("whatsapp")
    channel = MagicMock()
    channel.config = {"twilio_auth_token": "tw-auth"}
    # Form values that round-trip cleanly through parse_qs() — that's
    # what the adapter reads on inbound. No URL-special characters.
    form = {"From": "whatsapp_plus_1", "Body": "APPROVE_esc_1"}
    from urllib.parse import urlencode

    body = urlencode(form).encode()
    url = "https://stryda.ai/whatsapp/hook"
    sig = _twilio_signature("tw-auth", url, form)
    req = _fake_request(headers={"X-Twilio-Signature": sig}, body=body, url=url)
    req.state.channel = channel
    assert adapter.verify_signature(req, body=body) is True


def test_whatsapp_signature_rejects_forged():
    adapter = get_adapter("whatsapp")
    channel = MagicMock()
    channel.config = {"twilio_auth_token": "tw-auth"}
    body = b"From=x&Body=APPROVE+esc"
    req = _fake_request(headers={"X-Twilio-Signature": "nope"}, body=body)
    req.state.channel = channel
    assert adapter.verify_signature(req, body=body) is False


@pytest.mark.asyncio
async def test_whatsapp_parses_button_payload():
    adapter = get_adapter("whatsapp")
    body = b"ButtonPayload=approve:esc-42&From=whatsapp:%2B1&MessageSid=SM123"
    reply = await adapter.parse_interactive_reply(body, headers={})
    assert reply.escalation_id == "esc-42"
    assert reply.action == "approve"
    assert reply.approver_identity.startswith("whatsapp:")


@pytest.mark.asyncio
async def test_whatsapp_parses_freetext_reply():
    adapter = get_adapter("whatsapp")
    body = b"Body=APPROVE+esc-777&From=whatsapp:%2B1"
    reply = await adapter.parse_interactive_reply(body, headers={})
    assert reply.escalation_id == "esc-777"
    assert reply.action == "approve"


# ── SMS ───────────────────────────────────────────────────────────────


def test_sms_signature_rejects_wrong():
    adapter = get_adapter("sms")
    channel = MagicMock()
    channel.config = {"twilio_auth_token": "tw-sms"}
    body = b"Body=APPROVE+esc-1&From=%2B1"
    req = _fake_request(headers={"X-Twilio-Signature": "wrong"}, body=body)
    req.state.channel = channel
    assert adapter.verify_signature(req, body=body) is False


@pytest.mark.asyncio
async def test_sms_parses_reply():
    adapter = get_adapter("sms")
    body = b"Body=DENY+esc-99&From=%2B15555550000&MessageSid=SMxxx"
    reply = await adapter.parse_interactive_reply(body, headers={})
    assert reply.escalation_id == "esc-99"
    assert reply.action == "deny"


@pytest.mark.asyncio
async def test_sms_rejects_malformed_reply():
    adapter = get_adapter("sms")
    body = b"Body=HELLO&From=%2B1"
    with pytest.raises(ValueError):
        await adapter.parse_interactive_reply(body, headers={})


# ── Discord ───────────────────────────────────────────────────────────


def test_discord_signature_refuses_outbound_only_install():
    adapter = get_adapter("discord")
    channel = MagicMock()
    # No app_public_key — outbound-only install; inbound must be refused.
    channel.config = {}
    req = _fake_request(headers={
        "X-Signature-Timestamp": "1700000000",
        "X-Signature-Ed25519": "00" * 64,
    })
    req.state.channel = channel
    assert adapter.verify_signature(req, body=b"{}") is False


@pytest.mark.asyncio
async def test_discord_parse_message_component():
    adapter = get_adapter("discord")
    body = json.dumps(
        {
            "type": 3,
            "data": {"custom_id": "stryda:approve:esc-11"},
            "member": {"user": {"id": "discord-user-1"}},
            "guild_id": "g1",
            "channel_id": "c1",
        }
    ).encode("utf-8")
    reply = await adapter.parse_interactive_reply(body, headers={})
    assert reply.escalation_id == "esc-11"
    assert reply.action == "approve"
    assert reply.approver_identity == "discord:discord-user-1"


# ── Generic webhook ───────────────────────────────────────────────────


def test_generic_webhook_signature_always_false():
    adapter = get_adapter("webhook")
    req = _fake_request(headers={})
    assert adapter.verify_signature(req, body=b"{}") is False


@pytest.mark.asyncio
async def test_generic_webhook_parse_raises():
    adapter = get_adapter("webhook")
    with pytest.raises(NotImplementedError):
        await adapter.parse_interactive_reply(b"", headers={})


# ── Email send produces magic links ──────────────────────────────────


@pytest.mark.asyncio
async def test_email_adapter_includes_magic_links_on_send(monkeypatch):
    """send_escalation should call send_email_resend with both links."""
    import channels.email as email_mod

    captured: dict = {}

    async def fake_send(to, subject, html, text=None, **kwargs):
        captured["to"] = to
        captured["subject"] = subject
        captured["html"] = html
        captured["text"] = text
        return {"id": "email-msg-1"}

    monkeypatch.setattr(email_mod.email_service, "send_email_resend", fake_send)

    from channels.email import EmailAdapter

    adapter = EmailAdapter()
    channel = MagicMock()
    channel.id = "ch-email-1"
    channel.config = {"to": "ops@example.com", "public_base_url": "https://stryda.ai"}
    esc = MagicMock()
    esc.id = "esc-email-42"
    esc.agent_name = "refund-bot"
    esc.agent_id = "agent-id-email"
    esc.action_type = "refund"
    esc.reason = "over $500"

    msg_id = await adapter.send_escalation(channel, esc)

    assert msg_id == "email-msg-1"
    assert captured["to"] == ["ops@example.com"]
    # Approve / deny magic-link tokens must be present and verify.
    assert "approve?token=" in captured["html"] or "approve" in captured["html"]
    # Pull any token out of the text version and verify it.
    import re

    matches = re.findall(r"token=([^\s&\"<]+)", captured["text"])
    assert matches, f"no tokens in text: {captured['text']!r}"
    payload = verify_token(matches[0])
    assert payload is not None
    assert payload.escalation_id == "esc-email-42"
