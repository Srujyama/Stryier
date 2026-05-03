"""Authorization Scope Management — CRUD for governance scopes.

Scopes define what an AI agent is allowed to do: which action types are
auto-approved, which require human review, and which are denied outright.
Each scope also defines cost caps (per-run, daily, monthly).
"""

import asyncio
import logging
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, AuthorizationScope, new_id
from auth import get_current_user_or_api_key as get_current_user
from scope_import import (
    ImportError_,
    MAX_DESCRIPTION_CHARS,
    MAX_TEXT_BYTES,
    Proposal,
    propose_from_description,
    propose_from_document,
    proposal_to_dict,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/scopes", tags=["governance-scopes"])


# ── Schemas ──


class ScopeRuleSchema(BaseModel):
    action_type: str = Field(..., min_length=1)
    permission: str = Field(..., pattern="^(auto_approve|require_approval|deny)$")
    cost_limit: Optional[float] = None


class CostCapsSchema(BaseModel):
    per_run: Optional[float] = None
    daily: Optional[float] = None
    monthly: Optional[float] = None
    # 2026-04-30 — Opt-in flag for the LLM advisor's risk-score signal
    # (Option C). Lives on cost_caps to avoid an Alembic migration; when
    # the feature graduates from preview, move to a dedicated column.
    # Off by default — Stryda pays for the LLM call so the customer must
    # explicitly turn it on per scope. See backend/llm_advisor.py for
    # the per-user rate limits and the design constraints.
    llm_risk_scoring: Optional[bool] = None


class ScopeCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: str = ""
    is_default: bool = False
    # Per-agent scope binding (migration 0012). NULL = user-wide scope
    # (today's behaviour); a populated value pins this scope to that
    # agent and the engine will prefer it for actions from agent_id.
    # Width matches AccountabilityLedger.agent_id so synthetic ids
    # like "mcp:<client_id>" fit.
    agent_id: Optional[str] = Field(default=None, max_length=64)
    rules: list[ScopeRuleSchema] = []
    cost_caps: CostCapsSchema = CostCapsSchema()


class ScopeUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    is_default: Optional[bool] = None
    agent_id: Optional[str] = Field(default=None, max_length=64)
    rules: Optional[list[ScopeRuleSchema]] = None
    cost_caps: Optional[CostCapsSchema] = None


# ── Helpers ──


def _scope_to_dict(s: AuthorizationScope) -> dict:
    return {
        "id": s.id,
        "user_id": s.user_id,
        "agent_id": s.agent_id,
        "name": s.name,
        "description": s.description,
        "is_default": s.is_default,
        "rules": s.rules or [],
        "cost_caps": s.cost_caps or {},
        "created_at": s.created_at.isoformat() if s.created_at else None,
        "updated_at": s.updated_at.isoformat() if s.updated_at else None,
    }


async def _ensure_single_default(db: AsyncSession, user_id: str, exclude_id: str = ""):
    """Ensure only one default scope exists per user (clear others)."""
    result = await db.execute(
        select(AuthorizationScope).where(
            and_(
                AuthorizationScope.user_id == user_id,
                AuthorizationScope.is_default == True,
                AuthorizationScope.id != exclude_id,
            )
        )
    )
    for scope in result.scalars().all():
        scope.is_default = False


# ── Endpoints ──


@router.get("")
async def list_scopes(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all authorization scopes for the current user."""
    # Do NOT call ensure_user_defaults here. GET endpoints don't seed —
    # the row-count heuristic this used to fire on made deleted scopes
    # resurrect on the next page load. Seeding is the signup path's job;
    # see backend/user_defaults.py and backend/auth.py::get_or_create_user.
    result = await db.execute(
        select(AuthorizationScope)
        .where(AuthorizationScope.user_id == user.id)
        .order_by(desc(AuthorizationScope.is_default), desc(AuthorizationScope.created_at))
    )
    scopes = result.scalars().all()
    return {"scopes": [_scope_to_dict(s) for s in scopes]}


@router.post("")
async def create_scope(
    body: ScopeCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new authorization scope."""
    scope = AuthorizationScope(
        id=new_id(),
        user_id=user.id,
        agent_id=body.agent_id,
        name=body.name,
        description=body.description,
        is_default=body.is_default,
        rules=[r.model_dump(exclude_none=True) for r in body.rules],
        cost_caps=body.cost_caps.model_dump(exclude_none=True),
    )

    if body.is_default:
        await _ensure_single_default(db, user.id, scope.id)

    db.add(scope)
    await db.commit()
    await db.refresh(scope)

    logger.info("Scope created: %s (%s) for user %s", scope.name, scope.id, user.id)
    return {"scope": _scope_to_dict(scope)}


@router.get("/templates")
async def get_scope_templates(
    workflow_type: Optional[str] = Query(None, description="Filter by workflow type"),
):
    """Get pre-built scope templates for common workflow patterns."""
    templates = [
        {
            "id": "standard",
            "name": "Standard Scope",
            "description": "Balanced default: CRM reads auto-approved, email sends require approval, deletes denied",
            "workflow_types": ["crm", "general"],
            "rules": [
                {"action_type": "crm_read", "permission": "auto_approve"},
                {"action_type": "crm_write", "permission": "auto_approve", "cost_limit": 2.0},
                {"action_type": "email_read", "permission": "auto_approve"},
                {"action_type": "email_send", "permission": "require_approval"},
                {"action_type": "delete_*", "permission": "deny"},
                {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 5.0},
            ],
            "cost_caps": {"per_run": 5.0, "daily": 25.0, "monthly": 500.0},
        },
        {
            "id": "restrictive",
            "name": "Restrictive Scope",
            "description": "Everything requires approval except reads. For high-risk environments",
            "workflow_types": ["finance", "compliance", "general"],
            "rules": [
                {"action_type": "*_read", "permission": "auto_approve"},
                {"action_type": "*_write", "permission": "require_approval"},
                {"action_type": "*_send", "permission": "require_approval"},
                {"action_type": "delete_*", "permission": "deny"},
                {"action_type": "execute_*", "permission": "require_approval"},
                {"action_type": "api_call", "permission": "require_approval"},
            ],
            "cost_caps": {"per_run": 1.0, "daily": 10.0, "monthly": 100.0},
        },
        {
            "id": "permissive",
            "name": "Permissive Scope",
            "description": "Most actions auto-approved. For trusted internal agents with cost guardrails",
            "workflow_types": ["internal", "general"],
            "rules": [
                {"action_type": "*_read", "permission": "auto_approve"},
                {"action_type": "*_write", "permission": "auto_approve"},
                {"action_type": "*_send", "permission": "auto_approve"},
                {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 10.0},
                {"action_type": "delete_*", "permission": "require_approval"},
                {"action_type": "execute_*", "permission": "auto_approve"},
            ],
            "cost_caps": {"per_run": 10.0, "daily": 100.0, "monthly": 2000.0},
        },
        {
            "id": "sales_automation",
            "name": "Sales Automation",
            "description": "Optimized for CRM and outreach workflows",
            "workflow_types": ["crm", "sales"],
            "rules": [
                {"action_type": "crm_read", "permission": "auto_approve"},
                {"action_type": "crm_write", "permission": "auto_approve"},
                {"action_type": "crm_create", "permission": "auto_approve"},
                {"action_type": "email_send", "permission": "require_approval"},
                {"action_type": "calendar_*", "permission": "auto_approve"},
                {"action_type": "delete_*", "permission": "deny"},
                {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 3.0},
            ],
            "cost_caps": {"per_run": 5.0, "daily": 50.0, "monthly": 1000.0},
        },
        {
            "id": "customer_support",
            "name": "Customer Support",
            "description": "For support agents that read tickets and draft responses",
            "workflow_types": ["support", "helpdesk"],
            "rules": [
                {"action_type": "ticket_read", "permission": "auto_approve"},
                {"action_type": "ticket_write", "permission": "auto_approve"},
                {"action_type": "kb_read", "permission": "auto_approve"},
                {"action_type": "email_send", "permission": "require_approval"},
                {"action_type": "refund_*", "permission": "require_approval"},
                {"action_type": "delete_*", "permission": "deny"},
                {"action_type": "account_*", "permission": "require_approval"},
            ],
            "cost_caps": {"per_run": 2.0, "daily": 20.0, "monthly": 400.0},
        },
    ]

    if workflow_type:
        templates = [t for t in templates if workflow_type in t["workflow_types"]]

    return {"templates": templates}


@router.get("/{scope_id}")
async def get_scope(
    scope_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single authorization scope by ID."""
    result = await db.execute(
        select(AuthorizationScope).where(
            and_(AuthorizationScope.id == scope_id, AuthorizationScope.user_id == user.id)
        )
    )
    scope = result.scalar_one_or_none()
    if not scope:
        raise HTTPException(status_code=404, detail="Scope not found")
    return {"scope": _scope_to_dict(scope)}


@router.put("/{scope_id}")
async def update_scope(
    scope_id: str,
    body: ScopeUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update an authorization scope."""
    result = await db.execute(
        select(AuthorizationScope).where(
            and_(AuthorizationScope.id == scope_id, AuthorizationScope.user_id == user.id)
        )
    )
    scope = result.scalar_one_or_none()
    if not scope:
        raise HTTPException(status_code=404, detail="Scope not found")

    if body.name is not None:
        scope.name = body.name
    if body.description is not None:
        scope.description = body.description
    if body.rules is not None:
        scope.rules = [r.model_dump(exclude_none=True) for r in body.rules]
    if body.cost_caps is not None:
        scope.cost_caps = body.cost_caps.model_dump(exclude_none=True)
    if body.is_default is not None:
        scope.is_default = body.is_default
        if body.is_default:
            await _ensure_single_default(db, user.id, scope.id)
    # agent_id uses unset-semantics: only mutate when the client actually
    # sent the field (so PUTs that don't touch the binding don't
    # accidentally clear it). Sending agent_id=null explicitly clears it
    # back to a user-wide scope.
    if "agent_id" in body.model_fields_set:
        scope.agent_id = body.agent_id

    scope.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(scope)

    logger.info("Scope updated: %s (%s)", scope.name, scope.id)
    return {"scope": _scope_to_dict(scope)}


@router.delete("/{scope_id}")
async def delete_scope(
    scope_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete an authorization scope."""
    result = await db.execute(
        select(AuthorizationScope).where(
            and_(AuthorizationScope.id == scope_id, AuthorizationScope.user_id == user.id)
        )
    )
    scope = result.scalar_one_or_none()
    if not scope:
        raise HTTPException(status_code=404, detail="Scope not found")

    await db.delete(scope)
    await db.commit()

    logger.info("Scope deleted: %s (%s)", scope.name, scope.id)
    return {"deleted": True, "id": scope_id}


@router.post("/default")
async def create_default_scope(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create the default 'Standard Scope' with sensible defaults.

    - CRM reads: auto-approve
    - Email sends: require approval
    - Deletes: denied
    - API calls: auto-approve with $5 cost limit
    - Cost caps: $5/run, $25/day, $500/month
    """
    # Check if a default scope already exists
    result = await db.execute(
        select(AuthorizationScope).where(
            and_(
                AuthorizationScope.user_id == user.id,
                AuthorizationScope.is_default == True,
            )
        )
    )
    existing = result.scalar_one_or_none()
    if existing:
        return {"scope": _scope_to_dict(existing), "already_existed": True}

    scope = AuthorizationScope(
        id=new_id(),
        user_id=user.id,
        name="Standard Scope",
        description="Balanced default: CRM reads auto-approved, email sends require approval, deletes denied",
        is_default=True,
        rules=[
            {"action_type": "crm_read", "permission": "auto_approve"},
            {"action_type": "crm_write", "permission": "auto_approve", "cost_limit": 2.0},
            {"action_type": "email_read", "permission": "auto_approve"},
            {"action_type": "email_send", "permission": "require_approval"},
            {"action_type": "delete_*", "permission": "deny"},
            {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 5.0},
        ],
        cost_caps={"per_run": 5.0, "daily": 25.0, "monthly": 500.0},
    )
    db.add(scope)
    await db.commit()
    await db.refresh(scope)

    logger.info("Default scope created for user %s", user.id)
    return {"scope": _scope_to_dict(scope), "already_existed": False}


# ── Import-from-document ────────────────────────────────────────────────


# Hard upload ceiling — bigger than the post-extraction text ceiling
# because PDFs include a lot of non-text bytes that get discarded.
# 5 MB is the sweet spot: covers typical 10-30 page agent specs without
# letting someone upload a video.
_MAX_UPLOAD_BYTES = 5 * 1024 * 1024

# Per-user rate limits so a single account can't drain Stryda's
# Anthropic budget. In-memory deque is fine because we run on one ECS
# task today; if we move to multi-replica we'll swap to Upstash Redis
# (the same pattern used by /api/governance/webhook/ingest).
_HOURLY_LIMIT = 5
_DAILY_LIMIT = 20

# Maps user_id → deque of unix timestamps of recent calls. Trimmed in
# place during admit. The `_rate_lock` makes the read-trim-write atomic
# under asyncio's cooperative scheduler — without it a quick burst of
# concurrent requests can both pass the check before either appends.
_recent_calls: dict[str, deque] = defaultdict(deque)
_rate_lock = asyncio.Lock()


async def _admit_or_429(user_id: str) -> None:
    """Append the current call to the user's window if they're under
    both limits, else raise 429 with the relevant retry hint. Stryda
    pays for these LLM calls so the limit is on us — keep this tight."""
    now = time.time()
    one_hour = now - 3_600
    one_day = now - 86_400
    async with _rate_lock:
        dq = _recent_calls[user_id]
        # Drop anything older than 24h while we're at it.
        while dq and dq[0] < one_day:
            dq.popleft()
        in_hour = sum(1 for t in dq if t >= one_hour)
        in_day = len(dq)
        if in_hour >= _HOURLY_LIMIT:
            raise HTTPException(
                status_code=429,
                detail=(
                    f"Scope-import limit reached: {_HOURLY_LIMIT} uploads/hour. "
                    f"Try again in an hour."
                ),
            )
        if in_day >= _DAILY_LIMIT:
            raise HTTPException(
                status_code=429,
                detail=(
                    f"Scope-import limit reached: {_DAILY_LIMIT} uploads/day. "
                    f"Try again tomorrow."
                ),
            )
        dq.append(now)


@router.post("/propose-from-document")
async def propose_scopes_from_document(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    """Propose scopes by sending an uploaded agent spec (PDF / .txt /
    .md / .json) through Claude.

    This endpoint **does not** create scopes. It returns a draft
    proposal the customer reviews; they POST chosen scopes back to
    ``POST /api/governance/scopes`` (the existing CRUD endpoint) to
    apply them. Review-first by design — F-overnight-style schema
    drift on an LLM-generated rule shouldn't go live silently.

    Hard limits: 5 uploads/hour, 20/day per user; 5 MB upload, 250 KB
    extracted text. Stryda pays for the Anthropic call (Haiku-4-5,
    ~$0.05/upload) so the rate limits exist to keep that cost bounded.
    """
    await _admit_or_429(user.id)

    # File-size guardrail BEFORE we read into memory. UploadFile streams,
    # so we read in chunks and abort if we cross the ceiling — never
    # buffers the full body when the upload is way too big.
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(64 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > _MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=(
                    f"Upload exceeds {_MAX_UPLOAD_BYTES // (1024 * 1024)} MB. "
                    f"Trim the spec or split across uploads."
                ),
            )
        chunks.append(chunk)
    content = b"".join(chunks)
    if not content:
        raise HTTPException(status_code=400, detail="Empty upload.")

    try:
        proposal = propose_from_document(
            filename=file.filename or "upload",
            content=content,
        )
    except ImportError_ as e:
        raise HTTPException(status_code=e.status, detail=e.message) from e

    logger.info(
        "scope_import: user=%s file=%s fmt=%s chars=%s scopes=%s rules=%s",
        user.id,
        (file.filename or "upload")[:60],
        proposal.source_format,
        proposal.source_chars,
        len(proposal.scopes),
        sum(len(s.rules) for s in proposal.scopes),
    )

    return {"proposal": proposal_to_dict(proposal)}


# ── Describe-from-text path (textarea, no file) ────────────────────────


class ProposeFromDescriptionRequest(BaseModel):
    """Free-text description of what the agent does. Same two-stage
    pipeline as the upload path, just without the PDF/JSON extraction.
    Cap is enforced both here (Pydantic) and inside scope_import for
    defense in depth — Pydantic gives a clean 422 on oversized inputs."""

    description: str = Field(
        ...,
        min_length=1,
        max_length=MAX_DESCRIPTION_CHARS,
        description=(
            "Plain-text description of what the agent does, what tools "
            "it calls, what authority limits it has."
        ),
    )


@router.post("/propose-from-description")
async def propose_scopes_from_description(
    body: ProposeFromDescriptionRequest,
    user: User = Depends(get_current_user),
):
    """Propose scopes from a free-text description, no file upload.

    Same two-stage Claude pipeline as ``propose-from-document``:
      1. Extract a tool catalog (tools the agent has, with synonyms)
      2. Generate scopes whose rules cover every catalog tool

    Same rate limits (5/hour, 20/day per user). Same review-first
    semantics — nothing is created until the customer applies the
    proposal via the existing CRUD endpoint.

    This endpoint exists so first-run users without a written spec
    can still get a starting scope by typing what their agent does.
    """
    await _admit_or_429(user.id)

    try:
        proposal = propose_from_description(description=body.description)
    except ImportError_ as e:
        raise HTTPException(status_code=e.status, detail=e.message) from e

    logger.info(
        "scope_import: user=%s source=description chars=%s scopes=%s rules=%s uncovered=%s",
        user.id,
        proposal.source_chars,
        len(proposal.scopes),
        sum(len(s.rules) for s in proposal.scopes),
        len(getattr(proposal, "uncovered_tools", []) or []),
    )

    return {"proposal": proposal_to_dict(proposal)}
