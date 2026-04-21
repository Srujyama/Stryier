"""Integration-execution tests.

Verify that the workflow engine actually calls the right third-party APIs
when a user has a connected integration, passes the right auth header, and
returns a useful error when the integration is not connected.

HTTP is stubbed by monkeypatching ``httpx.AsyncClient`` with a fake that
records every request and returns pre-programmed responses, so these tests
run offline and in CI.
"""

from __future__ import annotations

import base64
import json
from dataclasses import dataclass
from types import SimpleNamespace
from typing import Any

import pytest
import pytest_asyncio

from models import User, Workflow, Integration
from encryption import encrypt_value


# ── HTTP stubbing ──────────────────────────────────────────────────────────


@dataclass
class StubResponse:
    status_code: int = 200
    json_body: dict | None = None
    text: str = ""

    def __post_init__(self):
        # If the caller supplied JSON but no explicit text, mirror it so
        # callers that gate on ``resp.text`` (like _execute_google_sheets)
        # see a non-empty body.
        if self.json_body is not None and not self.text:
            self.text = json.dumps(self.json_body)

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300

    def json(self) -> Any:
        if self.json_body is None:
            raise ValueError("no json body")
        return self.json_body


class FakeAsyncClient:
    """Minimal stand-in for httpx.AsyncClient used by the engine."""

    # Class-level request log so tests can inspect after execute() returns.
    requests: list[dict] = []
    # Queued responses (FIFO) — tests push the response they want next.
    responses: list[StubResponse] = []

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    def _record(self, method: str, url: str, kwargs: dict):
        FakeAsyncClient.requests.append({
            "method": method, "url": url,
            "headers": kwargs.get("headers") or {},
            "json": kwargs.get("json"),
            "data": kwargs.get("data"),
            "params": kwargs.get("params"),
        })
        if FakeAsyncClient.responses:
            return FakeAsyncClient.responses.pop(0)
        return StubResponse(200, {"ok": True})

    async def post(self, url, **kwargs):
        return self._record("POST", url, kwargs)

    async def get(self, url, **kwargs):
        return self._record("GET", url, kwargs)


@pytest.fixture
def fake_http(monkeypatch):
    """Patch httpx.AsyncClient everywhere it's imported."""
    import httpx
    FakeAsyncClient.requests = []
    FakeAsyncClient.responses = []
    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)
    return FakeAsyncClient


# ── User + workflow factory ────────────────────────────────────────────────


@pytest_asyncio.fixture
async def user_and_workflow(db_session):
    user = User(
        id="user-1", email="t@test.dev", hashed_password="x", name="Tester",
    )
    db_session.add(user)
    wf = Workflow(
        id="wf-1", user_id=user.id, name="Test WF", canvas_data={},
    )
    db_session.add(wf)
    await db_session.commit()
    return user, wf


async def _add_connection(db_session, user_id: str, provider: str,
                          access_token: str = "", metadata: dict | None = None):
    db_session.add(Integration(
        user_id=user_id, provider=provider, status="connected",
        access_token_encrypted=encrypt_value(access_token) if access_token else "",
        provider_metadata=metadata or {},
    ))
    await db_session.commit()


# ── Slack ──────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_slack_sends_with_bearer_when_connected(db_session, user_and_workflow, fake_http):
    user, wf = user_and_workflow
    await _add_connection(db_session, user.id, "slack", access_token="xoxb-real-token")
    fake_http.responses.append(StubResponse(200, {"ok": True, "ts": "1234.5678"}))

    from engine import _execute_slack
    result = await _execute_slack(
        data={"slackChannel": "#general", "slackMessage": "hello"},
        context={}, workflow=wf, db=db_session,
    )

    assert result["status"] == "sent"
    assert result["ts"] == "1234.5678"
    req = fake_http.requests[-1]
    assert req["url"] == "https://slack.com/api/chat.postMessage"
    assert req["headers"]["Authorization"] == "Bearer xoxb-real-token"
    assert req["json"] == {"channel": "#general", "text": "hello"}


@pytest.mark.asyncio
async def test_slack_empty_state_returns_useful_error(db_session, user_and_workflow, fake_http, monkeypatch):
    # No Slack integration, no SLACK_WEBHOOK_URL platform fallback.
    import config
    monkeypatch.setattr(config, "SLACK_WEBHOOK_URL", "", raising=False)

    _, wf = user_and_workflow
    from engine import _execute_slack
    result = await _execute_slack(
        data={"slackChannel": "#general", "slackMessage": "hello"},
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "error"
    assert "Connect Slack" in result["error"]
    assert fake_http.requests == []


# ── Discord ────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_discord_posts_to_stored_webhook_url(db_session, user_and_workflow, fake_http):
    user, wf = user_and_workflow
    await _add_connection(
        db_session, user.id, "discord",
        metadata={"webhook_url": "https://discord.com/api/webhooks/123/abc"},
    )
    fake_http.responses.append(StubResponse(204, text=""))

    from engine import _execute_discord
    result = await _execute_discord(
        data={"discordMessage": "hi there"},
        context={}, workflow=wf, db=db_session,
    )

    assert result["status"] == "sent"
    req = fake_http.requests[-1]
    assert req["url"] == "https://discord.com/api/webhooks/123/abc"
    assert req["json"] == {"content": "hi there"}


@pytest.mark.asyncio
async def test_discord_empty_state_when_not_connected(db_session, user_and_workflow, fake_http):
    _, wf = user_and_workflow
    from engine import _execute_discord
    result = await _execute_discord(
        data={"discordMessage": "hi"}, context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "error"
    assert "webhook" in result["error"].lower()
    assert fake_http.requests == []


# ── Gmail ──────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_email_prefers_gmail_api_when_connected(db_session, user_and_workflow, fake_http):
    user, wf = user_and_workflow
    await _add_connection(db_session, user.id, "gmail", access_token="gmail-access-token")
    fake_http.responses.append(StubResponse(200, {"id": "msg-abc"}))

    from engine import _execute_email
    result = await _execute_email(
        data={"emailTo": "dest@x.com", "emailSubject": "Hi", "emailBody": "Body text"},
        context={}, workflow=wf, db=db_session,
    )

    assert result["status"] == "sent"
    assert result["via"] == "gmail"
    assert result["id"] == "msg-abc"
    req = fake_http.requests[-1]
    assert req["url"] == "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    assert req["headers"]["Authorization"] == "Bearer gmail-access-token"
    # The raw payload is base64url-encoded MIME — decode and sanity check.
    raw = req["json"]["raw"]
    decoded = base64.urlsafe_b64decode(raw.encode("ascii")).decode("utf-8", errors="replace")
    assert "To: dest@x.com" in decoded
    assert "Subject: Hi" in decoded
    assert "Body text" in decoded


@pytest.mark.asyncio
async def test_email_errors_when_neither_gmail_nor_smtp_configured(
    db_session, user_and_workflow, fake_http, monkeypatch,
):
    import config
    monkeypatch.setattr(config, "SMTP_HOST", "", raising=False)

    _, wf = user_and_workflow
    from engine import _execute_email
    result = await _execute_email(
        data={"emailTo": "a@b.c", "emailSubject": "x", "emailBody": "y"},
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "error"
    assert "Connect Gmail" in result["error"] or "SMTP" in result["error"]
    assert fake_http.requests == []


# ── Google Sheets ──────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_sheets_append_uses_connected_creds_and_sends_values(
    db_session, user_and_workflow, fake_http,
):
    """append_row posts to values/{range}:append with USER_ENTERED and the
    coerced 2D values array."""
    user, wf = user_and_workflow
    await _add_connection(db_session, user.id, "google_sheets", access_token="sheets-token")
    fake_http.responses.append(StubResponse(200, {"updates": {"updatedRows": 1}}))

    from engine import _execute_google_sheets
    result = await _execute_google_sheets(
        data={
            "sheetId": "abc123",
            "sheetAction": "append_row",
            "sheetRange": "Sheet1!A:C",
            "sheetValues": "one, two, three",
        },
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "success"
    assert result["updates"] == {"updatedRows": 1}
    req = fake_http.requests[-1]
    assert req["method"] == "POST"
    assert req["url"] == "https://sheets.googleapis.com/v4/spreadsheets/abc123/values/Sheet1!A:C:append"
    assert req["headers"]["Authorization"] == "Bearer sheets-token"
    assert req["params"] == {"valueInputOption": "USER_ENTERED"}
    assert req["json"] == {"values": [["one", "two", "three"]]}


@pytest.mark.asyncio
async def test_sheets_read_rows_uses_get(
    db_session, user_and_workflow, fake_http,
):
    user, wf = user_and_workflow
    await _add_connection(db_session, user.id, "google_sheets", access_token="t")
    fake_http.responses.append(StubResponse(200, {"values": [["a", "b"], ["c", "d"]]}))

    from engine import _execute_google_sheets
    result = await _execute_google_sheets(
        data={"sheetId": "xyz", "sheetAction": "read_rows", "sheetRange": "Sheet1!A1:B2"},
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "success"
    assert result["data"] == [["a", "b"], ["c", "d"]]
    req = fake_http.requests[-1]
    assert req["method"] == "GET"
    assert req["url"] == "https://sheets.googleapis.com/v4/spreadsheets/xyz/values/Sheet1!A1:B2"


@pytest.mark.asyncio
async def test_sheets_append_rejects_when_no_values(
    db_session, user_and_workflow, fake_http,
):
    user, wf = user_and_workflow
    await _add_connection(db_session, user.id, "google_sheets", access_token="t")

    from engine import _execute_google_sheets
    result = await _execute_google_sheets(
        data={"sheetId": "s", "sheetAction": "append_row", "sheetRange": "A1"},
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "error"
    assert "values" in result["error"].lower()
    # Should short-circuit without hitting the API
    assert fake_http.requests == []


@pytest.mark.asyncio
async def test_sheets_empty_state_when_not_connected(
    db_session, user_and_workflow, fake_http,
):
    _, wf = user_and_workflow
    from engine import _execute_google_sheets
    result = await _execute_google_sheets(
        data={"sheetId": "s", "sheetAction": "read_rows", "sheetRange": "A1:B2"},
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "error"
    assert "not connected" in result["error"].lower()
    assert fake_http.requests == []


@pytest.mark.asyncio
async def test_sheets_accepts_json_values_for_multi_row(
    db_session, user_and_workflow, fake_http,
):
    user, wf = user_and_workflow
    await _add_connection(db_session, user.id, "google_sheets", access_token="t")
    fake_http.responses.append(StubResponse(200, {"updates": {"updatedRows": 2}}))

    from engine import _execute_google_sheets
    result = await _execute_google_sheets(
        data={
            "sheetId": "s", "sheetAction": "append_row", "sheetRange": "A:B",
            "sheetValues": '[["r1a","r1b"],["r2a","r2b"]]',
        },
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "success"
    assert fake_http.requests[-1]["json"] == {
        "values": [["r1a", "r1b"], ["r2a", "r2b"]],
    }


@pytest.mark.asyncio
async def test_sheets_clear_uses_clear_endpoint(
    db_session, user_and_workflow, fake_http,
):
    user, wf = user_and_workflow
    await _add_connection(db_session, user.id, "google_sheets", access_token="t")
    fake_http.responses.append(StubResponse(200, {"clearedRange": "Sheet1!A1:Z"}))

    from engine import _execute_google_sheets
    result = await _execute_google_sheets(
        data={"sheetId": "s", "sheetAction": "clear", "sheetRange": "Sheet1!A1:Z"},
        context={}, workflow=wf, db=db_session,
    )
    assert result["status"] == "success"
    assert result["cleared_range"] == "Sheet1!A1:Z"
    assert fake_http.requests[-1]["url"].endswith("/values/Sheet1!A1:Z:clear")


# ── API-key validation ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_openai_validator_accepts_200(fake_http):
    from credential_validators import validate_openai
    fake_http.responses.append(StubResponse(200, {"data": []}))
    res = await validate_openai("sk-real", {})
    assert res.ok is True


@pytest.mark.asyncio
async def test_openai_validator_rejects_401(fake_http):
    from credential_validators import validate_openai
    fake_http.responses.append(StubResponse(401, {"error": "invalid_api_key"}))
    res = await validate_openai("sk-bogus", {})
    assert res.ok is False
    assert "OpenAI" in res.error


@pytest.mark.asyncio
async def test_stripe_validator_rejects_non_sk_prefix(fake_http):
    from credential_validators import validate_stripe
    res = await validate_stripe("pk_live_wrong_type", {})
    # Short-circuits before any HTTP call
    assert res.ok is False
    assert fake_http.requests == []


@pytest.mark.asyncio
async def test_stripe_validator_harvests_account_metadata(fake_http):
    from credential_validators import validate_stripe
    fake_http.responses.append(StubResponse(200, {"id": "acct_123", "country": "US"}))
    res = await validate_stripe("sk_test_abc", {})
    assert res.ok is True
    assert res.metadata == {"mode": "test", "account_id": "acct_123", "country": "US"}


@pytest.mark.asyncio
async def test_twilio_validator_requires_sid_slash_token_shape(fake_http):
    from credential_validators import validate_twilio
    res = await validate_twilio("AC_only_no_slash", {})
    assert res.ok is False
    assert "AccountSID" in res.error or "Auth Token" in res.error
    assert fake_http.requests == []


@pytest.mark.asyncio
async def test_anthropic_validator_sends_versioning_headers(fake_http):
    from credential_validators import validate_anthropic
    fake_http.responses.append(StubResponse(200, {"data": []}))
    await validate_anthropic("sk-ant-real", {})
    req = fake_http.requests[-1]
    assert req["headers"]["x-api-key"] == "sk-ant-real"
    assert req["headers"]["anthropic-version"]


# ── End-to-end: connect_with_api_key path ──────────────────────────────────


@pytest.mark.asyncio
async def test_connect_api_key_rejects_bad_openai_key(db_session, fake_http):
    """A 401 from OpenAI must surface as a 400 from /connect/api-key
    rather than silently storing the bad key."""
    from fastapi import HTTPException
    from routes_integrations import connect_with_api_key, ConnectApiKeyRequest

    fake_http.responses.append(StubResponse(401, {"error": "invalid_api_key"}))

    req = ConnectApiKeyRequest(app_id="openai_app", api_key="sk-bogus", metadata={})
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"),
                              headers={}, url=SimpleNamespace(path="/"))
    user = User(id="u2", email="a@b.c", hashed_password="x")
    db_session.add(user); await db_session.commit()

    with pytest.raises(HTTPException) as exc:
        await connect_with_api_key(req, request, user=user, db=db_session)
    assert exc.value.status_code == 400
    assert "OpenAI" in exc.value.detail


@pytest.mark.asyncio
async def test_token_expiry_warning_sends_once_per_window(db_session, monkeypatch):
    """A token expiring in 3 days triggers a warning email; a second run in
    the same window skips the same integration (idempotence)."""
    from datetime import datetime, timezone, timedelta
    from models import Integration
    import routes_integrations as ri

    sent_messages: list[tuple[str, str]] = []

    async def fake_render_and_send(to, subject, body, **kwargs):
        sent_messages.append((to, subject))
        return {"id": "stub"}

    import email_service
    monkeypatch.setattr(email_service, "render_and_send", fake_render_and_send)

    user = User(id="u-expiry", email="owner@example.com", hashed_password="x")
    db_session.add(user)
    db_session.add(Integration(
        user_id=user.id, provider="slack", status="connected",
        access_token_encrypted="",
        token_expires_at=datetime.now(timezone.utc) + timedelta(days=3),
        provider_metadata={},
    ))
    await db_session.commit()

    # First pass — sends one mail
    summary = await ri.check_and_notify_expiring_tokens(db_session)
    assert summary["sent"] == 1
    assert summary["checked"] == 1
    assert len(sent_messages) == 1
    assert sent_messages[0][0] == "owner@example.com"
    assert "Slack" in sent_messages[0][1]

    # Second pass immediately after — skipped by the 3-day-interval guard
    summary2 = await ri.check_and_notify_expiring_tokens(db_session)
    assert summary2["sent"] == 0
    assert summary2["skipped"] == 1
    assert len(sent_messages) == 1


@pytest.mark.asyncio
async def test_token_expiry_warning_ignores_far_future_and_expired(db_session, monkeypatch):
    """Tokens outside the 7-day window and already-expired tokens are both
    ignored. We only warn on the upcoming-expiry sweet spot."""
    from datetime import datetime, timezone, timedelta
    from models import Integration
    import routes_integrations as ri

    calls: list = []
    async def fake_send(*a, **kw):
        calls.append(a)
        return {"id": "x"}
    import email_service
    monkeypatch.setattr(email_service, "render_and_send", fake_send)

    u = User(id="u-far", email="far@example.com", hashed_password="x")
    db_session.add(u)
    now = datetime.now(timezone.utc)
    # Too far in the future (30 days) → skipped
    db_session.add(Integration(
        user_id=u.id, provider="gmail", status="connected",
        token_expires_at=now + timedelta(days=30), provider_metadata={},
    ))
    # Already expired → skipped (token_expires_at <= now is excluded)
    db_session.add(Integration(
        user_id=u.id, provider="github", status="connected",
        token_expires_at=now - timedelta(hours=1), provider_metadata={},
    ))
    await db_session.commit()

    summary = await ri.check_and_notify_expiring_tokens(db_session)
    assert summary["checked"] == 0
    assert summary["sent"] == 0
    assert calls == []


@pytest.mark.asyncio
async def test_connect_webhook_requires_https_url(db_session, fake_http):
    """Discord-style webhook apps must get a valid URL in metadata.webhook_url."""
    from fastapi import HTTPException
    from routes_integrations import connect_with_api_key, ConnectApiKeyRequest

    user = User(id="u3", email="c@d.e", hashed_password="x")
    db_session.add(user); await db_session.commit()

    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"),
                              headers={}, url=SimpleNamespace(path="/"))

    # Missing URL
    with pytest.raises(HTTPException) as exc:
        await connect_with_api_key(
            ConnectApiKeyRequest(app_id="discord", api_key="", metadata={}),
            request, user=user, db=db_session,
        )
    assert exc.value.status_code == 400

    # Non-http URL
    with pytest.raises(HTTPException) as exc:
        await connect_with_api_key(
            ConnectApiKeyRequest(app_id="discord", api_key="",
                                 metadata={"webhook_url": "ftp://bad"}),
            request, user=user, db=db_session,
        )
    assert exc.value.status_code == 400


# ── SSRF guard on webhook URLs ─────────────────────────────────────────────


@pytest.mark.asyncio
async def test_connect_discord_rejects_loopback_webhook(db_session, fake_http):
    """An attacker who can pick the Discord webhook URL must NOT be able to
    point it at 127.0.0.1 or AWS metadata. These regress the SSRF fix."""
    from fastapi import HTTPException
    from routes_integrations import connect_with_api_key, ConnectApiKeyRequest

    user = User(id="u-ssrf-loop", email="loop@x.dev", hashed_password="x")
    db_session.add(user); await db_session.commit()
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"),
                              headers={}, url=SimpleNamespace(path="/"))

    for url in (
        "http://127.0.0.1/api/webhooks/x",
        "http://localhost/api/webhooks/x",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/api/webhooks/x",
        "http://192.168.1.1/api/webhooks/x",
    ):
        with pytest.raises(HTTPException) as exc:
            await connect_with_api_key(
                ConnectApiKeyRequest(
                    app_id="discord", api_key="",
                    metadata={"webhook_url": url},
                ),
                request, user=user, db=db_session,
            )
        assert exc.value.status_code == 400, f"expected 400 for {url}"


@pytest.mark.asyncio
async def test_connect_discord_rejects_non_discord_host(db_session, fake_http):
    """Even a public host that isn't on the Discord allow-list is rejected.
    The webhook host must actually be a Discord property."""
    from fastapi import HTTPException
    from routes_integrations import connect_with_api_key, ConnectApiKeyRequest

    user = User(id="u-ssrf-host", email="h@x.dev", hashed_password="x")
    db_session.add(user); await db_session.commit()
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"),
                              headers={}, url=SimpleNamespace(path="/"))

    with pytest.raises(HTTPException) as exc:
        await connect_with_api_key(
            ConnectApiKeyRequest(
                app_id="discord", api_key="",
                metadata={"webhook_url": "https://attacker.example/api/webhooks/x"},
            ),
            request, user=user, db=db_session,
        )
    assert exc.value.status_code == 400
    assert "discord" in exc.value.detail.lower()


@pytest.mark.asyncio
async def test_connect_discord_rejects_credentials_in_url(db_session, fake_http):
    """``https://user:pass@discord.com/..`` is a known SSRF / phishing bypass."""
    from fastapi import HTTPException
    from routes_integrations import connect_with_api_key, ConnectApiKeyRequest

    user = User(id="u-ssrf-creds", email="c@x.dev", hashed_password="x")
    db_session.add(user); await db_session.commit()
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"),
                              headers={}, url=SimpleNamespace(path="/"))

    with pytest.raises(HTTPException) as exc:
        await connect_with_api_key(
            ConnectApiKeyRequest(
                app_id="discord", api_key="",
                metadata={"webhook_url": "https://x:y@discord.com/api/webhooks/abc"},
            ),
            request, user=user, db=db_session,
        )
    assert exc.value.status_code == 400


# ── Platform sync count regression ─────────────────────────────────────────


@pytest.mark.asyncio
async def test_sync_agents_does_not_double_count_new_agents(db_session, fake_http, monkeypatch):
    """sync_agents previously did ``COUNT(*) + created`` which double-counted
    every newly-added row because SQLAlchemy autoflushes pending inserts on
    the next ``execute()``. Verify the connection's discovered_agents matches
    the actual row count.
    """
    from routes_platform_connectors import sync_agents
    from models import (
        PlatformConnection, DiscoveredAgent, AuthorizationScope, new_id,
    )
    from sqlalchemy import select, func, and_

    user = User(id="u-sync", email="sync@x.dev", hashed_password="x")
    db_session.add(user)

    conn = PlatformConnection(
        id="conn-sync-1", user_id=user.id, platform="zapier",
        status="connected", webhook_url="https://stryda.ai/x",
        webhook_secret="whsec_xxx", config={},
    )
    db_session.add(conn)
    await db_session.commit()

    # Stub the platform client so we control exactly what comes back.
    async def fake_discover(platform, token, config):
        return [
            {"external_id": "z1", "name": "Zap one", "description": "", "status": "active", "metadata": {}},
            {"external_id": "z2", "name": "Zap two", "description": "", "status": "active", "metadata": {}},
            {"external_id": "z3", "name": "Zap three", "description": "", "status": "active", "metadata": {}},
        ]
    import platform_clients
    monkeypatch.setattr(platform_clients, "discover_agents", fake_discover)

    result = await sync_agents(
        connection_id="conn-sync-1", user=user, db=db_session,
    )
    assert result["agents_created"] == 3
    assert result["agents_updated"] == 0
    # The headline number must match the real row count, not double it.
    real_count = (await db_session.execute(
        select(func.count(DiscoveredAgent.id)).where(
            DiscoveredAgent.connection_id == "conn-sync-1"
        )
    )).scalar() or 0
    assert real_count == 3
    assert result["total_agents"] == 3
    assert result["connection"]["discovered_agents"] == 3
