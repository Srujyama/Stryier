"""Auth routes — Firebase-based. Sync, profile, and provider-key management."""

import json
import logging
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Request, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Budget, Workflow, WorkflowRun, UserProviderKey, Memory
from auth import get_current_user, verify_firebase_token_sync, get_token_from_request
from schemas import UserOut, ProfileUpdate, ProviderKeySet, ProviderKeyOut
from encryption import encrypt_value, decrypt_value
from pydantic import BaseModel
from audit_helpers import audit_log
from rate_limit import rate_limit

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


# 60 requests / 60s / IP is generous for a real user (one request per page load
# during auth dance) but cuts off brute-force attempts trying to mint Firebase
# token pairs. Shared "auth" bucket means other auth endpoints added later
# automatically inherit the same budget.
@router.post("/sync", dependencies=[Depends(rate_limit("auth", 60, 60))])
async def sync_user(req: SyncRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """Called after Firebase auth — creates or updates the local user record."""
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

    # Create new user. Use the full uid (not uid[:8]) for the synthetic anon
    # email — a 8-char prefix collides with ~50% probability around 77K anon
    # users (birthday paradox), and DB email uniqueness would then 500 the
    # second user's signup. Full uid is collision-safe.
    email = req.email or f"anon-{uid}@stryda.app"
    name = req.name or "User"

    # Reject if email is already bound to a different UID. The DB unique index
    # on email enforces this physically, but checking here gives a clean 409
    # rather than a 500 stack trace from IntegrityError.
    if email:
        existing_email_user = (await db.execute(
            select(User).where(User.email == email)
        )).scalar_one_or_none()
        if existing_email_user and existing_email_user.id != uid:
            raise HTTPException(
                status_code=409, detail="Email already linked to a different account",
            )

    user = User(id=uid, email=email, hashed_password="firebase", name=name)
    db.add(user)
    await db.flush()

    # Account-scope Budget (hierarchical) — the per-user safety cap.
    db.add(Budget(
        id=f"account-{uid}",
        user_id=uid,
        scope="account",
        scope_id=None,
        amount=100.0,
        alert_threshold_pct=80,
        enforcement_action="alert_only",
        reset_cadence="monthly",
    ))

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

    # Budgets (all hierarchical scopes for this user)
    budget_result = await db.execute(select(Budget).where(Budget.user_id == user.id))
    budgets = budget_result.scalars().all()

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
        "budgets": [
            {
                "id": b.id,
                "scope": b.scope,
                "scope_id": b.scope_id,
                "amount": b.amount,
                "alert_threshold_pct": b.alert_threshold_pct,
                "enforcement_action": b.enforcement_action,
                "reset_cadence": b.reset_cadence,
            }
            for b in budgets
        ],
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

    # Decrypt may fail if the ENCRYPTION_KEY was rotated or the ciphertext
    # was corrupted. Without this guard the route returned a raw 500 with a
    # cryptography.fernet.InvalidToken stack trace — not exploitable but a
    # user-facing usability bug that masks the real problem.
    try:
        api_key = decrypt_value(key_record.encrypted_key)
    except Exception:
        logger.warning(
            "decrypt_value failed for provider_key id=%s user=%s — key cannot be tested",
            key_record.id, user.id,
        )
        return {"valid": False, "error": "Stored key could not be decrypted; please re-enter it."}
    is_valid = False
    error_msg = ""

    logger.info("Testing %s provider key for user %s", provider, user.id)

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
