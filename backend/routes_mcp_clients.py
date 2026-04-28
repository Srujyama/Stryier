"""MCP client management — register clients, issue & rotate hashed bearer
tokens, surface per-user tool grants.

S1 rewrite: the plaintext bearer is stored **only** on the way out of the
``POST /api/mcp/clients`` and ``POST /api/mcp/clients/{id}/rotate``
responses. What's on disk is an argon2id-hashed row in
:class:`MCPClientToken` plus the 12-char prefix for indexed lookup.
Subsequent ``GET`` calls return the prefix + metadata only.

Endpoints
---------
* ``POST   /api/mcp/clients``                   — register client + issue initial token
* ``GET    /api/mcp/clients``                   — list clients (no plaintext)
* ``POST   /api/mcp/clients/{id}/rotate``       — mint a new token, old keeps working for 5 min
* ``DELETE /api/mcp/clients/{id}``              — revoke the client + all its tokens
* ``DELETE /api/mcp/clients/{id}/tokens/{tid}`` — revoke a specific token
* ``GET    /api/mcp/clients/{id}/tokens``       — list tokens on this client (prefix + metadata)
* ``GET    /api/mcp/clients/{id}/config``       — config blocks; prefix only (frontend keeps the
                                                   freshly-minted plaintext from POST response)
* ``GET    /api/mcp/tools``                     — public tool catalog preview
* ``GET    /api/mcp/tool-grants``               — list the caller's per-user tool grants
* ``PUT    /api/mcp/tool-grants/{tool_name}``   — upsert a grant (allow|require_approval|deny)
* ``DELETE /api/mcp/tool-grants/{tool_name}``   — remove an explicit grant (reverts to default)
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from audit_helpers import audit_log
from auth import get_current_user_or_api_key as get_current_user
from database import get_db
from models import AISystemRegistry, MCPClientToken, PlatformConnection, User, new_id
from sqlalchemy import func

import mcp_auth
import tool_grants


# ── Plan-tier connection limits ───────────────────────────────────────
# Mirrors marketing/src/content/pricing.ts (the pricing table the buyer
# sees and signs up against). Marketing is the contract: backend matches.
# -1 = unlimited.
#
# The metering unit is "MCP server connections" per CLAUDE.md (do-not-do
# list: never "connected agents"). Free / unset plans get the Starter
# cap so a brand-new account can register exactly one MCP client to try
# the product before they've picked a plan.
PLAN_MCP_SERVER_CONNECTION_LIMITS: dict[str, int] = {
    "free":       1,
    "starter":    1,
    "governance": 5,
    "compliance": -1,
}


async def _enforce_connection_limit(user: User, db: AsyncSession) -> None:
    """Refuse client registration if the user is at their plan's cap.

    Counts only ACTIVE connections (status=='connected'). Disconnected
    rows don't count against the cap so a user who churns and re-adds
    isn't permanently blocked.

    Per `marketing/src/content/pricing.ts`:
        Starter = 1, Governance = 5, Compliance = unlimited.
    """
    plan = (user.plan or "free").lower()
    limit = PLAN_MCP_SERVER_CONNECTION_LIMITS.get(
        plan, PLAN_MCP_SERVER_CONNECTION_LIMITS["starter"]
    )
    if limit == -1:
        return  # unlimited

    count_q = select(func.count(PlatformConnection.id)).where(
        PlatformConnection.user_id == user.id,
        PlatformConnection.status == "connected",
    )
    current = int((await db.execute(count_q)).scalar() or 0)
    if current >= limit:
        raise HTTPException(
            status_code=402,  # Payment Required — upsell signal, not a bug
            detail={
                "error": "mcp_server_connection_limit_reached",
                "plan": plan,
                "limit": limit,
                "current": current,
                "upgrade_url": "/pricing",
                "message": (
                    f"Your {plan.title()} plan allows {limit} MCP server connection"
                    f"{'s' if limit != 1 else ''}. Upgrade to Governance for 5, "
                    f"or Compliance for unlimited."
                ),
            },
        )

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/mcp/clients", tags=["mcp-clients"])

# Separate, public-ish router for the tool catalog and server metadata so
# the setup UI can render them before the user has a token. Not auth-gated
# — the definitions are the same for every user today (per-user tool gating
# is exposed to authenticated callers only, via /api/mcp/tool-grants below).
public_router = APIRouter(prefix="/api/mcp", tags=["mcp-clients"])


# ── Client types ──
# The frontend uses these labels to pick which config template to render.
# "other" is the escape hatch for anything not in this list.
ClientKind = Literal["claude_desktop", "cursor", "custom", "other"]
ALLOWED_KINDS: set[str] = {"claude_desktop", "cursor", "custom", "other"}

# Length of the overlap window during token rotation. The old token keeps
# working for this long so in-flight clients using the previous bearer do
# not drop mid-session. After the window the old row is revoked server-side.
ROTATION_OVERLAP = timedelta(minutes=5)


class RegisterClientBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: ClientKind = "custom"


class SetGrantBody(BaseModel):
    mode: Literal["allow", "require_approval", "deny"]


def _client_to_dict(
    conn: PlatformConnection,
    *,
    tokens: Optional[list[MCPClientToken]] = None,
) -> dict:
    """Serialize a client. Never includes plaintext token material —
    only prefix + metadata for active tokens."""
    out = {
        "id": conn.id,
        "name": (conn.config or {}).get("mcp_client_name") or "MCP Client",
        "kind": (conn.config or {}).get("mcp_client_kind") or "custom",
        "status": conn.status,
        "created_at": conn.created_at.isoformat() if conn.created_at else None,
        "last_sync_at": conn.last_sync_at.isoformat() if conn.last_sync_at else None,
    }
    if tokens is not None:
        out["tokens"] = [_token_to_dict(t) for t in tokens]
    return out


def _token_to_dict(row: MCPClientToken) -> dict:
    """Non-secret view of an MCPClientToken row."""
    return {
        "id": row.id,
        "token_prefix": row.token_prefix,
        "label": row.label or "",
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "last_used_at": row.last_used_at.isoformat() if row.last_used_at else None,
        "expires_at": row.expires_at.isoformat() if row.expires_at else None,
        "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
        "rotated_from": row.rotated_from,
    }


@router.post("")
async def register_client(
    body: RegisterClientBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new MCP client (Claude Desktop / Cursor / custom) and mint
    its first bearer token. The plaintext is returned **exactly once** — the
    frontend must capture it immediately. Subsequent GETs will only return
    the prefix."""
    if body.kind not in ALLOWED_KINDS:
        raise HTTPException(status_code=400, detail=f"kind must be one of {sorted(ALLOWED_KINDS)}")

    # Per marketing/src/content/pricing.ts: 1 / 5 / Unlimited per tier.
    # Refuse before the row is created — no half-shipped registrations.
    await _enforce_connection_limit(user, db)

    conn = PlatformConnection(
        id=new_id(),
        user_id=user.id,
        platform="claude",  # reuse existing bearer-resolution bucket
        status="connected",
        webhook_secret=None,  # no plaintext on disk — S1 hardening
        config={
            "mcp_client_name": body.name,
            "mcp_client_kind": body.kind,
            "setup_surface": "onboarding_v2",
        },
    )
    db.add(conn)
    # Flush so the PlatformConnection row exists before the token's FK
    # points at it — there's no SQLAlchemy relationship() between the two,
    # so UoW ordering is not guaranteed and SQLite trips FOREIGN KEY otherwise.
    await db.flush()

    # Mirror the MCP client into AISystemRegistry immediately. Historical
    # behavior was to lazy-backfill on GET /api/governance/registry, which
    # meant the Dashboard + sidebar badge counts read 0 registered systems
    # until the user happened to open the Agents page. Same counts feed
    # governance_score / billing-usage tiles, so a fresh registration
    # should show up on Dashboard without requiring a second page load.
    # Shape matches routes_registry._backfill_registry_from_agents so the
    # lazy backfill is still a safe no-op when it runs.
    db.add(AISystemRegistry(
        id=new_id(),
        user_id=user.id,
        name=body.name,
        description=f"MCP client ({body.kind})",
        system_type="mcp_client",
        model="",
        risk_level="unassessed",
        status="active",  # connection is 'connected' at creation time
        has_guardrails=True,   # every MCP call goes through the pipeline
        has_approval_gates=True,  # escalations apply by default
        has_budget_cap=False,
        linked_system_id=conn.id,
    ))

    new = mcp_auth.generate_token()
    token_row = MCPClientToken(
        id=new_id(),
        user_id=user.id,
        client_id=conn.id,
        token_hash=new.hash,
        token_prefix=new.prefix,
        label=f"initial — {body.name}",
        created_at=datetime.now(timezone.utc),
    )
    db.add(token_row)

    await db.commit()
    await db.refresh(conn)
    await db.refresh(token_row)

    await audit_log(
        db, user.id, "mcp_client_created", "platform_connection", conn.id,
        details={"kind": body.kind, "name": body.name, "token_id": token_row.id},
    )
    await db.commit()

    # Envelope shape: frontend reads r.client.id + r.token.
    # Plaintext token is SHOWN ONCE — never returned again from this API.
    return {
        "client": _client_to_dict(conn, tokens=[token_row]),
        "token": new.plaintext,
        "token_prefix": new.prefix,
    }


@router.get("")
async def list_clients(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all MCP clients the user has registered. Token plaintext is
    never returned — rotate to get a fresh one."""
    rows = (await db.execute(
        select(PlatformConnection)
        .where(
            and_(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "claude",
            )
        )
        .order_by(desc(PlatformConnection.created_at))
    )).scalars().all()
    visible = [c for c in rows if c.status != "disconnected"]

    tokens_by_client: dict[str, list[MCPClientToken]] = {}
    if visible:
        tok_rows = (await db.execute(
            select(MCPClientToken)
            .where(MCPClientToken.client_id.in_([c.id for c in visible]))
            .order_by(desc(MCPClientToken.created_at))
        )).scalars().all()
        for t in tok_rows:
            tokens_by_client.setdefault(t.client_id, []).append(t)

    return {
        "clients": [
            _client_to_dict(c, tokens=tokens_by_client.get(c.id, []))
            for c in visible
        ],
    }


@router.post("/{client_id}/rotate")
async def rotate_client(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mint a new token on this client. Previous active (non-revoked,
    non-expired) tokens on the client are moved to the ``ROTATION_OVERLAP``
    window — they keep working for 5 minutes then expire."""
    conn = await _get_client(client_id, user, db)

    now = datetime.now(timezone.utc)
    overlap_cutoff = now + ROTATION_OVERLAP

    # Everything currently valid on this client gets a short lease so
    # in-flight MCP requests from the old bearer don't drop mid-session.
    prev_rows = (await db.execute(
        select(MCPClientToken).where(
            and_(
                MCPClientToken.client_id == conn.id,
                MCPClientToken.revoked_at.is_(None),
            )
        )
    )).scalars().all()
    previous_id: Optional[str] = None
    for prev in prev_rows:
        # Only shorten expiry — if a prior expiry is already sooner than
        # the overlap window we respect that. No leases ever get extended.
        if prev.expires_at is None or prev.expires_at > overlap_cutoff:
            prev.expires_at = overlap_cutoff
        if previous_id is None:
            previous_id = prev.id

    new = mcp_auth.generate_token()
    token_row = MCPClientToken(
        id=new_id(),
        user_id=user.id,
        client_id=conn.id,
        token_hash=new.hash,
        token_prefix=new.prefix,
        label=f"rotated — {conn.config.get('mcp_client_name') if conn.config else ''}",
        created_at=now,
        rotated_from=previous_id,
    )
    db.add(token_row)

    await db.commit()
    await db.refresh(conn)
    await db.refresh(token_row)

    await audit_log(
        db, user.id, "mcp_client_rotated", "platform_connection", conn.id,
        details={"new_token_id": token_row.id, "previous_token_id": previous_id},
    )
    await db.commit()

    # Envelope shape: frontend reads r.token. Same SHOWN-ONCE policy as register.
    return {
        "client": _client_to_dict(conn, tokens=[token_row]),
        "token": new.plaintext,
        "token_prefix": new.prefix,
    }


@router.delete("/{client_id}")
async def delete_client(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Revoke a client and every token on it. Idempotent."""
    conn = await _get_client(client_id, user, db)
    now = datetime.now(timezone.utc)

    # Revoke every live token on this client so leaked bearers stop working
    # immediately, not after the next rotation overlap window expires.
    tok_rows = (await db.execute(
        select(MCPClientToken).where(
            and_(
                MCPClientToken.client_id == conn.id,
                MCPClientToken.revoked_at.is_(None),
            )
        )
    )).scalars().all()
    for t in tok_rows:
        t.revoked_at = now

    conn.status = "disconnected"
    # Null any legacy plaintext that might still linger from pre-S1 rows.
    conn.webhook_secret = None

    # Keep the AISystemRegistry mirror in sync. Dashboard counts feed off
    # registry rows; if we left it "active" after revoke, the sidebar
    # badge and governance score would overstate the user's live agent
    # fleet. Match the PlatformConnection status instead of deleting so
    # the historical governance trail (which references the registry row)
    # stays intact.
    reg_row = (await db.execute(
        select(AISystemRegistry).where(
            and_(
                AISystemRegistry.user_id == user.id,
                AISystemRegistry.linked_system_id == conn.id,
                AISystemRegistry.system_type == "mcp_client",
            )
        )
    )).scalar_one_or_none()
    if reg_row is not None:
        reg_row.status = "inactive"

    await db.commit()

    await audit_log(
        db, user.id, "mcp_client_revoked", "platform_connection", conn.id,
        details={"revoked_tokens": [t.id for t in tok_rows]},
    )
    await db.commit()
    return {"ok": True, "id": client_id, "revoked_tokens": [t.id for t in tok_rows]}


@router.delete("/{client_id}/tokens/{token_id}")
async def revoke_token(
    client_id: str,
    token_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Revoke a specific token on a client. Leaves sibling tokens intact so
    a compromised leaf can be pulled without dropping the client."""
    conn = await _get_client(client_id, user, db)
    row = (await db.execute(
        select(MCPClientToken).where(
            and_(
                MCPClientToken.id == token_id,
                MCPClientToken.client_id == conn.id,
                MCPClientToken.user_id == user.id,
            )
        )
    )).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Token not found")

    row.revoked_at = datetime.now(timezone.utc)
    await db.commit()

    await audit_log(
        db, user.id, "mcp_token_revoked", "platform_connection", conn.id,
        details={"token_id": token_id},
    )
    await db.commit()
    return {"ok": True, "id": token_id}


@router.get("/{client_id}/tokens")
async def list_tokens(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List tokens on this client. Plaintext is never returned — only
    prefix and metadata."""
    conn = await _get_client(client_id, user, db)
    rows = (await db.execute(
        select(MCPClientToken)
        .where(MCPClientToken.client_id == conn.id)
        .order_by(desc(MCPClientToken.created_at))
    )).scalars().all()
    return {"tokens": [_token_to_dict(r) for r in rows]}


@router.get("/{client_id}/config")
async def client_config(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return ready-to-paste config blocks for the registered client.

    **Security note**: the bearer plaintext is NOT returned. It is only
    available on the POST create/rotate response. The frontend keeps the
    freshly-minted plaintext in memory and renders the config snippets
    client-side. This endpoint returns the prefix so the UI can confirm
    "this is the token you minted at 14:02".
    """
    conn = await _get_client(client_id, user, db)
    url = _mcp_base_url()
    kind = (conn.config or {}).get("mcp_client_kind") or "custom"

    # Most recent non-revoked token powers the displayed prefix.
    recent = (await db.execute(
        select(MCPClientToken)
        .where(
            and_(
                MCPClientToken.client_id == conn.id,
                MCPClientToken.revoked_at.is_(None),
            )
        )
        .order_by(desc(MCPClientToken.created_at))
        .limit(1)
    )).scalar_one_or_none()
    prefix = recent.token_prefix if recent else ""

    return {
        "client": _client_to_dict(conn, tokens=[recent] if recent else []),
        "token_prefix": prefix,
        "mcp_url": url,
        # Snippets include a placeholder that tells the user to paste the
        # token they captured at create time — we do not have the plaintext
        # on this endpoint.
        "config_snippets": _build_snippets(kind, url, placeholder="<YOUR_MCP_TOKEN>"),
    }


# ── Starter kit ─────────────────────────────────────────────────────────────


@router.get("/{client_id}/quickstart")
async def client_quickstart(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return a copy-paste starter kit for the first ``stryda.check_action`` call.

    Three snippet shapes — Claude Desktop JSON, raw ``curl``, Python — each
    pre-wired against the seeded refund scenario (``payments.refund`` with
    $42 ≤ $500 → ``decision=allow``). An evaluator can copy any one of
    them and see a real allow response in under two minutes.

    **Plaintext token is never returned.** The hashed-token S1 pattern
    keeps the bearer visible only on the POST create / rotate response;
    here we surface the prefix and a ``<PASTE_MCP_TOKEN>`` placeholder with
    a note explaining how to rotate if the token was lost. Hosting
    everything behind the placeholder means this endpoint stays safe to
    cache / share in onboarding material.
    """
    conn = await _get_client(client_id, user, db)
    mcp_url = _mcp_base_url()

    recent = (await db.execute(
        select(MCPClientToken)
        .where(
            and_(
                MCPClientToken.client_id == conn.id,
                MCPClientToken.revoked_at.is_(None),
            )
        )
        .order_by(desc(MCPClientToken.created_at))
        .limit(1)
    )).scalar_one_or_none()

    token_prefix = recent.token_prefix if recent else ""
    placeholder = "<PASTE_MCP_TOKEN>"
    base = _public_base_url()

    return {
        "client": _client_to_dict(conn, tokens=[recent] if recent else []),
        "mcp_url": mcp_url,
        "token_prefix": token_prefix,
        "token_placeholder": placeholder,
        "token_note": (
            "Stryda never stores your bearer plaintext. Paste the token "
            "captured on the POST /api/mcp/clients response (or rotate to "
            "mint a new one) in place of the placeholder below."
        ),
        "claude_desktop_config": _build_snippets(
            "claude_desktop", mcp_url, placeholder=placeholder
        )["claude_desktop"],
        "curl_example": _quickstart_curl(mcp_url, placeholder),
        "python_example": _quickstart_python(mcp_url, placeholder),
        "first_decision_url": f"{base}/api/governance/ledger?limit=1",
        "verify_url": f"{base}/api/ledger/verify",
        "jwks_url": f"{base}/api/.well-known/jwks.json",
    }


def _public_base_url() -> str:
    """Public HTTPS root the quickstart snippets link back to.

    Falls back to the MCP base URL with its ``/api/mcp`` tail stripped so
    dev environments show ``http://localhost:8080`` without us having to
    thread a second env var through every call site.
    """
    import os

    override = (os.getenv("STRYDA_PUBLIC_URL") or "").strip()
    if override:
        return override.rstrip("/")
    mcp = _mcp_base_url()
    if mcp.endswith("/api/mcp"):
        return mcp[: -len("/api/mcp")]
    return mcp.rstrip("/")


def _quickstart_curl(mcp_url: str, placeholder: str) -> str:
    """Raw-curl starter hitting the seeded refund scenario — ~10 lines."""
    return (
        f"curl -sS -X POST '{mcp_url}' \\\n"
        f"  -H 'Authorization: Bearer {placeholder}' \\\n"
        "  -H 'Content-Type: application/json' \\\n"
        "  -d '{\n"
        "    \"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\n"
        "    \"params\":{\n"
        "      \"name\":\"stryda.check_action\",\n"
        "      \"arguments\":{\n"
        "        \"tool\":\"stripe.Refund.create\",\n"
        "        \"action_type\":\"payments.refund\",\n"
        "        \"args\":{\"amount\":42,\"customer_id\":\"cus_demo\"},\n"
        "        \"cost_estimate_usd\":42\n"
        "      }\n"
        "    }\n"
        "  }'"
    )


def _quickstart_python(mcp_url: str, placeholder: str) -> str:
    """10-line ``httpx`` snippet that prints the returned decision + attestation."""
    return (
        "import httpx, json\n\n"
        f"MCP_URL = \"{mcp_url}\"\n"
        f"TOKEN   = \"{placeholder}\"\n\n"
        "payload = {\n"
        "    \"jsonrpc\": \"2.0\", \"id\": 1, \"method\": \"tools/call\",\n"
        "    \"params\": {\n"
        "        \"name\": \"stryda.check_action\",\n"
        "        \"arguments\": {\n"
        "            \"tool\": \"stripe.Refund.create\",\n"
        "            \"action_type\": \"payments.refund\",\n"
        "            \"args\": {\"amount\": 42, \"customer_id\": \"cus_demo\"},\n"
        "            \"cost_estimate_usd\": 42,\n"
        "        },\n"
        "    },\n"
        "}\n"
        "resp = httpx.post(MCP_URL, json=payload,\n"
        "                  headers={\"Authorization\": f\"Bearer {TOKEN}\"}).json()\n"
        "print(json.dumps(resp[\"result\"][\"structuredContent\"][\"result\"], indent=2))\n"
    )


# ── Public catalog preview ─────────────────────────────────────────────────


@public_router.get("/tools")
async def public_tools():
    """Preview of the namespaced tool catalog, shown on the onboarding
    Rules page so users can see exactly what they're enabling."""
    from mcp import registry as mcp_registry

    return {
        "tools": [
            {
                "name": t.name,
                "description": t.description,
                "category": t.category,
                "risk": t.risk,
                "action_type": t.action_type,
                "requires_approval": t.requires_approval,
                "tags": t.tags,
            }
            for t in mcp_registry.all_tools()
        ],
    }


# ── Per-user tool grants ──────────────────────────────────────────────────


@public_router.get("/tool-grants")
async def list_tool_grants(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List the caller's explicit :class:`UserToolGrant` rows. Tools with
    no row here default to ``allow``."""
    grants = await tool_grants.list_grants(db, user.id)
    return {"grants": grants}


@public_router.put("/tool-grants/{tool_name}")
async def set_tool_grant(
    tool_name: str,
    body: SetGrantBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Upsert a grant for ``tool_name``. Admins can pre-seed grants via
    scripts; here users manage their own."""
    from mcp import registry as mcp_registry

    if mcp_registry.get(tool_name) is None:
        raise HTTPException(status_code=404, detail=f"Tool '{tool_name}' not found")

    try:
        row = await tool_grants.set_grant(
            db, user.id, tool_name, body.mode, granted_by=user.id,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    await db.commit()

    await audit_log(
        db, user.id, "mcp_tool_grant_set", "user_tool_grant", row["id"],
        details={"tool_name": tool_name, "mode": body.mode},
    )
    await db.commit()
    return row


@public_router.delete("/tool-grants/{tool_name}")
async def delete_tool_grant(
    tool_name: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Remove the explicit grant. Tool reverts to the ``allow`` default."""
    removed = await tool_grants.delete_grant(db, user.id, tool_name)
    await db.commit()

    if removed:
        await audit_log(
            db, user.id, "mcp_tool_grant_cleared", "user_tool_grant", tool_name,
            details={"tool_name": tool_name},
        )
        await db.commit()
    return {"ok": True, "removed": removed}


# ── Helpers ─────────────────────────────────────────────────────────────────


async def _get_client(client_id: str, user: User, db: AsyncSession) -> PlatformConnection:
    row = (await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == client_id,
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "claude",
            )
        )
    )).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="MCP client not found")
    return row


def _mcp_base_url() -> str:
    # In production the MCP server lives at https://mcp.stryda.ai/api/mcp;
    # dev defaults to the same-origin local server.
    import os

    override = os.getenv("MCP_PUBLIC_URL")
    if override:
        return override.rstrip("/")
    if os.getenv("PRODUCTION"):
        return "https://mcp.stryda.ai/api/mcp"
    return "http://localhost:8080/api/mcp"


def _build_snippets(kind: str, url: str, *, placeholder: str) -> dict:
    """Generate copy-pasteable client config blocks.

    The plaintext token is not available on this code path (S1 hardening —
    token plaintext only exists on the POST create/rotate response). The
    frontend is expected to swap ``placeholder`` with the freshly-minted
    token it captured client-side.
    """
    claude_block = {
        "mcpServers": {
            "stryda": {
                "url": url,
                "headers": {"Authorization": f"Bearer {placeholder}"},
            }
        }
    }
    cursor_block = claude_block  # Cursor reuses the Claude config shape
    curl_block = (
        f"curl -sS -X POST '{url}' \\\n"
        f"  -H 'Authorization: Bearer {placeholder}' \\\n"
        "  -H 'Content-Type: application/json' \\\n"
        "  -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}'"
    )
    return {
        "claude_desktop": claude_block,
        "cursor": cursor_block,
        "custom": claude_block,
        "other": claude_block,
        "curl": curl_block,
    }
