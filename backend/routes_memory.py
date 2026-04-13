"""Memory routes — CRUD for agent memory entries with feature gating."""

import csv
import io
import json
import logging
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request

logger = logging.getLogger(__name__)
from fastapi.responses import StreamingResponse
from sqlalchemy import select, or_, func, cast, String
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Memory
from auth import get_current_user
from schemas import MemoryCreate, MemoryOut
from feature_gates import get_user_limits, check_semantic_search, require_addon
from audit_helpers import audit_log

router = APIRouter(prefix="/api/memory", tags=["memory"])


@router.get("")
async def list_memories(
    type: str = Query("", description="Filter by type (user, agent, system)"),
    search: str = Query("", description="Search content, workflow name, or tags"),
    workflow_id: str = Query("", description="Filter by workflow ID"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List memory entries with optional filters, pagination, and total count."""
    base_filter = [Memory.user_id == user.id]
    q = select(Memory).where(*base_filter)
    count_q = select(func.count(Memory.id)).where(*base_filter)

    if type and type != "all":
        q = q.where(Memory.type == type)
        count_q = count_q.where(Memory.type == type)
    if workflow_id:
        q = q.where(Memory.workflow_id == workflow_id)
        count_q = count_q.where(Memory.workflow_id == workflow_id)
    if search:
        search_pattern = f"%{search}%"
        search_filter = or_(
            Memory.content.ilike(search_pattern),
            Memory.workflow_name.ilike(search_pattern),
            cast(Memory.tags, String).ilike(search_pattern),
        )
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(Memory.created_at.desc()).offset(offset).limit(limit)
    )
    memories = result.scalars().all()

    items = [
        MemoryOut(
            id=m.id, type=m.type, content=m.content, tags=m.tags or [],
            workflow_id=m.workflow_id, workflow_name=m.workflow_name,
            relevance=m.relevance, created_at=m.created_at,
        )
        for m in memories
    ]
    return {"items": items, "total": total}


@router.post("", response_model=MemoryOut)
async def create_memory(
    req: MemoryCreate,
    request: Request,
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
            logger.warning("Pinecone upsert failed for memory %s (non-fatal)", memory.id, exc_info=True)

    await audit_log(db, user.id, "memory_create", "memory", memory.id, {"type": memory.type, "tags": memory.tags or []}, request)
    await db.commit()

    return MemoryOut(
        id=memory.id, type=memory.type, content=memory.content,
        tags=memory.tags or [], workflow_id=memory.workflow_id,
        workflow_name=memory.workflow_name, relevance=memory.relevance,
        created_at=memory.created_at,
    )


# ── Bulk delete memories (must be before /{memory_id} routes) ──
@router.post("/bulk-delete")
async def bulk_delete_memories(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ids = payload.get("ids")
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(400, "ids must be a non-empty list")
    if len(ids) > 500:
        raise HTTPException(400, "Maximum 500 memories per bulk delete")
    if not all(isinstance(i, str) for i in ids):
        raise HTTPException(400, "All ids must be strings")

    result = await db.execute(
        select(Memory).where(Memory.id.in_(ids), Memory.user_id == user.id)
    )
    memories = result.scalars().all()
    deleted = [m.id for m in memories]
    for m in memories:
        await db.delete(m)
    await db.commit()
    logger.info("User %s bulk-deleted %d memories", user.id, len(deleted))
    return {"deleted": deleted, "count": len(deleted)}


@router.delete("/{memory_id}")
async def delete_memory(
    memory_id: str,
    request: Request,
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

    memory_type = memory.type
    memory_tags = memory.tags or []
    await db.delete(memory)
    await db.commit()
    await audit_log(db, user.id, "memory_delete", "memory", memory_id, {"type": memory_type, "tags": memory_tags}, request)
    await db.commit()

    # Remove from Pinecone
    try:
        from vector_service import delete_memory as delete_vector
        await delete_vector(memory_id)
    except Exception:
        logger.warning("Pinecone delete failed for memory %s (non-fatal)", memory_id, exc_info=True)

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


# ── Advanced Memory endpoints (require add-on) ──────────────────


@router.get("/insights")
async def memory_insights(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    _addon=Depends(require_addon("advanced_memory")),
):
    """Memory analytics: most accessed, trending topics, usage patterns."""
    now = datetime.now(timezone.utc)

    # Total memories by type
    type_counts_result = await db.execute(
        select(Memory.type, func.count())
        .where(Memory.user_id == user.id)
        .group_by(Memory.type)
    )
    type_counts = {r[0]: r[1] for r in type_counts_result.all()}
    total = sum(type_counts.values())

    # Storage estimate (approximate bytes based on content length)
    storage_result = await db.execute(
        select(func.sum(func.length(Memory.content)))
        .where(Memory.user_id == user.id)
    )
    storage_used_bytes = (storage_result.scalar() or 0) * 4  # rough estimate including metadata overhead

    # Most common tags — flatten all tag arrays and count
    all_memories_result = await db.execute(
        select(Memory.tags).where(Memory.user_id == user.id, Memory.tags.isnot(None))
    )
    tag_counter: dict[str, int] = {}
    for (tags,) in all_memories_result.all():
        if tags:
            for tag in tags:
                tag_counter[tag] = tag_counter.get(tag, 0) + 1
    most_common_tags = sorted(
        [{"tag": t, "count": c} for t, c in tag_counter.items()],
        key=lambda x: x["count"],
        reverse=True,
    )[:10]

    # Memories by workflow
    workflow_result = await db.execute(
        select(Memory.workflow_name, func.count())
        .where(Memory.user_id == user.id, Memory.workflow_name.isnot(None), Memory.workflow_name != "")
        .group_by(Memory.workflow_name)
        .order_by(func.count().desc())
        .limit(10)
    )
    memories_by_workflow = [
        {"workflow_name": r[0], "count": r[1]} for r in workflow_result.all()
    ]

    # Recent activity — created in last 7 days
    seven_days_ago = now - timedelta(days=7)
    created_last_7d_result = await db.execute(
        select(func.count())
        .select_from(Memory)
        .where(Memory.user_id == user.id, Memory.created_at >= seven_days_ago)
    )
    created_last_7d = created_last_7d_result.scalar() or 0

    # Average relevance score
    avg_rel_result = await db.execute(
        select(func.avg(Memory.relevance)).where(Memory.user_id == user.id)
    )
    avg_relevance_score = round(float(avg_rel_result.scalar() or 0), 3)

    # Memory age distribution
    one_day_ago = now - timedelta(days=1)
    thirty_days_ago = now - timedelta(days=30)

    age_queries = {
        "last_24h": select(func.count()).select_from(Memory).where(
            Memory.user_id == user.id, Memory.created_at >= one_day_ago
        ),
        "last_7d": select(func.count()).select_from(Memory).where(
            Memory.user_id == user.id, Memory.created_at >= seven_days_ago, Memory.created_at < one_day_ago
        ),
        "last_30d": select(func.count()).select_from(Memory).where(
            Memory.user_id == user.id, Memory.created_at >= thirty_days_ago, Memory.created_at < seven_days_ago
        ),
        "older": select(func.count()).select_from(Memory).where(
            Memory.user_id == user.id, Memory.created_at < thirty_days_ago
        ),
    }
    memory_age_distribution = {}
    for key, q in age_queries.items():
        result = await db.execute(q)
        memory_age_distribution[key] = result.scalar() or 0

    return {
        "total_memories": total,
        "total_by_type": {
            "user": type_counts.get("user", 0),
            "agent": type_counts.get("agent", 0),
            "system": type_counts.get("system", 0),
        },
        "storage_used_bytes": storage_used_bytes,
        "most_common_tags": most_common_tags,
        "memories_by_workflow": memories_by_workflow,
        "recent_activity": {
            "created_last_7d": created_last_7d,
            "searched_last_7d": 0,  # Would need search tracking table for real data
            "deleted_last_7d": 0,   # Would need deletion log for real data
        },
        "avg_relevance_score": avg_relevance_score,
        "memory_age_distribution": memory_age_distribution,
    }


@router.post("/bulk-import")
async def bulk_import_memories(
    memories: list[MemoryCreate],
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    _addon=Depends(require_addon("advanced_memory")),
):
    """Bulk import memories. Requires advanced_memory add-on."""
    if len(memories) > 1000:
        raise HTTPException(status_code=400, detail="Maximum 1000 memories per import batch.")

    limits = await get_user_limits(user, db)
    max_entries = limits.get("memory_entries", 50)
    current_count = (await db.execute(
        select(func.count()).select_from(Memory).where(Memory.user_id == user.id)
    )).scalar() or 0

    available = max_entries - current_count
    if available <= 0:
        raise HTTPException(status_code=403, detail="Memory limit reached. No room for imports.")

    # Limit to available slots
    to_import = memories[:available]
    created = []

    for req in to_import:
        memory = Memory(
            user_id=user.id,
            type=req.type,
            content=req.content,
            tags=req.tags,
            workflow_id=req.workflow_id,
            workflow_name=req.workflow_name or "Import",
            relevance=1.0,
        )
        db.add(memory)
        created.append(memory)

    await db.commit()

    # Refresh all to get IDs
    for m in created:
        await db.refresh(m)

    # Upsert to Pinecone in batches
    if limits.get("semantic_search", False):
        try:
            from vector_service import bulk_upsert_memories
            batch = [
                {
                    "id": m.id,
                    "user_id": user.id,
                    "content": m.content,
                    "metadata": {
                        "type": m.type,
                        "tags": ",".join(m.tags or []),
                        "workflow": m.workflow_name or "",
                    },
                }
                for m in created
            ]
            await bulk_upsert_memories(batch)
        except Exception:
            logger.warning("Pinecone bulk upsert failed during memory import (non-fatal)", exc_info=True)

    await audit_log(db, user.id, "memory_bulk_import", "memory", "", {"imported": len(created), "skipped": len(memories) - len(to_import)}, request)
    await db.commit()

    return {
        "imported": len(created),
        "skipped": len(memories) - len(to_import),
        "total_after_import": current_count + len(created),
    }


@router.get("/export")
async def export_memories(
    request: Request,
    format: str = Query(default="json", regex="^(json|csv)$"),
    type: str | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    _addon=Depends(require_addon("advanced_memory")),
):
    """Export all memories as JSON or CSV. Requires advanced_memory add-on."""
    query = select(Memory).where(Memory.user_id == user.id)
    if type and type != "all":
        query = query.where(Memory.type == type)
    query = query.order_by(Memory.created_at.desc())

    result = await db.execute(query)
    memories = result.scalars().all()

    await audit_log(db, user.id, "memory_export", "memory", "", {"format": format, "count": len(memories), "type_filter": type or "all"}, request)
    await db.commit()

    if format == "csv":
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["id", "type", "content", "tags", "workflow_name", "relevance", "created_at"])
        for m in memories:
            writer.writerow([
                m.id, m.type, m.content,
                ",".join(m.tags or []),
                m.workflow_name or "",
                m.relevance,
                m.created_at.isoformat() if m.created_at else "",
            ])
        output.seek(0)
        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=memories_export.csv"},
        )

    # JSON format
    data = [
        {
            "id": m.id,
            "type": m.type,
            "content": m.content,
            "tags": m.tags or [],
            "workflow_id": m.workflow_id,
            "workflow_name": m.workflow_name,
            "relevance": m.relevance,
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }
        for m in memories
    ]
    json_str = json.dumps(data, indent=2)
    return StreamingResponse(
        iter([json_str]),
        media_type="application/json",
        headers={"Content-Disposition": "attachment; filename=memories_export.json"},
    )


@router.post("/similar/{memory_id}")
async def find_similar(
    memory_id: str,
    top_k: int = Query(default=5, le=20),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    _addon=Depends(require_addon("advanced_memory")),
):
    """Find memories similar to a given memory. Requires advanced_memory add-on."""
    # Get the source memory
    result = await db.execute(
        select(Memory).where(Memory.id == memory_id, Memory.user_id == user.id)
    )
    memory = result.scalar_one_or_none()
    if not memory:
        raise HTTPException(status_code=404, detail="Memory not found")

    try:
        from vector_service import search_memories
        # Search for similar, requesting one extra to exclude self
        results = await search_memories(
            user_id=user.id, query=memory.content, top_k=top_k + 1
        )
        # Filter out the source memory itself
        similar = [r for r in results if r["id"] != memory_id][:top_k]
        return {"source_id": memory_id, "similar": similar}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Similar search failed: {str(e)}")
