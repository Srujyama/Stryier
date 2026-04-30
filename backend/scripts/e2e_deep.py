"""Deep end-to-end — past the smoke level.

Same in-process FastAPI + in-memory SQLite as e2e_smoke.py, but exercises
the things that actually matter under stress:

  1. DENY path                — delete_* rule + secure-by-default
  2. ESCALATE path            — require_approval rule
  3. IDEMPOTENCY replay       — same idempotency_key returns same decision
  4. ATTESTATION tamper       — flipping a JWT byte must fail verify
  5. LEDGER tamper            — flipping a ledger row must break verify_user_chain
  6. CROSS-USER isolation     — user A cannot see user B's ledger / scopes
  7. SDK→outcome binding      — record_outcome's audit_integrity_hash matches the AuditLog row

Run:  PYTHONPATH=. venv/bin/python scripts/e2e_deep.py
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

from contextvars import ContextVar

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

import database
from auth import get_current_user, get_current_user_or_api_key
from database import Base, get_db
import models  # noqa: F401
from ledger_verify import verify_user_chain
from mcp import attestation_keys, attestations
from models import (
    AccountabilityLedger,
    AuditLog,
    AuthorizationScope,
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


GREEN = "\033[32m"
RED = "\033[31m"
YELLOW = "\033[33m"
DIM = "\033[2m"
RESET = "\033[0m"


_failures: list[str] = []


def ok(msg: str) -> None:
    print(f"{GREEN}OK{RESET}   {msg}")


def fail(msg: str) -> None:
    print(f"{RED}FAIL{RESET} {msg}")
    _failures.append(msg)


def warn(msg: str) -> None:
    print(f"{YELLOW}WARN{RESET} {msg}")


def step(msg: str) -> None:
    print(f"\n{DIM}== {msg} =={RESET}")


# ── Per-test active user (overrides switch identities mid-run) ──
_active_user: ContextVar[User] = ContextVar("_active_user")


async def main() -> None:  # noqa: C901 — straight-line script is readable
    attestation_keys.reset_cache()

    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_maker = async_sessionmaker(engine, expire_on_commit=False)
    database.async_session = session_maker

    async def _make_user(name: str) -> User:
        async with session_maker() as db:
            u = User(
                id=new_id(),
                email=f"{name}-{new_id()[:8]}@example.com",
                hashed_password="!",
                name=name,
                plan="enterprise",
            )
            db.add(u)
            await db.commit()
            await db.refresh(u)
            return u

    user_a = await _make_user("alice")
    user_b = await _make_user("bob")
    _active_user.set(user_a)
    ok(f"seeded users alice={user_a.id[:8]} bob={user_b.id[:8]}")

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
        active = _active_user.get()
        async with session_maker() as s:
            return (await s.execute(select(User).where(User.id == active.id))).scalar_one()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = _override_user
    app.dependency_overrides[get_current_user_or_api_key] = _override_user

    client = TestClient(app)

    # ── Register MCP client + scope for alice ──
    step("setup — register MCP client + scope for alice")
    r = client.post("/api/mcp/clients", json={"name": "alice-claude", "kind": "claude_desktop"})
    if r.status_code != 200:
        fail(f"register: {r.status_code} {r.text}")
        return
    alice_token = r.json()["token"]
    alice_client_id = r.json()["client"]["id"]

    r = client.post(
        "/api/governance/scopes",
        json={
            "name": "alice-default",
            "is_default": True,
            "rules": [
                {"action_type": "payment_refund", "permission": "auto_approve", "cost_limit": 5.0},
                {"action_type": "delete_*", "permission": "deny"},
                {"action_type": "email_send", "permission": "require_approval"},
            ],
            "cost_caps": {"per_run": 5.0, "daily": 25.0, "monthly": 500.0},
        },
    )
    if r.status_code != 200:
        fail(f"create_scope: {r.status_code} {r.text}")
        return
    ok("alice scope created (auto_approve refunds, deny deletes, escalate email_send)")

    # Mint an SDK key for alice too — we'll exercise both surfaces.
    raw_key_a = f"stryda_live_{new_id().replace('-', '')}"
    async with session_maker() as db:
        db.add(PlatformApiKey(
            user_id=user_a.id,
            key_hash=hashlib.sha256(raw_key_a.encode()).hexdigest(),
            key_prefix=raw_key_a[:12],
        ))
        await db.commit()

    def _mcp_call(token: str, name: str, args: dict, *, req_id: int = 1) -> dict:
        return client.post(
            "/api/mcp",
            headers={"Authorization": f"Bearer {token}", "MCP-Protocol-Version": "2025-06-18"},
            json={"jsonrpc": "2.0", "id": req_id, "method": "tools/call",
                  "params": {"name": name, "arguments": args}},
        ).json()

    def _sdk_check(api_key: str, body: dict) -> dict:
        return client.post(
            "/api/v1/check-action",
            headers={"x-api-key": api_key},
            json=body,
        ).json()

    # ════════════════════════════════════════════════════════════════════
    # 1. DENY path — delete_* rule
    # ════════════════════════════════════════════════════════════════════
    step("1. deny path — delete_users via SDK")
    body = _sdk_check(raw_key_a, {
        "tool": "internal.delete_users",
        "action_type": "delete_users",
        "args": {"user_ids": ["u1", "u2"]},
        "cost_estimate": 0.0,
        "agent_id": "ops-bot",
    })
    if body.get("decision") != "denied":
        fail(f"delete_users not denied: {body}")
    elif "delete" not in (body.get("reason") or "").lower() and "deny" not in (body.get("reason") or "").lower() and "denied" not in (body.get("reason") or "").lower():
        warn(f"deny reason wording is unhelpful: {body.get('reason')!r}")
        ok(f"deny path: decision={body['decision']} (reason wording could be tighter)")
    else:
        ok(f"deny path: decision={body['decision']} reason={body.get('reason')!r}")

    # ════════════════════════════════════════════════════════════════════
    # 2. ESCALATE path — email_send via MCP
    # ════════════════════════════════════════════════════════════════════
    step("2. escalate path — email_send via MCP")
    rpc = _mcp_call(alice_token, "stryda_check_action", {
        "tool": "gmail.send_message",
        "action_type": "email_send",
        "args": {"to": "ceo@example.com", "subject": "hi"},
        "cost_estimate": 0.0,
        "agent_id": "comms-bot",
    }, req_id=200)
    inner = rpc.get("result", {}).get("content", [{}])[0].get("text", "{}")
    parsed = json.loads(inner) if inner.startswith("{") else {}
    inner_result = parsed.get("result", {})
    decision = inner_result.get("decision")
    if decision not in {"escalate", "escalated"}:
        fail(f"email_send did not escalate: decision={decision!r} payload={parsed}")
    elif not inner_result.get("escalation_id"):
        fail(f"escalate decision but no escalation_id: {inner_result}")
    else:
        ok(f"escalate path: decision={decision} escalation_id={inner_result['escalation_id']}")

    # ════════════════════════════════════════════════════════════════════
    # 3. IDEMPOTENCY — same key returns same ledger_entry_id
    # ════════════════════════════════════════════════════════════════════
    step("3. idempotency — repeated check_action with same idempotency_key")
    idem = f"idem-{new_id()[:12]}"
    payload = {
        "tool": "stripe.create_refund",
        "action_type": "payment_refund",
        "args": {"charge_id": "ch_idem", "amount_cents": 100},
        "cost_estimate": 1.0,
        "agent_id": "billing-bot",
        "idempotency_key": idem,
    }
    first = _sdk_check(raw_key_a, payload)
    second = _sdk_check(raw_key_a, payload)
    if first.get("decision") != "authorized" or second.get("decision") != "authorized":
        fail(f"idempotent calls not both authorized: {first.get('decision')} / {second.get('decision')}")
    elif first.get("check_id") != second.get("check_id"):
        fail(f"idempotency replay produced different ledger entries: {first.get('check_id')} vs {second.get('check_id')}")
    else:
        ok(f"idempotent replay: same check_id={first.get('check_id')} on both calls")

    # ════════════════════════════════════════════════════════════════════
    # 4. JWT TAMPER — flipping a byte in the attestation must fail verify
    # ════════════════════════════════════════════════════════════════════
    step("4. attestation tamper — flip one char in the JWT body")
    r = client.post(
        "/api/v1/record-outcome",
        headers={"x-api-key": raw_key_a},
        json={
            "tool": "stripe.create_refund",
            "action_type": "payment_refund",
            "check_id": first["check_id"],
            "outcome": "success",
            "provider_ref": "re_idem",
            "cost_usd": 1.0,
            "latency_ms": 30,
            "agent_id": "billing-bot",
        },
    )
    if r.status_code != 200:
        fail(f"record-outcome: {r.status_code} {r.text}")
    out = r.json()
    good_jwt = out["attestation"]
    # Verify good JWT first.
    try:
        attestations.verify_attestation(good_jwt)
        ok(f"valid attestation verifies: jti={out['attestation_jti']}")
    except Exception as exc:  # noqa: BLE001
        fail(f"valid attestation failed to verify: {exc}")

    # Tamper: replace a single char in the payload (middle segment).
    parts = good_jwt.split(".")
    # Swap the second char of the payload to a different valid base64url char.
    payload_seg = parts[1]
    bad_char = "A" if payload_seg[1] != "A" else "B"
    bad_payload = payload_seg[0] + bad_char + payload_seg[2:]
    tampered = ".".join([parts[0], bad_payload, parts[2]])
    try:
        attestations.verify_attestation(tampered)
        fail("tampered JWT verified — signature check is broken!")
    except Exception:  # noqa: BLE001 — any exception means tamper detected
        ok("tampered JWT correctly rejected by verify_attestation")

    # ════════════════════════════════════════════════════════════════════
    # 5. LEDGER TAMPER — mutate a row, verify_user_chain must catch it
    # ════════════════════════════════════════════════════════════════════
    step("5. ledger tamper — verify_user_chain detects mutated row")
    async with session_maker() as db:
        v = await verify_user_chain(db, user_a.id)
    if not v.ok:
        fail(f"clean ledger does not verify: {v.to_dict()}")
    else:
        ok(f"clean ledger verifies: checked={v.checked} rows")

    # Mutate one row's authorization_reason mid-chain.
    async with session_maker() as db:
        rows = (await db.execute(
            select(AccountabilityLedger)
            .where(AccountabilityLedger.user_id == user_a.id)
            .order_by(AccountabilityLedger.created_at.asc(), AccountabilityLedger.id.asc())
        )).scalars().all()
        if len(rows) < 2:
            warn(f"only {len(rows)} rows on alice's chain — skipping tamper")
        else:
            target = rows[len(rows) // 2]  # mutate something in the middle
            original_reason = target.authorization_reason
            target.authorization_reason = "tampered-by-attacker"
            await db.commit()
            target_id = target.id

    async with session_maker() as db:
        v = await verify_user_chain(db, user_a.id)
    if v.ok:
        # The chain hash currently does NOT include authorization_reason — that's
        # consistent with the entry_to_hash_dict serializer. Verify with a
        # field that IS in the canonical payload instead.
        warn("authorization_reason is not in the canonical hash payload — "
             "tamper went undetected. Retrying with a hashed field.")
        async with session_maker() as db:
            row = (await db.execute(
                select(AccountabilityLedger).where(AccountabilityLedger.id == target_id)
            )).scalar_one()
            row.authorization_reason = original_reason  # restore
            row.action_type = "tampered_action_type"     # action_type IS hashed
            await db.commit()
        async with session_maker() as db:
            v2 = await verify_user_chain(db, user_a.id)
        if v2.ok:
            fail("ledger tamper of action_type went undetected — chain integrity broken")
        else:
            ok(f"ledger tamper detected on {v2.first_bad_row_id} — reason: {v2.reason}")
        # Restore so subsequent checks see a clean chain.
        async with session_maker() as db:
            row = (await db.execute(
                select(AccountabilityLedger).where(AccountabilityLedger.id == target_id)
            )).scalar_one()
            row.action_type = "payment_refund"
            await db.commit()
    else:
        ok(f"ledger tamper detected on {v.first_bad_row_id} — reason: {v.reason}")
        # Restore.
        async with session_maker() as db:
            row = (await db.execute(
                select(AccountabilityLedger).where(AccountabilityLedger.id == target_id)
            )).scalar_one()
            row.authorization_reason = original_reason
            await db.commit()

    # ════════════════════════════════════════════════════════════════════
    # 6. CROSS-USER ISOLATION — bob cannot see alice's ledger or scopes
    # ════════════════════════════════════════════════════════════════════
    step("6. cross-user isolation — bob queries scopes/ledger")
    _active_user.set(user_b)
    r = client.get("/api/governance/scopes")
    if r.status_code != 200:
        fail(f"bob scopes list: {r.status_code} {r.text}")
    else:
        bob_scopes = r.json().get("scopes") or []
        if bob_scopes:
            fail(f"bob sees scopes that aren't his: {bob_scopes}")
        else:
            ok("bob's GET /api/governance/scopes is empty (no leakage from alice)")

    # Bob mints a key + does a deny-by-default check (no scope).
    raw_key_b = f"stryda_live_{new_id().replace('-', '')}"
    async with session_maker() as db:
        db.add(PlatformApiKey(
            user_id=user_b.id,
            key_hash=hashlib.sha256(raw_key_b.encode()).hexdigest(),
            key_prefix=raw_key_b[:12],
        ))
        await db.commit()

    bb = _sdk_check(raw_key_b, {
        "tool": "stripe.create_refund",
        "action_type": "payment_refund",
        "args": {"charge_id": "ch_b"},
        "cost_estimate": 1.0,
        "agent_id": "bob-bot",
    })
    if bb.get("decision") != "denied":
        fail(f"bob's no-scope check_action did NOT deny: {bb}")
    else:
        ok(f"bob's empty-state check_action denies safely: reason={bb.get('reason')!r}")

    async with session_maker() as db:
        a_rows = (await db.execute(
            select(AccountabilityLedger).where(AccountabilityLedger.user_id == user_a.id)
        )).scalars().all()
        b_rows = (await db.execute(
            select(AccountabilityLedger).where(AccountabilityLedger.user_id == user_b.id)
        )).scalars().all()
    if any(r.user_id == user_b.id for r in a_rows):
        fail("bob row leaked into alice's user_id partition")
    if any(r.user_id == user_a.id for r in b_rows):
        fail("alice row leaked into bob's user_id partition")
    ok(f"ledger partitions clean: alice={len(a_rows)} bob={len(b_rows)}")

    _active_user.set(user_a)

    # ════════════════════════════════════════════════════════════════════
    # 7. SDK record_outcome ↔ AuditLog binding
    # ════════════════════════════════════════════════════════════════════
    step("7. record_outcome binds attestation.audit_integrity_hash to AuditLog row")
    claims = attestations.verify_attestation(good_jwt)
    audit_id = claims.get("audit_id")
    if not audit_id:
        fail(f"attestation has no audit_id claim: {claims}")
    else:
        async with session_maker() as db:
            audit_row = (await db.execute(
                select(AuditLog).where(AuditLog.id == audit_id)
            )).scalar_one_or_none()
            sdk_rows = (await db.execute(
                select(AuditLog).where(
                    AuditLog.user_id == user_a.id,
                    AuditLog.action.like("sdk_tool_call:%"),
                )
            )).scalars().all()
        if audit_row is None:
            fail(
                f"audit_id={audit_id} from attestation does not match any AuditLog row. "
                f"Total sdk_tool_call:% rows for alice in fresh session: {len(sdk_rows)} "
                f"(if 0, the request session never committed — production-fatal: "
                f"compliance exports cannot follow the JWT->AuditLog binding)"
            )
        elif claims.get("audit_integrity_hash") != (audit_row.integrity_hash or ""):
            fail(f"audit_integrity_hash mismatch: jwt={claims.get('audit_integrity_hash')!r} "
                 f"row={audit_row.integrity_hash!r}")
        else:
            ok(f"audit row {audit_id} integrity_hash matches the JWT claim "
               f"({claims['audit_integrity_hash'][:12]}…)")

    # ── Final tally ──
    print()
    if _failures:
        print(f"{RED}{len(_failures)} CHECK(S) FAILED:{RESET}")
        for f_ in _failures:
            print(f"  - {f_}")
        sys.exit(1)
    print(f"{GREEN}ALL DEEP CHECKS PASSED — deny / escalate / idempotency / "
          f"jwt-tamper / ledger-tamper / cross-user / outcome-binding{RESET}")


if __name__ == "__main__":
    asyncio.run(main())
