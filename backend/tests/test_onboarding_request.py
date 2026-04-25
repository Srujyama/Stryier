"""Functional tests for POST /api/onboarding-request.

The route is unauthenticated and rate-limited. Tests cover:

* happy path — valid body persists a row + returns {ok: true, id}
* validation — bad email, oversize message, agent_count out of range
* persistence — IP + UA captured for abuse triage
* rate limit — 6th submission from the same IP in the window is rejected

Notifications are not exercised; the route catches their exceptions and
returns 200 regardless. We assert the row exists on success — that's
the contract that matters to a future operator reviewing requests.

Each test uses a unique x-forwarded-for IP so the process-global rate
limiter doesn't leak state across tests in the same run.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from database import get_db
from models import OnboardingRequest
from routes_onboarding import router as onboarding_router


pytestmark = pytest.mark.asyncio


def _build_app(db_session):
    app = FastAPI()
    app.include_router(onboarding_router)

    async def _override_db():
        yield db_session

    app.dependency_overrides[get_db] = _override_db
    return app


def _ip(suffix: int) -> dict[str, str]:
    """Generate a unique x-forwarded-for header per test."""
    return {"x-forwarded-for": f"203.0.113.{suffix}"}


async def test_onboarding_request_happy_path_persists_row(db_session):
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/onboarding-request",
            json={
                "email": "founder@startup.example",
                "company": "Startup Inc",
                "message": "We have three Claude agents in production.",
                "agent_count": 3,
            },
            headers={**_ip(7), "user-agent": "pytest-ua"},
        )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["ok"] is True
    assert body["id"]

    rows = (await db_session.execute(select(OnboardingRequest))).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert row.email == "founder@startup.example"
    assert row.company == "Startup Inc"
    assert row.agent_count == 3
    assert row.source_ip == "203.0.113.7"
    assert row.user_agent == "pytest-ua"
    assert row.status == "new"


async def test_onboarding_request_optional_fields_default_to_empty(db_session):
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/onboarding-request",
            json={"email": "lead@example.com"},
            headers=_ip(8),
        )
    assert resp.status_code == 200, resp.text
    rows = (await db_session.execute(select(OnboardingRequest))).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert row.company == ""
    assert row.message == ""
    assert row.agent_count == -1


async def test_onboarding_request_lowercases_and_trims_email(db_session):
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/onboarding-request",
            json={"email": "  Founder@Example.COM  "},
            headers=_ip(9),
        )
    assert resp.status_code == 200, resp.text
    rows = (await db_session.execute(select(OnboardingRequest))).scalars().all()
    assert rows[0].email == "founder@example.com"


async def test_onboarding_request_rejects_malformed_email(db_session):
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/onboarding-request",
            json={"email": "not-an-email"},
            headers=_ip(10),
        )
    assert resp.status_code == 400
    assert "valid work email" in resp.json()["detail"].lower()
    rows = (await db_session.execute(select(OnboardingRequest))).scalars().all()
    assert rows == []


async def test_onboarding_request_pydantic_caps_oversized_message(db_session):
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/onboarding-request",
            json={"email": "ok@example.com", "message": "x" * 4001},
            headers=_ip(11),
        )
    assert resp.status_code == 422
    rows = (await db_session.execute(select(OnboardingRequest))).scalars().all()
    assert rows == []


async def test_onboarding_request_pydantic_rejects_negative_agent_count(db_session):
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/onboarding-request",
            json={"email": "ok@example.com", "agent_count": -2},
            headers=_ip(12),
        )
    assert resp.status_code == 422


async def test_onboarding_request_falsy_company_message_persist_as_empty(db_session):
    """Whitespace-only company/message normalize to "" and don't error."""
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/onboarding-request",
            json={"email": "ok@example.com", "company": "   ", "message": "  "},
            headers=_ip(13),
        )
    assert resp.status_code == 200, resp.text
    rows = (await db_session.execute(select(OnboardingRequest))).scalars().all()
    assert rows[0].company == ""
    assert rows[0].message == ""


async def test_onboarding_request_rate_limit_blocks_burst(db_session):
    """Sixth submission from the same IP in the window returns 429.

    Limit is 5 / 300s / IP — five succeed, the sixth fails with 429 and
    no row is written. This is the abuse guard for the unauthenticated
    endpoint; if it ever stops firing, an unsolicited bot trivially
    fills the table.
    """
    app = _build_app(db_session)
    transport = ASGITransport(app=app)
    burst_ip = _ip(99)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        for i in range(5):
            resp = await ac.post(
                "/api/onboarding-request",
                json={"email": f"burst{i}@example.com"},
                headers=burst_ip,
            )
            assert resp.status_code == 200, f"submission {i} unexpectedly failed: {resp.text}"
        # Sixth submission in the window — must be 429.
        resp = await ac.post(
            "/api/onboarding-request",
            json={"email": "burst5@example.com"},
            headers=burst_ip,
        )
        assert resp.status_code == 429, resp.text
    rows = (await db_session.execute(select(OnboardingRequest))).scalars().all()
    assert len(rows) == 5
