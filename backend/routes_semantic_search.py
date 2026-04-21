"""Semantic Search — natural language search across governance data.

Uses OpenAI embeddings (or fallback) + Pinecone vector DB to enable
natural language queries across audit logs, ledger entries, workflows,
agents, and policies. Extends the existing vector_service.py
infrastructure beyond just memory search.
"""

import asyncio
import hashlib
import json
import logging
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, func, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User, AuditLog, AccountabilityLedger, Agent, Workflow,
    GovernancePolicy, new_id,
)
from auth import get_current_user_or_api_key as get_current_user
from vector_service import _get_embedding, _fallback_embedding, get_index, EMBEDDING_DIM

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/search", tags=["governance-search"])

# Namespace prefix for governance vectors (separate from memory vectors)
GOV_NS = "gov_"


VALID_SEARCH_TYPES = {"all", "ledger", "audit", "agent", "policy"}


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=1000)
    types: list[str] = Field(default_factory=lambda: ["all"], max_length=8)
    limit: int = Field(default=20, ge=1, le=100)
    days: int = Field(default=90, ge=1, le=365)

    def validated_types(self) -> list[str]:
        """Return the types list, rejecting any value outside the allowlist.

        Without this an attacker could push arbitrary strings into the
        Pinecone metadata filter, and we'd burn cost on filters that match
        nothing (or worse, match a future namespace we add).
        """
        if not self.types:
            return ["all"]
        out: list[str] = []
        for t in self.types:
            if not isinstance(t, str) or t not in VALID_SEARCH_TYPES:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid type '{t}'. Must be one of: {sorted(VALID_SEARCH_TYPES)}",
                )
            out.append(t)
        return out


# ── Indexing helpers ──


def _make_gov_id(resource_type: str, resource_id: str) -> str:
    """Create a namespaced vector ID for governance data."""
    return f"{GOV_NS}{resource_type}_{resource_id}"


async def _embed_text(text: str) -> list[float] | None:
    """Generate an embedding suitable for Pinecone, or None if unavailable.

    We refuse to return the hash-fallback vector here — it lives in a
    different space from the OpenAI vectors already in the index and would
    silently pollute semantic-search results.
    """
    vec, is_fallback = await _get_embedding(text)
    if vec is None or is_fallback:
        return None
    return vec


# ── Index governance data into Pinecone ──


async def _index_ledger_entries(db: AsyncSession, user_id: str, days: int, batch_size: int = 50) -> int:
    """Index recent ledger entries for semantic search."""
    idx = get_index()
    if not idx:
        return 0

    since = datetime.now(timezone.utc) - timedelta(days=days)
    entries = (await db.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        ).order_by(desc(AccountabilityLedger.created_at)).limit(500)
    )).scalars().all()

    vectors = []
    for entry in entries:
        text = (
            f"Governance decision: {entry.authorization_result} for agent {entry.agent_name or entry.agent_id}. "
            f"Action: {entry.action_type}. "
            f"Reason: {entry.authorization_reason or 'N/A'}. "
            f"Cost: ${entry.cost_usd or 0}. "
            f"Details: {json.dumps(entry.action_detail or {}, default=str)[:500]}"
        )
        embedding = await _embed_text(text)
        if embedding:
            vectors.append({
                "id": _make_gov_id("ledger", entry.id),
                "values": embedding,
                "metadata": {
                    "user_id": user_id,
                    "type": "ledger",
                    "resource_id": entry.id,
                    "content": text[:1000],
                    "agent_id": entry.agent_id or "",
                    "agent_name": entry.agent_name or "",
                    "result": entry.authorization_result or "",
                    "action_type": entry.action_type or "",
                    "created_at": entry.created_at.isoformat() if entry.created_at else "",
                },
            })

    if vectors:
        for i in range(0, len(vectors), batch_size):
            await asyncio.to_thread(idx.upsert, vectors=vectors[i:i + batch_size])

    return len(vectors)


async def _index_audit_logs(db: AsyncSession, user_id: str, days: int, batch_size: int = 50) -> int:
    """Index recent audit log entries for semantic search."""
    idx = get_index()
    if not idx:
        return 0

    since = datetime.now(timezone.utc) - timedelta(days=days)
    entries = (await db.execute(
        select(AuditLog).where(
            AuditLog.user_id == user_id,
            AuditLog.created_at >= since,
        ).order_by(desc(AuditLog.created_at)).limit(500)
    )).scalars().all()

    vectors = []
    for entry in entries:
        text = (
            f"Audit: {entry.action} on {entry.resource_type} '{entry.resource_name}'. "
            f"Details: {json.dumps(entry.details or {}, default=str)[:500]}"
        )
        embedding = await _embed_text(text)
        if embedding:
            vectors.append({
                "id": _make_gov_id("audit", entry.id),
                "values": embedding,
                "metadata": {
                    "user_id": user_id,
                    "type": "audit",
                    "resource_id": entry.id,
                    "content": text[:1000],
                    "action": entry.action,
                    "resource_type": entry.resource_type,
                    "created_at": entry.created_at.isoformat() if entry.created_at else "",
                },
            })

    if vectors:
        for i in range(0, len(vectors), batch_size):
            await asyncio.to_thread(idx.upsert, vectors=vectors[i:i + batch_size])

    return len(vectors)


async def _index_agents(db: AsyncSession, user_id: str) -> int:
    """Index agent registry entries for semantic search."""
    idx = get_index()
    if not idx:
        return 0

    agents = (await db.execute(
        select(Agent).where(Agent.user_id == user_id)
    )).scalars().all()

    vectors = []
    for agent in agents:
        text = (
            f"AI Agent: {agent.name}. "
            f"Goal: {agent.goal or 'No goal set'}. "
            f"Model: {agent.model or 'unknown'}. "
            f"Status: {'active' if not agent.kill_switch else 'killed'}."
        )
        embedding = await _embed_text(text)
        if embedding:
            vectors.append({
                "id": _make_gov_id("agent", agent.id),
                "values": embedding,
                "metadata": {
                    "user_id": user_id,
                    "type": "agent",
                    "resource_id": agent.id,
                    "content": text[:1000],
                    "name": agent.name,
                },
            })

    if vectors:
        for i in range(0, len(vectors), 100):
            await asyncio.to_thread(idx.upsert, vectors=vectors[i:i + 100])

    return len(vectors)


async def _index_policies(db: AsyncSession, user_id: str) -> int:
    """Index governance policies for semantic search."""
    idx = get_index()
    if not idx:
        return 0

    policies = (await db.execute(
        select(GovernancePolicy).where(GovernancePolicy.user_id == user_id)
    )).scalars().all()

    vectors = []
    for policy in policies:
        text = (
            f"Governance Policy: {policy.name}. "
            f"Description: {policy.description or 'No description'}. "
            f"Type: {policy.policy_type or 'general'}. "
            f"Enforcement: {policy.enforcement_action or 'block'}. "
            f"Status: {policy.status}."
        )
        embedding = await _embed_text(text)
        if embedding:
            vectors.append({
                "id": _make_gov_id("policy", policy.id),
                "values": embedding,
                "metadata": {
                    "user_id": user_id,
                    "type": "policy",
                    "resource_id": policy.id,
                    "content": text[:1000],
                    "name": policy.name,
                },
            })

    if vectors:
        for i in range(0, len(vectors), 100):
            await asyncio.to_thread(idx.upsert, vectors=vectors[i:i + 100])

    return len(vectors)


# ── Endpoints ──


@router.post("/query")
async def semantic_search(
    body: SearchRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Search across governance data using natural language.

    Examples:
    - "show me all denied actions last week"
    - "which agents are spending the most"
    - "policy violations related to customer data"
    - "high risk AI systems"
    """
    idx = get_index()

    types = body.validated_types()

    # Build filter — user_id is locked to the authenticated tenant; the
    # client cannot influence this even if they pass it in `types`.
    filter_dict: dict = {"user_id": {"$eq": user.id}}
    if "all" not in types:
        filter_dict["type"] = {"$in": types}

    # Try Pinecone vector search
    if idx:
        embedding = await _embed_text(body.query)
        if embedding:
            try:
                results = await asyncio.to_thread(
                    idx.query,
                    vector=embedding,
                    top_k=body.limit,
                    include_metadata=True,
                    filter=filter_dict,
                )
                hits = [
                    {
                        "id": match.metadata.get("resource_id", match.id),
                        "type": match.metadata.get("type", "unknown"),
                        "content": match.metadata.get("content", ""),
                        "score": round(match.score, 4),
                        "name": match.metadata.get("name", ""),
                        "action": match.metadata.get("action", ""),
                        "result": match.metadata.get("result", ""),
                        "created_at": match.metadata.get("created_at", ""),
                    }
                    for match in results.matches
                    if match.score > 0.25
                ]
                return {
                    "query": body.query,
                    "results": hits,
                    "total": len(hits),
                    "search_method": "semantic",
                }
            except Exception as e:
                logger.warning(f"Pinecone search failed, falling back to keyword: {e}")

    # Fallback: keyword search in database
    return await _keyword_fallback(body, user.id, db)


async def _keyword_fallback(body: SearchRequest, user_id: str, db: AsyncSession) -> dict:
    """Fall back to keyword search when Pinecone is unavailable."""
    query_lower = body.query.lower()
    keywords = query_lower.split()
    results = []

    types = body.validated_types()

    since = datetime.now(timezone.utc) - timedelta(days=body.days)

    # Search ledger entries
    if "all" in types or "ledger" in types:
        entries = (await db.execute(
            select(AccountabilityLedger).where(
                AccountabilityLedger.user_id == user_id,
                AccountabilityLedger.created_at >= since,
            ).order_by(desc(AccountabilityLedger.created_at)).limit(200)
        )).scalars().all()

        for entry in entries:
            text = f"{entry.agent_name} {entry.action_type} {entry.authorization_result} {entry.authorization_reason or ''}"
            if any(kw in text.lower() for kw in keywords):
                results.append({
                    "id": entry.id,
                    "type": "ledger",
                    "content": f"Governance: {entry.authorization_result} for {entry.agent_name} — {entry.action_type}. {entry.authorization_reason or ''}",
                    "score": 0.5,
                    "name": entry.agent_name or "",
                    "result": entry.authorization_result or "",
                    "created_at": entry.created_at.isoformat() if entry.created_at else "",
                })

    # Search agents
    if "all" in types or "agent" in types:
        agents = (await db.execute(
            select(Agent).where(Agent.user_id == user_id)
        )).scalars().all()

        for agent in agents:
            text = f"{agent.name} {agent.goal or ''} {agent.model or ''}"
            if any(kw in text.lower() for kw in keywords):
                results.append({
                    "id": agent.id,
                    "type": "agent",
                    "content": f"Agent: {agent.name}. {agent.goal or ''}",
                    "score": 0.5,
                    "name": agent.name,
                    "created_at": "",
                })

    # Search policies
    if "all" in types or "policy" in types:
        policies = (await db.execute(
            select(GovernancePolicy).where(GovernancePolicy.user_id == user_id)
        )).scalars().all()

        for policy in policies:
            text = f"{policy.name} {policy.description or ''} {policy.policy_type or ''}"
            if any(kw in text.lower() for kw in keywords):
                results.append({
                    "id": policy.id,
                    "type": "policy",
                    "content": f"Policy: {policy.name}. {policy.description or ''}",
                    "score": 0.5,
                    "name": policy.name,
                    "created_at": "",
                })

    return {
        "query": body.query,
        "results": results[:body.limit],
        "total": len(results[:body.limit]),
        "search_method": "keyword",
    }


@router.post("/index")
async def rebuild_search_index(
    days: int = Query(default=90, ge=1, le=365),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Rebuild the semantic search index for the current user.

    Indexes ledger entries, audit logs, agents, and policies into Pinecone
    for fast semantic search.
    """
    idx = get_index()
    if not idx:
        return {
            "status": "unavailable",
            "message": "Pinecone is not configured. Keyword search is still available.",
            "indexed": {},
        }

    indexed = {
        "ledger": await _index_ledger_entries(db, user.id, days),
        "audit": await _index_audit_logs(db, user.id, days),
        "agents": await _index_agents(db, user.id),
        "policies": await _index_policies(db, user.id),
    }

    return {
        "status": "completed",
        "indexed": indexed,
        "total": sum(indexed.values()),
    }
