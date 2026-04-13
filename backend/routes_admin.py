"""
Admin routes — bootstrap admin account, promote users, manage platform.
Protected by ADMIN_SECRET environment variable.
"""

import os
import re
import logging
import uuid
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, field_validator
from sqlalchemy import select, update, func
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, UserAddon, BudgetConfig, UserProviderKey, new_id
from auth import get_current_user
from encryption import encrypt_value
from audit_helpers import audit_log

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


def _verify_admin_secret(secret: str):
    """Verify the admin secret from the request matches the environment variable."""
    admin_secret = os.environ.get("ADMIN_SECRET")
    if not admin_secret:
        raise HTTPException(status_code=503, detail="ADMIN_SECRET not configured on server")
    if secret != admin_secret:
        raise HTTPException(status_code=403, detail="Invalid admin secret")


@router.post("/bootstrap")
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

    # Step 3: Create budget config if missing
    budget_result = await db.execute(
        select(BudgetConfig).where(BudgetConfig.user_id == user.id)
    )
    if not budget_result.scalar_one_or_none():
        db.add(BudgetConfig(
            user_id=user.id,
            global_monthly_budget=10000.0,  # $10k budget for admin
            alert_threshold_pct=90,
            current_month_spend=0.0,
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

    # Step 5: Store the Anthropic API key from .env as the user's provider key
    anthropic_key = os.environ.get("ANTHROPIC_API_KEY", "")
    if anthropic_key:
        pk_result = await db.execute(
            select(UserProviderKey).where(
                UserProviderKey.user_id == user.id,
                UserProviderKey.provider == "anthropic",
            )
        )
        existing_pk = pk_result.scalar_one_or_none()
        encrypted = encrypt_value(anthropic_key)
        prefix = anthropic_key[:10] + "..." + anthropic_key[-4:]
        if existing_pk:
            existing_pk.encrypted_key = encrypted
            existing_pk.key_prefix = prefix
            existing_pk.is_valid = True
        else:
            db.add(UserProviderKey(
                user_id=user.id,
                provider="anthropic",
                encrypted_key=encrypted,
                key_prefix=prefix,
                is_valid=True,
            ))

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
        "anthropic_key_stored": bool(anthropic_key),
        "firebase_token": id_token,
        "login_instructions": {
            "email": email,
            "password": password,
            "note": "Use these credentials to log in at stryda.ai/login",
        },
    }


@router.post("/promote")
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
        pattern = f"%{search}%"
        search_filter = User.email.ilike(pattern) | User.name.ilike(pattern)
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
