"""Stryda MCP server — JSON-RPC 2.0 over HTTP + SSE.

Implements the Model Context Protocol so Claude Desktop, Cursor, and other
MCP clients can call Stryda tools. All tools are namespaced
(``comms.*``, ``payments.*``, ``crm.*``, ``workflow.*``) and dispatched
through ``backend/mcp/pipeline.run`` so every call goes through the same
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
from models import PlatformConnection, User

# Importing ``mcp`` triggers tool registration as a side effect (each module
# under ``mcp/tools/*`` calls ``registry.register(...)`` at import time).
# After this import, ``registry.all_tools()`` returns the full namespaced
# catalog: comms.*, payments.*, crm.*, workflow.*.
from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.pipeline import CallContext, ToolCallError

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


async def _resolve_bearer(request: Request, db: AsyncSession) -> User:
    """Look up the PlatformConnection associated with the bearer token and
    return its owning user. Accepts ``Authorization: Bearer <secret>``.

    The resolved connection ID is stashed on the user object as
    ``_mcp_client_id`` so downstream helpers can correlate audit rows with
    the specific MCP client that made the call. The attribute is transient
    (per-request only) so it does not leak into the ORM session."""
    auth = request.headers.get("Authorization", "")
    if not auth.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    token = auth[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Empty Bearer token")

    result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.webhook_secret == token,
                PlatformConnection.status == "connected",
            )
        )
    )
    conn = result.scalar_one_or_none()
    if not conn:
        raise HTTPException(status_code=401, detail="Invalid or revoked MCP token")

    user_result = await db.execute(select(User).where(User.id == conn.user_id))
    user = user_result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="MCP token is orphaned — reconnect the platform")
    try:
        object.__setattr__(user, "_mcp_client_id", conn.id)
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
        return None if is_notification else _rpc_result(req_id, {"tools": _tool_definitions()})

    if method == "tools/call":
        name = params.get("name")
        args = params.get("arguments") or {}
        # Pull MCP ``_meta`` (the spec-blessed channel for transport-level
        # metadata). We only consume idempotency_key today; the rest is
        # passed through to the call context so future hardening can use it.
        meta_in = params.get("_meta") or {}
        if not isinstance(meta_in, dict):
            return _rpc_error(req_id, -32602, "_meta must be an object")
        idempotency_key = meta_in.get("idempotency_key")
        if idempotency_key is not None and not isinstance(idempotency_key, str):
            return _rpc_error(req_id, -32602, "_meta.idempotency_key must be a string")
        # Strip any client-supplied trust marker — only the approval route
        # is allowed to set this server-side via idempotency.mark_resuming.
        scrubbed_meta = {k: v for k, v in meta_in.items() if k != "resuming_from_escalation"}

        if mcp_registry.get(name) is None:
            return _rpc_error(req_id, -32601, f"Tool '{name}' not found")

        try:
            client_id = _client_id_from_request(user)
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


@router.post("", dependencies=[Depends(rate_limit("mcp", 60, 60))])
async def mcp_streamable_http(request: Request, db: AsyncSession = Depends(get_db)):
    """Streamable-HTTP transport: one POST carries a JSON-RPC request, the
    response body is either ``application/json`` (single response) or an
    SSE stream if the client asked for ``text/event-stream``."""
    user = await _resolve_bearer(request, db)
    try:
        payload = await request.json()
    except (ValueError, RuntimeError):
        return JSONResponse(_rpc_error(None, -32700, "Parse error"), status_code=400)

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

    try:
        payload = await request.json()
    except (ValueError, RuntimeError):
        raise HTTPException(status_code=400, detail="Invalid JSON")

    response = await _dispatch(payload, user, db)
    if response is not None:
        await queue.put(json.dumps(response, default=str))
    return JSONResponse({"accepted": True})
