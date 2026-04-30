"""
Admin routes — bootstrap admin account, promote users, manage platform.
Protected by ADMIN_SECRET environment variable.
"""

import hmac
import logging
import os
import re
import uuid
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, field_validator
from sqlalchemy import select, update, func
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User, UserAddon, Budget, new_id,
    Agent, AgentRun, AgentActionLog, AgentApproval,
    Workflow, WorkflowRun, CostLog,
    AccountabilityLedger, Escalation, AuditLog,
    GovernancePolicy, PolicyViolation,
    AuthorizationScope,
)
from auth import get_current_user
from audit_helpers import audit_log
from rate_limit import rate_limit
from validation_helpers import escape_like

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/admin", tags=["admin"])

# ── Validation constants ──────────────────────────────────────────────
MAX_SECRET_LENGTH = 500
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128
MAX_EMAIL_LENGTH = 320
_EMAIL_RE = re.compile(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$")

# Admin emails that can be promoted — configurable via env var
_admin_emails_raw = os.getenv("ADMIN_EMAILS", "srujanyamali@berkeley.edu")
ADMIN_EMAILS = [e.strip() for e in _admin_emails_raw.split(",") if e.strip()]

# All available add-on keys
ALL_ADDONS = [
    "advanced_memory",
    "audit_compliance",
    "advanced_analytics",
    "priority_support",
    "white_label",
    "team_collab",
]


class BootstrapRequest(BaseModel):
    secret: str  # Must match ADMIN_SECRET env var
    password: str | None = None  # Optional — Firebase manages auth

    @field_validator("secret")
    @classmethod
    def validate_secret(cls, v: str) -> str:
        v = (v or "").strip()
        if not v or len(v) > MAX_SECRET_LENGTH:
            raise ValueError(f"secret must be 1-{MAX_SECRET_LENGTH} characters")
        return v

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if len(v) < MIN_PASSWORD_LENGTH:
            raise ValueError(f"password must be at least {MIN_PASSWORD_LENGTH} characters")
        if len(v) > MAX_PASSWORD_LENGTH:
            raise ValueError(f"password must be at most {MAX_PASSWORD_LENGTH} characters")
        return v


class PromoteRequest(BaseModel):
    secret: str
    email: str

    @field_validator("secret")
    @classmethod
    def validate_secret(cls, v: str) -> str:
        v = (v or "").strip()
        if not v or len(v) > MAX_SECRET_LENGTH:
            raise ValueError(f"secret must be 1-{MAX_SECRET_LENGTH} characters")
        return v

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        v = (v or "").strip().lower()
        if not v or len(v) > MAX_EMAIL_LENGTH:
            raise ValueError(f"email must be 1-{MAX_EMAIL_LENGTH} characters")
        if not _EMAIL_RE.match(v):
            raise ValueError("Invalid email format")
        return v


class WipeUserByEmailRequest(BaseModel):
    """Destructive — used to unblock users who deleted their Firebase
    account and now hit "Email already linked to a different account"
    on re-signup. Removes the stale User row so re-signup can insert a
    fresh one under the new Firebase UID.

    Does NOT cascade delete audit/ledger rows; those stay tied to the
    defunct UID and are never surfaced to the new user. A future
    improvement is a proper self-serve account-delete flow.
    """
    secret: str
    email: str

    @field_validator("secret")
    @classmethod
    def validate_secret(cls, v: str) -> str:
        v = (v or "").strip()
        if not v or len(v) > MAX_SECRET_LENGTH:
            raise ValueError(f"secret must be 1-{MAX_SECRET_LENGTH} characters")
        return v

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        v = (v or "").strip().lower()
        if not v or len(v) > MAX_EMAIL_LENGTH:
            raise ValueError(f"email must be 1-{MAX_EMAIL_LENGTH} characters")
        if not _EMAIL_RE.match(v):
            raise ValueError("Invalid email format")
        return v


class WipeAllUsersRequest(BaseModel):
    """Nukes every non-admin User row and (best-effort) their Firebase
    records. Footgun-guarded by ``confirm`` literal — must be exactly
    ``"WIPE_ALL"`` so curl typos can't trigger it. Admins (User.is_admin)
    are skipped so an operator can't lock themselves out.
    """
    secret: str
    confirm: str

    @field_validator("secret")
    @classmethod
    def validate_secret(cls, v: str) -> str:
        v = (v or "").strip()
        if not v or len(v) > MAX_SECRET_LENGTH:
            raise ValueError(f"secret must be 1-{MAX_SECRET_LENGTH} characters")
        return v

    @field_validator("confirm")
    @classmethod
    def validate_confirm(cls, v: str) -> str:
        if v != "WIPE_ALL":
            raise ValueError('confirm must be exactly the string "WIPE_ALL"')
        return v


def _verify_admin_secret(secret: str):
    """Verify the admin secret from the request matches the environment variable."""
    admin_secret = os.environ.get("ADMIN_SECRET")
    if not admin_secret:
        raise HTTPException(status_code=503, detail="ADMIN_SECRET not configured on server")
    if not hmac.compare_digest(secret, admin_secret):
        raise HTTPException(status_code=403, detail="Invalid admin secret")


@router.post(
    "/bootstrap",
    # Per-IP rate limit on secret-gated endpoints. ADMIN_SECRET is meant
    # to be a long random string, but if an attacker discovers the
    # endpoint exists they would otherwise be free to spray attempts.
    # 5/minute is plenty for legitimate use (one-shot per deploy).
    dependencies=[Depends(rate_limit("admin_secret_attempt", 5, 60))],
)
async def bootstrap_admin(
    req: BootstrapRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Bootstrap the admin account for srujanyamali@berkeley.edu.
    Creates Firebase account, local user, activates all add-ons, sets enterprise plan.
    Call this once after deployment.
    """
    _verify_admin_secret(req.secret)

    email = "srujanyamali@berkeley.edu"
    name = "Srujanya Mali"

    # Step 1: Create Firebase account
    import requests as http_requests
    FIREBASE_API_KEY = os.environ.get("FIREBASE_API_KEY")
    if not FIREBASE_API_KEY:
        raise HTTPException(status_code=503, detail="FIREBASE_API_KEY not configured on server")

    # Try to sign up with email/password
    if not req.password:
        raise HTTPException(status_code=400, detail="Password is required for bootstrap")
    password = req.password
    signup_url = f"https://identitytoolkit.googleapis.com/v1/accounts:signUp?key={FIREBASE_API_KEY}"
    signup_res = http_requests.post(signup_url, json={
        "email": email,
        "password": password,
        "displayName": name,
        "returnSecureToken": True,
    }, timeout=15)

    if signup_res.status_code == 200:
        firebase_data = signup_res.json()
        uid = firebase_data["localId"]
        id_token = firebase_data["idToken"]
        logger.info(f"Created Firebase account for {email} (uid={uid})")
    elif signup_res.status_code == 400 and "EMAIL_EXISTS" in signup_res.text:
        # Account already exists — sign in instead
        signin_url = f"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={FIREBASE_API_KEY}"
        signin_res = http_requests.post(signin_url, json={
            "email": email,
            "password": password,
            "returnSecureToken": True,
        }, timeout=15)
        if signin_res.status_code != 200:
            # Try the provided password
            return {
                "status": "error",
                "detail": f"Firebase account exists but login failed. The password may not match. Firebase response: {signin_res.text[:200]}",
            }
        firebase_data = signin_res.json()
        uid = firebase_data["localId"]
        id_token = firebase_data["idToken"]
        logger.info(f"Signed into existing Firebase account for {email} (uid={uid})")
    else:
        return {
            "status": "error",
            "detail": f"Firebase signup failed: {signup_res.text[:200]}",
        }

    # Step 2: Create or update local user record
    result = await db.execute(select(User).where(User.id == uid))
    user = result.scalar_one_or_none()

    if not user:
        # Also check by email (might have been created with different uid)
        result = await db.execute(select(User).where(User.email == email))
        user = result.scalar_one_or_none()

    if user:
        # Update existing user to admin
        user.is_admin = True
        user.plan = "enterprise"
        user.name = name
        if user.id != uid:
            # Email matched but different uid — update the id
            user.id = uid
        logger.info(f"Updated existing user {email} to admin")
    else:
        # Create new admin user
        user = User(
            id=uid,
            email=email,
            hashed_password="firebase-managed",
            name=name,
            plan="enterprise",
            is_admin=True,
            trial_ends_at=datetime.now(timezone.utc) + timedelta(days=3650),  # 10-year trial
        )
        db.add(user)
        await db.flush()
        logger.info(f"Created admin user {email} (uid={uid})")

    # Step 3: Create account-scope Budget if missing
    budget_result = await db.execute(
        select(Budget).where(Budget.user_id == user.id, Budget.scope == "account")
    )
    if not budget_result.scalar_one_or_none():
        db.add(Budget(
            id=f"account-{user.id}",
            user_id=user.id,
            scope="account",
            scope_id=None,
            amount=10000.0,  # $10k cap for admin
            alert_threshold_pct=90,
            enforcement_action="alert_only",
            reset_cadence="monthly",
        ))

    # Step 4: Activate ALL add-ons
    activated_addons = []
    for addon_key in ALL_ADDONS:
        existing = await db.execute(
            select(UserAddon).where(
                UserAddon.user_id == user.id,
                UserAddon.addon_key == addon_key,
            )
        )
        addon = existing.scalar_one_or_none()
        if addon:
            addon.status = "active"
            addon.cancel_at_period_end = False
        else:
            db.add(UserAddon(
                id=new_id(),
                user_id=user.id,
                addon_key=addon_key,
                status="active",
                stripe_subscription_id="admin-override",
                stripe_price_id="admin-override",
                current_period_end=datetime.now(timezone.utc) + timedelta(days=3650),
            ))
        activated_addons.append(addon_key)

    await db.commit()
    await audit_log(db, uid, "admin_bootstrap", "user", uid, {"email": email, "plan": "enterprise", "addons": activated_addons}, request)
    await db.commit()

    return {
        "status": "success",
        "uid": uid,
        "email": email,
        "plan": "enterprise",
        "is_admin": True,
        "addons_activated": activated_addons,
        "firebase_token": id_token,
        "login_instructions": {
            "email": email,
            "password": password,
            "note": "Use these credentials to log in at stryda.ai/login",
        },
    }


@router.post(
    "/promote",
    # See bootstrap rationale — same per-IP brute-force defense.
    dependencies=[Depends(rate_limit("admin_secret_attempt", 5, 60))],
)
async def promote_user(
    req: PromoteRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Promote any user to admin by email. Requires admin secret."""
    _verify_admin_secret(req.secret)

    if req.email not in ADMIN_EMAILS:
        raise HTTPException(
            status_code=400,
            detail=f"Email {req.email} is not in the allowed admin list. Add it to ADMIN_EMAILS in routes_admin.py.",
        )

    result = await db.execute(select(User).where(User.email == req.email))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail=f"User with email {req.email} not found")

    user.is_admin = True
    user.plan = "enterprise"

    # Activate all add-ons
    for addon_key in ALL_ADDONS:
        existing = await db.execute(
            select(UserAddon).where(
                UserAddon.user_id == user.id,
                UserAddon.addon_key == addon_key,
            )
        )
        if not existing.scalar_one_or_none():
            db.add(UserAddon(
                id=new_id(),
                user_id=user.id,
                addon_key=addon_key,
                status="active",
                stripe_subscription_id="admin-override",
                stripe_price_id="admin-override",
                current_period_end=datetime.now(timezone.utc) + timedelta(days=3650),
            ))

    await db.commit()
    await audit_log(db, user.id, "admin_promote", "user", user.id, {"email": req.email, "plan": "enterprise"}, request)
    await db.commit()
    return {"status": "promoted", "email": req.email, "is_admin": True, "plan": "enterprise"}


@router.get("/status")
async def admin_status(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Check if the current user is an admin and show their privileges."""
    addons = await db.execute(
        select(UserAddon.addon_key, UserAddon.status).where(UserAddon.user_id == user.id)
    )
    addon_list = [{"key": row[0], "status": row[1]} for row in addons.all()]

    return {
        "uid": user.id,
        "email": user.email,
        "name": user.name,
        "plan": user.plan,
        "is_admin": getattr(user, "is_admin", False),
        "addons": addon_list,
        "trial_ends_at": user.trial_ends_at.isoformat() if user.trial_ends_at else None,
    }


@router.get("/users")
async def list_users(
    search: str | None = Query(None, description="Search by name or email"),
    plan: str | None = Query(None, description="Filter by plan (free, starter, pro, enterprise)"),
    is_admin: bool | None = Query(None, description="Filter by admin status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all users. Admin only."""
    if not getattr(user, "is_admin", False):
        raise HTTPException(status_code=403, detail="Admin access required")

    q = select(User)
    count_q = select(func.count(User.id))

    if search:
        pattern = f"%{escape_like(search)}%"
        search_filter = User.email.ilike(pattern, escape="\\") | User.name.ilike(pattern, escape="\\")
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)
    if plan:
        q = q.where(User.plan == plan)
        count_q = count_q.where(User.plan == plan)
    if is_admin is not None:
        q = q.where(User.is_admin == is_admin)
        count_q = count_q.where(User.is_admin == is_admin)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(User.created_at.desc()).limit(limit).offset(offset))
    users = result.scalars().all()

    return {
        "users": [
            {
                "id": u.id,
                "email": u.email,
                "name": u.name,
                "plan": u.plan,
                "is_admin": getattr(u, "is_admin", False),
                "created_at": u.created_at.isoformat() if u.created_at else None,
                "trial_ends_at": u.trial_ends_at.isoformat() if u.trial_ends_at else None,
            }
            for u in users
        ],
        "total": total,
    }


# ──────────────────────────────────────────────────────────────────────────────
# Admin data access — security investigation & user data browsing
# All endpoints below require is_admin=True
# ──────────────────────────────────────────────────────────────────────────────


def _require_admin(user: User):
    """Raise 403 if user is not an admin."""
    if not getattr(user, "is_admin", False):
        raise HTTPException(status_code=403, detail="Admin access required")


@router.get("/users/{user_id}/summary")
async def admin_user_summary(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a comprehensive summary of a user's account — agents, runs, costs, violations."""
    _require_admin(user)

    target = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    # Counts
    agent_count = (await db.execute(select(func.count()).select_from(Agent).where(Agent.user_id == user_id))).scalar() or 0
    workflow_count = (await db.execute(select(func.count()).select_from(Workflow).where(Workflow.user_id == user_id))).scalar() or 0
    total_runs = (await db.execute(
        select(func.count()).select_from(AgentRun).join(Agent).where(Agent.user_id == user_id)
    )).scalar() or 0
    total_ledger = (await db.execute(
        select(func.count()).select_from(AccountabilityLedger).where(AccountabilityLedger.user_id == user_id)
    )).scalar() or 0
    total_violations = (await db.execute(
        select(func.count()).select_from(PolicyViolation).where(PolicyViolation.user_id == user_id)
    )).scalar() or 0
    total_escalations = (await db.execute(
        select(func.count()).select_from(Escalation).where(Escalation.user_id == user_id)
    )).scalar() or 0

    # Total spend
    total_spend = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.authorization_result == "authorized",
        )
    )).scalar() or 0.0

    # Denied count
    denied_count = (await db.execute(
        select(func.count()).select_from(AccountabilityLedger).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.authorization_result == "denied",
        )
    )).scalar() or 0

    # Account-scope Budget
    budget = (await db.execute(
        select(Budget).where(Budget.user_id == user_id, Budget.scope == "account")
    )).scalar_one_or_none()

    return {
        "user": {
            "id": target.id,
            "email": target.email,
            "name": target.name,
            "plan": target.plan,
            "is_admin": getattr(target, "is_admin", False),
            "created_at": target.created_at.isoformat() if target.created_at else None,
            "trial_ends_at": target.trial_ends_at.isoformat() if target.trial_ends_at else None,
        },
        "counts": {
            "agents": agent_count,
            "workflows": workflow_count,
            "total_runs": total_runs,
            "ledger_entries": total_ledger,
            "policy_violations": total_violations,
            "escalations": total_escalations,
            "denied_actions": denied_count,
        },
        "financials": {
            "total_spend_usd": round(total_spend, 4),
            "monthly_budget": budget.amount if budget else None,
            "daily_budget": None,  # daily cadence reserved, not currently exposed
            "current_month_spend": round(total_spend, 4),  # derived from CostLog (see total_spend above)
        },
    }


@router.get("/users/{user_id}/agents")
async def admin_user_agents(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List all agents belonging to a user. Admin only."""
    _require_admin(user)

    q = select(Agent).where(Agent.user_id == user_id).order_by(Agent.created_at.desc())
    count_q = select(func.count()).select_from(Agent).where(Agent.user_id == user_id)
    total = (await db.execute(count_q)).scalar() or 0
    agents = (await db.execute(q.limit(limit).offset(offset))).scalars().all()

    return {
        "agents": [
            {
                "id": a.id,
                "name": a.name,
                "model": a.model,
                "is_active": a.is_active,
                "kill_switch": a.kill_switch,
                "sandbox_mode": a.sandbox_mode,
                "compliance_score": a.compliance_score,
                "reputation_tier": a.reputation_tier,
                "total_actions": a.total_actions,
                "total_violations": a.total_violations,
                "max_cost_per_run": a.max_cost_per_run,
                "permission_scopes": a.permission_scopes,
                "allowed_integrations": a.allowed_integrations,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in agents
        ],
        "total": total,
    }


@router.get("/users/{user_id}/runs")
async def admin_user_runs(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    agent_id: str | None = Query(None),
    status: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List all agent runs for a user. Admin only."""
    _require_admin(user)

    q = select(AgentRun).join(Agent).where(Agent.user_id == user_id)
    count_q = select(func.count()).select_from(AgentRun).join(Agent).where(Agent.user_id == user_id)
    if agent_id:
        q = q.where(AgentRun.agent_id == agent_id)
        count_q = count_q.where(AgentRun.agent_id == agent_id)
    if status:
        q = q.where(AgentRun.status == status)
        count_q = count_q.where(AgentRun.status == status)

    total = (await db.execute(count_q)).scalar() or 0
    runs = (await db.execute(q.order_by(AgentRun.started_at.desc()).limit(limit).offset(offset))).scalars().all()

    return {
        "runs": [
            {
                "id": r.id,
                "agent_id": r.agent_id,
                "status": r.status,
                "trigger": r.trigger,
                "total_steps": r.total_steps,
                "total_tokens": r.total_tokens,
                "total_cost": r.total_cost,
                "input_data": r.input_data,
                "output": r.output,
                "steps": r.steps,
                "started_at": r.started_at.isoformat() if r.started_at else None,
                "completed_at": r.completed_at.isoformat() if r.completed_at else None,
            }
            for r in runs
        ],
        "total": total,
    }


@router.get("/users/{user_id}/action-logs")
async def admin_user_action_logs(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    run_id: str | None = Query(None),
    action_type: str | None = Query(None),
    status: str | None = Query(None),
    tool_name: str | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """List all agent action logs for a user. Admin only — full step-by-step history."""
    _require_admin(user)

    q = select(AgentActionLog).where(AgentActionLog.user_id == user_id)
    count_q = select(func.count()).select_from(AgentActionLog).where(AgentActionLog.user_id == user_id)
    if run_id:
        q = q.where(AgentActionLog.run_id == run_id)
        count_q = count_q.where(AgentActionLog.run_id == run_id)
    if action_type:
        q = q.where(AgentActionLog.action_type == action_type)
        count_q = count_q.where(AgentActionLog.action_type == action_type)
    if status:
        q = q.where(AgentActionLog.status == status)
        count_q = count_q.where(AgentActionLog.status == status)
    if tool_name:
        q = q.where(AgentActionLog.tool_name == tool_name)
        count_q = count_q.where(AgentActionLog.tool_name == tool_name)

    total = (await db.execute(count_q)).scalar() or 0
    logs = (await db.execute(q.order_by(AgentActionLog.created_at.desc()).limit(limit).offset(offset))).scalars().all()

    return {
        "action_logs": [
            {
                "id": l.id,
                "run_id": l.run_id,
                "agent_id": l.agent_id,
                "step_number": l.step_number,
                "action_type": l.action_type,
                "tool_name": l.tool_name,
                "tool_input": l.tool_input,
                "tool_output_summary": l.tool_output_summary,
                "status": l.status,
                "error_message": l.error_message,
                "error_category": l.error_category,
                "duration_ms": l.duration_ms,
                "cost": l.cost,
                "input_tokens": l.input_tokens,
                "output_tokens": l.output_tokens,
                "model": l.model,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
        "total": total,
    }


@router.get("/users/{user_id}/ledger")
async def admin_user_ledger(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    agent_id: str | None = Query(None),
    authorization_result: str | None = Query(None),
    source_platform: str | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """Browse the accountability ledger for a user. Admin only — full governance history."""
    _require_admin(user)

    q = select(AccountabilityLedger).where(AccountabilityLedger.user_id == user_id)
    count_q = select(func.count()).select_from(AccountabilityLedger).where(AccountabilityLedger.user_id == user_id)
    if agent_id:
        q = q.where(AccountabilityLedger.agent_id == agent_id)
        count_q = count_q.where(AccountabilityLedger.agent_id == agent_id)
    if authorization_result:
        q = q.where(AccountabilityLedger.authorization_result == authorization_result)
        count_q = count_q.where(AccountabilityLedger.authorization_result == authorization_result)
    if source_platform:
        q = q.where(AccountabilityLedger.source_platform == source_platform)
        count_q = count_q.where(AccountabilityLedger.source_platform == source_platform)

    total = (await db.execute(count_q)).scalar() or 0
    entries = (await db.execute(q.order_by(AccountabilityLedger.created_at.desc()).limit(limit).offset(offset))).scalars().all()

    return {
        "ledger_entries": [
            {
                "id": e.id,
                "agent_id": e.agent_id,
                "agent_name": e.agent_name,
                "action_type": e.action_type,
                "action_detail": e.action_detail,
                "authorization_result": e.authorization_result,
                "authorization_reason": e.authorization_reason,
                "scope_id": e.scope_id,
                "policy_id": e.policy_id,
                "cost_usd": e.cost_usd,
                "tokens_used": e.tokens_used,
                "model_used": e.model_used,
                "duration_ms": e.duration_ms,
                "input_hash": e.input_hash,
                "integrity_hash": e.integrity_hash,
                "source_platform": e.source_platform,
                "ip_address": e.ip_address,
                "scope_snapshot": e.scope_snapshot,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in entries
        ],
        "total": total,
    }


@router.get("/users/{user_id}/audit-logs")
async def admin_user_audit_logs(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    resource_type: str | None = Query(None),
    action: str | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """Browse audit logs for a user. Admin only."""
    _require_admin(user)

    q = select(AuditLog).where(AuditLog.user_id == user_id)
    count_q = select(func.count()).select_from(AuditLog).where(AuditLog.user_id == user_id)
    if resource_type:
        q = q.where(AuditLog.resource_type == resource_type)
        count_q = count_q.where(AuditLog.resource_type == resource_type)
    if action:
        q = q.where(AuditLog.action == action)
        count_q = count_q.where(AuditLog.action == action)

    total = (await db.execute(count_q)).scalar() or 0
    logs = (await db.execute(q.order_by(AuditLog.created_at.desc()).limit(limit).offset(offset))).scalars().all()

    return {
        "audit_logs": [
            {
                "id": l.id,
                "action": l.action,
                "resource_type": l.resource_type,
                "resource_id": l.resource_id,
                "resource_name": l.resource_name,
                "details": l.details,
                "ip_address": l.ip_address,
                "user_agent": l.user_agent,
                "integrity_hash": l.integrity_hash,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
        "total": total,
    }


@router.get("/users/{user_id}/escalations")
async def admin_user_escalations(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    status: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """Browse escalations for a user. Admin only."""
    _require_admin(user)

    q = select(Escalation).where(Escalation.user_id == user_id)
    count_q = select(func.count()).select_from(Escalation).where(Escalation.user_id == user_id)
    if status:
        q = q.where(Escalation.status == status)
        count_q = count_q.where(Escalation.status == status)

    total = (await db.execute(count_q)).scalar() or 0
    entries = (await db.execute(q.order_by(Escalation.created_at.desc()).limit(limit).offset(offset))).scalars().all()

    return {
        "escalations": [
            {
                "id": e.id,
                "agent_id": e.agent_id,
                "agent_name": getattr(e, "agent_name", ""),
                "action_type": e.action_type,
                "action_detail": e.action_detail,
                "reason": e.reason,
                "status": e.status,
                "decided_by": e.decided_by,
                "decided_at": e.decided_at.isoformat() if e.decided_at else None,
                "decision_notes": getattr(e, "decision_notes", ""),
                "expires_at": e.expires_at.isoformat() if e.expires_at else None,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in entries
        ],
        "total": total,
    }


@router.get("/users/{user_id}/violations")
async def admin_user_violations(
    user_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """Browse policy violations for a user. Admin only."""
    _require_admin(user)

    q = select(PolicyViolation).where(PolicyViolation.user_id == user_id)
    count_q = select(func.count()).select_from(PolicyViolation).where(PolicyViolation.user_id == user_id)
    total = (await db.execute(count_q)).scalar() or 0
    entries = (await db.execute(q.order_by(PolicyViolation.created_at.desc()).limit(limit).offset(offset))).scalars().all()

    return {
        "violations": [
            {
                "id": v.id,
                "policy_id": v.policy_id,
                "policy_name": v.policy_name,
                "system_type": v.system_type,
                "system_id": v.system_id,
                "system_name": v.system_name,
                "violation_details": v.violation_details,
                "action_taken": v.action_taken,
                "resolved": v.resolved,
                "resolved_at": v.resolved_at.isoformat() if v.resolved_at else None,
                "resolved_by": v.resolved_by,
                "created_at": v.created_at.isoformat() if v.created_at else None,
            }
            for v in entries
        ],
        "total": total,
    }


@router.get("/platform-stats")
async def admin_platform_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Platform-wide statistics for the admin dashboard."""
    _require_admin(user)

    total_users = (await db.execute(select(func.count()).select_from(User))).scalar() or 0
    total_agents = (await db.execute(select(func.count()).select_from(Agent))).scalar() or 0
    total_agent_runs = (await db.execute(select(func.count()).select_from(AgentRun))).scalar() or 0
    total_workflows = (await db.execute(select(func.count()).select_from(Workflow))).scalar() or 0
    total_ledger_entries = (await db.execute(select(func.count()).select_from(AccountabilityLedger))).scalar() or 0
    total_escalations = (await db.execute(select(func.count()).select_from(Escalation))).scalar() or 0
    total_violations = (await db.execute(select(func.count()).select_from(PolicyViolation))).scalar() or 0

    # Auth results breakdown
    authorized_count = (await db.execute(
        select(func.count()).select_from(AccountabilityLedger).where(AccountabilityLedger.authorization_result == "authorized")
    )).scalar() or 0
    denied_count = (await db.execute(
        select(func.count()).select_from(AccountabilityLedger).where(AccountabilityLedger.authorization_result == "denied")
    )).scalar() or 0
    escalated_count = (await db.execute(
        select(func.count()).select_from(AccountabilityLedger).where(AccountabilityLedger.authorization_result == "escalated")
    )).scalar() or 0

    # Total platform spend
    total_spend = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(
            AccountabilityLedger.authorization_result == "authorized"
        )
    )).scalar() or 0.0

    # Total tokens
    total_tokens = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.tokens_used), 0))
    )).scalar() or 0

    return {
        "users": total_users,
        "agents": total_agents,
        "agent_runs": total_agent_runs,
        "workflows": total_workflows,
        "ledger_entries": total_ledger_entries,
        "escalations": total_escalations,
        "policy_violations": total_violations,
        "authorization_breakdown": {
            "authorized": authorized_count,
            "denied": denied_count,
            "escalated": escalated_count,
        },
        "total_spend_usd": round(total_spend, 2),
        "total_tokens": total_tokens,
    }


@router.post("/users/{user_id}/agents/{agent_id}/kill-switch")
async def admin_toggle_kill_switch(
    user_id: str,
    agent_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    enable: bool = Query(True),
):
    """Toggle an agent's kill switch. Admin only — for security emergencies."""
    _require_admin(user)

    agent = (await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user_id)
    )).scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    agent.kill_switch = enable
    await db.commit()
    await audit_log(db, user.id, "admin_kill_switch", "agent", agent_id, {
        "target_user_id": user_id, "agent_name": agent.name, "kill_switch": enable,
    }, request)
    await db.commit()

    return {"status": "ok", "agent_id": agent_id, "kill_switch": enable}


@router.get("/search")
async def admin_global_search(
    q: str = Query(..., min_length=1, max_length=200, description="Search query"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(20, ge=1, le=100),
):
    """Global search across users, agents, and ledger entries. Admin only."""
    _require_admin(user)

    pattern = f"%{escape_like(q)}%"
    results = []

    # Search users
    user_results = (await db.execute(
        select(User).where(User.email.ilike(pattern, escape="\\") | User.name.ilike(pattern, escape="\\")).limit(limit)
    )).scalars().all()
    for u in user_results:
        results.append({
            "type": "user", "id": u.id, "label": u.email,
            "sublabel": u.name, "plan": u.plan,
        })

    # Search agents
    agent_results = (await db.execute(
        select(Agent).where(Agent.name.ilike(pattern, escape="\\") | Agent.goal.ilike(pattern, escape="\\")).limit(limit)
    )).scalars().all()
    for a in agent_results:
        results.append({
            "type": "agent", "id": a.id, "user_id": a.user_id,
            "label": a.name, "sublabel": a.goal[:100] if a.goal else "",
        })

    return {"results": results[:limit], "query": q}


# ── MCP audit retry queue (admin read + drain) ─────────────────────────

@router.get("/audit-queue")
async def audit_queue_status(user: User = Depends(get_current_user)):
    """Report the depth + on-disk size of the MCP audit retry queue.

    Useful for incident response — if DB writes are failing, the queue
    grows. Operators pair this with the ``stryda_audit_retry_queue_depth``
    Prometheus gauge.
    """
    if not getattr(user, "is_admin", False):
        raise HTTPException(status_code=403, detail="Admin access required")
    from mcp.audit import retry_queue_depth, retry_queue_bytes, RETRY_QUEUE_PATH
    return {
        "depth": retry_queue_depth(),
        "bytes": retry_queue_bytes(),
        "path": str(RETRY_QUEUE_PATH),
    }


@router.post("/audit-queue/drain")
async def audit_queue_drain(user: User = Depends(get_current_user)):
    """Manually drain the audit retry queue once. Idempotent.

    The worker drains periodically on its own; this is for operators who
    want to verify recovery after fixing a DB outage.
    """
    if not getattr(user, "is_admin", False):
        raise HTTPException(status_code=403, detail="Admin access required")
    try:
        from scripts.reconcile_audit import drain_once
    except Exception as e:  # noqa: BLE001
        logger.error("drainer import failed: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="drainer unavailable")
    drained = await drain_once()
    return {"drained": int(drained or 0)}


def _try_delete_firebase_user(uid: str) -> tuple[bool, str | None]:
    """Best-effort Firebase delete. Returns (deleted, error_message).
    Never raises — caller decides what to do with the result.
    """
    try:
        from auth import _HAS_FIREBASE_ADMIN, _has_service_account
        if not (_HAS_FIREBASE_ADMIN and _has_service_account):
            return False, "Firebase service account not configured (FIREBASE_SERVICE_ACCOUNT_JSON unset)"
        from firebase_admin import auth as firebase_auth
        try:
            firebase_auth.delete_user(uid)
            return True, None
        except firebase_auth.UserNotFoundError:
            return False, "Firebase user not found (already deleted)"
    except Exception as e:  # noqa: BLE001
        return False, f"{type(e).__name__}: {e}"


@router.post(
    "/wipe-user-by-email",
    dependencies=[Depends(rate_limit("admin_secret_attempt", 5, 60))],
)
async def wipe_user_by_email(
    req: WipeUserByEmailRequest,
    db: AsyncSession = Depends(get_db),
):
    """Free up an email slot so re-registration works. Soft-delete only —
    the User row is renamed (email rewritten to a tombstone value) rather
    than hard-deleted, because FK-dependent tables (audit_logs, ledger,
    policies, etc.) reference users.id without ON DELETE CASCADE and would
    raise ForeignKeyViolation on a real delete.

    Effect:
    - The original email becomes available for fresh signup.
    - Best-effort Firebase delete (Admin SDK) so no orphaned Firebase user.
    - Old data (audit, ledger, policies) stays in place under the original
      uid; it is per-user-scoped and will never surface to the new signup.
    """
    _verify_admin_secret(req.secret)

    email = req.email  # already lowercased by validator
    result = await db.execute(select(User).where(func.lower(User.email) == email))
    matches = result.scalars().all()

    if not matches:
        raise HTTPException(status_code=404, detail=f"No user with email={email}")
    if len(matches) > 1:
        raise HTTPException(
            status_code=409,
            detail=f"Found {len(matches)} users with email={email} (should be unique). Investigate manually.",
        )

    (victim,) = matches
    uid = victim.id
    fb_deleted, fb_error = _try_delete_firebase_user(uid)

    # Soft delete: rewrite email to a tombstone so the original slot is free.
    # uid is the unique suffix so the tombstone is itself unique.
    victim.email = f"deleted+{uid}@stryda.invalid"
    await db.commit()

    logger.warning(
        "Admin wipe: email=%s uid=%s soft_deleted=true firebase_deleted=%s firebase_error=%s",
        email, uid, fb_deleted, fb_error,
    )
    return {
        "status": "wiped",
        "email": email,
        "uid": uid,
        "firebase_deleted": fb_deleted,
        "firebase_error": fb_error,
        "tombstone_email": victim.email,
    }


@router.post(
    "/wipe-all-users",
    dependencies=[Depends(rate_limit("admin_secret_attempt", 5, 60))],
)
async def wipe_all_users(
    req: WipeAllUsersRequest,
    db: AsyncSession = Depends(get_db),
):
    """Soft-delete every non-admin User. Admins (``User.is_admin``) are
    skipped so an operator never locks themselves out.

    Same mechanism as wipe-user-by-email: rewrite email to a tombstone so
    the slot is free for fresh signup; FK-dependent rows are kept intact.
    For compliance erasure, run a DB-level truncate instead.
    """
    _verify_admin_secret(req.secret)

    result = await db.execute(select(User).where(User.is_admin.is_not(True)))
    victims = result.scalars().all()

    wiped: list[dict] = []
    for v in victims:
        original_email = v.email
        fb_deleted, fb_error = _try_delete_firebase_user(v.id)
        v.email = f"deleted+{v.id}@stryda.invalid"
        wiped.append({
            "uid": v.id,
            "email": original_email,
            "firebase_deleted": fb_deleted,
            "firebase_error": fb_error,
        })
    await db.commit()

    logger.warning("Admin wipe-all: soft-deleted %d non-admin users", len(wiped))
    return {
        "status": "wiped",
        "count": len(wiped),
        "users": wiped,
    }
