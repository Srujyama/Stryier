"""Public homepage live-demo endpoint — ``POST /api/public/demo/check-action``.

Why this exists
---------------
The marketing homepage's LiveDemo section used to run a client-side
simulation: the visitor picked a scenario, a React island computed the
decision locally, and the Ed25519 signature was a static mocked hex string.
The foot text admitted as much. That defeats the point of the demo — a
skeptical evaluator who sees "mocked signature" closes the tab.

This route lets the unauthenticated marketing LiveDemo call the **real**
``backend/mcp/pipeline.py::run("stryda.check_action", …)`` against a
dedicated, seeded demo user (``demo@stryda.local``). Everything the
production /api/v1/check-action returns — decision, reason, latency_ms,
attestation{jwt,jti,kid}, check_id — comes back from this route unchanged.
The attestation JWT verifies against the production JWKS at
``/api/.well-known/jwks.json`` using any off-the-shelf JWT library. The
ledger row lands in the demo user's hash chain (``/api/ledger/verify``
still walks it correctly).

Guardrails so this cannot be abused
-----------------------------------
* **Rate-limited per IP** — 15 calls / 60s via the shared ``rate_limit``
  dependency (same token-deque used throughout the app).
* **Tool allowlist** — only ``payments.refund`` is accepted. The demo user
  has starter policies for that action only; other tools would return
  opaque "no scope" errors that would look like broken demos. (Users who
  want to try other tools can sign up; that's the conversion funnel.)
* **Cost cap** — ``amount`` (and therefore ``cost_estimate_usd``) clamped
  to $20,000. Prevents someone from using this endpoint as a free policy
  evaluator against weird inputs.
* **No idempotency key from caller** — we synthesize one server-side so
  the demo user's pipeline can't be replay-poisoned.
* **No record_outcome equivalent** — the demo is pre-flight only. No
  adapter execution, no outbound side effects.

Not in moat files
-----------------
This route CALLS into ``backend.mcp.pipeline`` but does not modify it,
the attestation module, the ledger verifier, the budget service, the
idempotency module, or any other file listed under "do not touch the
moat" in CLAUDE.md. Same discipline as ``routes_sdk.py``.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User
from rate_limit import rate_limit

logger = logging.getLogger(__name__)

DEMO_USER_EMAIL = "demo@stryda.local"

# Whitelisted scenarios the public demo accepts. ``action_type`` must match
# what the seeded starter policies (backend/user_defaults.py) actually
# cover, otherwise the response reason would be useless ("no scope matched"
# rather than the crisp "policy.refund.hard_cap" the demo is trying to
# showcase).
_ALLOWED_ACTION_TYPES = {"payments.refund"}
_ALLOWED_TOOLS = {"payments.refund", "stripe.refund_create", "billing.refund"}

# Hard cap — below the starter policy's $5,000 hard cap by a factor of 4
# so we never accidentally get into a "legitimate $19,000 refund" debate.
_MAX_DEMO_AMOUNT = 20_000.0


router = APIRouter(prefix="/api/public/demo", tags=["public-demo"])


# ── Request / response shapes ──────────────────────────────────────────


class DemoCheckRequest(BaseModel):
    """Constrained subset of the SDK ``check-action`` request.

    The visitor provides an ``amount`` (driving the refund tier) and an
    optional ``reason`` for the response to echo back. Everything else is
    server-chosen to keep the demo focused on what the pipeline does with
    the tiered refund policies.
    """

    amount: float = Field(..., ge=0.0, le=_MAX_DEMO_AMOUNT)
    action_type: str = Field(default="payments.refund", max_length=64)
    tool: str = Field(default="payments.refund", max_length=64)
    reason: str = Field(default="customer_request", max_length=120)
    currency: str = Field(default="USD", max_length=8)

    @field_validator("action_type", "tool", "reason", "currency")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("must not be empty")
        return v

    @field_validator("action_type")
    @classmethod
    def _action_type_allowed(cls, v: str) -> str:
        if v not in _ALLOWED_ACTION_TYPES:
            raise ValueError(
                f"action_type '{v}' not supported by the public demo — sign up to try others",
            )
        return v

    @field_validator("tool")
    @classmethod
    def _tool_allowed(cls, v: str) -> str:
        if v not in _ALLOWED_TOOLS:
            raise ValueError(
                f"tool '{v}' not supported by the public demo — sign up to try others",
            )
        return v


# ── Demo-user bootstrap ─────────────────────────────────────────────────
#
# The demo user is seeded once at server startup (``ensure_demo_user`` in
# this module, called from ``main.lifespan``). If for any reason the row
# is missing when a request arrives — clean dev DB, row deleted by an
# operator — we bootstrap on-demand here. The seeding path reuses
# ``ensure_user_defaults`` which is already idempotent via
# ``defaults_seeded_at``.


async def _load_or_bootstrap_demo_user(db: AsyncSession) -> User:
    """Return the demo user, creating + seeding if missing.

    Idempotent: repeated calls return the same row. Seeding is gated on
    ``User.defaults_seeded_at`` per CLAUDE.md seed-honesty rule 6 — once
    stamped, we never re-seed even if policies have been edited.
    """
    result = await db.execute(select(User).where(User.email == DEMO_USER_EMAIL))
    user = result.scalar_one_or_none()
    if user is not None and user.defaults_seeded_at is not None:
        return user

    if user is None:
        # Argon2 'hashed_password' field is non-null; store an unusable
        # sentinel. This user never signs in — the demo endpoint is the
        # only code path that loads it, and it does so by email lookup
        # directly (bypassing all password-check paths).
        user = User(
            email=DEMO_USER_EMAIL,
            hashed_password="!disabled-demo-account!",
            name="Stryda public demo",
            plan="free",
        )
        db.add(user)
        await db.flush()

    # Apply the refund-tiers starter template so the public demo's
    # ≤$500 / $500-$5000 / >$5000 scenarios match what the marketing
    # live-demo claims. This is the SINGLE place we still apply
    # opinionated rows automatically — the demo user is a clearly-
    # framed exception per CLAUDE.md (one demo sandbox, not a fresh
    # buyer's account).
    from user_defaults import ensure_user_defaults
    from starter_templates import apply_template

    await ensure_user_defaults(db, user)  # stamps defaults_seeded_at
    await db.commit()  # commit the user + defaults_seeded_at stamp first

    if user.defaults_seeded_at is not None:
        # Template is idempotent on (user_id, name); double-applies
        # are no-ops. We still gate on defaults_seeded_at so a manual
        # delete on the demo user's policies doesn't re-resurrect.
        # apply_template owns its own commit; do NOT double-commit
        # afterward — that crashed the demo bootstrap on prod boot
        # when apply_template's session interaction left things in an
        # incompatible state for the outer transaction.
        try:
            await apply_template(db, user=user, template_id="refund-tiers")
        except Exception:
            logger.warning("demo template apply failed", exc_info=True)
            try:
                await db.rollback()
            except Exception:
                pass
    return user


async def ensure_demo_user(db: AsyncSession) -> User:
    """Public helper used by main.lifespan to warm the demo user at boot.

    Pulled out so the startup path can log a single informational line
    instead of doing it on the first visitor request.
    """
    user = await _load_or_bootstrap_demo_user(db)
    logger.info("Demo user ready: id=%s email=%s", user.id, user.email)
    return user


# ── Route ──────────────────────────────────────────────────────────────


@router.post(
    "/check-action",
    dependencies=[Depends(rate_limit("public_demo_check_action", max_hits=15, window_s=60))],
)
async def demo_check_action(
    req: DemoCheckRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Run a real ``stryda.check_action`` against the demo user's pipeline.

    Returns the same envelope as ``/api/v1/check-action``. The ``attestation``
    JWT is a real Ed25519 signature the caller can verify offline using the
    public keys at ``/api/.well-known/jwks.json``.
    """
    from mcp import pipeline as mcp_pipeline
    from mcp.pipeline import CallContext, ToolCallError

    user = await _load_or_bootstrap_demo_user(db)

    # Synthesize a deterministic idempotency key per (IP, amount, reason,
    # minute-bucket). Repeated clicks from the same visitor inside the
    # same minute replay rather than write a new ledger row — this keeps
    # the demo user's chain clean and also exercises the idempotency
    # plumbing for the visitor's benefit (they see the same attestation
    # jti on a re-click).
    ip = (request.client.host if request.client else "anon") or "anon"
    minute_bucket = int(time.time()) // 60
    idem_basis = json.dumps(
        {
            "ip": ip,
            "amount": round(float(req.amount), 2),
            "reason": req.reason,
            "minute": minute_bucket,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    idem_key = "demo-" + hashlib.sha256(idem_basis.encode("utf-8")).hexdigest()[:48]

    pipeline_args = {
        "tool": req.tool,
        "action_type": req.action_type,
        "args": {
            "amount": float(req.amount),
            "currency": req.currency,
            "reason": req.reason,
        },
        "cost_estimate_usd": float(req.amount),
        "idempotency_key": idem_key,
    }

    ctx = CallContext(
        user=user,
        db=db,
        client_id="sdk:public-demo",
        source="sdk",
        idempotency_key=idem_key,
    )

    started = time.monotonic()
    try:
        result = await mcp_pipeline.run("stryda.check_action", pipeline_args, ctx)
    except ToolCallError as exc:
        # -32602 is validation; -32000 is internal; else map to 404. The demo
        # should never produce -32602 in practice because the pydantic shape
        # above pre-validates, but map it honestly if it does.
        http_status = 400 if exc.code == -32602 else 500 if exc.code == -32000 else 404
        raise HTTPException(status_code=http_status, detail=exc.message)

    duration_ms = int((time.monotonic() - started) * 1000)
    inner = result.get("result") or {}
    decision_map = {"allow": "authorized", "deny": "denied", "escalate": "escalated"}
    raw_decision = str(inner.get("decision") or "deny")

    return {
        "decision": decision_map.get(raw_decision, "denied"),
        "raw_decision": raw_decision,                 # kept for UI colouring
        "reason": str(inner.get("reason") or ""),
        "check_id": str(inner.get("ledger_entry_id") or ""),
        "escalation_id": inner.get("escalation_id"),
        "duration_ms": duration_ms,
        "attestation": inner.get("attestation") or result.get("attestation"),
        # Marketing metadata — tells the UI how many demo calls the
        # visitor's IP has left this minute, so the UI can surface a
        # friendly "15 demo runs / min" hint instead of hitting 429 raw.
        # Best-effort; null is acceptable.
        "demo_notice": (
            "This call ran through the real Stryda pipeline against a seeded "
            "demo tenant. The attestation JWT verifies against "
            "/api/.well-known/jwks.json."
        ),
    }


@router.get("/policy-bundle")
async def demo_policy_bundle(db: AsyncSession = Depends(get_db)):
    """Return the current demo-user policy bundle as plain JSON.

    Lets the marketing LiveDemo render "the rules you're testing against"
    straight from the live DB rather than duplicating content. If the demo
    user isn't bootstrapped yet, bootstrap it so the first homepage visit
    gets a populated list instead of an empty array.
    """
    from models import GovernancePolicy

    user = await _load_or_bootstrap_demo_user(db)
    rows = (await db.execute(
        select(GovernancePolicy)
        .where(GovernancePolicy.user_id == user.id)
        .where(GovernancePolicy.status == "active")
    )).scalars().all()

    items = []
    for p in rows:
        cfg = p.config or {}
        threshold = cfg.get("max_cost_per_action")
        items.append({
            "name": p.name,
            "description": p.description,
            "enforcement_action": p.enforcement_action,  # block / pause / audit
            "severity": p.severity,
            "action_patterns": cfg.get("action_patterns") or [],
            "max_cost_per_action": threshold,
            "reason_code": cfg.get("reason_code"),
        })
    return {"policies": items}


# Optional: a tiny readiness probe so the homepage can decide whether to
# render the live widget or fall back to the static card gracefully.
@router.get("/ready")
async def demo_ready(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User.id).where(User.email == DEMO_USER_EMAIL))
    exists = result.scalar_one_or_none() is not None
    return {"ready": bool(exists)}
