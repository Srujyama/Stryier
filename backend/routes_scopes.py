"""Authorization Scope Management — CRUD for governance scopes.

Scopes define what an AI agent is allowed to do: which action types are
auto-approved, which require human review, and which are denied outright.
Each scope also defines cost caps (per-run, daily, monthly).
"""

import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, AuthorizationScope, new_id
from auth import get_current_user_or_api_key as get_current_user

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


class ScopeCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: str = ""
    is_default: bool = False
    rules: list[ScopeRuleSchema] = []
    cost_caps: CostCapsSchema = CostCapsSchema()


class ScopeUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    is_default: Optional[bool] = None
    rules: Optional[list[ScopeRuleSchema]] = None
    cost_caps: Optional[CostCapsSchema] = None


# ── Helpers ──


def _scope_to_dict(s: AuthorizationScope) -> dict:
    return {
        "id": s.id,
        "user_id": s.user_id,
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
    # Seed defaults if this user predates the 2026-04-20 onboarding pass and
    # has no scopes yet. Idempotent; no-op after first call.
    try:
        from user_defaults import ensure_user_defaults
        await ensure_user_defaults(db, user)
    except Exception:
        logger.warning("ensure_user_defaults failed on /scopes GET", exc_info=True)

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
