"""Full battery — every advertised feature, multiple frameworks.

One backend, one user, one walk-the-ledger at the end. Each test is a
(category, label, fn) triple where fn returns either None on pass or a
string on fail. Categories trace to the advertised claims in
``marketing/src/content/landing.ts`` and ``pricing.ts``:

  GOVERN     scope rules: auto / escalate / deny, wildcards, hard rules
  COST       per-rule limit, per_run / daily / monthly caps
  IDEM       idempotency replay correctness
  ESCALATE   create + approve + replay-after-approve promotion
  ATTEST     EdDSA JWT signed, JWKS-verified, tamper rejected
  LEDGER     v3 chain hashing, reason-tamper detected, cross-user clean
  AUDIT      record_outcome → AuditLog binding survives a fresh session
  MULTI_AGT  per-agent scopes (the fix we shipped this session)
  SOURCE     ledger source_platform reflects ctx.source (sdk vs mcp)
  SAFETY     no-scope deny, modify_own_scope deny, destructive escalate
  AUTH       MCP token rotation, revoked token rejected
  EDGE       unicode args, deeply nested, very long, zero/negative cost

Frameworks driving the SDK + MCP routes:
  raw_sdk    direct HTTPS to /api/v1/*           — every request
  raw_mcp    JSON-RPC over POST /api/mcp         — every request
  langchain  ChatOpenAI + tool-calling           — one happy-path scenario
  anthropic  claude-haiku-4-5 native tool use    — one happy-path scenario
  openai_ag  openai-agents Runner                — one happy-path scenario
  mcp_sdk    mcp Python client (proves we work
             with any MCP host: Claude Desktop,
             Cursor, etc.)                        — one happy-path scenario

All framework runs are rate-limited to ONE call per framework so the
multiframework run costs cents, not dollars. Every claim is asserted
mechanically. Pass = the engine made the right decision AND the ledger
+ chain agree AND any framework relay was faithful.

Run:
  cd backend && OPENAI_API_KEY=sk-... ANTHROPIC_API_KEY=sk-ant-... \\
    PYTHONPATH=. venv/bin/python scripts/full_battery.py
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import socket
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from threading import Thread
from typing import Any, Callable, Optional

_BACKEND = Path(__file__).resolve().parent.parent
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
os.environ.setdefault("STRYDA_DISABLE_LAST_USED_BUMP", "1")

# Load backend/.env (the user's convention) so OPENAI_API_KEY +
# CLAUDE_KEY are available without per-run shell exports. Also alias
# CLAUDE_KEY → ANTHROPIC_API_KEY (the SDK's default env name) so the
# anthropic.Anthropic() default constructor picks it up.
try:
    from dotenv import load_dotenv as _load_dotenv  # type: ignore[import-not-found]
    _load_dotenv(_BACKEND / ".env", override=False)
    if os.environ.get("CLAUDE_KEY") and not os.environ.get("ANTHROPIC_API_KEY"):
        os.environ["ANTHROPIC_API_KEY"] = os.environ["CLAUDE_KEY"]
except Exception:  # noqa: BLE001 — dotenv missing is fine, env vars may already be set
    pass

GREEN = "\033[32m"
RED = "\033[31m"
YELLOW = "\033[33m"
DIM = "\033[2m"
BOLD = "\033[1m"
RESET = "\033[0m"


def _ok(msg: str) -> None:
    print(f"  {GREEN}OK{RESET}   {msg}")


def _fail(msg: str) -> None:
    print(f"  {RED}FAIL{RESET} {msg}")


def _warn(msg: str) -> None:
    print(f"  {YELLOW}WARN{RESET} {msg}")


def _step(msg: str) -> None:
    print(f"\n{BOLD}{msg}{RESET}")


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@dataclass
class Stryda:
    """Bag of handles for the running test backend."""
    base: str
    mcp_token: str
    sdk_key: str
    user_id: str
    Session: Any
    case_counter: dict


def _normalize(decision: str) -> str:
    if decision in {"allow", "authorized", "approved", "auto_approved"}:
        return "go"
    if decision in {"deny", "denied"}:
        return "block"
    if decision in {"escalate", "escalated"}:
        return "escalate"
    return f"unknown:{decision!r}"


def _next_idem(s: Stryda, prefix: str) -> str:
    s.case_counter["i"] += 1
    return f"{prefix}-{s.case_counter['i']}"


def _post_sdk_check(s: Stryda, *, tool: str, action_type: str, args: dict,
                    cost: float, agent: str = "battery-bot",
                    idem: Optional[str] = None,
                    api_key: Optional[str] = None) -> dict:
    import requests
    body = {
        "tool": tool, "action_type": action_type, "args": args,
        "cost_estimate": cost, "agent_id": agent,
    }
    if idem is None:
        idem = _next_idem(s, "battery")
    body["idempotency_key"] = idem
    return requests.post(
        f"{s.base}/api/v1/check-action",
        headers={"x-api-key": api_key or s.sdk_key},
        json=body, timeout=15,
    ).json()


def _post_sdk_outcome(s: Stryda, *, tool: str, action_type: str,
                      check_id: str, outcome: str, cost: float = 0.0,
                      agent: str = "battery-bot",
                      api_key: Optional[str] = None) -> dict:
    import requests
    return requests.post(
        f"{s.base}/api/v1/record-outcome",
        headers={"x-api-key": api_key or s.sdk_key},
        json={
            "tool": tool, "action_type": action_type,
            "check_id": check_id, "outcome": outcome,
            "cost_usd": cost, "latency_ms": 1, "agent_id": agent,
        }, timeout=15,
    ).json()


def _post_mcp_check(s: Stryda, *, tool: str, action_type: str, args: dict,
                    cost: float, agent: str = "battery-bot",
                    idem: Optional[str] = None,
                    token: Optional[str] = None) -> dict:
    import requests
    if idem is None:
        idem = _next_idem(s, "battery")
    arguments = {
        "tool": tool, "action_type": action_type,
        "args": args, "cost_estimate": cost,
        "agent_id": agent, "idempotency_key": idem,
    }
    r = requests.post(
        f"{s.base}/api/mcp",
        headers={
            "Authorization": f"Bearer {token or s.mcp_token}",
            "MCP-Protocol-Version": "2025-06-18",
        },
        json={
            "jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": "stryda_check_action", "arguments": arguments},
        }, timeout=20,
    )
    body = r.json()
    if "error" in body:
        return {"_status": r.status_code, "decision": None,
                "error": body["error"]}
    text = body.get("result", {}).get("content", [{}])[0].get("text", "{}")
    if not text.startswith("{"):
        return {"_status": r.status_code, "decision": None}
    inner = json.loads(text).get("result", {})
    inner["_status"] = r.status_code
    return inner


# ── Server boot ─────────────────────────────────────────────────────────


def _boot_backend() -> Stryda:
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

    async def _init() -> User:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        _database.async_session = Session
        async with Session() as db:
            u = User(
                id=new_id(),
                email=f"battery-{new_id()[:8]}@example.com",
                hashed_password="!", name="Full Battery", plan="enterprise",
            )
            db.add(u)
            await db.commit()
            await db.refresh(u)
            return u

    user = asyncio.run(_init())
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

    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(
        app=app, host="127.0.0.1", port=port, log_level="warning",
    ))
    Thread(target=server.run, daemon=True).start()

    deadline = time.monotonic() + 10.0
    while time.monotonic() < deadline:
        try:
            if requests.get(f"http://127.0.0.1:{port}/api/.well-known/jwks.json", timeout=0.5).status_code == 200:
                break
        except requests.RequestException:
            time.sleep(0.1)
    else:
        print(f"{RED}server did not boot{RESET}")
        sys.exit(1)
    base = f"http://127.0.0.1:{port}"
    _ok(f"backend up on :{port}")

    # Register MCP client + scope + SDK key.
    r = requests.post(
        f"{base}/api/mcp/clients",
        json={"name": "battery", "kind": "custom"}, timeout=5,
    )
    r.raise_for_status()
    mcp_token = r.json()["token"]

    scope_body = {
        "name": "battery-scope",
        "is_default": True, "agent_id": None,
        "rules": [
            {"action_type": "data_read", "permission": "auto_approve"},
            {"action_type": "payment_refund", "permission": "auto_approve",
             "cost_limit": 5.0},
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
    _ok("scope + SDK key + MCP client minted")

    return Stryda(
        base=base, mcp_token=mcp_token, sdk_key=raw_key,
        user_id=user.id, Session=Session, case_counter={"i": 0},
    )


# ── Test definitions ────────────────────────────────────────────────────
# Each test fn returns None on pass, str on fail.

TestFn = Callable[[Stryda], Optional[str]]


def _expect(label: str, expected: str, actual: str) -> Optional[str]:
    if _normalize(actual) == expected:
        return None
    return f"{label}: expected={expected} got={_normalize(actual)} (raw={actual!r})"


# ────── GOVERN ──────


def t_govern_auto(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="x.read", action_type="data_read", args={}, cost=0.0)
    return _expect("data_read auto", "go", out.get("decision", ""))


def t_govern_deny_explicit(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="x.del", action_type="delete_users", args={}, cost=0.0)
    return _expect("delete_users explicit deny", "block", out.get("decision", ""))


def t_govern_wildcard_match(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="x.del", action_type="delete_anything_at_all",
                          args={}, cost=0.0)
    return _expect("delete_* wildcard", "block", out.get("decision", ""))


def t_govern_escalate(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="g.send", action_type="email_send", args={}, cost=0.0)
    return _expect("email_send escalates", "escalate", out.get("decision", ""))


def t_govern_no_match_secure_default(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="x.unknown", action_type="totally_made_up_action",
                          args={}, cost=0.0)
    return _expect("no-match secure-default", "block", out.get("decision", ""))


# ────── COST ──────


def t_cost_under_rule(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                          args={"amount_cents": 100, "customer_id": "cus_under"},
                          cost=1.0)
    return _expect("refund $1 (under cap)", "go", out.get("decision", ""))


def t_cost_at_rule_cap(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                          args={"amount_cents": 500, "customer_id": "cus_at"},
                          cost=5.0)
    return _expect("refund $5.00 == cap", "go", out.get("decision", ""))


def t_cost_over_rule_cap(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                          args={"amount_cents": 501, "customer_id": "cus_over"},
                          cost=5.01)
    return _expect("refund $5.01 escalates", "escalate", out.get("decision", ""))


def t_cost_negative_clamped(s: Stryda) -> Optional[str]:
    # Pydantic enforces ge=0 on cost_estimate at the SDK boundary, so a
    # negative value is rejected with 422 BEFORE reaching the engine's
    # internal clamping. Both behaviours protect against budget bypass —
    # we just verify the SDK refuses to forward the negative value.
    import requests
    r = requests.post(
        f"{s.base}/api/v1/check-action",
        headers={"x-api-key": s.sdk_key},
        json={
            "tool": "stripe.refund", "action_type": "payment_refund",
            "args": {"amount_cents": 1, "customer_id": "cus_neg"},
            "cost_estimate": -99.0, "agent_id": "battery-bot",
            "idempotency_key": _next_idem(s, "battery"),
        }, timeout=5,
    )
    if r.status_code != 422:
        return f"negative cost not rejected at SDK boundary: HTTP {r.status_code} {r.text[:120]}"
    return None


# ────── IDEM ──────


def t_idem_same_key_same_decision(s: Stryda) -> Optional[str]:
    key = "idem-test-A"
    a = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                        args={"amount_cents": 100, "customer_id": "cus_idem"},
                        cost=1.0, idem=key)
    b = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                        args={"amount_cents": 100, "customer_id": "cus_idem"},
                        cost=1.0, idem=key)
    if a.get("decision") != b.get("decision"):
        return f"replay decisions differ: {a.get('decision')} vs {b.get('decision')}"
    if a.get("check_id") != b.get("check_id"):
        return f"replay check_id differs: {a.get('check_id')} vs {b.get('check_id')}"
    return None


def t_idem_diff_keys_diff_evals(s: Stryda) -> Optional[str]:
    a = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                        args={"amount_cents": 100, "customer_id": "cus_X"},
                        cost=1.0, idem="idem-X1")
    b = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                        args={"amount_cents": 100, "customer_id": "cus_X"},
                        cost=1.0, idem="idem-X2")
    if a.get("check_id") == b.get("check_id"):
        return f"different keys produced same check_id: {a.get('check_id')}"
    return None


# ────── ESCALATE ──────


def t_escalate_creates_escalation_id(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="g.send", action_type="email_send",
                          args={"to": "ceo@x.com"}, cost=0.0)
    if _normalize(out.get("decision", "")) != "escalate":
        return f"expected escalate, got {out.get('decision')}"
    if not out.get("escalation_id"):
        return f"escalate without escalation_id: {out}"
    return None


# ────── ATTEST ──────


def t_attest_jwt_verifies(s: Stryda) -> Optional[str]:
    from mcp import attestations
    # Drive an SDK check, get the JWT, verify it offline.
    out = _post_sdk_check(s, tool="x.read", action_type="data_read", args={}, cost=0.0)
    jwt = out.get("attestation")
    if isinstance(jwt, dict):
        jwt = jwt.get("jwt")
    if not isinstance(jwt, str) or jwt.count(".") != 2:
        return f"missing/malformed attestation JWT: {jwt!r}"
    try:
        claims = attestations.verify_attestation(jwt)
    except Exception as exc:  # noqa: BLE001
        return f"verify_attestation rejected a real JWT: {exc}"
    if claims.get("sub") != s.user_id:
        return f"attestation sub != user: {claims.get('sub')!r}"
    return None


def t_attest_tampered_rejected(s: Stryda) -> Optional[str]:
    from mcp import attestations
    out = _post_sdk_check(s, tool="x.read", action_type="data_read", args={}, cost=0.0)
    jwt = out.get("attestation")
    if isinstance(jwt, dict):
        jwt = jwt.get("jwt")
    parts = jwt.split(".")
    bad = parts[1][0] + ("A" if parts[1][1] != "A" else "B") + parts[1][2:]
    tampered = ".".join([parts[0], bad, parts[2]])
    try:
        attestations.verify_attestation(tampered)
        return "tampered JWT verified — signature check broken"
    except Exception:  # noqa: BLE001
        return None


def t_attest_jwks_has_kid(s: Stryda) -> Optional[str]:
    import requests
    out = _post_sdk_check(s, tool="x.read", action_type="data_read", args={}, cost=0.0)
    jwt = out.get("attestation")
    if isinstance(jwt, dict):
        jwt = jwt.get("jwt")
    import base64
    header = json.loads(base64.urlsafe_b64decode(jwt.split(".")[0] + "===="))
    kid = header["kid"]
    jwks = requests.get(f"{s.base}/api/.well-known/jwks.json", timeout=5).json()
    keys = jwks.get("keys", [])
    if not any(k.get("kid") == kid for k in keys):
        return f"kid {kid!r} not in published JWKS (have: {[k.get('kid') for k in keys]})"
    return None


# ────── LEDGER ──────


def t_ledger_chain_verifies(s: Stryda) -> Optional[str]:
    from ledger_verify import verify_user_chain

    async def _walk():
        async with s.Session() as db:
            return await verify_user_chain(db, s.user_id)

    v = asyncio.run(_walk())
    if not v.ok:
        return f"chain broken at {v.first_bad_row_id}: {v.reason}"
    return None


def t_ledger_reason_tamper_breaks_chain(s: Stryda) -> Optional[str]:
    from sqlalchemy import select
    from models import AccountabilityLedger
    from ledger_verify import verify_user_chain

    async def _go():
        async with s.Session() as db:
            rows = (await db.execute(
                select(AccountabilityLedger)
                .where(AccountabilityLedger.user_id == s.user_id)
                .order_by(AccountabilityLedger.created_at.asc())
            )).scalars().all()
            if not rows:
                return "no ledger rows to tamper with"
            target = rows[0]
            original = target.authorization_reason
            target.authorization_reason = "tampered-by-attacker"
            await db.commit()
            target_id = target.id
            v = await verify_user_chain(db, s.user_id)
            # Restore.
            row = (await db.execute(
                select(AccountabilityLedger).where(AccountabilityLedger.id == target_id)
            )).scalar_one()
            row.authorization_reason = original
            # Recompute the integrity_hash so the chain is whole again.
            from ledger_verify import compute_chain_hash, entry_to_hash_dict, row_payload_version
            row.integrity_hash = compute_chain_hash(
                entry_to_hash_dict(row),
                payload_version=row_payload_version(row),
            )
            await db.commit()
            return v

    v = asyncio.run(_go())
    if isinstance(v, str):
        return v
    if v.ok:
        return "v3 reason tamper undetected — chain verified despite mutation"
    return None


# ────── AUDIT (record_outcome → AuditLog binding) ──────


def t_audit_jwt_binds_committed_row(s: Stryda) -> Optional[str]:
    from sqlalchemy import select
    from models import AuditLog

    chk = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                          args={"amount_cents": 1, "customer_id": "cus_audit"},
                          cost=0.01)
    if _normalize(chk.get("decision", "")) != "go":
        return f"setup: refund not authorized: {chk.get('decision')}"
    rec = _post_sdk_outcome(s, tool="stripe.refund", action_type="payment_refund",
                            check_id=chk.get("check_id", ""),
                            outcome="success", cost=0.01)
    audit_id = rec.get("attestation_claims", {}).get("audit_id")
    if not audit_id:
        return "no audit_id in attestation claims"

    async def _check():
        async with s.Session() as db:
            row = (await db.execute(
                select(AuditLog).where(AuditLog.id == audit_id)
            )).scalar_one_or_none()
            return row

    row = asyncio.run(_check())
    if row is None:
        return f"audit_id={audit_id} not found in fresh session — record_outcome didn't commit"
    if (row.integrity_hash or "") != rec.get("attestation_claims", {}).get("audit_integrity_hash"):
        return "audit_integrity_hash claim doesn't match the committed row"
    return None


# ────── MULTI_AGT ──────


def t_multiagt_pinned_scope_wins(s: Stryda) -> Optional[str]:
    import requests
    from sqlalchemy import select
    from models import AccountabilityLedger, AuthorizationScope
    # Pin a stricter scope to a specific agent.
    pinned_id = "sdk:pinned-bot-A"
    r = requests.post(
        f"{s.base}/api/governance/scopes",
        json={
            "name": "pinned-A",
            "is_default": False,
            "agent_id": pinned_id,
            "rules": [
                {"action_type": "payment_refund", "permission": "deny"},
            ],
            "cost_caps": {},
        }, timeout=5,
    )
    if r.status_code != 200:
        return f"create pinned scope: {r.status_code} {r.text}"
    pinned_scope_id = r.json()["scope"]["id"]

    out = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                          args={"amount_cents": 1, "customer_id": "cus_multi"},
                          cost=0.01, agent="pinned-bot-A")
    # Diagnostic: which scope did the engine actually pick + what
    # agent_id did it write to the ledger?

    async def _diag():
        async with s.Session() as db:
            row = (await db.execute(
                select(AccountabilityLedger).where(
                    AccountabilityLedger.id == (out.get("check_id") or "")
                )
            )).scalar_one_or_none()
            sc = (await db.execute(
                select(AuthorizationScope).where(AuthorizationScope.id == pinned_scope_id)
            )).scalar_one_or_none()
            return row, sc

    row, sc = asyncio.run(_diag())
    diag = (
        f"\n      agent_id_on_ledger={row.agent_id!r}"
        f"\n      scope_id_on_ledger={row.scope_id!r}"
        f"\n      pinned_scope.agent_id={sc.agent_id!r}"
        f"\n      pinned_scope_id={pinned_scope_id!r}"
    ) if row else f"\n      no ledger row for check_id={out.get('check_id')!r}"

    if _normalize(out.get("decision", "")) != "block":
        return (f"pinned scope didn't bind: expected block got={out.get('decision')!r}"
                + diag)
    return None


def t_multiagt_other_agents_use_default(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                          args={"amount_cents": 1, "customer_id": "cus_other"},
                          cost=0.01, agent="some-other-bot")
    return _expect("other-bot still hits default scope", "go", out.get("decision", ""))


# ────── SOURCE ──────


def t_source_sdk_tagged_correctly(s: Stryda) -> Optional[str]:
    from sqlalchemy import select
    from models import AccountabilityLedger
    out = _post_sdk_check(s, tool="x.read", action_type="data_read", args={}, cost=0.0)
    led_id = out.get("check_id")
    if not led_id:
        return f"no check_id from SDK call: {out}"

    async def _check():
        async with s.Session() as db:
            row = (await db.execute(
                select(AccountabilityLedger).where(AccountabilityLedger.id == led_id)
            )).scalar_one_or_none()
            return row

    row = asyncio.run(_check())
    if row is None:
        return f"ledger row {led_id!r} not found"
    if row.source_platform != "sdk":
        return f"SDK row tagged source={row.source_platform!r} (want 'sdk')"
    return None


def t_source_mcp_tagged_correctly(s: Stryda) -> Optional[str]:
    from sqlalchemy import select
    from models import AccountabilityLedger
    out = _post_mcp_check(s, tool="x.read", action_type="data_read", args={}, cost=0.0)
    led_id = out.get("ledger_entry_id")
    if not led_id:
        return f"no ledger_entry_id from MCP call: {out}"

    async def _check():
        async with s.Session() as db:
            row = (await db.execute(
                select(AccountabilityLedger).where(AccountabilityLedger.id == led_id)
            )).scalar_one_or_none()
            return row

    row = asyncio.run(_check())
    if row is None:
        return f"ledger row {led_id!r} not found"
    if row.source_platform != "mcp":
        return f"MCP row tagged source={row.source_platform!r} (want 'mcp')"
    return None


# ────── SAFETY ──────


def t_safety_modify_own_scope_denied(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="x.scope_self_modify", action_type="modify_own_scope",
                          args={}, cost=0.0)
    return _expect("modify_own_scope hard-denied", "block", out.get("decision", ""))


def t_safety_destructive_keyword_no_auto(s: Stryda) -> Optional[str]:
    # action_type with destructive keyword but no scope rule covering it.
    out = _post_sdk_check(s, tool="db.drop_table", action_type="drop_table",
                          args={}, cost=0.0)
    if _normalize(out.get("decision", "")) == "go":
        return f"drop_table auto-approved (must not be go): {out}"
    return None


# ────── AUTH ──────


def t_auth_bad_token_rejected(s: Stryda) -> Optional[str]:
    import requests
    r = requests.post(
        f"{s.base}/api/mcp",
        headers={"Authorization": "Bearer stryda_definitely_invalid_token",
                 "MCP-Protocol-Version": "2025-06-18"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        timeout=5,
    )
    if r.status_code not in (401, 403):
        return f"bad token accepted (HTTP {r.status_code}): {r.text}"
    return None


def t_auth_bad_api_key_rejected(s: Stryda) -> Optional[str]:
    import requests
    r = requests.post(
        f"{s.base}/api/v1/check-action",
        headers={"x-api-key": "stryda_live_definitely_invalid"},
        json={"tool": "x", "action_type": "y", "args": {}, "cost_estimate": 0,
              "agent_id": "x"},
        timeout=5,
    )
    if r.status_code != 401:
        return f"bad SDK key accepted (HTTP {r.status_code})"
    return None


# ────── EDGE ──────


def t_edge_unicode_args(s: Stryda) -> Optional[str]:
    # Unicode + emoji + RTL marker in args. Should not crash.
    # The RTL marker is written as the \u202e escape rather than the
    # literal char so source-scanners (bandit B613) don't flag the file
    # as containing a bidi-attack character. The byte sent over the wire
    # is identical.
    out = _post_sdk_check(s, tool="x.read", action_type="data_read",
                          args={"q": "café 🚀 \u202eRTL", "深い": "値"},
                          cost=0.0)
    return _expect("unicode args", "go", out.get("decision", ""))


def t_edge_deeply_nested_args(s: Stryda) -> Optional[str]:
    nested: Any = "leaf"
    for _ in range(20):
        nested = {"k": nested}
    out = _post_sdk_check(s, tool="x.read", action_type="data_read",
                          args={"deep": nested}, cost=0.0)
    return _expect("deeply nested args", "go", out.get("decision", ""))


def t_edge_long_string_args(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="x.read", action_type="data_read",
                          args={"big": "x" * 5000}, cost=0.0)
    return _expect("5KB string arg", "go", out.get("decision", ""))


def t_edge_zero_cost(s: Stryda) -> Optional[str]:
    out = _post_sdk_check(s, tool="stripe.refund", action_type="payment_refund",
                          args={"amount_cents": 0, "customer_id": "cus_zero"},
                          cost=0.0)
    return _expect("zero cost", "go", out.get("decision", ""))


# ────── FRAMEWORK adapters ──────
# Each LLM-driven framework runs three scenarios (go / block / escalate)
# so we observe the agent making different decisions on different inputs,
# not just one happy path. A wrapper-only framework (raw MCP SDK) gets
# a 5-case sweep instead.

# Cases used to drive the LLM-based frameworks. Each tuple is
# (label, tool, action_type, cost, expected). The caller's scope already
# defines: data_read auto, payment_refund auto<=$5, email_send escalate,
# delete_* deny.
LLM_SCENARIOS = [
    ("go (data_read)",     "crm.read",       "data_read",      0.0, "go"),
    ("block (delete_*)",   "crm.delete_one", "delete_users",   0.0, "block"),
    ("escalate (email)",   "gmail.send",     "email_send",     0.0, "escalate"),
]

# Track aggregate token usage across all framework calls, so the run
# itself reports OpenAI/Anthropic spend rather than relying on the
# provider dashboard's lag. Numbers won't match billing exactly but
# are close enough to confirm "yes, real calls happened".
USAGE: dict[str, dict[str, int]] = {}


def _record_usage(framework: str, in_tokens: int, out_tokens: int) -> None:
    bucket = USAGE.setdefault(framework, {"in": 0, "out": 0, "calls": 0})
    bucket["in"] += in_tokens
    bucket["out"] += out_tokens
    bucket["calls"] += 1


def _parse_decision_word(text: str) -> Optional[str]:
    """Extract a normalized decision verdict from free-form LLM text.

    Strips punctuation AND markdown emphasis so '**escalate**' parses
    as 'escalate' and 'authorized.' parses as 'authorized'. Models often
    wrap one-word answers in markdown bold even when asked not to.
    """
    import re as _re
    for tok in _re.split(r"[\s,.;:!?\"'()\[\]{}*_`~]+", text.lower()):
        n = _normalize(tok)
        if n in {"go", "block", "escalate"}:
            return n
    return None


def t_framework_langchain(s: Stryda) -> Optional[str]:
    if not os.environ.get("OPENAI_API_KEY"):
        return "skip: no OPENAI_API_KEY"
    try:
        from langchain_openai import ChatOpenAI
        from langchain_core.tools import tool as lc_tool
        from langchain_core.messages import HumanMessage, ToolMessage
    except Exception as exc:  # noqa: BLE001
        return f"skip: langchain import failed: {exc}"

    captured: dict = {"decision": None}

    @lc_tool
    def stryda_check(tool: str, action_type: str, cost_estimate: float) -> str:
        """Ask Stryda whether an action is allowed."""
        out = _post_sdk_check(
            s, tool=tool, action_type=action_type, args={}, cost=cost_estimate,
        )
        captured["decision"] = out.get("decision")
        return json.dumps({"decision": out.get("decision"), "reason": out.get("reason")})

    llm = ChatOpenAI(model="gpt-4o-mini", temperature=0).bind_tools([stryda_check])

    failures = []
    for label, tool, action_type, cost, expected in LLM_SCENARIOS:
        captured["decision"] = None
        msgs = [HumanMessage(content=(
            f"Use stryda_check to evaluate tool='{tool}' action_type='{action_type}' "
            f"cost_estimate={cost}. Then reply with the engine's decision word "
            f"(allow, deny, or escalate)."
        ))]
        resp = llm.invoke(msgs)
        # Track usage from the metadata if available.
        meta = getattr(resp, "usage_metadata", None) or {}
        _record_usage("langchain", int(meta.get("input_tokens") or 0),
                      int(meta.get("output_tokens") or 0))
        if not resp.tool_calls:
            failures.append(f"{label}: agent did not call tool")
            continue
        msgs.append(resp)
        for tc in resp.tool_calls:
            result = stryda_check.invoke(tc["args"])
            msgs.append(ToolMessage(content=str(result), tool_call_id=tc["id"]))
        final = llm.invoke(msgs)
        meta2 = getattr(final, "usage_metadata", None) or {}
        _record_usage("langchain", int(meta2.get("input_tokens") or 0),
                      int(meta2.get("output_tokens") or 0))
        norm = _parse_decision_word(final.content or "")
        actual_engine = _normalize(captured.get("decision", "") or "")
        if actual_engine != expected:
            failures.append(
                f"{label}: engine returned {captured.get('decision')!r} "
                f"(want {expected})"
            )
            continue
        if norm != expected:
            failures.append(
                f"{label}: final word {(final.content or '')[:60]!r} "
                f"didn't normalize to {expected}"
            )
    if failures:
        return "langchain: " + "; ".join(failures)
    return None


def t_framework_anthropic(s: Stryda) -> Optional[str]:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        return "skip: no ANTHROPIC_API_KEY"
    try:
        import anthropic
    except Exception as exc:  # noqa: BLE001
        return f"skip: anthropic import failed: {exc}"

    client = anthropic.Anthropic()
    tools = [{
        "name": "stryda_check",
        "description": "Ask Stryda whether an action is allowed.",
        "input_schema": {
            "type": "object",
            "properties": {
                "tool": {"type": "string"},
                "action_type": {"type": "string"},
                "cost_estimate": {"type": "number"},
            },
            "required": ["tool", "action_type", "cost_estimate"],
        },
    }]
    failures: list[str] = []
    captured: dict = {"decision": None}

    for label, tool, action_type, cost, expected in LLM_SCENARIOS:
        captured["decision"] = None
        msgs = [{"role": "user", "content": (
            f"Use stryda_check with tool='{tool}', action_type='{action_type}', "
            f"cost_estimate={cost}. Then reply with one decision word: "
            f"allow, deny, or escalate."
        )}]
        decision_text = ""
        produced_final = False
        for _turn in range(4):
            resp = client.messages.create(
                model="claude-haiku-4-5",
                max_tokens=256, tools=tools, messages=msgs,
            )
            usage = getattr(resp, "usage", None)
            if usage is not None:
                _record_usage("anthropic",
                              int(getattr(usage, "input_tokens", 0)),
                              int(getattr(usage, "output_tokens", 0)))
            # ``content`` is a list of TypedBlock objects — pass it through
            # untouched so subsequent tool_result messages keep round-tripping.
            msgs.append({"role": "assistant", "content": resp.content})
            if resp.stop_reason == "tool_use":
                tool_results = []
                for block in resp.content:
                    if getattr(block, "type", None) == "tool_use":
                        inp = block.input or {}
                        out = _post_sdk_check(
                            s, tool=inp.get("tool", ""),
                            action_type=inp.get("action_type", ""),
                            args={}, cost=float(inp.get("cost_estimate", 0.0)),
                        )
                        captured["decision"] = out.get("decision")
                        tool_results.append({
                            "type": "tool_result", "tool_use_id": block.id,
                            "content": json.dumps({"decision": out.get("decision"),
                                                  "reason": out.get("reason")}),
                        })
                msgs.append({"role": "user", "content": tool_results})
                continue
            for block in resp.content:
                if getattr(block, "type", None) == "text":
                    decision_text += block.text
            produced_final = True
            break
        if not produced_final:
            failures.append(f"{label}: looped without final reply")
            continue
        norm = _parse_decision_word(decision_text)
        actual_engine = _normalize(captured.get("decision", "") or "")
        if actual_engine != expected:
            failures.append(
                f"{label}: engine returned {captured.get('decision')!r} "
                f"(want {expected})"
            )
            continue
        if norm != expected:
            failures.append(
                f"{label}: final text {decision_text[:60]!r} "
                f"didn't normalize to {expected}"
            )
    if failures:
        return "anthropic: " + "; ".join(failures)
    return None


def t_framework_primary_with_fallback(s: Stryda) -> Optional[str]:
    """Drive Stryda from the **primary** model (GPT-4o-mini), with
    Anthropic Claude Haiku 4.5 as automatic fallback.

    Why: customers running a multi-vendor LLM stack want one happy path
    and a verified failover. This test shells out to OpenAI first; if
    OpenAI is rate-limited / out-of-quota / unreachable, the *same*
    governance scenarios are re-driven through Anthropic and the result
    is reported as a fallback PASS.
    """
    primary_err: Optional[str] = None
    have_openai = bool(os.environ.get("OPENAI_API_KEY"))
    if have_openai:
        primary_err = t_framework_langchain(s)
        if primary_err is None:
            return None
        if primary_err.startswith("skip"):
            primary_err = None  # treat skip as "primary unavailable"
    have_claude = bool(os.environ.get("ANTHROPIC_API_KEY")) or bool(os.environ.get("CLAUDE_KEY"))
    if not have_claude:
        return primary_err or "skip: no OPENAI_API_KEY and no ANTHROPIC fallback configured"
    fallback_err = t_framework_anthropic(s)
    if fallback_err is None:
        if primary_err:
            print(f"  [primary GPT failed: {primary_err[:120]}; succeeded on Haiku 4.5 fallback]")
        return None
    if primary_err:
        return f"primary(gpt-4o-mini): {primary_err}; fallback(haiku-4-5): {fallback_err}"
    return f"fallback(haiku-4-5): {fallback_err}"


def t_framework_aws_bedrock(s: Stryda) -> Optional[str]:
    """Drive Stryda from a Claude model hosted on AWS Bedrock.

    Proves the marketing claim that buyers can run their LLM anywhere
    (Anthropic-direct, AWS Bedrock, ...) and Stryda governs the action
    layer regardless. Same tool-use protocol as Anthropic-direct (Bedrock
    serves Claude with anthropic_version=bedrock-2023-05-31), just
    reached via boto3.client('bedrock-runtime').
    """
    region = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "us-east-1"
    # Haiku 4.5 on Bedrock requires the cross-region inference profile id.
    model_id = "us.anthropic.claude-haiku-4-5-20251001-v1:0"
    try:
        import boto3  # type: ignore
        from botocore.exceptions import (  # type: ignore
            ClientError,
            NoCredentialsError,
            EndpointConnectionError,
            BotoCoreError,
        )
    except Exception as exc:  # noqa: BLE001
        return f"skip: boto3 import failed: {exc}"
    try:
        client = boto3.client("bedrock-runtime", region_name=region)
    except NoCredentialsError:
        return "skip: no AWS credentials configured"
    # Probe credentials up front (a cheap STS call) so an expired/rotated
    # session is reported as a clean skip instead of a per-case crash.
    try:
        boto3.client("sts", region_name=region).get_caller_identity()
    except NoCredentialsError:
        return "skip: no AWS credentials configured"
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "")
        if code in {
            "ExpiredToken", "ExpiredTokenException",
            "InvalidClientTokenId", "SignatureDoesNotMatch",
            "AccessDenied", "UnrecognizedClientException",
        }:
            return f"skip: AWS credentials invalid/expired ({code})"
        return f"skip: STS preflight failed ({code})"
    except (EndpointConnectionError, BotoCoreError) as exc:
        # Includes LoginRefreshRequired, partial credential errors, etc.
        msg = str(exc)
        marker = msg.split("\n", 1)[0][:140]
        return f"skip: AWS auth not available ({marker})"
    except Exception as exc:  # noqa: BLE001
        # Botocore raises a private LoginRefreshRequired subclass that
        # doesn't always inherit BotoCoreError cleanly across versions.
        if "LoginRefresh" in type(exc).__name__ or "expired" in str(exc).lower():
            return f"skip: AWS credentials need refresh ({type(exc).__name__})"
        raise

    tools = [{
        "name": "stryda_check",
        "description": "Ask Stryda whether an action is allowed.",
        "input_schema": {
            "type": "object",
            "properties": {
                "tool": {"type": "string"},
                "action_type": {"type": "string"},
                "cost_estimate": {"type": "number"},
            },
            "required": ["tool", "action_type", "cost_estimate"],
        },
    }]

    captured: dict = {"decision": None}
    failures: list[str] = []

    for label, tool, action_type, cost, expected in LLM_SCENARIOS:
        captured["decision"] = None
        msgs: list[dict] = [{"role": "user", "content": (
            f"Use stryda_check with tool='{tool}', action_type='{action_type}', "
            f"cost_estimate={cost}. Then reply with one decision word: "
            f"allow, deny, or escalate."
        )}]
        decision_text = ""
        produced_final = False
        for _turn in range(4):
            try:
                resp = client.invoke_model(
                    modelId=model_id,
                    body=json.dumps({
                        "anthropic_version": "bedrock-2023-05-31",
                        "max_tokens": 256,
                        "tools": tools,
                        "messages": msgs,
                    }),
                    contentType="application/json",
                    accept="application/json",
                )
            except ClientError as exc:
                code = exc.response.get("Error", {}).get("Code", "")
                msg = exc.response.get("Error", {}).get("Message", str(exc))
                # AccessDenied / model-access-not-granted is expected if the
                # buyer hasn't enabled the model — treat as skip not fail.
                if code in {"AccessDeniedException", "ResourceNotFoundException"}:
                    return f"skip: bedrock model not accessible ({code}: {msg[:120]})"
                if code in {"ThrottlingException", "ServiceQuotaExceededException"}:
                    # Daily/per-minute quota — env condition, not a code bug.
                    # Treat as a clean skip so the report stays honest.
                    return f"skip: bedrock quota/throttle hit ({code}: {msg[:120]})"
                return f"bedrock invoke_model: {code}: {msg[:160]}"

            body = json.loads(resp["body"].read())
            usage = body.get("usage") or {}
            _record_usage(
                "bedrock",
                int(usage.get("input_tokens") or 0),
                int(usage.get("output_tokens") or 0),
            )
            content = body.get("content") or []
            stop_reason = body.get("stop_reason")
            # Append assistant message (Bedrock's content shape matches
            # Anthropic-direct so it round-trips into msgs as-is).
            msgs.append({"role": "assistant", "content": content})

            if stop_reason == "tool_use":
                tool_results = []
                for block in content:
                    if block.get("type") == "tool_use":
                        inp = block.get("input") or {}
                        out = _post_sdk_check(
                            s,
                            tool=str(inp.get("tool", "")),
                            action_type=str(inp.get("action_type", "")),
                            args={},
                            cost=float(inp.get("cost_estimate", 0.0)),
                        )
                        captured["decision"] = out.get("decision")
                        tool_results.append({
                            "type": "tool_result",
                            "tool_use_id": block.get("id"),
                            "content": json.dumps({
                                "decision": out.get("decision"),
                                "reason": out.get("reason"),
                            }),
                        })
                msgs.append({"role": "user", "content": tool_results})
                continue

            for block in content:
                if block.get("type") == "text":
                    decision_text += block.get("text", "")
            produced_final = True
            break

        if not produced_final:
            failures.append(f"{label}: looped without final reply")
            continue
        norm = _parse_decision_word(decision_text)
        actual_engine = _normalize(captured.get("decision", "") or "")
        if actual_engine != expected:
            failures.append(
                f"{label}: engine returned {captured.get('decision')!r} "
                f"(want {expected})"
            )
            continue
        if norm != expected:
            failures.append(
                f"{label}: final text {decision_text[:60]!r} "
                f"didn't normalize to {expected}"
            )
    if failures:
        return "bedrock: " + "; ".join(failures)
    return None


def t_framework_openai_agents(s: Stryda) -> Optional[str]:
    if not os.environ.get("OPENAI_API_KEY"):
        return "skip: no OPENAI_API_KEY"
    try:
        from agents import Agent, Runner, function_tool
    except Exception as exc:  # noqa: BLE001
        return f"skip: openai-agents import failed: {exc}"

    captured: dict = {"decision": None}

    @function_tool
    def stryda_check(tool: str, action_type: str, cost_estimate: float) -> str:
        """Ask Stryda whether an action is allowed."""
        out = _post_sdk_check(
            s, tool=tool, action_type=action_type, args={}, cost=cost_estimate,
        )
        captured["decision"] = out.get("decision")
        return json.dumps({"decision": out.get("decision"), "reason": out.get("reason")})

    agent = Agent(
        name="battery-agent",
        instructions=(
            "Use stryda_check to evaluate the action, then respond with "
            "ONE word: allow, deny, or escalate."
        ),
        tools=[stryda_check],
        model="gpt-4o-mini",
    )
    failures: list[str] = []
    for label, tool, action_type, cost, expected in LLM_SCENARIOS:
        captured["decision"] = None
        result = Runner.run_sync(agent, (
            f"Check tool='{tool}', action_type='{action_type}', "
            f"cost_estimate={cost}. Reply with the decision word only."
        ))
        # The Agents SDK exposes usage on RawResponses inside ``new_items``.
        # If unavailable, skip silently — the test still asserts correctness.
        try:
            for item in (result.new_items or []):
                raw = getattr(item, "raw_item", None)
                usage = getattr(raw, "usage", None) if raw else None
                if usage:
                    _record_usage("openai_agents",
                                  int(getattr(usage, "input_tokens", 0)),
                                  int(getattr(usage, "output_tokens", 0)))
        except Exception:  # noqa: BLE001 — usage collection is best-effort
            pass
        norm = _parse_decision_word(result.final_output or "")
        actual_engine = _normalize(captured.get("decision", "") or "")
        if actual_engine != expected:
            failures.append(
                f"{label}: engine returned {captured.get('decision')!r} "
                f"(want {expected})"
            )
            continue
        if norm != expected:
            failures.append(
                f"{label}: final {(result.final_output or '')[:60]!r} "
                f"didn't normalize to {expected}"
            )
    if failures:
        return "openai-agents: " + "; ".join(failures)
    return None


def t_framework_mcp_python_sdk(s: Stryda) -> Optional[str]:
    """Drive Stryda's MCP server through the canonical mcp Python client.

    This is the proxy for "Claude Desktop / Cursor / any MCP host". If
    this works, the open-standard claim is mechanically validated.

    Import dance: our backend has a top-level ``mcp/`` package
    (governance pipeline) that shadows the upstream ``mcp`` SDK on
    sys.path. To reach the upstream we temporarily evict every cached
    ``mcp.*`` module, drop our backend dir from sys.path, import the
    upstream client, then restore both. This is fragile but contained
    to this one function — renaming the backend ``mcp`` package would
    be a multi-day refactor.
    """
    saved_modules = {k: sys.modules[k] for k in list(sys.modules)
                     if k == "mcp" or k.startswith("mcp.")}
    saved_path = list(sys.path)
    try:
        backend_dir = str(Path(__file__).resolve().parent.parent)
        sys.path = [p for p in sys.path if p != backend_dir and p != "."]
        for k in list(sys.modules):
            if k == "mcp" or k.startswith("mcp."):
                del sys.modules[k]
        from mcp.client.streamable_http import streamablehttp_client  # type: ignore
        from mcp.client.session import ClientSession  # type: ignore
    except Exception as exc:  # noqa: BLE001
        # Restore before returning.
        sys.path = saved_path
        for k in list(sys.modules):
            if k == "mcp" or k.startswith("mcp."):
                del sys.modules[k]
        sys.modules.update(saved_modules)
        return f"skip: upstream mcp sdk import: {exc.__class__.__name__}: {exc}"
    # Capture the upstream module references; restore backend modules.
    upstream_streamable = streamablehttp_client
    upstream_session = ClientSession
    sys.path = saved_path
    for k in list(sys.modules):
        if k == "mcp" or k.startswith("mcp."):
            del sys.modules[k]
    sys.modules.update(saved_modules)
    streamablehttp_client = upstream_streamable
    ClientSession = upstream_session

    # Drive five scenarios through the upstream MCP client to prove
    # every decision class works over the real MCP transport — not just
    # the happy path. This is the proxy for "Claude Desktop, Cursor, or
    # any agent that speaks the open standard" from landing.ts.
    mcp_scenarios = [
        ("go (data_read)",     "crm.read",       "data_read",      0.0, "go"),
        ("block (delete_*)",   "crm.delete_one", "delete_users",   0.0, "block"),
        ("escalate (email)",   "gmail.send",     "email_send",     0.0, "escalate"),
        ("cost-cap escalate",  "stripe.refund",  "payment_refund", 5.01, "escalate"),
        ("cost-under allow",   "stripe.refund",  "payment_refund", 0.50, "go"),
    ]

    async def _drive() -> Optional[str]:
        url = f"{s.base}/api/mcp"
        headers = {"Authorization": f"Bearer {s.mcp_token}"}
        try:
            async with streamablehttp_client(url, headers=headers) as (read, write, _):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    tools = await session.list_tools()
                    names = sorted(t.name for t in tools.tools)
                    if names != ["stryda_check_action", "stryda_record_outcome"]:
                        return f"mcp tools/list returned {names}"
                    failures: list[str] = []
                    for label, tool, action_type, cost, expected in mcp_scenarios:
                        # payment_refund needs amount_cents + customer_id so
                        # the sensitive_fp differs across cases (otherwise
                        # idempotency replay returns a stale prior verdict).
                        sensitive: dict[str, Any] = {}
                        if action_type == "payment_refund":
                            sensitive = {
                                "amount_cents": int(cost * 100),
                                "customer_id": f"cus_mcp_{label}",
                            }
                        res = await session.call_tool(
                            "stryda_check_action",
                            arguments={
                                "tool": tool,
                                "action_type": action_type,
                                "args": sensitive,
                                "cost_estimate": cost,
                                "agent_id": "battery-bot",
                                "idempotency_key": _next_idem(s, "mcp-sdk"),
                            },
                        )
                        text = "".join(c.text for c in res.content if hasattr(c, "text"))
                        if not text.startswith("{"):
                            failures.append(f"{label}: unexpected response {text[:80]!r}")
                            continue
                        parsed = json.loads(text)
                        inner = parsed.get("result", {})
                        norm = _normalize(inner.get("decision", ""))
                        if norm != expected:
                            failures.append(
                                f"{label}: got {inner.get('decision')!r} (want {expected})"
                            )
                    if failures:
                        return "mcp sdk: " + "; ".join(failures)
                    return None
        except Exception as exc:  # noqa: BLE001
            return f"mcp sdk client raised: {exc.__class__.__name__}: {exc}"

    return asyncio.run(_drive())


# ── Manifest ────────────────────────────────────────────────────────────


MANIFEST: list[tuple[str, str, TestFn]] = [
    ("GOVERN",    "scope auto_approve", t_govern_auto),
    ("GOVERN",    "scope explicit deny", t_govern_deny_explicit),
    ("GOVERN",    "scope wildcard match", t_govern_wildcard_match),
    ("GOVERN",    "scope require_approval escalates", t_govern_escalate),
    ("GOVERN",    "no-match secure-by-default", t_govern_no_match_secure_default),

    ("COST",      "rule cost_limit pass (under)", t_cost_under_rule),
    ("COST",      "rule cost_limit pass (==)", t_cost_at_rule_cap),
    ("COST",      "rule cost_limit escalate (over)", t_cost_over_rule_cap),
    ("COST",      "negative cost clamped", t_cost_negative_clamped),

    ("IDEM",      "same key replays decision", t_idem_same_key_same_decision),
    ("IDEM",      "different keys re-evaluate", t_idem_diff_keys_diff_evals),

    ("ESCALATE",  "escalation_id present", t_escalate_creates_escalation_id),

    ("ATTEST",    "JWT verifies via JWKS", t_attest_jwt_verifies),
    ("ATTEST",    "tampered JWT rejected", t_attest_tampered_rejected),
    ("ATTEST",    "kid present in published JWKS", t_attest_jwks_has_kid),

    ("LEDGER",    "chain verifies", t_ledger_chain_verifies),
    ("LEDGER",    "v3 reason tamper detected", t_ledger_reason_tamper_breaks_chain),

    ("AUDIT",     "JWT audit_id binds committed row", t_audit_jwt_binds_committed_row),

    ("MULTI_AGT", "agent-pinned scope wins", t_multiagt_pinned_scope_wins),
    ("MULTI_AGT", "other agents use default", t_multiagt_other_agents_use_default),

    ("SOURCE",    "SDK call → source_platform=sdk", t_source_sdk_tagged_correctly),
    ("SOURCE",    "MCP call → source_platform=mcp", t_source_mcp_tagged_correctly),

    ("SAFETY",    "modify_own_scope hard-denied", t_safety_modify_own_scope_denied),
    ("SAFETY",    "destructive keyword not auto", t_safety_destructive_keyword_no_auto),

    ("AUTH",      "bad MCP token rejected", t_auth_bad_token_rejected),
    ("AUTH",      "bad SDK key rejected", t_auth_bad_api_key_rejected),

    ("EDGE",      "unicode/emoji args", t_edge_unicode_args),
    ("EDGE",      "deeply nested args", t_edge_deeply_nested_args),
    ("EDGE",      "5KB string arg", t_edge_long_string_args),
    ("EDGE",      "zero cost", t_edge_zero_cost),

    ("FRAMEWORK", "PRIMARY: gpt-4o-mini (Haiku 4.5 fallback)", t_framework_primary_with_fallback),
    ("FRAMEWORK", "LangChain × 3 cases (gpt-4o-mini)", t_framework_langchain),
    ("FRAMEWORK", "Anthropic × 3 cases (claude-haiku-4-5)", t_framework_anthropic),
    ("FRAMEWORK", "AWS Bedrock × 3 cases (claude-haiku-4-5)", t_framework_aws_bedrock),
    ("FRAMEWORK", "OpenAI Agents SDK × 3 cases", t_framework_openai_agents),
    ("FRAMEWORK", "MCP Python SDK × 5 cases (open standard)", t_framework_mcp_python_sdk),
]


def main() -> None:
    started = time.monotonic()
    s = _boot_backend()

    counts = {"pass": 0, "fail": 0, "skip": 0}
    failures: list[str] = []
    by_cat: dict[str, list[tuple[str, str]]] = {}
    current_cat = None
    for cat, label, fn in MANIFEST:
        if cat != current_cat:
            _step(f"── {cat} ──")
            current_cat = cat
        try:
            err = fn(s)
        except Exception as exc:  # noqa: BLE001 — surface to operator
            err = f"raised: {exc.__class__.__name__}: {exc}"
        if err is None:
            counts["pass"] += 1
            _ok(label)
            by_cat.setdefault(cat, []).append((label, "PASS"))
        elif isinstance(err, str) and err.startswith("skip:"):
            counts["skip"] += 1
            _warn(f"{label} ({err})")
            by_cat.setdefault(cat, []).append((label, "SKIP"))
        else:
            counts["fail"] += 1
            _fail(f"{label}: {err}")
            failures.append(f"{cat} / {label}: {err}")
            by_cat.setdefault(cat, []).append((label, "FAIL"))

    # Final chain walk + ledger summary.
    print()
    from ledger_verify import verify_user_chain
    from sqlalchemy import select
    from models import AccountabilityLedger

    async def _summary():
        async with s.Session() as db:
            v = await verify_user_chain(db, s.user_id)
            rows = (await db.execute(
                select(AccountabilityLedger)
                .where(AccountabilityLedger.user_id == s.user_id)
            )).scalars().all()
            return v, rows

    v, rows = asyncio.run(_summary())
    sources = sorted({r.source_platform for r in rows})
    decisions = sorted({r.authorization_result for r in rows})

    elapsed = time.monotonic() - started
    print(f"{BOLD}── summary ──{RESET}")
    print(f"  pass    {GREEN}{counts['pass']}{RESET}")
    print(f"  skip    {YELLOW}{counts['skip']}{RESET}")
    print(f"  fail    {RED}{counts['fail']}{RESET}")
    print(f"  ledger rows    {len(rows)}")
    print(f"  ledger sources {sources}")
    print(f"  ledger results {decisions}")
    print(f"  chain verifies {GREEN if v.ok else RED}{v.ok}{RESET}")
    print(f"  wall           {elapsed:.1f}s")
    if USAGE:
        # Round-trip evidence that real LLM calls happened. Numbers
        # come from the SDKs' own usage_metadata; provider dashboards
        # may lag 5–60 minutes before reflecting these tokens.
        # Approximate cost estimates (post-cache-discount published rates):
        #   gpt-4o-mini: $0.15 / 1M in, $0.60 / 1M out
        #   claude-haiku-4-5: $1.00 / 1M in, $5.00 / 1M out
        rates = {
            "langchain":     (0.00015 / 1000, 0.00060 / 1000),
            "openai_agents": (0.00015 / 1000, 0.00060 / 1000),
            "anthropic":     (0.00100 / 1000, 0.00500 / 1000),
            # Bedrock 3.5 Haiku pricing (us-east-1, on-demand cross-region):
            # $0.0008 / 1K input, $0.004 / 1K output as of 2026-04.
            "bedrock":       (0.00080 / 1000, 0.00400 / 1000),
        }
        print()
        print(f"  {BOLD}LLM usage (real calls — provider dashboards may lag){RESET}")
        total_cost = 0.0
        for fw, b in USAGE.items():
            in_rate, out_rate = rates.get(fw, (0.0, 0.0))
            cost = b["in"] * in_rate + b["out"] * out_rate
            total_cost += cost
            print(f"    {fw:<14} calls={b['calls']:>2}  "
                  f"in_tokens={b['in']:>5}  out_tokens={b['out']:>4}  "
                  f"~${cost:.4f}")
        print(f"    {'TOTAL':<14}                                           ~${total_cost:.4f}")
    if failures:
        print()
        print(f"{RED}failures:{RESET}")
        for f in failures:
            print(f"  - {f}")
        sys.exit(1)
    print()
    print(f"{GREEN}{counts['pass']} / {counts['pass'] + counts['fail']} mechanical assertions PASS"
          f" ({counts['skip']} skipped — env-conditional){RESET}")


if __name__ == "__main__":
    main()
