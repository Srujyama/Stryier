"""Registering an MCP client must create an AISystemRegistry row immediately.

Pre-2026-04-23 the dashboard + sidebar badge counts read 0 registered
systems until the user happened to open the Agents page, because the
backfill from PlatformConnection → AISystemRegistry was lazy — it ran
only on ``GET /api/governance/registry``. This meant a user who had
just registered an MCP client via ``/register-agent`` saw a completely
empty Dashboard and could reasonably think "nothing worked." That was
Bug 1 from the 2026-04-23 post-deploy review.

Fix: create the AISystemRegistry mirror inline with the
PlatformConnection in routes_mcp_clients.register_client, and toggle
its status to 'inactive' on revoke. These tests lock the behavior in.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

import auth as auth_mod
from database import get_db
from models import AISystemRegistry, PlatformConnection
from routes_mcp_clients import router as mcp_clients_router
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


def _build_app(db_session, user):
    app = FastAPI()
    app.include_router(mcp_clients_router)

    async def _override_db():
        yield db_session

    async def _override_user():
        return user

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[auth_mod.get_current_user] = _override_user
    app.dependency_overrides[auth_mod.get_current_user_or_api_key] = _override_user
    return app


async def test_register_mcp_client_creates_registry_row(db_session):
    user = await make_user(db_session)
    app = _build_app(db_session, user)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as ac:
        r = await ac.post("/api/mcp/clients", json={"name": "Tasks", "kind": "claude_desktop"})
    assert r.status_code == 200, r.text
    body = r.json()
    conn_id = body["client"]["id"]

    # Exactly one PlatformConnection and one AISystemRegistry row, linked.
    conns = (await db_session.execute(
        select(PlatformConnection).where(PlatformConnection.user_id == user.id)
    )).scalars().all()
    assert len(conns) == 1, "expected one PlatformConnection after register"

    reg_rows = (await db_session.execute(
        select(AISystemRegistry).where(AISystemRegistry.user_id == user.id)
    )).scalars().all()
    assert len(reg_rows) == 1, (
        "dashboard/sidebar/billing counts feed off AISystemRegistry — "
        "a fresh MCP client registration MUST create a mirror row or "
        "the user sees 0 registered agents until they visit /ai-registry"
    )

    reg = reg_rows[0]
    assert reg.system_type == "mcp_client"
    assert reg.linked_system_id == conn_id
    assert reg.name == "Tasks"
    assert reg.status == "active"
    assert reg.has_guardrails is True
    assert reg.has_approval_gates is True


async def test_revoke_mcp_client_sets_registry_row_inactive(db_session):
    user = await make_user(db_session)
    app = _build_app(db_session, user)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as ac:
        create_r = await ac.post(
            "/api/mcp/clients", json={"name": "Tasks", "kind": "claude_desktop"}
        )
        assert create_r.status_code == 200, create_r.text
        client_id = create_r.json()["client"]["id"]

        del_r = await ac.delete(f"/api/mcp/clients/{client_id}")
    assert del_r.status_code == 200, del_r.text

    # Revoke is soft (PlatformConnection.status = 'disconnected'), so the
    # registry mirror must flip to 'inactive' to match. Deleting the
    # registry row outright would lose historical governance trail.
    reg = (await db_session.execute(
        select(AISystemRegistry).where(
            AISystemRegistry.user_id == user.id,
            AISystemRegistry.linked_system_id == client_id,
        )
    )).scalar_one()
    assert reg.status == "inactive", (
        "revoke must mark the registry mirror inactive so dashboard "
        "counts stop including it — otherwise sidebar/billing tiles "
        "overstate the user's live agent fleet"
    )
