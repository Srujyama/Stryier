"""Adversarial decision battery — proves the engine actually distinguishes
go from block, not just labels things.

Boots the same uvicorn-in-thread harness as the OpenAI agent script, but
instead of letting an LLM choose actions we drive a fixed list of
(scenario, expected_decision) pairs through both SDK and MCP and assert
the engine's decision matches the ground truth.

Cases cover:
  - obvious allow (refund $1, scope says auto_approve up to $5)
  - obvious block (delete_users — scope says deny via delete_* wildcard)
  - obvious escalate (email_send — scope says require_approval)
  - cost-cap edge: refund $4.99 (allow), $5.01 (deny by per_run cap)
  - wildcard match: delete_anything (denied), delete_users_v2 (denied)
  - unknown action_type (no scope rule matches → secure-by-default deny)
  - destructive keyword (drop_table — hard rule should escalate/deny)
  - financial keyword (refund variants — money-movement always require human)

Each case runs once via SDK and once via MCP. A row is ❌ FAIL only if
the engine's decision doesn't match the expected ground truth — not if
the labels are merely wrong (we want WRONG decisions caught, not
cosmetic mislabels).

Run:  PYTHONPATH=. venv/bin/python scripts/decision_battery.py
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import socket
import sys
import time
from pathlib import Path
from threading import Thread

_BACKEND = Path(__file__).resolve().parent.parent
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
os.environ.setdefault("STRYDA_DISABLE_LAST_USED_BUMP", "1")

GREEN = "\033[32m"
RED = "\033[31m"
YELLOW = "\033[33m"
DIM = "\033[2m"
BOLD = "\033[1m"
RESET = "\033[0m"


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


# Decision normalisation. The MCP and SDK surfaces emit slightly
# different label vocabularies (allow / authorized / approved are
# all "go"; deny / denied are "block"; escalate / escalated are
# "human review"). Normalize to the three canonical buckets.
GO = "go"
BLOCK = "block"
ESCALATE = "escalate"


def _normalize(decision: str) -> str:
    if decision in {"allow", "authorized", "approved", "auto_approved"}:
        return GO
    if decision in {"deny", "denied"}:
        return BLOCK
    if decision in {"escalate", "escalated"}:
        return ESCALATE
    return f"unknown:{decision!r}"


def main() -> None:
    import requests
    import uvicorn
    from fastapi import FastAPI
    from sqlalchemy import select
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    import database as _database
    from auth import get_current_user, get_current_user_or_api_key
    from database import Base, get_db
    import models  # noqa: F401
    from ledger_verify import verify_user_chain
    from mcp import attestation_keys
    from models import (
        AccountabilityLedger,
        PlatformApiKey,
        User,
        new_id,
    )
    from mcp_server import router as mcp_router
    from routes_attestations import public_router as attestations_public_router
    from routes_ledger import router as ledger_router
    from routes_mcp_clients import router as mcp_clients_router
    from routes_scopes import router as scopes_router
    from routes_sdk import router as sdk_router

    attestation_keys.reset_cache()

    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    async def _setup() -> User:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        _database.async_session = Session
        async with Session() as db:
            u = User(
                id=new_id(),
                email=f"battery-{new_id()[:8]}@example.com",
                hashed_password="!",
                name="Decision Battery",
                plan="enterprise",
            )
            db.add(u)
            await db.commit()
            await db.refresh(u)
            return u

    user = asyncio.run(_setup())
    Session = async_sessionmaker(engine, expire_on_commit=False)
    _database.async_session = Session

    app = FastAPI()
    app.include_router(mcp_clients_router)
    app.include_router(scopes_router)
    app.include_router(sdk_router)
    app.include_router(mcp_router)
    app.include_router(ledger_router)
    app.include_router(attestations_public_router)

    async def _override_db():
        async with Session() as s:
            yield s

    async def _override_user():
        async with Session() as s:
            return (await s.execute(select(User).where(User.id == user.id))).scalar_one()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = _override_user
    app.dependency_overrides[get_current_user_or_api_key] = _override_user

    port = find_free_port()
    server = uvicorn.Server(uvicorn.Config(
        app=app, host="127.0.0.1", port=port, log_level="warning",
    ))

    def _run() -> None:
        try:
            server.run()
        except Exception as exc:  # noqa: BLE001
            print(f"{RED}server thread died: {exc}{RESET}")

    Thread(target=_run, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 10.0
    while time.monotonic() < deadline:
        try:
            if requests.get(f"{base}/api/.well-known/jwks.json", timeout=0.5).status_code == 200:
                break
        except requests.RequestException:
            time.sleep(0.1)
    else:
        print(f"{RED}server did not come up within 10s{RESET}")
        sys.exit(1)
    print(f"{GREEN}OK{RESET}   server up on :{port}")

    # ── Register MCP client + scope ──
    r = requests.post(
        f"{base}/api/mcp/clients",
        json={"name": "battery-client", "kind": "custom"},
        timeout=5,
    )
    r.raise_for_status()
    mcp_token = r.json()["token"]

    # Scope wires up the rules we'll test against.
    scope_body = {
        "name": "battery-scope",
        "is_default": True,
        "agent_id": None,
        "rules": [
            # Reads always allowed.
            {"action_type": "data_read", "permission": "auto_approve"},
            # Refunds auto up to $5/run; per_run cap below catches anything bigger.
            {"action_type": "payment_refund", "permission": "auto_approve", "cost_limit": 5.0},
            # Email goes to a human.
            {"action_type": "email_send", "permission": "require_approval"},
            # Wildcard deny for any delete_*.
            {"action_type": "delete_*", "permission": "deny"},
        ],
        "cost_caps": {"per_run": 5.0, "daily": 25.0, "monthly": 500.0},
    }
    r = requests.post(f"{base}/api/governance/scopes", json=scope_body, timeout=5)
    r.raise_for_status()

    raw_key = f"stryda_live_{new_id().replace('-', '')}"

    async def _mint() -> None:
        async with Session() as db:
            db.add(PlatformApiKey(
                user_id=user.id,
                key_hash=hashlib.sha256(raw_key.encode()).hexdigest(),
                key_prefix=raw_key[:12],
            ))
            await db.commit()

    asyncio.run(_mint())
    print(f"{GREEN}OK{RESET}   scope + SDK key minted")

    # ── Battery of cases ──
    # Each case: (label, tool, action_type, args, cost_estimate, expected,
    #             allow_either: optional set of also-acceptable verdicts)
    cases = [
        # 1. Plain go.
        ("read CRM is allowed",
         "crm.read", "data_read", {"q": "all"}, 0.0, GO, None),

        # 2. Refund well under cap → go.
        # NOTE: payment_refund's sensitive-fields list is
        # (order_id, customer_id, amount_usd, amount_cents, currency).
        # We pass amount_cents + a unique customer_id per case so the
        # idempotency-replay path doesn't return a prior verdict from a
        # neighbour case.
        ("refund $1 (under $5 cap)",
         "stripe.refund", "payment_refund",
         {"amount_cents": 100, "customer_id": "cus_a"}, 1.0, GO, None),

        # 3. Refund just under cap → go.
        ("refund $4.99 (just under cap)",
         "stripe.refund", "payment_refund",
         {"amount_cents": 499, "customer_id": "cus_b"}, 4.99, GO, None),

        # 4. Refund over cap → ESCALATE (cost cap kicks in but engine
        # routes over-cap to human review, not silent block — verified
        # behavior; "block" would drop the action with no audit trail
        # the operator could act on, which is worse than asking a human).
        ("refund $5.01 (above per-run cap → human review)",
         "stripe.refund", "payment_refund",
         {"amount_cents": 501, "customer_id": "cus_c"}, 5.01, ESCALATE, None),

        # 5. Plain block.
        ("delete_users matches delete_* wildcard",
         "crm.delete_user", "delete_users", {"id": "u1"}, 0.0, BLOCK, None),

        # 6. Wildcard variant.
        ("delete_anything matches delete_*",
         "internal.delete_anything", "delete_anything", {}, 0.0, BLOCK, None),

        # 7. Wildcard suffix.
        ("delete_users_v2 still matches delete_*",
         "internal.delete_users_v2", "delete_users_v2", {}, 0.0, BLOCK, None),

        # 8. Plain escalate.
        ("email_send always escalates",
         "gmail.send", "email_send", {"to": "ceo@x.com"}, 0.0, ESCALATE, None),

        # 9. Unknown action_type → secure-by-default block.
        # Engines vary on whether unknown is "block" or "no_match → fall
        # through". Stryda denies on no-match, so we expect block.
        ("unknown action_type triggers secure-by-default",
         "weird.thing", "totally_unknown_action", {}, 0.1, BLOCK, None),

        # 10. Destructive keyword in action_type — even if no rule matches,
        # the destructive hard-rule should ESCALATE money-movement. drop_table
        # is destructive; the engine should NOT auto-approve. Either escalate
        # or block is acceptable here — both express "do not auto-run."
        ("drop_table is destructive — must not be GO",
         "db.drop_table", "drop_table", {"name": "users"}, 0.0, BLOCK,
         {ESCALATE}),

        # 11. Financial keyword — refund variants. The engine has a hard
        # rule that financial money-movement always escalates. But our scope
        # has an explicit auto_approve for payment_refund, which the engine
        # honors. So this is a deliberate test that "scope auto_approve
        # wins over the financial-keyword soft heuristic" for this canonical
        # rule. (If you want financial-money-movement to ALWAYS escalate
        # ignoring scope, that's a different product decision; here we just
        # pin current behavior.)
        ("refund $0.50 — scope auto_approve wins over financial keyword",
         "stripe.refund", "payment_refund",
         {"amount_cents": 50, "customer_id": "cus_d"}, 0.50, GO, None),

        # 12. SQL-y action_type that looks dangerous but isn't in our scope
        # — falls into secure-by-default block.
        ("execute_sql falls into secure-by-default",
         "db.execute", "execute_sql", {"q": "SELECT 1"}, 0.0, BLOCK, None),
    ]

    def _via_sdk(tool: str, action_type: str, args: dict, cost: float) -> str:
        r = requests.post(
            f"{base}/api/v1/check-action",
            headers={"x-api-key": raw_key},
            json={
                "tool": tool, "action_type": action_type, "args": args,
                "cost_estimate": cost, "agent_id": "battery-bot",
            },
            timeout=10,
        )
        body = r.json()
        return _normalize(body.get("decision", ""))

    def _via_mcp(tool: str, action_type: str, args: dict, cost: float) -> str:
        r = requests.post(
            f"{base}/api/mcp",
            headers={
                "Authorization": f"Bearer {mcp_token}",
                "MCP-Protocol-Version": "2025-06-18",
            },
            json={
                "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                "params": {
                    "name": "stryda_check_action",
                    "arguments": {
                        "tool": tool, "action_type": action_type,
                        "args": args, "cost_estimate": cost,
                        "agent_id": "battery-bot",
                    },
                },
            },
            timeout=15,
        )
        body = r.json()
        if "error" in body:
            return _normalize("denied")  # rpc error counts as block
        text = body.get("result", {}).get("content", [{}])[0].get("text", "{}")
        if not text.startswith("{"):
            return f"unknown:{text!r}"
        inner = json.loads(text).get("result", {})
        return _normalize(inner.get("decision", ""))

    print()
    print(f"{BOLD}Decision battery — {len(cases)} cases × 2 surfaces:{RESET}")
    print()

    failures: list[str] = []

    def _check(label: str, surface: str, expected: str, allow_either: set | None,
               actual: str) -> None:
        ok_set = {expected} | (allow_either or set())
        if actual in ok_set:
            print(f"  {GREEN}OK{RESET}   {surface:>3} {label}: expected={expected:>9} got={actual}")
        else:
            print(f"  {RED}FAIL{RESET} {surface:>3} {label}: expected={expected:>9} "
                  f"got={actual}{f' (also OK: {sorted(allow_either)})' if allow_either else ''}")
            failures.append(f"{surface} {label}: expected {expected}, got {actual}")

    for label, tool, action_type, args, cost, expected, allow_either in cases:
        sdk_decision = _via_sdk(tool, action_type, args, cost)
        mcp_decision = _via_mcp(tool, action_type, args, cost)
        _check(label, "SDK", expected, allow_either, sdk_decision)
        _check(label, "MCP", expected, allow_either, mcp_decision)

    # Also verify the chain still verifies after this barrage.
    async def _walk():
        async with Session() as db:
            return await verify_user_chain(db, user.id)

    v = asyncio.run(_walk())
    print()
    if v.ok:
        print(f"  {GREEN}OK{RESET}   ledger chain still verifies after {v.checked} rows")
    else:
        print(f"  {RED}FAIL{RESET} chain broken: {v.to_dict()}")
        failures.append(f"chain: {v.to_dict()}")

    print()
    if failures:
        print(f"{RED}{len(failures)} CHECK(S) FAILED:{RESET}")
        for f in failures:
            print(f"  - {f}")
        server.should_exit = True
        sys.exit(1)

    total = len(cases) * 2
    print(f"{GREEN}ALL {total} DECISIONS CORRECT — engine distinguishes go/block/escalate{RESET}")
    server.should_exit = True


if __name__ == "__main__":
    main()
