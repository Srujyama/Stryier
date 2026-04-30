"""Auth routes — Firebase-based. Sync, profile, account lifecycle.

Provider-key (BYOK) endpoints were removed 2026-04-27 — Stryda no longer
holds provider credentials. The host executes; we govern.
"""

import json
import logging
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Request, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Budget, Workflow, WorkflowRun, Memory
from auth import get_current_user, verify_firebase_token_sync, get_token_from_request
from schemas import UserOut, ProfileUpdate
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
    return UserOut(
        id=user.id, email=user.email, name=user.name,
        avatar_url=getattr(user, 'avatar_url', '') or '',
        plan=user.plan or 'free',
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
    """Permanently delete the account — Firebase user + backend row + data.

    Ownership: backend owns both halves so a Firebase-only client delete
    never strands a User row (that was the account-takeover-adjacent
    bug that blocked re-registration with the same email). Flow:

    1. Audit the intent (before anything is gone).
    2. Best-effort delete the Firebase user via the Admin SDK. If no
       service account is configured we log a warning and proceed —
       the backend row still gets deleted, and the frontend UI tells
       the user to remove the Firebase record themselves.
    3. Delete the backend User row. FK rows (policies, scopes, ledger,
       etc.) stay behind tied to the defunct uid; they are user-
       scoped by uid so the new signup will never see them. A later
       nightly job can purge orphans if needed.

    Response includes ``firebase_deleted`` so the frontend can show a
    clear message on partial success.
    """
    user_id = user.id
    user_email = user.email
    await audit_log(db, user_id, "account_delete", "user", user_id, {"email": user_email}, request)
    await db.commit()

    # Firebase delete — best-effort. Admin SDK is already imported for
    # token verification; the delete path needs service-account creds.
    firebase_deleted = False
    firebase_error: str | None = None
    try:
        from auth import _HAS_FIREBASE_ADMIN, _has_service_account
        if _HAS_FIREBASE_ADMIN and _has_service_account:
            from firebase_admin import auth as firebase_auth
            firebase_auth.delete_user(user_id)
            firebase_deleted = True
        else:
            firebase_error = (
                "Firebase service account not configured on this deploy — "
                "backend row deleted but the Firebase user remains. Delete "
                "it from the Firebase console or wait for the next deploy "
                "with FIREBASE_SERVICE_ACCOUNT_JSON set."
            )
            logger.warning(
                "Firebase delete skipped for uid=%s email=%s: no service account",
                user_id, user_email,
            )
    except Exception as e:  # noqa: BLE001 — any Firebase error is non-fatal
        firebase_error = f"Firebase delete failed: {type(e).__name__}: {e}"
        logger.warning("Firebase delete failed for uid=%s: %s", user_id, e, exc_info=True)

    # Backend row — if this fails, report it and let the caller retry.
    try:
        await db.delete(user)
        await db.commit()
    except Exception as e:
        await db.rollback()
        logger.error("Backend user delete failed for uid=%s: %s", user_id, e, exc_info=True)
        raise HTTPException(
            status_code=500,
            detail="Failed to delete backend account row. Retry after a moment; if the error persists, contact support.",
        )

    return {
        "message": "Account deleted",
        "firebase_deleted": firebase_deleted,
        "firebase_error": firebase_error,
    }


class ChangeEmailRequest(BaseModel):
    """Change the authenticated user's email on Firebase and backend together."""
    new_email: str


@router.post("/me/change-email")
async def change_email(
    req: ChangeEmailRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Change the caller's email on Firebase + backend atomically.

    Frontend flow: user re-authenticates (Firebase requires a recent
    sign-in for email changes), then calls this endpoint. Backend:

    1. Validates the new email format + length.
    2. Rejects if the new email is already bound to a different User
       (prevents the "email already linked" 409 from re-appearing on
       the next sign-in).
    3. Updates Firebase Auth via the Admin SDK (best-effort; requires
       service account).
    4. Updates ``User.email`` on the backend.
    5. Returns a response the frontend can show to the user —
       including a flag telling them to verify the new address.
    """
    new_email = (req.new_email or "").strip().lower()
    if not new_email:
        raise HTTPException(status_code=400, detail="new_email is required")
    if len(new_email) > MAX_EMAIL_LENGTH:
        raise HTTPException(status_code=400, detail=f"Email must be at most {MAX_EMAIL_LENGTH} chars")
    # Loose RFC5321-ish check — Firebase will also validate server-side.
    if not re.match(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$", new_email):
        raise HTTPException(status_code=400, detail="Invalid email format")
    if new_email == (user.email or "").lower():
        return {"message": "Email is already set to this value", "firebase_updated": False}

    # Collision guard: if another User already owns this email, refuse.
    # This is what prevents the post-change login returning the 409.
    existing = await db.execute(select(User).where(User.email == new_email))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=409,
            detail="That email is already linked to another Stryda account.",
        )

    old_email = user.email

    # Firebase update — best-effort. Without a service account the
    # Admin SDK can't reach identitytoolkit.
    firebase_updated = False
    firebase_error: str | None = None
    try:
        from auth import _HAS_FIREBASE_ADMIN, _has_service_account
        if _HAS_FIREBASE_ADMIN and _has_service_account:
            from firebase_admin import auth as firebase_auth
            # email_verified=False so Firebase forces re-verification
            # on the new address — protects against typos locking the
            # user out.
            firebase_auth.update_user(user.id, email=new_email, email_verified=False)
            firebase_updated = True
        else:
            firebase_error = (
                "Firebase service account not configured on this deploy — "
                "backend email updated but the Firebase account still shows "
                "the old email. Update it in the Firebase console or wait "
                "for the next deploy."
            )
            logger.warning(
                "Firebase email-update skipped for uid=%s: no service account",
                user.id,
            )
    except Exception as e:  # noqa: BLE001
        firebase_error = f"Firebase email update failed: {type(e).__name__}: {e}"
        logger.warning("Firebase email update failed for uid=%s: %s", user.id, e, exc_info=True)

    # Backend update.
    user.email = new_email
    await db.commit()
    await db.refresh(user)
    await audit_log(
        db, user.id, "email_change", "user", user.id,
        {"old_email": old_email, "new_email": new_email, "firebase_updated": firebase_updated},
        request,
    )
    await db.commit()

    return {
        "message": "Email updated",
        "new_email": new_email,
        "firebase_updated": firebase_updated,
        "firebase_error": firebase_error,
        "requires_reverification": firebase_updated,
    }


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


