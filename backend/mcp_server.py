"""Stryda MCP server — JSON-RPC 2.0 over HTTP + SSE.

Implements the Model Context Protocol so Claude Desktop, Cursor, and other
MCP clients can call Stryda tools (run workflows, search memory, chat, etc.)
with bearer-token auth.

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
``webhook_secret`` (``whsec_*``) issued on a Claude ``PlatformConnection``.
Any valid connection in the ``connected`` state authenticates as its owner;
revoking is just disconnecting the platform.

Tool implementations
--------------------
Each tool calls the same internal logic as the equivalent REST route rather
than going through the HTTP stack, so there's one source of truth and no
extra network hop. Errors raise ``McpError`` which serializes to a
JSON-RPC error object.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db, async_session
from rate_limit import rate_limit
from models import (
    Memory,
    PlatformConnection,
    User,
    Workflow,
    WorkflowRun,
)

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


class McpError(Exception):
    """Raised by tool handlers to return a JSON-RPC error to the client."""

    def __init__(self, code: int, message: str, data: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data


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


# ── Background runners ──────────────────────────────────────────────────────
#
# These mirror the REST paths (routes_public_api.run_workflow,
# routes_agents.run_agent) so MCP-triggered runs behave identically: they
# execute in their own DB session and, if execute_* raises, the run row is
# flipped from "running" to "failed" with the error captured in ``output``.
# Without this fallback a crashing handler would leave runs stuck in
# "running" forever.


async def _bg_run_workflow(run_id: str) -> None:
    from engine import execute_workflow
    try:
        async with async_session() as bg_db:
            await execute_workflow(run_id, bg_db)
    except Exception as e:  # noqa: BLE001 — background task
        logger.exception("MCP background run %s failed", run_id)
        try:
            async with async_session() as bg_db:
                result = await bg_db.execute(
                    select(WorkflowRun).where(WorkflowRun.id == run_id)
                )
                run = result.scalar_one_or_none()
                if run and run.status == "running":
                    from datetime import datetime, timezone as _tz
                    run.status = "failed"
                    run.output_data = {"error": str(e)}
                    run.completed_at = datetime.now(_tz.utc)
                    await bg_db.commit()
        except Exception:  # noqa: BLE001
            logger.exception("MCP background run %s: failure-mark failed", run_id)


async def _bg_run_agent(run_id: str) -> None:
    from agent_engine import execute_agent
    from models import AgentRun
    try:
        async with async_session() as bg_db:
            await execute_agent(run_id, bg_db)
    except Exception as e:  # noqa: BLE001 — background task
        logger.exception("MCP background agent run %s failed", run_id)
        try:
            async with async_session() as bg_db:
                result = await bg_db.execute(
                    select(AgentRun).where(AgentRun.id == run_id)
                )
                run = result.scalar_one_or_none()
                if run and run.status == "running":
                    from datetime import datetime, timezone as _tz
                    run.status = "failed"
                    run.output = {"error": str(e)}
                    run.completed_at = datetime.now(_tz.utc)
                    await bg_db.commit()
        except Exception:  # noqa: BLE001
            logger.exception("MCP background agent run %s: failure-mark failed", run_id)


# ── Tool catalog ────────────────────────────────────────────────────────────


@dataclass
class Tool:
    name: str
    description: str
    input_schema: dict
    # ``handler`` receives (user, args, db) and returns a JSON-serializable
    # dict that becomes the MCP tool result content.
    handler: Callable[[User, dict, AsyncSession], Awaitable[dict]]


async def _tool_run_workflow(user: User, args: dict, db: AsyncSession) -> dict:
    workflow_id = args.get("workflow_id", "").strip()
    if not workflow_id:
        raise McpError(-32602, "workflow_id is required")

    wf = (await db.execute(
        select(Workflow).where(
            and_(Workflow.id == workflow_id, Workflow.user_id == user.id)
        )
    )).scalar_one_or_none()
    if not wf:
        raise McpError(-32602, f"Workflow {workflow_id} not found")

    # Respect budget just like the REST path does.
    from budget_service import can_start_run
    allowed, reason = await can_start_run(db, user.id, wf.id)
    if not allowed:
        raise McpError(-32000, f"Budget exceeded: {reason}")

    run = WorkflowRun(
        workflow_id=wf.id,
        status="running",
        input_data=args.get("input_data", {}) or {},
        node_results={},
        triggered_by="mcp",
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="run",
            resource_type="workflow", resource_id=wf.id, resource_name=wf.name,
            details={"run_id": run.id, "source": "mcp"},
        )
        await db.commit()
    except Exception as e:  # noqa: BLE001 — audit is best-effort
        logger.warning("MCP run_workflow: audit log failed: %s", e)

    asyncio.create_task(_bg_run_workflow(run.id))

    return {
        "run_id": run.id,
        "workflow_id": wf.id,
        "status": "running",
        "poll_url": f"/api/v1/workflows/{wf.id}/runs/{run.id}",
    }


async def _tool_search_memory(user: User, args: dict, db: AsyncSession) -> dict:
    query = args.get("query", "").strip()
    if not query:
        raise McpError(-32602, "query is required")
    top_k = args.get("top_k", 5)
    if not isinstance(top_k, int) or top_k < 1 or top_k > 50:
        raise McpError(-32602, "top_k must be an integer in [1, 50]")

    try:
        from vector_service import search_memories
        results = await search_memories(user.id, query, top_k)
        if results:
            return {"results": results, "source": "pinecone"}
    except Exception as e:  # noqa: BLE001 — fall through to DB scan
        logger.warning("MCP search_memory: pinecone failed, falling back: %s", e)

    # Escape LIKE wildcards so "50% off" doesn't turn into a wildcard match.
    # Using backslash as the escape char (must escape itself first).
    safe = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    rows = (await db.execute(
        select(Memory).where(
            and_(
                Memory.user_id == user.id,
                Memory.content.ilike(f"%{safe}%", escape="\\"),
            )
        ).limit(top_k)
    )).scalars().all()
    return {
        "results": [
            {"id": m.id, "content": m.content, "score": 0.5, "type": m.type}
            for m in rows
        ],
        "source": "database",
    }


async def _tool_create_memory(user: User, args: dict, db: AsyncSession) -> dict:
    content = (args.get("content") or "").strip()
    if not content:
        raise McpError(-32602, "content is required")
    if len(content) > 10000:
        raise McpError(-32602, "content must be 10000 characters or fewer")
    mem_type = args.get("type", "agent")
    if mem_type not in {"user", "agent", "system"}:
        raise McpError(-32602, "type must be one of user, agent, system")
    tags = args.get("tags", []) or []
    if not isinstance(tags, list):
        raise McpError(-32602, "tags must be a list of strings")

    mem = Memory(
        user_id=user.id,
        type=mem_type,
        content=content,
        tags=[str(t) for t in tags][:20],
        workflow_id="",
        workflow_name="",
        relevance=1.0,
    )
    db.add(mem)
    await db.commit()
    await db.refresh(mem)

    try:
        from vector_service import upsert_memory
        await upsert_memory(mem.id, user.id, content, {"type": mem.type, "tags": ",".join(mem.tags or [])})
    except Exception as e:  # noqa: BLE001 — indexing is non-critical
        logger.warning("MCP create_memory: pinecone upsert failed: %s", e)

    return {
        "id": mem.id,
        "type": mem.type,
        "created_at": mem.created_at.isoformat() if mem.created_at else None,
    }


async def _tool_ai_chat(user: User, args: dict, db: AsyncSession) -> dict:
    message = (args.get("message") or "").strip()
    if not message:
        raise McpError(-32602, "message is required")
    model = args.get("model", "claude-sonnet-4-20250514")
    system_prompt = args.get("system_prompt", "You are a helpful assistant.")
    inject_memory = bool(args.get("inject_memory", True))
    max_tokens = args.get("max_tokens", 2048)
    if not isinstance(max_tokens, int) or not (1 <= max_tokens <= 8192):
        raise McpError(-32602, "max_tokens must be an integer in [1, 8192]")

    if inject_memory:
        try:
            from vector_service import search_memories
            memories = await search_memories(user.id, message, top_k=5)
            if memories:
                joined = "\n".join(m["content"] for m in memories if m.get("content"))
                system_prompt += f"\n\n--- Context from Memory ---\n{joined}\n--- End Context ---"
        except Exception as e:  # noqa: BLE001
            logger.warning("MCP ai_chat: memory injection failed: %s", e)

    # check_ai_access enforces the free-plan BYOK gate and returns the right
    # provider key (user's key if set, else platform key for paid tiers).
    # ValueError = explicit policy denial (free plan without key); any other
    # exception is infra-level and should surface as -32000.
    from ai_service import check_ai_access, call_ai
    try:
        user_key = await check_ai_access(user.id, model, db)
    except ValueError as e:
        raise McpError(-32000, str(e))
    result = await call_ai(
        system_prompt=system_prompt,
        user_message=message,
        model=model,
        max_tokens=max_tokens,
        user_api_key=user_key,
    )
    return {
        "response": result["text"],
        "model": result["model"],
        "provider": result["provider"],
        "cost": result["cost"],
        "input_tokens": result["input_tokens"],
        "output_tokens": result["output_tokens"],
    }


async def _tool_list_integrations(user: User, args: dict, db: AsyncSession) -> dict:
    # The Integration ORM model holds per-user OAuth instances, not the app
    # catalog. The catalog is the static registry in integrations_catalog.py.
    from integrations_catalog import APP_CATALOG
    limit = args.get("limit", 50)
    if not isinstance(limit, int) or not (1 <= limit <= 500):
        limit = 50
    apps = sorted(APP_CATALOG, key=lambda a: a.name.lower())[:limit]
    return {
        "integrations": [
            {
                "id": a.id,
                "name": a.name,
                "category": a.category,
                "auth_type": a.auth_type,
                "is_available": a.is_available,
            }
            for a in apps
        ],
        "total_shown": len(apps),
    }


async def _tool_run_agent(user: User, args: dict, db: AsyncSession) -> dict:
    from models import Agent, AgentRun
    agent_id = (args.get("agent_id") or "").strip()
    if not agent_id:
        raise McpError(-32602, "agent_id is required")
    agent = (await db.execute(
        select(Agent).where(and_(Agent.id == agent_id, Agent.user_id == user.id))
    )).scalar_one_or_none()
    if not agent:
        raise McpError(-32602, f"Agent {agent_id} not found")

    run = AgentRun(
        agent_id=agent.id,
        status="running",
        trigger="mcp",
        input_data=args.get("input_data", {}) or {},
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="run",
            resource_type="agent", resource_id=agent.id, resource_name=agent.name,
            details={"run_id": run.id, "source": "mcp"},
        )
        await db.commit()
    except Exception as e:  # noqa: BLE001 — audit is best-effort
        logger.warning("MCP run_agent: audit log failed: %s", e)

    asyncio.create_task(_bg_run_agent(run.id))

    return {
        "run_id": run.id,
        "agent_id": agent.id,
        "status": "running",
        "poll_url": f"/api/agents/{agent.id}/runs/{run.id}",
    }


TOOLS: dict[str, Tool] = {
    "stryda_run_workflow": Tool(
        name="stryda_run_workflow",
        description="Run a Stryda workflow by ID. Returns a run_id for status polling.",
        input_schema={
            "type": "object",
            "properties": {
                "workflow_id": {"type": "string", "description": "The workflow ID to run"},
                "input_data": {"type": "object", "description": "Optional input payload"},
            },
            "required": ["workflow_id"],
        },
        handler=_tool_run_workflow,
    ),
    "stryda_search_memory": Tool(
        name="stryda_search_memory",
        description="Semantic search across the user's Stryda memory.",
        input_schema={
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Natural-language query"},
                "top_k": {"type": "integer", "description": "Number of results (default 5)"},
            },
            "required": ["query"],
        },
        handler=_tool_search_memory,
    ),
    "stryda_create_memory": Tool(
        name="stryda_create_memory",
        description="Store a new memory for future context injection.",
        input_schema={
            "type": "object",
            "properties": {
                "content": {"type": "string"},
                "type": {"type": "string", "enum": ["user", "agent", "system"]},
                "tags": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["content"],
        },
        handler=_tool_create_memory,
    ),
    "stryda_ai_chat": Tool(
        name="stryda_ai_chat",
        description="Call an AI model via Stryda with automatic memory injection.",
        input_schema={
            "type": "object",
            "properties": {
                "message": {"type": "string"},
                "model": {"type": "string"},
                "system_prompt": {"type": "string"},
                "inject_memory": {"type": "boolean"},
                "max_tokens": {"type": "integer"},
            },
            "required": ["message"],
        },
        handler=_tool_ai_chat,
    ),
    "stryda_run_agent": Tool(
        name="stryda_run_agent",
        description="Run a Stryda autonomous agent by ID.",
        input_schema={
            "type": "object",
            "properties": {
                "agent_id": {"type": "string"},
                "input_data": {"type": "object"},
            },
            "required": ["agent_id"],
        },
        handler=_tool_run_agent,
    ),
    "stryda_list_integrations": Tool(
        name="stryda_list_integrations",
        description="List available Stryda integrations (apps).",
        input_schema={
            "type": "object",
            "properties": {"limit": {"type": "integer"}},
        },
        handler=_tool_list_integrations,
    ),
}


def _tool_definitions() -> list[dict]:
    """Merge legacy ``TOOLS`` (kept for existing clients) with the new
    namespaced registry. Namespaced tools are the recommended surface; the
    ``stryda_*`` entries remain as deprecated aliases."""
    legacy = [
        {"name": t.name, "description": t.description, "inputSchema": t.input_schema}
        for t in TOOLS.values()
    ]
    return legacy + mcp_registry.definitions()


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

        # 1) Namespaced tools ("comms.send_slack_message", "payments.*", …) go
        #    through the centralized pipeline: validate → policy → approval →
        #    adapter → audit. This is the path all new work uses.
        if mcp_registry.get(name) is not None:
            try:
                client_id = _client_id_from_request(user)
                ctx = CallContext(user=user, client_id=client_id, db=db, source="mcp")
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

        # 2) Legacy ``stryda_*`` tools execute inline as before. Kept so
        #    existing Claude Desktop / Cursor configs that call
        #    ``stryda_run_workflow`` and friends don't break during the
        #    migration window. New integrations should use the namespaced
        #    tools above.
        tool = TOOLS.get(name)
        if not tool:
            return _rpc_error(req_id, -32601, f"Tool '{name}' not found")
        try:
            payload = await tool.handler(user, args, db)
        except McpError as e:
            return _rpc_error(req_id, e.code, e.message, e.data)
        except HTTPException as e:
            return _rpc_error(req_id, -32000, str(e.detail))
        except Exception as e:  # noqa: BLE001 — surface as tool error
            logger.exception("MCP tool %s raised", name)
            return _rpc_error(req_id, -32000, f"Tool execution failed: {e}")

        # Per the MCP spec tool results are wrapped in content blocks.
        body = json.dumps(payload, default=str)
        return _rpc_result(req_id, {
            "content": [{"type": "text", "text": body}],
            "isError": False,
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
