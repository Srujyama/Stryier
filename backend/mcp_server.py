"""Stryda MCP server — JSON-RPC 2.0 over HTTP + SSE.

Implements the Model Context Protocol so Claude Desktop, Cursor, and other
MCP clients can call Stryda tools. After the 2026-04-20 governance-plane
pivot the catalog is two namespaced governance tools — ``stryda.check_action``
and ``stryda.record_outcome`` — dispatched through
``backend/mcp/pipeline.run`` so every call still goes through the same
validate → policy → approval → adapter → audit path.

Transport
---------
MCP supports two transports. We expose both:

* **Streamable HTTP** — a single POST /api/mcp endpoint that returns either
  a JSON response or an ``text/event-stream`` response, selected by the
  client's ``Accept`` header. This is the newer transport that Claude
  Desktop and Cursor prefer.
* **Legacy HTTP+SSE** — GET /api/mcp/sse opens an event stream, and the
  client POSTs JSON-RPC messages to a session endpoint. Kept for older
  clients.

Both transports carry JSON-RPC 2.0 envelopes. We only implement the
server-bound half of the protocol: ``initialize``, ``tools/list``,
``tools/call``, and a trivial ``ping``.

Authentication
--------------
Bearer token in the ``Authorization`` header. The token is the
``webhook_secret`` issued on a Claude ``PlatformConnection`` (minted by the
``/api/mcp/clients`` registration flow). Any valid connection in the
``connected`` state authenticates as its owner.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from rate_limit import rate_limit
from models import MCPClientToken, PlatformConnection, User

# Importing ``mcp`` triggers tool registration as a side effect (each module
# under ``mcp/tools/*`` calls ``registry.register(...)`` at import time).
# After this import, ``registry.all_tools()`` returns the namespaced
# governance catalog: stryda.check_action, stryda.record_outcome.
from mcp import audit as audit_mod
from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.pipeline import CallContext, ToolCallError

import mcp_auth
import tool_grants

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/mcp", tags=["mcp"])

MCP_PROTOCOL_VERSION = "2024-11-05"
MCP_SERVER_INFO = {"name": "stryda", "version": "1.0.0"}


# ── JSON-RPC plumbing ───────────────────────────────────────────────────────


def _rpc_result(req_id: Any, result: Any) -> dict:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _rpc_error(req_id: Any, code: int, message: str, data: Any = None) -> dict:
    err: dict = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": req_id, "error": err}


# ── Authentication ──────────────────────────────────────────────────────────


async def _audit_mcp_auth_failure(
    db: AsyncSession,
    request: Request,
    token_prefix: Optional[str],
    reason: str,
    *,
    user_id: Optional[str] = None,
    client_id: Optional[str] = None,
) -> None:
    """Log an MCP authentication failure to the audit ledger.

    Before 2026-04-20 auth failures on ``/api/mcp`` raised a 401 but left
    no audit trail — which made it impossible to confirm after the fact
    that Stryda *refused* an action rather than executing it. Every call
    that fails auth now writes an ``mcp_auth_failed`` row tagged with the
    failure reason, source IP, and token prefix (if one was presented).

    Best-effort: we swallow any exception so a ledger hiccup never turns
    a 401 into a 500 that might crash the client retry loop.
    """
    try:
        from routes_audit import log_audit
        ip = ""
        # Trust proxy headers since we deploy behind nginx; fall back to
        # the direct peer address if no forwarded header is present.
        fwd = request.headers.get("x-forwarded-for") or ""
        if fwd:
            ip = fwd.split(",")[0].strip()
        elif request.client:
            ip = request.client.host or ""
        ua = request.headers.get("user-agent", "") or ""

        # Capture which auth channels the caller tried — makes it obvious
        # when a proxy strips Authorization and the caller only used that
        # header. Never record the value itself; just whether each channel
        # was populated.
        headers_tried = {
            "authorization": bool(request.headers.get("Authorization")),
            "x_stryda_token": bool(request.headers.get("X-Stryda-Token")),
            "query_token": bool(request.query_params.get("token")),
        }

        details: dict[str, Any] = {
            "reason": reason,
            "path": request.url.path,
            "headers_tried": headers_tried,
        }
        if token_prefix:
            details["token_prefix"] = token_prefix
        if client_id:
            details["client_id"] = client_id

        # Structured log line is written unconditionally so CloudWatch
        # always has a record, even when there is no user context. We
        # *only* write to the audit ledger when we have a resolved user_id
        # (FK constraint on audit_logs.user_id); the logger line below is
        # the canonical source for anonymous rejections.
        logger.warning(
            "mcp_auth_failed",
            extra={
                "mcp_auth_reason": reason,
                "mcp_path": request.url.path,
                "mcp_token_prefix": token_prefix or "",
                "mcp_client_id": client_id or "",
                "mcp_user_id": user_id or "",
                "mcp_ip": ip,
                "mcp_user_agent": ua,
                # Boolean flags — not the actual token values — so when
                # users report "Missing Bearer token" we can tell whether
                # their proxy dropped the header, whether they tried the
                # wrong header, etc. Key debugging info for integrations.
                "mcp_tried_authorization": headers_tried["authorization"],
                "mcp_tried_x_stryda": headers_tried["x_stryda_token"],
                "mcp_tried_query": headers_tried["query_token"],
            },
        )

        if user_id:
            resource_id = client_id or (token_prefix or "unknown")
            await log_audit(
                db=db,
                user_id=user_id,
                action="mcp_auth_failed",
                resource_type="mcp_client",
                resource_id=resource_id,
                resource_name=token_prefix or "no token",
                details=details,
                ip_address=ip,
                user_agent=ua,
            )
            await db.commit()
    except Exception:  # noqa: BLE001 — never let audit hiccup raise from auth
        try:
            await db.rollback()
        except Exception:
            pass
        logger.warning("mcp_auth_failed audit write failed", exc_info=True)


async def _resolve_bearer(request: Request, db: AsyncSession) -> User:
    """Look up the :class:`MCPClientToken` matching the bearer and return
    the owning user. Accepts ``Authorization: Bearer <secret>``.

    Lookup path (S1 hardening):

    1. Pull the first 12 chars of the plaintext as an indexed prefix.
    2. Argon2id-verify the plaintext against every non-revoked, non-expired
       candidate with that prefix. First match wins.
    3. Update ``last_used_at`` on the matched row and commit with the
       request transaction.

    The legacy plaintext ``PlatformConnection.webhook_secret`` equality
    match is **gone** — it was the core finding of the S1 scope. A leaked
    DB dump no longer contains any verifiable bearer material.

    The resolved connection ID is stashed on the user object as
    ``_mcp_client_id`` so downstream helpers can correlate audit rows with
    the specific MCP client that made the call. The attribute is transient
    (per-request only) so it does not leak into the ORM session."""
    # Bearer extraction has two fallbacks because some host platforms
    # silently drop or rename the Authorization header:
    #   1. Standard   — Authorization: Bearer <token>
    #   2. Alt header — X-Stryda-Token: <token>          (for hosts that
    #                   reserve Authorization for their own auth layer)
    #   3. Query arg  — ?token=<token> on the URL        (last-resort for
    #                   HTTP clients that strip custom headers; safe
    #                   because the query string is also over TLS and we
    #                   never log it — see redaction below)
    auth = request.headers.get("Authorization", "")
    token = ""
    auth_source = ""
    if auth.lower().startswith("bearer "):
        token = auth[7:].strip()
        auth_source = "header_authorization"
    else:
        alt = (request.headers.get("X-Stryda-Token") or "").strip()
        if alt:
            token = alt
            auth_source = "header_x_stryda_token"
        else:
            qtoken = (request.query_params.get("token") or "").strip()
            if qtoken:
                token = qtoken
                auth_source = "query_token"

    if not token:
        await _audit_mcp_auth_failure(db, request, None, "missing_bearer")
        raise HTTPException(status_code=401, detail="Missing Bearer token")

    row = await mcp_auth.resolve_token(db, token)
    if row is None:
        # We still record the prefix (first 12 chars) so an operator can
        # correlate rejected traffic to a specific retired/rotated token
        # without ever touching the plaintext secret itself.
        await _audit_mcp_auth_failure(db, request, token[:12], "invalid_or_revoked_token")
        raise HTTPException(status_code=401, detail="Invalid or revoked MCP token")

    # The token row points at a PlatformConnection ("MCP client"). A
    # disconnected client cannot authenticate even if its token hash is
    # still on disk — this matches the pre-S1 behaviour that required
    # ``status="connected"`` in the resolver.
    conn = (await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == row.client_id,
                PlatformConnection.status == "connected",
            )
        )
    )).scalar_one_or_none()
    if not conn:
        await _audit_mcp_auth_failure(db, request, token[:12], "client_disconnected", user_id=row.user_id, client_id=row.client_id)
        raise HTTPException(status_code=401, detail="Invalid or revoked MCP token")

    user = (await db.execute(
        select(User).where(User.id == row.user_id)
    )).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="MCP token is orphaned — reconnect the platform")

    # last_used_at is updated fire-and-forget in a background session
    # (see mcp_auth._schedule_last_used_bump) so the caller's session
    # has nothing dirty to flush. Still commit — without it SQLite
    # holds a shared lock for the duration of the request and
    # serialises every downstream SELECT on the same session.
    try:
        await db.commit()
    except Exception:  # noqa: BLE001 — never 500 an authorized request on a touch failure
        pass

    try:
        object.__setattr__(user, "_mcp_client_id", conn.id)
        object.__setattr__(user, "_mcp_token_id", row.id)
    except Exception:  # noqa: BLE001 — setattr on ORM instances is fine, belt & braces
        pass
    return user


def _client_id_from_request(user: User) -> str:
    """Pull the transient client id ``_resolve_bearer`` stashed on the user,
    falling back to the user id so audit rows always carry a value."""
    return getattr(user, "_mcp_client_id", None) or user.id


# ── Tool catalog ────────────────────────────────────────────────────────────


def _tool_definitions() -> list[dict]:
    """MCP ``tools/list`` payload. Pure pass-through to the namespaced
    registry — there is no second catalog."""
    return mcp_registry.definitions()


async def _tool_definitions_for_user(user: User, db: AsyncSession) -> list[dict]:
    """User-scoped ``tools/list`` payload.

    Applies per-user :class:`UserToolGrant` overlay:

    * ``deny`` tools are dropped entirely so the client cannot even see
      them (belt-and-braces — ``tools/call`` also rejects).
    * ``require_approval`` tools get their ``_stryda.requires_approval``
      flag forced to True so agent UIs can warn the user before dispatch.
    """
    defs = mcp_registry.definitions()
    names = [d["name"] for d in defs]
    modes = await tool_grants.get_grant_modes(db, user.id, names)

    filtered: list[dict] = []
    for d in defs:
        mode = modes.get(d["name"], tool_grants.DEFAULT_MODE)
        if mode == "deny":
            continue
        if mode == "require_approval":
            # Shallow-copy so we don't mutate the registry's cached dicts.
            d = {**d, "_stryda": {**d.get("_stryda", {}), "requires_approval": True}}
        filtered.append(d)
    return filtered


# ── RPC dispatcher ──────────────────────────────────────────────────────────


async def _dispatch(req: dict, user: User, db: AsyncSession) -> Optional[dict]:
    """Handle one JSON-RPC request. Returns a response dict, or None for
    notifications (requests without an ``id``)."""
    if not isinstance(req, dict) or req.get("jsonrpc") != "2.0":
        return _rpc_error(req.get("id") if isinstance(req, dict) else None, -32600, "Invalid Request")

    method = req.get("method")
    req_id = req.get("id")
    params = req.get("params") or {}
    is_notification = "id" not in req

    if method == "initialize":
        result = {
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "serverInfo": MCP_SERVER_INFO,
            "capabilities": {"tools": {"listChanged": False}},
        }
        return None if is_notification else _rpc_result(req_id, result)

    if method == "ping":
        return None if is_notification else _rpc_result(req_id, {})

    if method in ("notifications/initialized", "notifications/cancelled"):
        # Pure notification — nothing to return.
        return None

    if method == "tools/list":
        if is_notification:
            return None
        tools = await _tool_definitions_for_user(user, db)
        return _rpc_result(req_id, {"tools": tools})

    if method == "tools/call":
        name = params.get("name")
        args = params.get("arguments") or {}
        # Pull MCP ``_meta`` (the spec-blessed channel for transport-level
        # metadata). We only consume idempotency_key today; the rest is
        # passed through to the call context so future hardening can use it.
        meta_in = params.get("_meta") or {}
        if not isinstance(meta_in, dict):
            return _rpc_error(req_id, -32602, "_meta must be an object")
        # F20/F22: accept idempotency_key from arguments (the natural place
        # well-behaved SDK clients put it; the tool's inputSchema documents
        # it as a property) OR from _meta.idempotency_key (legacy MCP
        # transport-level path). Arguments wins if both are present, since
        # the published inputSchema is what SDK clients code against.
        idem_from_args = (
            args.get("idempotency_key") if isinstance(args, dict) else None
        )
        idem_from_meta = meta_in.get("idempotency_key")
        idempotency_key = idem_from_args or idem_from_meta
        if idempotency_key is not None and not isinstance(idempotency_key, str):
            return _rpc_error(req_id, -32602, "idempotency_key must be a string")
        # Strip any client-supplied trust marker — only the approval route
        # is allowed to set this server-side via idempotency.mark_resuming.
        scrubbed_meta = {k: v for k, v in meta_in.items() if k != "resuming_from_escalation"}

        if mcp_registry.get(name) is None:
            return _rpc_error(req_id, -32601, f"Tool '{name}' not found")

        # Resolve the MCP client id up front so grant-gate short-circuits
        # below can still write an audit row tagged with the caller that
        # attempted the denied action.
        client_id = _client_id_from_request(user)

        # ── Per-user grant gate (S1 — defense in depth) ──
        # Policy.py still evaluates inside the pipeline; this is a first
        # line that hides denied tools and routes require_approval through
        # the action_required response shape without ever touching the
        # adapter. Full escalation-row plumbing for grant-driven approvals
        # is S3's scope. Both short-circuits below MUST write an audit row
        # before returning — "every tool-invoke path has a corresponding
        # audit row, full stop." Pipeline re-checks the grant as a second
        # line of defense.
        mode = await tool_grants.get_grant_mode(db, user.id, name)
        if mode == "deny":
            await audit_mod.record(db, audit_mod.ToolCallRecord(
                user_id=user.id, client_id=client_id, tool_name=name,
                input={}, decision="denied", outcome="error",
                latency_ms=0, error="user_tool_grant=deny",
                extra={"gate": "user_tool_grant", "source": "mcp-dispatcher"},
            ))
            # -32601 (method not found) matches the fact that a denied tool
            # is hidden from tools/list — the caller should see the same
            # shape as an unknown method. -32000 (generic server error) was
            # misleading: this is a policy outcome, not a server failure.
            return _rpc_error(
                req_id, -32601,
                f"Tool '{name}' is denied for this user",
                data={"status": "denied", "reason": "user_tool_grant=deny"},
            )
        if mode == "require_approval":
            await audit_mod.record(db, audit_mod.ToolCallRecord(
                user_id=user.id, client_id=client_id, tool_name=name,
                input={}, decision="escalated", outcome="escalated",
                latency_ms=0,
                extra={"gate": "user_tool_grant", "source": "mcp-dispatcher"},
            ))
            return _rpc_result(req_id, {
                "content": [{
                    "type": "text",
                    "text": json.dumps({
                        "ok": False,
                        "status": "action_required",
                        "reason": "This tool requires a user-grant approval before it can run.",
                        "tool": name,
                    }),
                }],
                "isError": True,
                "structuredContent": {
                    "ok": False,
                    "status": "action_required",
                    "reason": "This tool requires a user-grant approval before it can run.",
                    "tool": name,
                },
            })

        try:
            ctx = CallContext(
                user=user,
                client_id=client_id,
                db=db,
                source="mcp",
                idempotency_key=idempotency_key,
                meta=scrubbed_meta,
            )
            payload = await mcp_pipeline.run(name, args, ctx)
        except ToolCallError as e:
            return _rpc_error(req_id, e.code, e.message, e.data)
        except Exception as e:  # noqa: BLE001 — surface as tool error
            logger.exception("MCP pipeline %s raised", name)
            return _rpc_error(req_id, -32000, f"Tool execution failed: {e}")

        body = json.dumps(payload, default=str)
        return _rpc_result(req_id, {
            "content": [{"type": "text", "text": body}],
            "isError": not payload.get("ok", False),
            "structuredContent": payload,
        })

    return _rpc_error(req_id, -32601, f"Method '{method}' not found")


# ── HTTP routes ─────────────────────────────────────────────────────────────


@router.get("/info")
async def mcp_info():
    """Public capability probe — no auth. Clients use this to confirm the
    server speaks MCP before they present a bearer."""
    return {
        "protocolVersion": MCP_PROTOCOL_VERSION,
        "serverInfo": MCP_SERVER_INFO,
        "transports": ["streamable-http", "sse"],
        "endpoints": {
            "streamable_http": "/api/mcp",
            "sse_stream": "/api/mcp/sse",
            "sse_messages": "/api/mcp/messages",
        },
        "tools": [t["name"] for t in _tool_definitions()],
    }


def _strict_parse_constant(token: str):
    """F24: Python's json.loads accepts NaN / Infinity / -Infinity as
    JavaScript-style float constants by default. The MCP spec is JSON,
    not JS, and these aren't valid JSON values. Letting them through
    triggered a downstream SQLAlchemy "transaction rolled back" leak
    when they hit the engine (DB doesn't accept NaN as a numeric).
    Reject at parse time with a structured error."""
    raise ValueError(f"Invalid JSON: {token!r} is not a valid JSON value")


@router.post("", dependencies=[Depends(rate_limit("mcp", 60, 60))])
async def mcp_streamable_http(request: Request, db: AsyncSession = Depends(get_db)):
    """Streamable-HTTP transport: one POST carries a JSON-RPC request, the
    response body is either ``application/json`` (single response) or an
    SSE stream if the client asked for ``text/event-stream``."""
    user = await _resolve_bearer(request, db)
    # F24: parse explicitly so we can reject NaN/Infinity at the parse
    # layer instead of letting them through to the DB.
    try:
        body_bytes = await request.body()
        payload = json.loads(
            body_bytes.decode("utf-8") if body_bytes else "",
            parse_constant=_strict_parse_constant,
        )
    except (ValueError, RuntimeError, UnicodeDecodeError) as e:
        return JSONResponse(
            _rpc_error(None, -32700, f"Parse error: {e}"),
            status_code=400,
        )

    # Batch support per JSON-RPC 2.0.
    if isinstance(payload, list):
        responses = []
        for item in payload:
            resp = await _dispatch(item, user, db)
            if resp is not None:
                responses.append(resp)
        if not responses:
            return Response(status_code=204)
        return JSONResponse(responses)

    response = await _dispatch(payload, user, db)
    if response is None:
        return Response(status_code=204)

    wants_sse = "text/event-stream" in request.headers.get("accept", "")
    if wants_sse:
        async def _stream():
            yield f"event: message\ndata: {json.dumps(response)}\n\n"
        return StreamingResponse(_stream(), media_type="text/event-stream")
    return JSONResponse(response)


# ── Legacy SSE transport ────────────────────────────────────────────────────
#
# Older clients open an SSE connection and POST requests to a session endpoint.
# We keep an in-memory queue per session; messages posted to
# /api/mcp/messages?session_id=<id> are routed to the owning SSE stream.


_sse_sessions: dict[str, asyncio.Queue[str]] = {}
_sse_session_user: dict[str, str] = {}


@router.get("/sse")
async def mcp_sse(request: Request, db: AsyncSession = Depends(get_db)):
    """Open an MCP SSE stream. The first event tells the client where to
    POST JSON-RPC requests for this session."""
    user = await _resolve_bearer(request, db)
    session_id = str(uuid.uuid4())
    queue: asyncio.Queue[str] = asyncio.Queue()
    _sse_sessions[session_id] = queue
    _sse_session_user[session_id] = user.id

    async def _stream():
        # MCP SSE handshake: the "endpoint" event declares the POST URL.
        messages_url = f"/api/mcp/messages?session_id={session_id}"
        yield f"event: endpoint\ndata: {messages_url}\n\n"
        try:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=25.0)
                    yield f"event: message\ndata: {msg}\n\n"
                except asyncio.TimeoutError:
                    # Keepalive — comment lines are ignored by the client but
                    # keep proxies from closing the connection.
                    yield ": keepalive\n\n"
        finally:
            _sse_sessions.pop(session_id, None)
            _sse_session_user.pop(session_id, None)

    return StreamingResponse(_stream(), media_type="text/event-stream")


@router.post("/messages", dependencies=[Depends(rate_limit("mcp", 60, 60))])
async def mcp_sse_messages(request: Request, session_id: str, db: AsyncSession = Depends(get_db)):
    """Receive a JSON-RPC request for a live SSE session and enqueue the
    response on that session's stream."""
    queue = _sse_sessions.get(session_id)
    user_id = _sse_session_user.get(session_id)
    if not queue or not user_id:
        raise HTTPException(status_code=404, detail="Unknown MCP session")

    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="Session owner no longer exists")

    # F24: same strict-parse path as the streamable-HTTP route.
    try:
        body_bytes = await request.body()
        payload = json.loads(
            body_bytes.decode("utf-8") if body_bytes else "",
            parse_constant=_strict_parse_constant,
        )
    except (ValueError, RuntimeError, UnicodeDecodeError) as e:
        raise HTTPException(status_code=400, detail=f"Invalid JSON: {e}")

    response = await _dispatch(payload, user, db)
    if response is not None:
        await queue.put(json.dumps(response, default=str))
    return JSONResponse({"accepted": True})
