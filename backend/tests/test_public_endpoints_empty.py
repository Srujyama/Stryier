"""Empty-state regression tests for the three public onboarding endpoints.

CLAUDE.md #2 calls out empty-state crashes as the #1 source of 500s on a
fresh account. These three endpoints are the ones an evaluator hits first
after signup — they must return clean, well-shaped responses on a brand-new
user with no ledger rows, no policies, no scopes.

Covered here:

* ``GET /api/ledger/verify`` — must 200 with ``{ok: true, checked: 0,
  first_bad_row_id: null}`` on an empty chain, not 500.
* ``GET /api/.well-known/jwks.json`` — must be un-authenticated and return
  a well-formed JWKS always, even on a brand-new install.
* ``POST /api/mcp`` with ``initialize`` + ``tools/list`` — must return the
  two governance tools on a fresh account with zero policy rows.
"""

from __future__ import annotations

import json

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

import auth as auth_mod
from database import get_db
from mcp_server import _dispatch
from routes_attestations import public_router as attestations_public_router
from routes_ledger import verify_router as ledger_verify_router
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


def _build_http_app(db_session, *, user=None):
    """Mount the HTTP-facing routers (ledger verify + JWKS) for tests that
    exercise the real request path. The MCP RPC path is covered with a
    direct ``_dispatch`` call below because its auth happens inside the
    handler rather than as a FastAPI dependency."""
    app = FastAPI()
    app.include_router(ledger_verify_router)
    app.include_router(attestations_public_router)

    async def _override_db():
        yield db_session

    app.dependency_overrides[get_db] = _override_db

    if user is not None:
        async def _override_user():
            return user

        app.dependency_overrides[auth_mod.get_current_user_or_api_key] = _override_user

    return app


# ── /api/ledger/verify ────────────────────────────────────────────────


async def test_ledger_verify_empty_chain_returns_ok_true(db_session):
    """Fresh user, zero ledger rows → 200 with ok=true, checked=0."""
    user = await make_user(db_session)
    app = _build_http_app(db_session, user=user)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/ledger/verify")

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["ok"] is True
    assert body["checked"] == 0
    assert body["first_bad_row_id"] is None
    assert body["reason"] is None
    assert body["user_id"] == user.id


# ── /api/.well-known/jwks.json ────────────────────────────────────────


async def test_jwks_document_is_unauthenticated_and_returns_keys(db_session):
    """JWKS must 200 without any Authorization header and expose the
    active Ed25519 public key so external auditors can verify attestations
    without calling back into Stryda."""
    # No user/auth override — this is the "auditor with no account" path.
    app = _build_http_app(db_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/.well-known/jwks.json")

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "keys" in body
    assert isinstance(body["keys"], list)
    assert len(body["keys"]) >= 1

    # Shape check on the active key — kty/crv/alg/kid/x all present.
    for k in body["keys"]:
        assert k["kty"] == "OKP"
        assert k["crv"] == "Ed25519"
        assert k["alg"] == "EdDSA"
        assert k["use"] == "sig"
        assert isinstance(k["kid"], str) and k["kid"]
        assert isinstance(k["x"], str) and k["x"]

    # Cache headers absorb auditor traffic without leaking back-pressure
    # into the sync request path.
    assert "cache-control" in {h.lower(): v for h, v in resp.headers.items()}


# ── POST /api/mcp — initialize + tools/list ───────────────────────────


async def test_mcp_initialize_returns_governance_server_info(db_session):
    """MCP initialize on a fresh account must return protocol + server info
    without touching policy or scope tables — an un-seeded user must be able
    to probe the server at all."""
    user = await make_user(db_session)
    # The dispatcher needs the transient mcp_client_id that _resolve_bearer
    # would normally stash. Tool-grants tests set it the same way.
    object.__setattr__(user, "_mcp_client_id", user.id)

    resp = await _dispatch(
        {"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        user,
        db_session,
    )

    assert resp is not None
    assert resp["jsonrpc"] == "2.0"
    assert resp["id"] == 1
    result = resp["result"]
    assert result["protocolVersion"]
    assert result["serverInfo"]["name"] == "stryda"
    assert "tools" in result["capabilities"]


async def test_mcp_tools_list_returns_two_governance_tools(db_session):
    """Fresh account, zero tool grants → tools/list returns the two
    governance tools. Missing grants default to 'allow', so both must
    appear."""
    user = await make_user(db_session)
    object.__setattr__(user, "_mcp_client_id", user.id)

    resp = await _dispatch(
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
        user,
        db_session,
    )

    assert resp is not None
    assert resp["id"] == 2
    tools = resp["result"]["tools"]
    names = sorted(t["name"] for t in tools)
    # Renamed 2026-04-28 from dotted form (stryda.check_action) — Anthropic's
    # MCP tool-name pattern ^[a-zA-Z0-9_-]{1,64}$ rejects dots so Claude
    # Desktop refused to load. Dotted aliases preserved at the registry
    # layer for back-compat (see mcp/registry.py::get).
    assert names == ["stryda_check_action", "stryda_record_outcome"]
    for t in tools:
        # Every tool must carry an inputSchema — Claude Desktop crashes
        # without it.
        assert "inputSchema" in t
        assert t["inputSchema"]["type"] == "object"
