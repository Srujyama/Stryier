"""Auth routes — Firebase-based. Sync endpoint + guest demo data seeding."""

import json
import logging
import uuid
import random
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, Request, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, BudgetConfig, Workflow, WorkflowRun, Approval, CostLog, UserProviderKey, Memory
from auth import get_current_user, verify_firebase_token_sync, get_token_from_request
from schemas import UserOut, ProfileUpdate, ProviderKeySet, ProviderKeyOut
from encryption import encrypt_value, decrypt_value
from seed import TEMPLATES
from pydantic import BaseModel
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])

# ── Validation constants ──
import re
MAX_NAME_LENGTH = 200
MAX_EMAIL_LENGTH = 320
MAX_AVATAR_URL_LENGTH = 2000
MAX_API_KEY_LENGTH = 500
MIN_API_KEY_LENGTH = 10
VALID_PROVIDERS = {"anthropic", "openai", "google"}
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class SyncRequest(BaseModel):
    uid: str
    email: str | None = None
    name: str | None = None
    is_guest: bool = False


@router.post("/sync")
async def sync_user(req: SyncRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """Called after Firebase auth — creates/updates local user record and seeds guest data."""
    # Verify the token matches the uid
    token = get_token_from_request(request)
    try:
        claims = verify_firebase_token_sync(token)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))

    uid = claims["uid"]
    if uid != req.uid:
        raise HTTPException(status_code=401, detail="Token UID mismatch")

    # Validate inputs
    if req.name and len(req.name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Name must be under {MAX_NAME_LENGTH} characters")
    if req.email and len(req.email) > MAX_EMAIL_LENGTH:
        raise HTTPException(status_code=400, detail=f"Email must be under {MAX_EMAIL_LENGTH} characters")
    if req.email and not _EMAIL_RE.match(req.email):
        raise HTTPException(status_code=400, detail="Invalid email format")

    # Find or create user
    result = await db.execute(select(User).where(User.id == uid))
    user = result.scalar_one_or_none()

    if user:
        # Update name/email if changed
        if req.name and req.name != user.name:
            user.name = req.name
        if req.email and req.email != user.email:
            user.email = req.email
        await db.commit()
        await audit_log(db, uid, "user_sync", "user", uid, {"action": "login_update"}, request)
        await db.commit()
        return {"status": "updated", "uid": uid}

    # Create new user
    email = req.email or f"anon-{uid[:8]}@stryda.app"
    name = req.name or "User"

    user = User(id=uid, email=email, hashed_password="firebase", name=name)
    db.add(user)
    await db.flush()

    # Budget config
    budget = BudgetConfig(
        user_id=uid,
        global_monthly_budget=100.0,
        alert_threshold_pct=80,
        current_month_spend=0.0,
    )
    db.add(budget)

    # If guest, seed demo data
    if req.is_guest:
        await _seed_guest_data(uid, db)

    await db.commit()
    await audit_log(db, uid, "user_sync", "user", uid, {"action": "account_created", "is_guest": req.is_guest}, request)
    await db.commit()
    return {"status": "created", "uid": uid}


@router.get("/me", response_model=UserOut)
async def get_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    # Check if user has AI access (paid plan, trial, or has their own API key)
    has_ai = False
    paid_plans = {"cloud", "self-hosted", "enterprise", "pro", "team", "business"}
    if user.plan in paid_plans:
        has_ai = True
    elif user.trial_ends_at:
        from datetime import datetime, timezone
        trial_dt = user.trial_ends_at if user.trial_ends_at.tzinfo else user.trial_ends_at.replace(tzinfo=timezone.utc)
        if trial_dt > datetime.now(timezone.utc):
            has_ai = True
    if not has_ai:
        # Check if user has their own API key
        result = await db.execute(
            select(UserProviderKey).where(UserProviderKey.user_id == user.id, UserProviderKey.is_valid == True)
        )
        if result.scalar_one_or_none():
            has_ai = True
    # Guest/anon users get AI access for demo
    if user.email and user.email.endswith("@stryda.app"):
        has_ai = True

    return UserOut(
        id=user.id, email=user.email, name=user.name,
        avatar_url=getattr(user, 'avatar_url', '') or '',
        plan=user.plan or 'free',
        has_ai_access=has_ai,
    )


@router.put("/me", response_model=UserOut)
async def update_profile(
    req: ProfileUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update user profile (name, email)."""
    if req.name is not None:
        name = req.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Name cannot be empty")
        if len(name) > MAX_NAME_LENGTH:
            raise HTTPException(status_code=400, detail=f"Name must be under {MAX_NAME_LENGTH} characters")
    if req.email is not None:
        if len(req.email) > MAX_EMAIL_LENGTH:
            raise HTTPException(status_code=400, detail=f"Email must be under {MAX_EMAIL_LENGTH} characters")
        if not _EMAIL_RE.match(req.email):
            raise HTTPException(status_code=400, detail="Invalid email format")
    if req.avatar_url is not None and len(req.avatar_url) > MAX_AVATAR_URL_LENGTH:
        raise HTTPException(status_code=400, detail=f"Avatar URL must be under {MAX_AVATAR_URL_LENGTH} characters")

    old_values = {"name": user.name, "email": user.email}
    if req.name is not None:
        user.name = req.name.strip()
    if req.email is not None:
        user.email = req.email
    if req.avatar_url is not None:
        user.avatar_url = req.avatar_url
    await db.commit()
    await db.refresh(user)
    await audit_log(db, user.id, "profile_update", "user", user.id, {"old": old_values, "new": {"name": user.name, "email": user.email}}, request)
    await db.commit()
    return UserOut(id=user.id, email=user.email, name=user.name)


@router.delete("/me")
async def delete_account(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Permanently delete user account and all associated data."""
    user_id = user.id
    user_email = user.email
    await audit_log(db, user_id, "account_delete", "user", user_id, {"email": user_email}, request)
    await db.commit()
    await db.delete(user)
    await db.commit()
    return {"message": "Account deleted"}


@router.get("/export")
async def export_data(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export all user data as JSON."""
    # Workflows
    wf_result = await db.execute(select(Workflow).where(Workflow.user_id == user.id))
    workflows = wf_result.scalars().all()

    # Runs
    workflow_ids = [w.id for w in workflows]
    runs = []
    if workflow_ids:
        from sqlalchemy import or_
        run_result = await db.execute(
            select(WorkflowRun).where(WorkflowRun.workflow_id.in_(workflow_ids))
        )
        runs = run_result.scalars().all()

    # Memories
    mem_result = await db.execute(select(Memory).where(Memory.user_id == user.id))
    memories = mem_result.scalars().all()

    # Budget
    budget_result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user.id))
    budget = budget_result.scalar_one_or_none()

    await audit_log(db, user.id, "data_export", "user", user.id, {"format": "json"}, request)
    await db.commit()

    export = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {"id": user.id, "email": user.email, "name": user.name},
        "workflows": [
            {
                "id": w.id, "name": w.name, "description": w.description,
                "canvas_data": w.canvas_data, "budget_limit_per_run": w.budget_limit_per_run,
                "monthly_budget": w.monthly_budget, "is_active": w.is_active,
                "created_at": w.created_at.isoformat(), "updated_at": w.updated_at.isoformat(),
            }
            for w in workflows
        ],
        "runs": [
            {
                "id": r.id, "workflow_id": r.workflow_id, "status": r.status,
                "total_cost": r.total_cost, "total_input_tokens": r.total_input_tokens,
                "total_output_tokens": r.total_output_tokens,
                "started_at": r.started_at.isoformat() if r.started_at else None,
                "completed_at": r.completed_at.isoformat() if r.completed_at else None,
            }
            for r in runs
        ],
        "memories": [
            {
                "id": m.id, "type": m.type, "content": m.content,
                "tags": m.tags, "workflow_name": m.workflow_name,
                "created_at": m.created_at.isoformat(),
            }
            for m in memories
        ],
        "budget": {
            "global_monthly_budget": budget.global_monthly_budget,
            "alert_threshold_pct": budget.alert_threshold_pct,
            "current_month_spend": budget.current_month_spend,
        } if budget else None,
    }
    return export


# ── Provider Keys (BYOK) ──

@router.get("/provider-keys", response_model=list[ProviderKeyOut])
async def list_provider_keys(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List user's saved provider API keys (prefixes only)."""
    result = await db.execute(
        select(UserProviderKey).where(UserProviderKey.user_id == user.id)
    )
    keys = result.scalars().all()
    return [
        ProviderKeyOut(
            id=k.id, provider=k.provider, key_prefix=k.key_prefix,
            is_valid=k.is_valid, last_tested_at=k.last_tested_at,
            created_at=k.created_at,
        )
        for k in keys
    ]


@router.post("/provider-keys", response_model=ProviderKeyOut)
async def set_provider_key(
    req: ProviderKeySet,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Save or update a provider API key (encrypted at rest)."""
    if req.provider not in VALID_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"Provider must be one of: {sorted(VALID_PROVIDERS)}")
    if not req.api_key or len(req.api_key.strip()) < MIN_API_KEY_LENGTH:
        raise HTTPException(status_code=400, detail=f"API key must be at least {MIN_API_KEY_LENGTH} characters")
    if len(req.api_key) > MAX_API_KEY_LENGTH:
        raise HTTPException(status_code=400, detail=f"API key must be under {MAX_API_KEY_LENGTH} characters")

    encrypted = encrypt_value(req.api_key)
    prefix = req.api_key[:10] + "..." + req.api_key[-4:]

    # Upsert
    result = await db.execute(
        select(UserProviderKey).where(
            UserProviderKey.user_id == user.id,
            UserProviderKey.provider == req.provider,
        )
    )
    existing = result.scalar_one_or_none()
    if existing:
        existing.encrypted_key = encrypted
        existing.key_prefix = prefix
        existing.is_valid = False  # Reset until tested
        existing.last_tested_at = None
        key = existing
    else:
        key = UserProviderKey(
            user_id=user.id, provider=req.provider,
            encrypted_key=encrypted, key_prefix=prefix,
        )
        db.add(key)

    await db.commit()
    await db.refresh(key)
    await audit_log(db, user.id, "provider_key_set", "provider_key", key.id, {"provider": req.provider, "key_prefix": prefix}, request)
    await db.commit()
    return ProviderKeyOut(
        id=key.id, provider=key.provider, key_prefix=key.key_prefix,
        is_valid=key.is_valid, last_tested_at=key.last_tested_at,
        created_at=key.created_at,
    )


@router.post("/provider-keys/{provider}/test")
async def test_provider_key(
    provider: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Test a saved provider API key by making a minimal API call."""
    if provider not in VALID_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"Invalid provider. Valid: {sorted(VALID_PROVIDERS)}")

    result = await db.execute(
        select(UserProviderKey).where(
            UserProviderKey.user_id == user.id,
            UserProviderKey.provider == provider,
        )
    )
    key_record = result.scalar_one_or_none()
    if not key_record:
        raise HTTPException(status_code=404, detail="No key saved for this provider")

    api_key = decrypt_value(key_record.encrypted_key)
    is_valid = False
    error_msg = ""

    logger.info(f"Testing {provider} key: {api_key[:12]}...{api_key[-4:]}")

    try:
        import httpx
        async with httpx.AsyncClient(timeout=15) as client:
            if provider == "anthropic":
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": api_key,
                        "anthropic-version": "2023-06-01",
                        "content-type": "application/json",
                    },
                    json={
                        "model": "claude-sonnet-4-20250514",
                        "max_tokens": 1,
                        "messages": [{"role": "user", "content": "hi"}],
                    },
                )
                is_valid = resp.status_code == 200
                if not is_valid:
                    try:
                        body = resp.json()
                        detail = body.get("error", {}).get("message", resp.text[:200])
                    except Exception:
                        detail = resp.text[:200]
                    error_msg = f"Anthropic API {resp.status_code}: {detail}"
                    logger.warning(f"Anthropic key test failed: {error_msg}")
            elif provider == "openai":
                resp = await client.get(
                    "https://api.openai.com/v1/models",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
                is_valid = resp.status_code == 200
                if not is_valid:
                    error_msg = f"OpenAI API {resp.status_code}: {resp.text[:200]}"
            else:  # google
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}",
                    json={"contents": [{"parts": [{"text": "hi"}]}], "generationConfig": {"maxOutputTokens": 1}},
                    headers={"content-type": "application/json"},
                )
                is_valid = resp.status_code == 200
                if not is_valid:
                    try:
                        body = resp.json()
                        detail = body.get("error", {}).get("message", resp.text[:200])
                    except Exception:
                        detail = resp.text[:200]
                    error_msg = f"Google API {resp.status_code}: {detail}"
    except Exception as e:
        error_msg = str(e)

    key_record.is_valid = is_valid
    key_record.last_tested_at = datetime.now(timezone.utc)
    await db.commit()
    await audit_log(db, user.id, "provider_key_test", "provider_key", key_record.id, {"provider": provider, "valid": is_valid}, request)
    await db.commit()

    return {"valid": is_valid, "error": error_msg or None}


@router.delete("/provider-keys/{provider}")
async def delete_provider_key(
    provider: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Remove a saved provider API key."""
    if provider not in VALID_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"Invalid provider. Valid: {sorted(VALID_PROVIDERS)}")

    result = await db.execute(
        select(UserProviderKey).where(
            UserProviderKey.user_id == user.id,
            UserProviderKey.provider == provider,
        )
    )
    key_record = result.scalar_one_or_none()
    if not key_record:
        raise HTTPException(status_code=404, detail="No key saved for this provider")

    await db.delete(key_record)
    await db.commit()

    await audit_log(db, user.id, "provider_key_deleted", "provider_key", provider, {"provider": provider}, request)
    await db.commit()

    return {"ok": True, "provider": provider}


async def _seed_guest_data(user_id: str, db: AsyncSession):
    """Seed demo workflows, runs, approvals, and cost data for a guest user."""
    now = datetime.now(timezone.utc)

    for i, tmpl in enumerate(TEMPLATES):
        wf = Workflow(
            user_id=user_id,
            name=tmpl["name"],
            description=tmpl["description"],
            canvas_data=tmpl["canvas_data"],
            budget_limit_per_run=tmpl["budget_limit_per_run"],
            monthly_budget=tmpl["monthly_budget"],
            is_active=i < 2,
            created_at=now - timedelta(days=random.randint(5, 20)),
            updated_at=now - timedelta(hours=random.randint(1, 48)),
        )
        db.add(wf)
        await db.flush()

        statuses = ["completed", "completed", "completed", "paused_hitl", "completed"]
        for j, status in enumerate(statuses):
            cost = round(random.uniform(0.008, 0.12), 4)
            started = now - timedelta(hours=random.randint(1, 72 * (j + 1)))
            run = WorkflowRun(
                workflow_id=wf.id,
                status=status,
                current_node_id=tmpl["canvas_data"]["nodes"][-1]["id"] if status == "completed" else tmpl["canvas_data"]["nodes"][min(2, len(tmpl["canvas_data"]["nodes"]) - 1)]["id"],
                input_data={"source": "demo", "ticket_id": f"TK-{random.randint(1000, 9999)}"},
                output_data={"result": "processed"} if status == "completed" else {},
                node_results={},
                total_cost=cost,
                total_input_tokens=random.randint(200, 1500),
                total_output_tokens=random.randint(100, 800),
                started_at=started,
                completed_at=started + timedelta(seconds=random.randint(2, 30)) if status == "completed" else None,
            )
            db.add(run)
            await db.flush()

            for k, node in enumerate(tmpl["canvas_data"]["nodes"]):
                if node["data"].get("type") in ("ai_action", "ai_decision", "ai_transform"):
                    cl = CostLog(
                        run_id=run.id, node_id=node["id"],
                        provider="anthropic",
                        model=["claude-sonnet-4-20250514", "claude-3-haiku-20240307"][k % 2],
                        input_tokens=random.randint(100, 800),
                        output_tokens=random.randint(50, 400),
                        cost=round(cost / 3, 4),
                        created_at=started + timedelta(seconds=k * 3),
                    )
                    db.add(cl)

            if status == "paused_hitl":
                approval = Approval(
                    run_id=run.id,
                    node_id=tmpl["canvas_data"]["nodes"][min(2, len(tmpl["canvas_data"]["nodes"]) - 1)]["id"],
                    reason="hitl_gate",
                    context_data={
                        "node_label": tmpl["canvas_data"]["nodes"][min(2, len(tmpl["canvas_data"]["nodes"]) - 1)]["data"]["label"],
                        "workflow_name": tmpl["name"],
                        "accumulated_context": {
                            "ticket_id": f"TK-{random.randint(1000, 9999)}",
                            "customer": "Acme Corp",
                            "amount": f"${random.randint(25, 500)}.00",
                            "reason": "Product defect reported within warranty period",
                        },
                    },
                    status="pending",
                    created_at=started,
                )
                db.add(approval)

    # Budget-exceeded approval
    first_wf_result = await db.execute(select(Workflow).where(Workflow.user_id == user_id).limit(1))
    first_wf = first_wf_result.scalar_one_or_none()
    if first_wf:
        budget_run = WorkflowRun(
            workflow_id=first_wf.id, status="paused_budget",
            current_node_id="ai-1",
            input_data={"source": "api", "ticket_id": "TK-7721"},
            total_cost=0.48, total_input_tokens=2100, total_output_tokens=900,
            started_at=now - timedelta(minutes=15),
        )
        db.add(budget_run)
        await db.flush()
        db.add(Approval(
            run_id=budget_run.id, node_id="ai-2", reason="budget_exceeded",
            context_data={
                "current_cost": 0.48, "estimated_additional": 0.15,
                "projected_total": 0.63, "budget_limit": 0.50,
                "node_label": "Validate Refund", "workflow_name": first_wf.name,
            },
            status="pending", created_at=now - timedelta(minutes=15),
        ))

    # Update budget spend
    budget_result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user_id))
    bc = budget_result.scalar_one_or_none()
    if bc:
        bc.current_month_spend = 47.23
