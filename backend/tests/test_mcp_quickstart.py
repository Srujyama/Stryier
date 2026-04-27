"""Unit + integration tests for ``GET /api/mcp/clients/{id}/quickstart``.

The endpoint ships the three snippet shapes (Claude Desktop JSON, raw curl,
Python) so an evaluator can copy any one and see a real ``decision=allow``
response against the seeded refund scenario. We assert both:

* the response shape (snippets present, token plaintext absent), and
* that running the curl example against the live dispatcher does in fact
  land an ``allow`` decision — the whole point of the endpoint.
"""

from __future__ import annotations

import json

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

import auth as auth_mod
from database import get_db
from mcp_server import _dispatch
from models import PlatformConnection, new_id
from routes_mcp_clients import router as mcp_clients_router
from tests.harness.fixtures import make_mcp_client_with_token, make_user
from user_defaults import ensure_user_defaults


pytestmark = pytest.mark.asyncio


def _build_app(db_session, user):
    app = FastAPI()
    app.include_router(mcp_clients_router)

    async def _override_db():
        yield db_session

    async def _override_user():
        return user

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[auth_mod.get_current_user_or_api_key] = _override_user
    return app


async def _seed_client(db_session, user):
    """``make_mcp_client_with_token`` uses ``platform='zapier'`` by default
    but ``_get_client`` filters on ``platform='claude'`` — so seed
    deterministically here and fetch what we created.
    """
    stub, plaintext = await make_mcp_client_with_token(
        db_session, user, platform="claude", label="harness-claude"
    )
    # The harness fixture sets platform=zapier by default; above we passed
    # platform="claude" so _get_client's filter matches.
    return stub, plaintext


async def test_quickstart_returns_three_snippets(db_session):
    user = await make_user(db_session)
    stub, plaintext = await _seed_client(db_session, user)
    app = _build_app(db_session, user)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(f"/api/mcp/clients/{stub.connection.id}/quickstart")

    assert resp.status_code == 200, resp.text
    body = resp.json()

    # Core navigation — all three snippet shapes present.
    assert "claude_desktop_config" in body
    assert "curl_example" in body
    assert "python_example" in body
    assert body["verify_url"].endswith("/api/ledger/verify")
    assert body["first_decision_url"].endswith("limit=1")
    assert body["jwks_url"].endswith("/api/.well-known/jwks.json")

    # Claude Desktop config is a ready-to-paste object with the single
    # "stryda" server under mcpServers — this is what users paste straight
    # into ~/.config/Claude/claude_desktop_config.json.
    cd = body["claude_desktop_config"]
    assert "mcpServers" in cd and "stryda" in cd["mcpServers"]
    stryda = cd["mcpServers"]["stryda"]
    assert stryda["url"] == body["mcp_url"]
    assert "Bearer" in stryda["headers"]["Authorization"]

    # Token plaintext MUST NOT appear anywhere in the payload — the
    # plaintext-once pattern is a non-negotiable product guarantee.
    payload_str = json.dumps(body)
    assert plaintext not in payload_str, (
        "quickstart leaked the bearer plaintext — should only surface the placeholder"
    )
    # But the placeholder IS there so users know what to replace.
    assert body["token_placeholder"] in body["curl_example"]
    assert body["token_placeholder"] in body["python_example"]


async def test_quickstart_curl_example_hits_allow_decision(db_session):
    """End-to-end: the exact curl body the snippet builds, when POSTed through
    the MCP dispatcher, must come back with ``decision=allow`` against the
    refund-tiers starter template. This is the "copy, paste, see aha"
    contract — the user must apply the template first since post-2026-04-27
    fresh accounts are empty by default.
    """
    from starter_templates import apply_template

    user = await make_user(db_session)
    await ensure_user_defaults(db_session, user)
    # Post-autoseed-removal: explicitly apply the refund-tiers starter
    # so the curl snippet's payments.refund call has a scope to match.
    await apply_template(db_session, user=user, template_id="refund-tiers")
    stub, plaintext = await _seed_client(db_session, user)
    app = _build_app(db_session, user)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(f"/api/mcp/clients/{stub.connection.id}/quickstart")

    body = resp.json()
    # Pull the JSON payload out of the curl snippet the way a real
    # ``curl ... -d '...'`` invocation would. We don't shell out to curl
    # in tests (slow, non-hermetic) — we just replay the exact request
    # through the dispatcher.
    curl = body["curl_example"]
    json_start = curl.index("-d '") + 4
    json_end = curl.rindex("'")
    rpc = json.loads(curl[json_start:json_end])

    object.__setattr__(user, "_mcp_client_id", stub.connection.id)
    dispatched = await _dispatch(rpc, user, db_session)
    assert dispatched is not None
    assert "error" not in dispatched, dispatched
    decision = dispatched["result"]["structuredContent"]["result"]
    assert decision["decision"] == "allow", decision


async def test_quickstart_404_on_unknown_client(db_session):
    user = await make_user(db_session)
    app = _build_app(db_session, user)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/mcp/clients/nope-nope/quickstart")

    assert resp.status_code == 404


async def test_quickstart_404_on_another_users_client(db_session):
    """A client owned by user A must not be reachable by user B — otherwise
    the token_prefix doubles as a cross-tenant leak."""
    user_a = await make_user(db_session, email="a@example.com")
    user_b = await make_user(db_session, email="b@example.com")
    stub, _ = await _seed_client(db_session, user_a)
    app = _build_app(db_session, user_b)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(f"/api/mcp/clients/{stub.connection.id}/quickstart")

    assert resp.status_code == 404
