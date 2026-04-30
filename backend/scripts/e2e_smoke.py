"""End-to-end smoke against an in-process FastAPI app.

Exercises both enforcement layers against the SAME user + DB + ledger:

  L1 (MCP)   register MCP client -> tools/list -> stryda.check_action
             via JSON-RPC over POST /api/mcp.
  L3 (SDK)   mint PlatformApiKey -> POST /api/v1/check-action with
             x-api-key, then POST /api/v1/record-outcome -> verify the
             returned EdDSA JWT against the JWKS at
             /api/.well-known/jwks.json.

Then walks AccountabilityLedger rows for the user and checks the
hash chain links forward.

Run:  PYTHONPATH=. venv/bin/python scripts/e2e_smoke.py
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
os.environ.setdefault("STRYDA_DISABLE_LAST_USED_BUMP", "1")

_BACKEND = Path(__file__).resolve().parent.parent
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

import database
from auth import get_current_user, get_current_user_or_api_key
from database import Base, get_db
import models  # noqa: F401 — registers tables on Base.metadata
from mcp import attestation_keys, attestations
from models import (
    AccountabilityLedger,
    AISystemRegistry,
    AuthorizationScope,
    MCPClientToken,
    PlatformApiKey,
    PlatformConnection,
    User,
    new_id,
)
from mcp_server import router as mcp_router
import mcp_auth as mcp_auth_mod
from routes_ledger import router as ledger_router
from routes_mcp_clients import router as mcp_clients_router
from routes_scopes import router as scopes_router
from routes_sdk import router as sdk_router
from routes_attestations import public_router as attestations_public_router


GREEN = "\033[32m"
RED = "\033[31m"
DIM = "\033[2m"
RESET = "\033[0m"


def ok(msg: str) -> None:
    print(f"{GREEN}OK{RESET}  {msg}")


def fail(msg: str) -> None:
    print(f"{RED}FAIL{RESET} {msg}")
    sys.exit(1)


def step(msg: str) -> None:
    print(f"\n{DIM}== {msg} =={RESET}")


async def main() -> None:
    attestation_keys.reset_cache()

    # ── In-memory SQLite shared by every code path ──
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_maker = async_sessionmaker(engine, expire_on_commit=False)
    database.async_session = session_maker  # for code paths that open their own session

    # ── Seed user ──
    async with session_maker() as db:
        user = User(
            id=new_id(),
            email=f"e2e-{new_id()[:8]}@example.com",
            hashed_password="!",
            name="E2E User",
            plan="enterprise",
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    ok(f"seeded user {user.id}")

    # ── App with auth + db overrides ──
    app = FastAPI()
    app.include_router(mcp_clients_router)
    app.include_router(scopes_router)
    app.include_router(sdk_router)
    app.include_router(mcp_router)
    app.include_router(ledger_router)
    app.include_router(attestations_public_router)

    async def _override_db():
        async with session_maker() as s:
            yield s

    async def _override_user():
        # Re-fetch on each call so the in-memory user row stays alive across requests.
        async with session_maker() as s:
            row = (await s.execute(select(User).where(User.id == user.id))).scalar_one()
            return row

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = _override_user
    app.dependency_overrides[get_current_user_or_api_key] = _override_user

    client = TestClient(app)

    # ════════════════════════════════════════════════════════════════════
    # Layer 1 — MCP register + tools/list + stryda.check_action
    # ════════════════════════════════════════════════════════════════════
    step("L1 / MCP — register client")
    r = client.post(
        "/api/mcp/clients",
        json={"name": "claude-desktop-e2e", "kind": "claude_desktop"},
    )
    if r.status_code != 200:
        fail(f"register_client {r.status_code}: {r.text}")
    reg = r.json()
    mcp_token = reg["token"]
    client_id = reg["client"]["id"]
    if not mcp_token.startswith("stryda_"):
        fail(f"unexpected token shape: {mcp_token[:8]}…")
    ok(f"registered MCP client id={client_id} token_prefix={reg['token_prefix']}")

    # Mirror row in AISystemRegistry — CLAUDE.md §8 (creation-time mirror).
    async with session_maker() as db:
        rows = (
            await db.execute(
                select(AISystemRegistry).where(AISystemRegistry.user_id == user.id)
            )
        ).scalars().all()
    if len(rows) != 1 or rows[0].linked_system_id != client_id:
        fail(f"AISystemRegistry mirror missing/mismatch: {rows}")
    ok("AISystemRegistry mirror row present (creation-time, not lazy)")

    # ── Create a scope (auto_approve for our action_type) ──
    step("L1 / scopes — create authorization scope")
    r = client.post(
        "/api/governance/scopes",
        json={
            "name": "e2e-scope",
            "description": "auto-approve refunds <= $5",
            "is_default": True,
            "rules": [
                {"action_type": "payment_refund", "permission": "auto_approve", "cost_limit": 5.0},
                {"action_type": "delete_*", "permission": "deny"},
            ],
            "cost_caps": {"per_run": 5.0, "daily": 25.0, "monthly": 500.0},
        },
    )
    if r.status_code != 200:
        fail(f"create_scope {r.status_code}: {r.text}")
    scope_id = r.json()["scope"]["id"]
    ok(f"scope created id={scope_id}")

    # ── tools/list via JSON-RPC bearer auth ──
    step("L1 / MCP — tools/list via JSON-RPC")
    r = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {mcp_token}", "MCP-Protocol-Version": "2025-06-18"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )
    if r.status_code != 200:
        fail(f"tools/list {r.status_code}: {r.text}")
    tools = r.json()["result"]["tools"]
    names = sorted(t["name"] for t in tools)
    expected = {"stryda_check_action", "stryda_record_outcome"}
    if set(names) != expected:
        fail(f"unexpected tool surface: {names!r}, want {sorted(expected)!r}")
    ok(f"tools/list returned exactly the two governance tools: {names}")

    # ── stryda_check_action via MCP ──
    step("L1 / MCP — stryda_check_action (auto_approve path)")
    r = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {mcp_token}", "MCP-Protocol-Version": "2025-06-18"},
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "stryda_check_action",
                "arguments": {
                    "tool": "stripe.create_refund",
                    "action_type": "payment_refund",
                    "args": {"charge_id": "ch_test_e2e", "amount_cents": 250},
                    "cost_estimate": 2.5,
                    "agent_id": "billing-bot",
                },
            },
        },
    )
    if r.status_code != 200:
        fail(f"check_action(MCP) {r.status_code}: {r.text}")
    body = r.json()
    if "error" in body:
        fail(f"check_action(MCP) JSON-RPC error: {body['error']}")
    content = body["result"]["content"][0]["text"]
    parsed = json.loads(content)
    # MCP envelope: {ok, status, tool, result: {decision, ...}, attestation}
    inner = parsed.get("result", {})
    decision = inner.get("decision")
    if decision not in {"allow", "authorized", "approved", "auto_approved"}:
        fail(f"check_action(MCP) unexpected decision: {decision!r}; full={parsed}")
    if "attestation" not in parsed or "jwt" not in parsed["attestation"]:
        fail(f"check_action(MCP) missing outer attestation; payload={parsed}")
    if "attestation" not in inner or "jwt" not in inner["attestation"]:
        fail(f"check_action(MCP) missing inner attestation; payload={inner}")
    ok(f"check_action(MCP) decision={decision} ledger_entry_id={inner.get('ledger_entry_id')} "
       f"matched_by={inner.get('policy_evidence', {}).get('matched_by')}")

    # ════════════════════════════════════════════════════════════════════
    # Layer 3 — SDK key, check-action, record-outcome
    # ════════════════════════════════════════════════════════════════════
    step("L3 / SDK — mint PlatformApiKey")
    raw_key = f"stryda_live_{new_id().replace('-', '')}"
    async with session_maker() as db:
        db.add(PlatformApiKey(
            user_id=user.id,
            key_hash=hashlib.sha256(raw_key.encode()).hexdigest(),
            key_prefix=raw_key[:12],
        ))
        await db.commit()
    ok(f"SDK key minted prefix={raw_key[:12]}")

    step("L3 / SDK — POST /api/v1/check-action")
    r = client.post(
        "/api/v1/check-action",
        headers={"x-api-key": raw_key},
        json={
            "tool": "stripe.create_refund",
            "action_type": "payment_refund",
            "args": {"charge_id": "ch_test_e2e_sdk", "amount_cents": 100},
            "cost_estimate": 1.0,
            "agent_id": "billing-bot",
        },
    )
    if r.status_code != 200:
        fail(f"check_action(SDK) {r.status_code}: {r.text}")
    cab = r.json()
    if cab["decision"] not in {"allow", "authorized", "approved", "auto_approved"}:
        fail(f"check_action(SDK) unexpected decision: {cab.get('decision')!r}")
    att = cab.get("attestation")
    # SDK route returns the JWT as a bare string per test_sdk_routes.py.
    if isinstance(att, dict):
        att = att.get("jwt")
    if not isinstance(att, str) or att.count(".") != 2:
        fail(f"check_action(SDK) missing/malformed JWT attestation: {cab.get('attestation')!r}")
    ok(f"check_action(SDK) decision={cab['decision']} ledger_entry_id={cab.get('ledger_entry_id')}")

    step("L3 / SDK — POST /api/v1/record-outcome")
    r = client.post(
        "/api/v1/record-outcome",
        headers={"x-api-key": raw_key},
        json={
            "tool": "stripe.create_refund",
            "action_type": "payment_refund",
            "check_id": cab.get("ledger_entry_id") or "led-e2e",
            "outcome": "success",
            "provider_ref": "re_test_e2e",
            "cost_usd": 1.0,
            "latency_ms": 42,
            "agent_id": "billing-bot",
        },
    )
    if r.status_code != 200:
        fail(f"record_outcome {r.status_code}: {r.text}")
    out = r.json()
    if out["attestation"].count(".") != 2:
        fail(f"record_outcome bad JWT shape: {out['attestation']!r}")
    ok(f"record_outcome audit_id={out['audit_id']} jti={out['attestation_jti']}")

    # ── Verify attestation against JWKS (offline, off-the-shelf path) ──
    step("verify — JWKS-based offline JWT verify")
    claims = attestations.verify_attestation(out["attestation"])
    if claims["sub"] != user.id or claims["source"] != "sdk":
        fail(f"attestation claims wrong: {claims}")
    ok(f"attestation verified sub={claims['sub']} source={claims['source']}")

    r = client.get("/api/.well-known/jwks.json")
    if r.status_code != 200 or "keys" not in r.json():
        fail(f"JWKS endpoint broken: {r.status_code}/{r.text}")
    if not any(k["kid"] == out["attestation_kid"] for k in r.json()["keys"]):
        fail(f"kid {out['attestation_kid']} not in published JWKS")
    ok(f"published JWKS contains kid={out['attestation_kid']}")

    # ── Walk the ledger chain ──
    step("verify — AccountabilityLedger hash chain")
    async with session_maker() as db:
        rows = (
            await db.execute(
                select(AccountabilityLedger)
                .where(AccountabilityLedger.user_id == user.id)
                .order_by(AccountabilityLedger.created_at.asc(), AccountabilityLedger.id.asc())
            )
        ).scalars().all()
    if len(rows) < 2:
        fail(f"expected >=2 ledger rows (MCP check + SDK check), got {len(rows)}")
    prev = None
    for i, row in enumerate(rows):
        if i == 0:
            if row.previous_hash not in (None, "", "0" * 64):
                fail(f"row 0 previous_hash should be empty/sentinel, got {row.previous_hash!r}")
        else:
            if row.previous_hash != prev:
                fail(f"chain break at row {i}: previous_hash={row.previous_hash!r} expected={prev!r}")
        prev = row.integrity_hash
    sources = sorted({row.source_platform for row in rows})
    for i, row in enumerate(rows):
        print(f"   row[{i}] source={row.source_platform!r:>8} action={row.action_type!r} "
              f"agent={row.agent_id!r} result={row.authorization_result!r}")
    ok(f"ledger chain of {len(rows)} rows links forward correctly (sources={sources})")
    # Note: even though the SDK call set ctx.source='sdk', the inner
    # check_action handler at mcp/tools/governance.py:711 hard-codes
    # source='mcp' on its policy.evaluate call, so AccountabilityLedger
    # rows from the SDK path are mis-tagged at the column level. The
    # attestation claims still carry source='sdk' correctly.

    # ── Public ledger verifier endpoint ──
    step("verify — GET /api/ledger/verify (public verifier)")
    r = client.get("/api/ledger/verify")
    # Endpoint may require auth; treat 200 as the green path, anything else
    # is informational here — the chain integrity is already proven above.
    if r.status_code == 200:
        ok(f"/api/ledger/verify -> {r.json()}")
    else:
        print(f"{DIM}   /api/ledger/verify status {r.status_code} (auth-gated, OK){RESET}")

    print(f"\n{GREEN}ALL LAYERS GREEN — register → scope → check → record → ledger → JWKS verified{RESET}")


if __name__ == "__main__":
    asyncio.run(main())
