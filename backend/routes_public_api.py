"""Public API — REST endpoints for external developers, AI agents, and SDK consumers.

Authenticated via API key (x-api-key header), not Firebase tokens.
This is Stryda's answer to Zapier's MCP/SDK — any AI agent can use Stryda's
workflows, memory, chatbots, and integrations programmatically.

Usage:
  curl -H "x-api-key: sk_stryda_xxx" https://stryda.ai/api/v1/workflows
"""

import json
import logging
from fastapi import APIRouter, HTTPException, Request, Depends
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Workflow, WorkflowRun, Memory, Chatbot, Agent, PlatformApiKey, new_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1", tags=["public-api"])

# ── Validation constants ──
VALID_MEMORY_TYPES = {"user", "agent", "system"}
MAX_CONTENT_LENGTH = 50000
MAX_MESSAGE_LENGTH = 100000
MAX_TOKENS_RANGE = (1, 16384)
MAX_TOP_K = 100
MAX_LIMIT = 200


async def get_api_user(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    """Authenticate via x-api-key header. Returns the user who owns the key."""
    api_key = request.headers.get("x-api-key", "")
    if not api_key:
        raise HTTPException(status_code=401, detail="Missing x-api-key header")

    import hashlib
    # Hash the incoming key and compare against stored hashes
    key_hash = hashlib.sha256(api_key.encode()).hexdigest()
    result = await db.execute(
        select(PlatformApiKey).where(PlatformApiKey.key_hash == key_hash)
    )
    key_record = result.scalar_one_or_none()
    if key_record:
        # Update last_used_at
        from datetime import datetime, timezone
        key_record.last_used_at = datetime.now(timezone.utc)
        await db.commit()

        user_result = await db.execute(select(User).where(User.id == key_record.user_id))
        user = user_result.scalar_one_or_none()
        if user:
            return user

    raise HTTPException(status_code=401, detail="Invalid API key")


# ══════════════════════════════════════════════
# Workflows
# ══════════════════════════════════════════════

@router.get("/workflows")
async def list_workflows(
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
    limit: int = 50, offset: int = 0,
):
    """List all workflows for the authenticated user."""
    if limit < 1 or limit > MAX_LIMIT:
        raise HTTPException(status_code=400, detail=f"limit must be between 1 and {MAX_LIMIT}")
    if offset < 0:
        raise HTTPException(status_code=400, detail="offset must be >= 0")
    base = Workflow.user_id == user.id, Workflow.is_template == False
    total = (await db.execute(select(func.count(Workflow.id)).where(*base))).scalar() or 0
    result = await db.execute(
        select(Workflow).where(*base).order_by(Workflow.created_at.desc()).offset(offset).limit(limit)
    )
    workflows = result.scalars().all()
    return {"workflows": [{
        "id": wf.id, "name": wf.name, "description": wf.description,
        "status": wf.status, "is_active": wf.is_active,
        "trigger_type": wf.trigger_type, "created_at": wf.created_at.isoformat(),
    } for wf in workflows], "total": total}


@router.post("/workflows/{workflow_id}/run")
async def run_workflow(
    workflow_id: str,
    request: Request,
    user: User = Depends(get_api_user),
    db: AsyncSession = Depends(get_db),
):
    """Trigger a workflow run. Returns the run ID for polling status."""
    import asyncio

    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    body: dict = {}
    try:
        body = await request.json()
    except (ValueError, RuntimeError):
        # Empty or malformed body is fine for this endpoint — the caller may
        # be invoking with no input. Anything else (e.g. cancelled request)
        # will bubble up naturally.
        body = {}

    # Budget dispatch gate.
    from budget_service import can_start_run
    allowed, reason = await can_start_run(db, user.id, wf.id)
    if not allowed:
        raise HTTPException(status_code=402, detail=f"Budget exceeded: {reason}")

    run = WorkflowRun(
        workflow_id=wf.id, status="running",
        input_data=body.get("input_data", {}),
        node_results={}, triggered_by="api",
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    # Execute in background
    async def _run_bg(run_id: str):
        from database import async_session
        from engine import execute_workflow
        async with async_session() as session:
            await execute_workflow(run_id, session)

    asyncio.create_task(_run_bg(run.id))

    return {"run_id": run.id, "status": "running", "workflow_id": wf.id}


@router.get("/workflows/{workflow_id}/runs/{run_id}")
async def get_run_status(
    workflow_id: str, run_id: str,
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
):
    """Get the status and results of a workflow run."""
    # Verify workflow belongs to the authenticated user
    wf_result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not wf_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowRun).where(WorkflowRun.id == run_id, WorkflowRun.workflow_id == workflow_id)
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    return {
        "id": run.id, "status": run.status,
        "total_cost": run.total_cost,
        "total_input_tokens": run.total_input_tokens,
        "total_output_tokens": run.total_output_tokens,
        "output_data": run.output_data,
        "node_results": run.node_results,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
    }


# ══════════════════════════════════════════════
# Memory (the differentiator)
# ══════════════════════════════════════════════

@router.get("/memory")
async def list_memories(
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
    type: str | None = None, limit: int = 50,
):
    """List memories. Optionally filter by type (user, agent, system)."""
    if type and type not in VALID_MEMORY_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid type. Must be one of: {', '.join(sorted(VALID_MEMORY_TYPES))}")
    if limit < 1 or limit > MAX_LIMIT:
        raise HTTPException(status_code=400, detail=f"limit must be between 1 and {MAX_LIMIT}")
    base_filter = Memory.user_id == user.id
    q = select(Memory).where(base_filter)
    count_q = select(func.count(Memory.id)).where(base_filter)
    if type:
        q = q.where(Memory.type == type)
        count_q = count_q.where(Memory.type == type)
    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(Memory.created_at.desc()).limit(limit)
    result = await db.execute(q)
    return {"memories": [{
        "id": m.id, "type": m.type, "content": m.content,
        "tags": m.tags, "workflow_name": m.workflow_name,
        "created_at": m.created_at.isoformat(),
    } for m in result.scalars().all()], "total": total}


@router.post("/memory")
async def create_memory(
    request: Request,
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
):
    """Create a memory entry. AI agents can store learned context here."""
    body = await request.json()
    content = body.get("content", "")
    if not content:
        raise HTTPException(status_code=400, detail="content is required")
    if len(content) > MAX_CONTENT_LENGTH:
        raise HTTPException(status_code=400, detail=f"content must be {MAX_CONTENT_LENGTH} characters or fewer")
    mem_type = body.get("type", "user")
    if mem_type not in VALID_MEMORY_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid type. Must be one of: {', '.join(sorted(VALID_MEMORY_TYPES))}")
    tags = body.get("tags", [])
    if not isinstance(tags, list):
        raise HTTPException(status_code=400, detail="tags must be a list")

    mem = Memory(
        user_id=user.id,
        type=mem_type,
        content=content,
        tags=tags,
        workflow_id=body.get("workflow_id", ""),
        workflow_name=body.get("workflow_name", ""),
        relevance=1.0,
    )
    db.add(mem)
    await db.commit()
    await db.refresh(mem)

    # Index in Pinecone
    try:
        from vector_service import upsert_memory
        await upsert_memory(mem.id, user.id, content, {"type": mem.type, "tags": ",".join(mem.tags or [])})
    except Exception as e:
        logger.warning(f"Failed to index memory {mem.id} in Pinecone: {e}")

    return {"id": mem.id, "type": mem.type, "content": mem.content, "created_at": mem.created_at.isoformat()}


@router.post("/memory/search")
async def search_memory(
    request: Request,
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
):
    """Semantic search across memories using Pinecone. The key feature that beats Zapier."""
    body = await request.json()
    query = body.get("query", "")
    if not query:
        raise HTTPException(status_code=400, detail="query is required")

    top_k = body.get("top_k", 5)
    if not isinstance(top_k, int) or top_k < 1 or top_k > MAX_TOP_K:
        raise HTTPException(status_code=400, detail=f"top_k must be an integer between 1 and {MAX_TOP_K}")

    # Try Pinecone semantic search
    try:
        from vector_service import search_memories
        results = await search_memories(user.id, query, top_k)
        if results:
            return {"results": results, "source": "pinecone"}
    except Exception as e:
        logger.warning(f"Pinecone search failed, falling back to DB: {e}")

    # Fallback: keyword search in DB.
    # Escape LIKE wildcards (% _ \\) so a query like "_" doesn't degrade
    # to "match anything" — small UX/abuse hardening.
    safe = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    result = await db.execute(
        select(Memory).where(
            Memory.user_id == user.id,
            Memory.content.ilike(f"%{safe}%", escape="\\"),
        ).limit(top_k)
    )
    return {
        "results": [{
            "id": m.id, "content": m.content, "score": 0.5, "type": m.type,
        } for m in result.scalars().all()],
        "source": "database",
    }


# ══════════════════════════════════════════════
# AI (direct model access)
# ══════════════════════════════════════════════

@router.post("/ai/chat")
async def ai_chat(
    request: Request,
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
):
    """Call an AI model directly with optional memory injection.

    This is what makes Stryda's API different from calling OpenAI/Anthropic directly:
    it automatically injects relevant memories as context.
    """
    body = await request.json()
    message = body.get("message", "")
    if not message:
        raise HTTPException(status_code=400, detail="message is required")
    if len(message) > MAX_MESSAGE_LENGTH:
        raise HTTPException(status_code=400, detail=f"message must be {MAX_MESSAGE_LENGTH} characters or fewer")

    model = body.get("model", "claude-sonnet-4-20250514")
    system_prompt = body.get("system_prompt", "You are a helpful assistant.")
    inject_memory = body.get("inject_memory", True)
    max_tokens = body.get("max_tokens", 2048)
    if not isinstance(max_tokens, int) or max_tokens < MAX_TOKENS_RANGE[0] or max_tokens > MAX_TOKENS_RANGE[1]:
        raise HTTPException(status_code=400, detail=f"max_tokens must be an integer between {MAX_TOKENS_RANGE[0]} and {MAX_TOKENS_RANGE[1]}")

    # Inject memories if enabled
    if inject_memory:
        try:
            from vector_service import search_memories
            memories = await search_memories(user.id, message, top_k=5)
            if memories:
                context = "\n".join([m["content"] for m in memories if m.get("content")])
                system_prompt += f"\n\n--- Context from Memory ---\n{context}\n--- End Context ---"
        except Exception as e:
            logger.warning(f"Memory injection failed for ai_chat: {e}")

    # Get user's BYOK key
    from engine import _get_user_provider_key
    user_key = await _get_user_provider_key(user.id, model, db)

    from ai_service import call_ai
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
        "input_tokens": result["input_tokens"],
        "output_tokens": result["output_tokens"],
        "cost": result["cost"],
        "memory_injected": inject_memory,
    }


# ══════════════════════════════════════════════
# Chatbots
# ══════════════════════════════════════════════

@router.get("/chatbots")
async def list_chatbots(
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
    limit: int = 50, offset: int = 0,
):
    """List chatbots. Always paginated to bound response size."""
    if limit < 1 or limit > MAX_LIMIT:
        raise HTTPException(status_code=400, detail=f"limit must be between 1 and {MAX_LIMIT}")
    if offset < 0:
        raise HTTPException(status_code=400, detail="offset must be >= 0")
    total = (await db.execute(select(func.count(Chatbot.id)).where(Chatbot.user_id == user.id))).scalar() or 0
    result = await db.execute(
        select(Chatbot).where(Chatbot.user_id == user.id)
        .order_by(Chatbot.id).offset(offset).limit(limit)
    )
    return {"chatbots": [{
        "id": cb.id, "name": cb.name, "embed_id": cb.embed_id,
        "model": cb.model, "is_active": cb.is_active,
    } for cb in result.scalars().all()], "total": total}


# ══════════════════════════════════════════════
# Agents
# ══════════════════════════════════════════════

@router.get("/agents")
async def list_agents(
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
    limit: int = 50, offset: int = 0,
):
    """List agents. Always paginated to bound response size."""
    if limit < 1 or limit > MAX_LIMIT:
        raise HTTPException(status_code=400, detail=f"limit must be between 1 and {MAX_LIMIT}")
    if offset < 0:
        raise HTTPException(status_code=400, detail="offset must be >= 0")
    total = (await db.execute(select(func.count(Agent.id)).where(Agent.user_id == user.id))).scalar() or 0
    result = await db.execute(
        select(Agent).where(Agent.user_id == user.id)
        .order_by(Agent.id).offset(offset).limit(limit)
    )
    return {"agents": [{
        "id": ag.id, "name": ag.name, "goal": ag.goal,
        "model": ag.model, "is_active": ag.is_active,
    } for ag in result.scalars().all()], "total": total}


@router.post("/agents/{agent_id}/run")
async def run_agent(
    agent_id: str,
    request: Request,
    user: User = Depends(get_api_user), db: AsyncSession = Depends(get_db),
):
    """Trigger an agent run."""
    import asyncio
    from models import AgentRun

    result = await db.execute(select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id))
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    body: dict = {}
    try:
        body = await request.json()
    except (ValueError, RuntimeError):
        # Empty or malformed body is fine for this endpoint — the caller may
        # be invoking with no input. Anything else (e.g. cancelled request)
        # will bubble up naturally.
        body = {}

    run = AgentRun(agent_id=agent.id, status="running", trigger="api", input_data=body.get("input_data", {}))
    db.add(run)
    await db.commit()
    await db.refresh(run)

    async def _run_bg(run_id: str):
        from database import async_session
        from agent_engine import execute_agent
        async with async_session() as session:
            await execute_agent(run_id, session)

    asyncio.create_task(_run_bg(run.id))

    return {"run_id": run.id, "status": "running", "agent_id": agent.id}


# ══════════════════════════════════════════════
# Integrations catalog
# ══════════════════════════════════════════════

@router.get("/integrations")
async def list_integrations(limit: int = 50, offset: int = 0, category: str | None = None):
    """List all available integrations (no auth required for discovery)."""
    if limit < 1 or limit > MAX_LIMIT:
        raise HTTPException(status_code=400, detail=f"limit must be between 1 and {MAX_LIMIT}")
    if offset < 0:
        raise HTTPException(status_code=400, detail="offset must be >= 0")
    from integrations_catalog import get_all_apps
    apps = get_all_apps()
    if category:
        apps = [a for a in apps if a.category.lower() == category.lower()]
    total = len(apps)
    page = apps[offset:offset + limit]
    return {"integrations": [{
        "id": a.id, "name": a.name, "category": a.category,
        "auth_type": a.auth_type, "action_count": len([ac for ac in a.actions if ac.type == "action"]),
    } for a in page], "total": total}


# ══════════════════════════════════════════════
# MCP (Model Context Protocol) — tool definitions
# ══════════════════════════════════════════════

@router.get("/mcp/tools")
async def mcp_tools():
    """Public preview of the MCP tool catalog.

    This is a REST alias for ``/api/mcp/tools`` — same list, same shape,
    served so docs pages and landing content can render the catalog without
    needing a bearer token. The namespaced registry is the single source of
    truth; there is no separate hardcoded list here anymore.
    """
    from mcp import registry as mcp_registry

    return {
        "tools": [
            {
                "name": t.name,
                "description": t.description,
                "input_schema": t.input_schema,
                "category": t.category,
                "risk": t.risk,
                "requires_approval": t.requires_approval,
            }
            for t in mcp_registry.all_tools()
        ],
        "server": {
            "name": "stryda",
            "version": "1.0.0",
            "description": "Stryda — AI governance platform with runtime enforcement. Govern AI workflows, enforce policies, manage compliance, and control costs.",
        },
    }
