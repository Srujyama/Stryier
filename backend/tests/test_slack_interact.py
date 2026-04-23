"""Slack interactive-payload flow.

The ``/api/governance/slack/interact`` endpoint is a blast-facing surface
(un-authenticated, exposed to Slack). These tests pin down:

* HMAC signature verification — a bogus signature is rejected with 401,
  a correctly-signed payload is accepted.
* Dev-mode bypass when ``SLACK_SIGNING_SECRET`` is unset (so local dev
  keeps working), with a single warn log.
* Approve button flips the escalation to ``approved``.
* Signature verification is tight on timestamps outside the 5-minute
  replay window.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import urllib.parse
from datetime import datetime, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from database import get_db
from models import Escalation, new_id
from routes_slack import router as slack_router
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


def _build_app(db_session) -> FastAPI:
    app = FastAPI()
    app.include_router(slack_router)

    async def _override_db():
        yield db_session

    app.dependency_overrides[get_db] = _override_db
    return app


def _slack_signature(secret: str, body: bytes, ts: int) -> str:
    base = f"v0:{ts}:".encode("utf-8") + body
    digest = hmac.new(secret.encode("utf-8"), base, hashlib.sha256).hexdigest()
    return f"v0={digest}"


def _interact_body(escalation_id: str, action_id: str = "escalation_approve") -> bytes:
    """Slack sends a form-encoded body with a single ``payload`` field
    containing JSON. We mimic that shape so the actual route handler's
    ``request.form()`` parse exercises the real path."""
    payload = {
        "actions": [
            {"action_id": action_id, "value": escalation_id, "type": "button"}
        ],
        "user": {"username": "alice", "name": "alice"},
        "response_url": "",  # empty so update_slack_message is a no-op
    }
    encoded = urllib.parse.urlencode({"payload": json.dumps(payload)})
    return encoded.encode("utf-8")


async def _seed_escalation(db_session, user_id: str) -> Escalation:
    esc = Escalation(
        id=new_id(),
        user_id=user_id,
        ledger_entry_id="",
        agent_id="mcp:test",
        agent_name="refund-bot",
        action_type="payments.refund",
        action_detail={"tool": "stripe.Refund.create"},
        reason="Escalated by policy",
        status="pending",
        current_approvals=0,
        required_approvals=1,
        approval_chain=[],
        created_at=datetime.now(timezone.utc),
    )
    db_session.add(esc)
    await db_session.commit()
    await db_session.refresh(esc)
    return esc


# ── Signature verification ────────────────────────────────────────────


async def test_slack_interact_rejects_missing_signature_when_secret_set(
    db_session, monkeypatch,
):
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "test-secret-never-this-in-prod")
    user = await make_user(db_session)
    esc = await _seed_escalation(db_session, user.id)
    app = _build_app(db_session)

    body = _interact_body(esc.id)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/governance/slack/interact",
            content=body,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    assert resp.status_code == 401, resp.text
    assert "signature" in resp.json()["detail"].lower()


async def test_slack_interact_rejects_bad_hmac(db_session, monkeypatch):
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "correct-secret")
    user = await make_user(db_session)
    esc = await _seed_escalation(db_session, user.id)
    app = _build_app(db_session)

    body = _interact_body(esc.id)
    ts = int(time.time())
    # Sign with the WRONG secret so the HMAC compare fails.
    bad = _slack_signature("wrong-secret", body, ts)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/governance/slack/interact",
            content=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Slack-Signature": bad,
                "X-Slack-Request-Timestamp": str(ts),
            },
        )

    assert resp.status_code == 401
    assert "hmac_mismatch" in resp.json()["detail"]


async def test_slack_interact_rejects_stale_timestamp(db_session, monkeypatch):
    """A timestamp outside the 5-minute window must be rejected even with
    a valid HMAC — stops replay of captured payloads."""
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "s")
    user = await make_user(db_session)
    esc = await _seed_escalation(db_session, user.id)
    app = _build_app(db_session)

    body = _interact_body(esc.id)
    # Timestamp from ten minutes ago — outside the 5-minute window.
    ts = int(time.time()) - 600
    sig = _slack_signature("s", body, ts)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/governance/slack/interact",
            content=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Slack-Signature": sig,
                "X-Slack-Request-Timestamp": str(ts),
            },
        )

    assert resp.status_code == 401
    assert "timestamp_outside_window" in resp.json()["detail"]


async def test_slack_interact_dev_mode_without_secret(db_session, monkeypatch):
    """Without SLACK_SIGNING_SECRET the endpoint accepts unsigned payloads
    so local development works — production deploys must set the secret,
    which is what the log warning is for."""
    monkeypatch.delenv("SLACK_SIGNING_SECRET", raising=False)
    user = await make_user(db_session)
    esc = await _seed_escalation(db_session, user.id)
    app = _build_app(db_session)

    body = _interact_body(esc.id)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/governance/slack/interact",
            content=body,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    assert resp.status_code == 200, resp.text

    await db_session.refresh(esc)
    assert esc.status == "approved"
    assert esc.decided_by == "slack:alice"


# ── Happy path ────────────────────────────────────────────────────────


async def test_slack_interact_approves_and_flips_status(db_session, monkeypatch):
    """With a valid HMAC the approve button flips the escalation to
    ``approved`` and records the Slack username on ``decided_by``."""
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "sign-me-plz")
    user = await make_user(db_session)
    esc = await _seed_escalation(db_session, user.id)
    app = _build_app(db_session)

    body = _interact_body(esc.id)
    ts = int(time.time())
    sig = _slack_signature("sign-me-plz", body, ts)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/governance/slack/interact",
            content=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Slack-Signature": sig,
                "X-Slack-Request-Timestamp": str(ts),
            },
        )

    assert resp.status_code == 200, resp.text
    await db_session.refresh(esc)
    assert esc.status == "approved"
    assert esc.decided_by == "slack:alice"
    assert esc.decided_at is not None


async def test_slack_interact_reject_flips_status_and_skips_replay(
    db_session, monkeypatch,
):
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "sign-me-plz")
    user = await make_user(db_session)
    esc = await _seed_escalation(db_session, user.id)
    app = _build_app(db_session)

    body = _interact_body(esc.id, action_id="escalation_reject")
    ts = int(time.time())
    sig = _slack_signature("sign-me-plz", body, ts)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/governance/slack/interact",
            content=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Slack-Signature": sig,
                "X-Slack-Request-Timestamp": str(ts),
            },
        )

    assert resp.status_code == 200
    body_json = resp.json()
    assert body_json["text"].endswith("rejected.")
    # Replay MUST NOT fire on reject — it only runs when the escalation
    # flipped to approved.
    assert "replay" not in body_json

    await db_session.refresh(esc)
    assert esc.status == "rejected"


async def test_slack_interact_unknown_escalation_404(db_session, monkeypatch):
    monkeypatch.setenv("SLACK_SIGNING_SECRET", "sign-me-plz")
    _user = await make_user(db_session)
    app = _build_app(db_session)

    body = _interact_body("not-a-real-escalation-id")
    ts = int(time.time())
    sig = _slack_signature("sign-me-plz", body, ts)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/governance/slack/interact",
            content=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Slack-Signature": sig,
                "X-Slack-Request-Timestamp": str(ts),
            },
        )

    assert resp.status_code == 404
