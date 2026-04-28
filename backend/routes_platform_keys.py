"""SDK API key minting + management — ``/api/platform-keys``.

These keys (``stryda_live_*`` shape) authenticate Layer-3 SDK calls via
``backend/routes_sdk.py::get_api_user``. The backend stores only the
SHA-256 hash; the raw key is shown ONCE on creation.

Why a separate file from ``routes_sdk.py``?
``routes_sdk.py`` is the **enforcement surface** (``check-action`` /
``record-outcome``) and authenticates via ``x-api-key`` (the very key
we'd need to mint here). Key management uses SPA session auth
(``get_current_user``). Mixing the two auth contexts in one file is
confusing — keep them separate.

Pre-2026-04-27 the SPA minted keys client-side and stored them in
Firestore only. The backend never saw them, so every call to
``/api/v1/check-action`` returned 401. This file replaces that path
with real backend-issued keys.
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from database import get_db
from models import PlatformApiKey, User, new_id


router = APIRouter(prefix="/api/platform-keys", tags=["platform-keys"])


# ── Wire types ─────────────────────────────────────────────────────────


class PlatformKeyCreateIn(BaseModel):
    name: str = Field(default="Default", min_length=1, max_length=255)


class PlatformKeyOut(BaseModel):
    id: str
    name: str
    key_prefix: str  # 12-char prefix used for identification, e.g. "stryda_live_a1b2"
    last_used_at: datetime | None = None
    created_at: datetime
    # Only populated on the create response — the raw key is shown once
    # then never again. List endpoints return ``None`` here.
    raw_key: str | None = None


def _serialize(row: PlatformApiKey, *, raw_key: str | None = None) -> PlatformKeyOut:
    return PlatformKeyOut(
        id=row.id,
        name=row.name,
        key_prefix=row.key_prefix,
        last_used_at=row.last_used_at,
        created_at=row.created_at,
        raw_key=raw_key,
    )


# ── List ───────────────────────────────────────────────────────────────


@router.get("", response_model=list[PlatformKeyOut])
async def list_keys(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PlatformKeyOut]:
    """List the caller's SDK API keys.

    Empty list when the user has none — rendered honestly in the UI as
    "No API keys yet" per CLAUDE.md seed-honesty rule 2.
    """
    result = await db.execute(
        select(PlatformApiKey)
        .where(PlatformApiKey.user_id == user.id)
        .order_by(PlatformApiKey.created_at.desc())
    )
    return [_serialize(row) for row in result.scalars().all()]


# ── Create ─────────────────────────────────────────────────────────────


def _generate_key() -> tuple[str, str, str]:
    """Generate a fresh ``stryda_live_*`` key.

    Returns ``(raw_key, key_hash, key_prefix)``.

    - ``raw_key`` — what the user copies. ``stryda_live_`` + 32 bytes of
      url-safe randomness. Never stored.
    - ``key_hash`` — SHA-256 of ``raw_key``. Stored on the row.
    - ``key_prefix`` — first 16 chars of ``raw_key`` (``stryda_live_xxxx``).
      Used for UI identification ("Production..."), and is enough entropy
      to disambiguate keys without leaking the secret.
    """
    suffix = secrets.token_urlsafe(32).replace("-", "").replace("_", "")[:40]
    raw_key = f"stryda_live_{suffix}"
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    key_prefix = raw_key[:16]
    return raw_key, key_hash, key_prefix


@router.post("", response_model=PlatformKeyOut, status_code=201)
async def create_key(
    body: PlatformKeyCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PlatformKeyOut:
    """Mint a new SDK API key. The raw key is returned ONCE in this response.

    The frontend MUST surface a "copy now, won't be shown again" UI; the
    backend does not retain the plaintext.

    No quota cap on the number of keys per user at v1 — revisit if abuse
    surfaces (per-plan caps live in ``mcp_clients.py`` for MCP tokens
    and would mirror cleanly here).
    """
    raw_key, key_hash, key_prefix = _generate_key()
    row = PlatformApiKey(
        id=new_id(),
        user_id=user.id,
        name=body.name,
        key_hash=key_hash,
        key_prefix=key_prefix,
        created_at=datetime.now(timezone.utc),
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize(row, raw_key=raw_key)


# ── Revoke ─────────────────────────────────────────────────────────────


@router.delete("/{key_id}")
async def revoke_key(
    key_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Delete the named key. Subsequent calls with that raw key 401.

    Returns ``{"status": "revoked"}`` (200) rather than 204 so the SPA
    can ``response.json()`` uniformly across endpoints. The frontend's
    ``firestorePlatformKeys.revoke`` already expects this shape.
    """
    result = await db.execute(
        select(PlatformApiKey).where(
            PlatformApiKey.id == key_id,
            PlatformApiKey.user_id == user.id,
        )
    )
    row = result.scalar_one_or_none()
    if row is None:
        # 404 leaks nothing — caller has no right to know whether
        # someone else owns this id.
        raise HTTPException(status_code=404, detail="Key not found")
    await db.delete(row)
    await db.commit()
    return {"status": "revoked"}
