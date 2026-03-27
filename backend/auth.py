"""Auth module — verifies Firebase ID tokens and resolves local User records.

Uses firebase-admin SDK for cryptographic signature verification in production.
Falls back to lightweight JWT decoding if firebase-admin is not installed
(local development only — blocked in production).
"""

import json
import base64
import hashlib
import hmac
import logging
import os
import secrets
import time
from fastapi import Depends, HTTPException, status, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User

logger = logging.getLogger(__name__)

FIREBASE_PROJECT_ID = "zapier-dac4e"

_is_production = bool(os.getenv("FLY_APP_NAME") or os.getenv("PRODUCTION"))

# Try to use firebase-admin for real token verification
_firebase_app = None
_HAS_FIREBASE_ADMIN = False
try:
    import firebase_admin
    from firebase_admin import credentials, auth as firebase_auth
    if not firebase_admin._apps:
        _firebase_app = firebase_admin.initialize_app(options={
            "projectId": FIREBASE_PROJECT_ID
        })
    else:
        _firebase_app = firebase_admin.get_app()
    _HAS_FIREBASE_ADMIN = True
except ImportError:
    if _is_production:
        raise RuntimeError(
            "firebase-admin is required in production for secure token verification. "
            "Install it with: pip install firebase-admin"
        )
    logger.warning(
        "firebase-admin not installed — using insecure JWT decode for development only."
    )


def verify_firebase_token_sync(token: str) -> dict:
    """Verify a Firebase ID token and extract claims.
    
    Uses firebase-admin SDK for cryptographic verification when available.
    Falls back to lightweight JWT decoding for local development only.
    """
    if _HAS_FIREBASE_ADMIN:
        try:
            decoded = firebase_auth.verify_id_token(token, check_revoked=True)
            return {
                "uid": decoded.get("uid", ""),
                "email": decoded.get("email"),
                "name": decoded.get("name", ""),
                "is_anonymous": decoded.get("firebase", {}).get("sign_in_provider") == "anonymous" or not decoded.get("email"),
            }
        except Exception as e:
            raise ValueError(f"Token verification failed: {e}")

    # Fallback: lightweight decode (development only)
    if _is_production:
        raise ValueError("Token verification unavailable — firebase-admin not installed")

    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Invalid token format")
        payload = parts[1] + "=" * (4 - len(parts[1]) % 4)
        decoded = json.loads(base64.urlsafe_b64decode(payload))

        if decoded.get("aud") != FIREBASE_PROJECT_ID:
            raise ValueError("Invalid audience")

        exp = decoded.get("exp", 0)
        if exp and exp < time.time():
            raise ValueError("Token expired")

        return {
            "uid": decoded.get("user_id") or decoded.get("sub", ""),
            "email": decoded.get("email"),
            "name": decoded.get("name", ""),
            "is_anonymous": decoded.get("provider_id") == "anonymous" or not decoded.get("email"),
        }
    except ValueError:
        raise
    except Exception as e:
        raise ValueError(f"Token verification failed: {e}")


def get_token_from_request(request: Request) -> str:
    """Extract Bearer token from Authorization header."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Authorization header")
    return auth_header[7:]


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    """Verify Firebase token and return the local User record."""
    token = get_token_from_request(request)

    try:
        claims = verify_firebase_token_sync(token)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e))

    uid = claims["uid"]
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No user ID in token")

    result = await db.execute(select(User).where(User.id == uid))
    user = result.scalar_one_or_none()

    if not user:
        user = User(
            id=uid,
            email=claims.get("email") or f"anon-{uid[:8]}@stryda.app",
            hashed_password="firebase-managed",
            name=claims.get("name") or "User",
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    return user


async def get_optional_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Try to get user from token, return None if no auth header."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None
    try:
        return await get_current_user(request, db)
    except HTTPException:
        return None


def generate_api_key() -> tuple[str, str]:
    """Generate an API key pair: (raw_key, key_hash).
    
    Returns the raw key to show to the user once, and the hash to store in DB.
    """
    raw = f"stryda_live_{secrets.token_urlsafe(32)}"
    key_hash = hashlib.sha256(raw.encode()).hexdigest()
    return raw, key_hash


def verify_api_key(raw_key: str, key_hash: str) -> bool:
    """Verify a raw API key against its stored hash."""
    return hmac.compare_digest(
        hashlib.sha256(raw_key.encode()).hexdigest(),
        key_hash,
    )


async def get_user_from_api_key(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Authenticate via API key (stryda_live_...) in Authorization header."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer stryda_live_"):
        return None

    raw_key = auth_header[7:]
    from models import PlatformApiKey
    # Find matching key
    result = await db.execute(select(PlatformApiKey))
    for api_key in result.scalars().all():
        if verify_api_key(raw_key, api_key.key_hash):
            # Update last used
            from datetime import datetime, timezone
            api_key.last_used_at = datetime.now(timezone.utc)
            await db.commit()
            # Get user
            user_result = await db.execute(select(User).where(User.id == api_key.user_id))
            return user_result.scalar_one_or_none()
    return None


async def get_current_user_or_api_key(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    """Authenticate via Firebase token OR API key."""
    # Try API key first
    user = await get_user_from_api_key(request, db)
    if user:
        return user
    # Fall back to Firebase token
    return await get_current_user(request, db)
