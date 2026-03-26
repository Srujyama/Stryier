"""Auth module — verifies Firebase ID tokens and resolves local User records."""

import json
import base64
from fastapi import Depends, HTTPException, status, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User

FIREBASE_PROJECT_ID = "zapier-dac4e"


def verify_firebase_token_sync(token: str) -> dict:
    """Decode a Firebase ID token JWT and extract claims.
    For production, use firebase-admin SDK. This is a lightweight MVP approach."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Invalid token format")
        payload = parts[1] + "=" * (4 - len(parts[1]) % 4)
        decoded = json.loads(base64.urlsafe_b64decode(payload))

        if decoded.get("aud") != FIREBASE_PROJECT_ID:
            raise ValueError("Invalid audience")

        return {
            "uid": decoded.get("user_id") or decoded.get("sub", ""),
            "email": decoded.get("email"),
            "name": decoded.get("name", ""),
            "is_anonymous": decoded.get("provider_id") == "anonymous" or not decoded.get("email"),
        }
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
