"""Memory routes — CRUD for agent memory entries with feature gating."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, or_, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Memory
from auth import get_current_user
from schemas import MemoryCreate, MemoryOut
from feature_gates import get_user_limits, check_semantic_search

router = APIRouter(prefix="/api/memory", tags=["memory"])


@router.get("", response_model=list[MemoryOut])
async def list_memories(
    type: str = "",
    search: str = "",
    workflow_id: str = "",
    limit: int = Query(default=100, le=500),
    offset: int = 0,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List memory entries with optional filters."""
    query = select(Memory).where(Memory.user_id == user.id)

    if type and type != "all":
        query = query.where(Memory.type == type)
    if workflow_id:
        query = query.where(Memory.workflow_id == workflow_id)
    if search:
        search_pattern = f"%{search}%"
        # Search content, workflow_name, and tags (JSON array stored as text)
        from sqlalchemy import cast, String
        query = query.where(
            or_(
                Memory.content.ilike(search_pattern),
                Memory.workflow_name.ilike(search_pattern),
                cast(Memory.tags, String).ilike(search_pattern),
            )
        )

    query = query.order_by(Memory.created_at.desc()).offset(offset).limit(limit)
    result = await db.execute(query)
    memories = result.scalars().all()

    return [
        MemoryOut(
            id=m.id, type=m.type, content=m.content, tags=m.tags or [],
            workflow_id=m.workflow_id, workflow_name=m.workflow_name,
            relevance=m.relevance, created_at=m.created_at,
        )
        for m in memories
    ]


@router.post("", response_model=MemoryOut)
async def create_memory(
    req: MemoryCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new memory entry."""
    # Check memory entry limit
    limits = await get_user_limits(user, db)
    max_entries = limits.get("memory_entries", 50)
    current_count = (await db.execute(
        select(func.count()).select_from(Memory).where(Memory.user_id == user.id)
    )).scalar() or 0
    if current_count >= max_entries:
        raise HTTPException(
            status_code=403,
            detail=f"Memory limit reached ({max_entries} entries). Upgrade to Advanced Memory add-on for unlimited storage.",
        )

    memory = Memory(
        user_id=user.id,
        type=req.type,
        content=req.content,
        tags=req.tags,
        workflow_id=req.workflow_id,
        workflow_name=req.workflow_name,
        relevance=1.0,
    )
    db.add(memory)
    await db.commit()
    await db.refresh(memory)

    # Index in Pinecone for semantic search (only if user has the add-on)
    if limits.get("semantic_search", False):
        try:
            from vector_service import upsert_memory
            await upsert_memory(
                memory_id=memory.id, user_id=user.id, content=memory.content,
                metadata={"type": memory.type, "tags": ",".join(memory.tags or []), "workflow": memory.workflow_name or ""},
            )
        except Exception:
            pass  # Non-fatal — memory is saved in DB regardless

    return MemoryOut(
        id=memory.id, type=memory.type, content=memory.content,
        tags=memory.tags or [], workflow_id=memory.workflow_id,
        workflow_name=memory.workflow_name, relevance=memory.relevance,
        created_at=memory.created_at,
    )


@router.delete("/{memory_id}")
async def delete_memory(
    memory_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a memory entry."""
    result = await db.execute(
        select(Memory).where(Memory.id == memory_id, Memory.user_id == user.id)
    )
    memory = result.scalar_one_or_none()
    if not memory:
        raise HTTPException(status_code=404, detail="Memory not found")

    db.delete(memory)
    await db.commit()

    # Remove from Pinecone
    try:
        from vector_service import delete_memory as delete_vector
        await delete_vector(memory_id)
    except Exception:
        pass

    return {"message": "Deleted"}


@router.get("/stats")
async def memory_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get memory statistics."""
    from sqlalchemy import func
    result = await db.execute(
        select(Memory.type, func.count()).where(Memory.user_id == user.id).group_by(Memory.type)
    )
    counts = {r[0]: r[1] for r in result.all()}
    limits = await get_user_limits(user, db)
    return {
        "total": sum(counts.values()),
        "user": counts.get("user", 0),
        "agent": counts.get("agent", 0),
        "system": counts.get("system", 0),
        "limit": limits.get("memory_entries", 50),
        "semantic_search": limits.get("semantic_search", False),
    }


@router.post("/search")
async def semantic_search_memories(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Semantic search across memories using Pinecone. Requires Advanced Memory add-on."""
    has_semantic = await check_semantic_search(user, db)
    if not has_semantic:
        raise HTTPException(
            status_code=403,
            detail="Semantic search requires the Advanced Memory add-on ($19/mo). Upgrade in Settings > Billing.",
        )

    query_text = req.get("query", "")
    if not query_text:
        raise HTTPException(status_code=400, detail="Query text is required.")

    top_k = req.get("top_k", 10)

    try:
        from vector_service import search_memories
        results = await search_memories(user_id=user.id, query=query_text, top_k=top_k)
        return {"results": results}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Semantic search failed: {str(e)}")
