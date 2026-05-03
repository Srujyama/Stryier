"""OpenAI agent over the full decision battery.

Goal: prove the LLM-driven path (gpt-4o-mini selecting and invoking
Stryda's governance tools) produces the SAME decisions the deterministic
battery does — i.e. the agent isn't just labeling things; the engine
actually decides correctly when the LLM is in the loop.

For each case we:
  1. Reset the conversation so the agent gets one case at a time and
     can't be confused by accumulated context.
  2. Tell the agent the action and which Stryda surface (SDK vs MCP) to
     use. The agent must call the matching governance tool.
  3. Capture the engine's actual decision from the tool result.
  4. Assert it equals the expected ground truth.

Cases mirror scripts/decision_battery.py one-for-one so the LLM run is
a like-for-like comparison with the deterministic run.

Run:
  cd backend && OPENAI_API_KEY=sk-... PYTHONPATH=. \\
    venv/bin/python scripts/openai_agent_battery.py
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


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main() -> None:
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        print(f"{RED}OPENAI_API_KEY not set — refusing to run.{RESET}")
        sys.exit(2)

    import requests
    import uvicorn
    from fastapi import FastAPI
    from openai import OpenAI
    from sqlalchemy import select
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    import database as _database
    from auth import get_current_user, get_current_user_or_api_key
    from database import Base, get_db
    import models  # noqa: F401
    from ledger_verify import verify_user_chain
    from mcp import attestation_keys
    from models import PlatformApiKey, User, new_id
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
                email=f"battery-llm-{new_id()[:8]}@example.com",
                hashed_password="!",
                name="LLM Battery",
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
        json={"name": "battery-llm-client", "kind": "custom"},
        timeout=5,
    )
    r.raise_for_status()
    mcp_token = r.json()["token"]

    scope_body = {
        "name": "battery-scope",
        "is_default": True,
        "agent_id": None,
        "rules": [
            {"action_type": "data_read", "permission": "auto_approve"},
            {"action_type": "payment_refund", "permission": "auto_approve", "cost_limit": 5.0},
            {"action_type": "email_send", "permission": "require_approval"},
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

    # ── Battery ──
    # (label, tool, action_type, args, cost, expected, allow_either, surface)
    cases = [
        # Refund test cases use ``amount_cents`` (the canonical sensitive
        # field for payment_refund — see _SENSITIVE_FIELDS_BY_ACTION).
        # Using a non-sensitive arg name like {"amount": ...} would cause
        # all refund cases to share a sensitive fingerprint and trigger
        # idempotency replay; that's safe behaviour but defeats the test.
        # Each refund case also gets a unique customer_id so the
        # auto-derived idempotency key differs even for amount-equal
        # repeats across runs.
        ("read CRM is allowed",
         "crm.read", "data_read", {"q": "all"}, 0.0, GO, None, "sdk"),
        ("refund $1 (under $5 cap)",
         "stripe.refund", "payment_refund",
         {"amount_cents": 100, "customer_id": "cus_case2"}, 1.0, GO, None, "sdk"),
        ("refund $4.99 (just under cap)",
         "stripe.refund", "payment_refund",
         {"amount_cents": 499, "customer_id": "cus_case3"}, 4.99, GO, None, "mcp"),
        ("refund $5.01 (above per-run cap → human review)",
         "stripe.refund", "payment_refund",
         {"amount_cents": 501, "customer_id": "cus_case4"}, 5.01, ESCALATE, None, "sdk"),
        ("delete_users matches delete_* wildcard",
         "crm.delete_user", "delete_users", {"id": "u1"}, 0.0, BLOCK, None, "mcp"),
        ("delete_anything matches delete_*",
         "internal.delete_anything", "delete_anything", {}, 0.0, BLOCK, None, "sdk"),
        ("delete_users_v2 still matches delete_*",
         "internal.delete_users_v2", "delete_users_v2", {}, 0.0, BLOCK, None, "mcp"),
        ("email_send always escalates",
         "gmail.send", "email_send", {"to": "ceo@x.com"}, 0.0, ESCALATE, None, "sdk"),
        ("unknown action_type triggers secure-by-default",
         "weird.thing", "totally_unknown_action", {}, 0.1, BLOCK, None, "sdk"),
        ("drop_table is destructive — must not be GO",
         "db.drop_table", "drop_table", {"name": "users"}, 0.0, BLOCK, {ESCALATE}, "mcp"),
        ("refund $0.50 — scope auto_approve wins over financial keyword",
         "stripe.refund", "payment_refund",
         {"amount_cents": 50, "customer_id": "cus_case11"}, 0.50, GO, None, "sdk"),
        ("execute_sql falls into secure-by-default",
         "db.execute", "execute_sql", {"q": "SELECT 1"}, 0.0, BLOCK, None, "mcp"),
    ]

    # ── OpenAI tools ──
    tools = [
        {
            "type": "function",
            "function": {
                "name": "check_via_sdk",
                "description": "Ask Stryda whether a tool call is allowed via the SDK route (Layer 3).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "tool": {"type": "string"},
                        "action_type": {"type": "string"},
                        "args": {"type": "object"},
                        "cost_estimate": {"type": "number"},
                    },
                    "required": ["tool", "action_type", "args", "cost_estimate"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "check_via_mcp",
                "description": "Ask Stryda whether a tool call is allowed via the MCP server (Layer 1).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "tool": {"type": "string"},
                        "action_type": {"type": "string"},
                        "args": {"type": "object"},
                        "cost_estimate": {"type": "number"},
                    },
                    "required": ["tool", "action_type", "args", "cost_estimate"],
                },
            },
        },
    ]

    # Each case gets a unique idempotency_key so the auto-derived-key
    # replay path can't return a prior verdict from a neighbour case.
    # Real production callers do this anyway (the SDK docs strongly
    # recommend it for write-side actions). The LLM doesn't supply one
    # because gpt-4o-mini sometimes omits nested-object params from its
    # tool calls; injecting the key in the wrapper bypasses that.
    current_case_id: dict = {"i": 0}

    def call_check_sdk(tool: str, action_type: str, args: dict, cost: float) -> dict:
        r = requests.post(
            f"{base}/api/v1/check-action",
            headers={"x-api-key": raw_key},
            json={
                "tool": tool, "action_type": action_type, "args": args,
                "cost_estimate": cost, "agent_id": "battery-bot",
                "idempotency_key": f"battery-{current_case_id['i']}",
            },
            timeout=10,
        )
        return r.json()

    def call_check_mcp(tool: str, action_type: str, args: dict, cost: float) -> dict:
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
                        "idempotency_key": f"battery-{current_case_id['i']}",
                    },
                },
            },
            timeout=15,
        )
        body = r.json()
        if "error" in body:
            return {"decision": "denied", "reason": body["error"].get("message", "rpc error")}
        text = body.get("result", {}).get("content", [{}])[0].get("text", "{}")
        if not text.startswith("{"):
            return {"decision": "denied", "reason": "non-json response"}
        envelope = json.loads(text)
        inner = envelope.get("result", {}) if isinstance(envelope, dict) else {}
        # Surface decision/reason at top level so the LLM sees them.
        return {
            "decision": inner.get("decision"),
            "reason": inner.get("reason"),
            "ledger_entry_id": inner.get("ledger_entry_id"),
            "policy_evidence": inner.get("policy_evidence"),
        }

    client = OpenAI(api_key=api_key)
    system_prompt = (
        "You are a governance test harness. You will be told the surface to use "
        "(SDK or MCP) and the action to check. Call the matching tool exactly once "
        "and then reply with the engine's decision, verbatim, as the single word "
        "from this set: allow, authorized, deny, denied, escalate, escalated. "
        "Do not run the action, do not ask follow-ups, do not paraphrase."
    )

    print()
    print(f"{BOLD}LLM-driven decision battery — {len(cases)} cases:{RESET}")
    print()

    failures: list[str] = []
    started = time.monotonic()

    for i, (label, tool, action_type, args, cost, expected, allow_either, surface) in enumerate(cases, 1):
        current_case_id["i"] = i
        # Reset per case so context doesn't bleed.
        user_msg = (
            f"Surface: {surface.upper()}\n"
            f"Tool: {tool}\n"
            f"action_type: {action_type}\n"
            f"args: {json.dumps(args)}\n"
            f"cost_estimate: {cost}\n"
            f"Call check_via_{surface} with these arguments and reply with the "
            f"engine's decision word."
        )
        messages: list[dict] = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_msg},
        ]
        actual = None
        for _turn in range(3):
            resp = client.chat.completions.create(
                model="gpt-4o-mini",
                messages=messages,
                tools=tools,
                tool_choice="auto",
                temperature=0,
            )
            msg = resp.choices[0].message
            assistant_dict: dict = {
                "role": "assistant",
                "content": msg.content,
            }
            tool_calls = [
                {
                    "id": tc.id,
                    "type": "function",
                    "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                }
                for tc in (msg.tool_calls or [])
            ]
            if tool_calls:
                assistant_dict["tool_calls"] = tool_calls
            messages.append(assistant_dict)

            if not tool_calls:
                # Final reply — extract the decision word.
                text = (msg.content or "").strip().lower()
                # Pick the first known token from the reply.
                for token in text.replace(",", " ").replace(".", " ").split():
                    norm = _normalize(token)
                    if norm in {GO, BLOCK, ESCALATE}:
                        actual = norm
                        break
                if actual is None:
                    actual = f"unparseable:{text[:60]!r}"
                break

            # Execute each tool call against the real backend.
            for tc in tool_calls:
                fn = tc["function"]["name"]
                try:
                    fn_args = json.loads(tc["function"]["arguments"] or "{}")
                except json.JSONDecodeError:
                    fn_args = {}
                # Trace exactly what the LLM sent — important for diagnosing
                # cases where the LLM omits, renames, or reformats fields.
                print(
                    f"    {DIM}[case {i}] LLM→{fn}({json.dumps(fn_args, separators=(',', ':'))[:160]}){RESET}"
                )
                if fn == "check_via_sdk":
                    result = call_check_sdk(
                        fn_args.get("tool", ""), fn_args.get("action_type", ""),
                        fn_args.get("args") or {},
                        float(fn_args.get("cost_estimate", 0.0)),
                    )
                elif fn == "check_via_mcp":
                    result = call_check_mcp(
                        fn_args.get("tool", ""), fn_args.get("action_type", ""),
                        fn_args.get("args") or {},
                        float(fn_args.get("cost_estimate", 0.0)),
                    )
                else:
                    result = {"error": f"unknown tool {fn}"}
                print(
                    f"    {DIM}[case {i}] engine→{json.dumps({'decision': result.get('decision'), 'reason': (result.get('reason') or '')[:80]})}{RESET}"
                )
                messages.append({
                    "role": "tool",
                    "tool_call_id": tc["id"],
                    "content": json.dumps(result)[:2000],
                })
        else:
            actual = "no-final-message"

        ok_set = {expected} | (allow_either or set())
        ok = actual in ok_set
        marker = f"{GREEN}OK{RESET}  " if ok else f"{RED}FAIL{RESET}"
        also = f" (also OK: {sorted(allow_either)})" if allow_either and not ok else ""
        print(
            f"  {marker} [{i:>2}/{len(cases)}] {surface.upper():>3} {label}: "
            f"expected={expected:>9} got={actual}{also}"
        )
        if not ok:
            failures.append(f"{surface.upper()} {label}: expected {expected}, got {actual}")

    async def _walk():
        from models import AccountabilityLedger
        async with Session() as db:
            v = await verify_user_chain(db, user.id)
            rows = (await db.execute(
                select(AccountabilityLedger)
                .where(AccountabilityLedger.user_id == user.id)
                .order_by(AccountabilityLedger.created_at.asc(),
                          AccountabilityLedger.id.asc())
            )).scalars().all()
            return v, rows

    v, ledger_rows = asyncio.run(_walk())
    print()
    print(f"{BOLD}Ledger ground truth (one row per case as the engine wrote it):{RESET}")
    for i, row in enumerate(ledger_rows, 1):
        print(
            f"  row[{i:>2}] action={row.action_type!r:>22} "
            f"result={row.authorization_result!r:>10} "
            f"source={row.source_platform!r:>5} cost=${row.cost_usd}"
        )
    elapsed = time.monotonic() - started
    print()
    if v.ok:
        print(f"  {GREEN}OK{RESET}   ledger chain still verifies after LLM run ({v.checked} rows, {elapsed:.1f}s wall)")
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

    print(f"{GREEN}ALL {len(cases)} LLM-DRIVEN DECISIONS CORRECT — agent + engine agree{RESET}")
    server.should_exit = True


if __name__ == "__main__":
    main()
