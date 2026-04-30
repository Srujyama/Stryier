"""Registered callback endpoints — register, list, rotate, revoke.

Stryda will only POST signed callbacks to URLs that the user has registered
through this router. The plaintext secret is returned **once** on register and
once on rotate. After that we only ever return the prefix + metadata.
"""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from audit_helpers import audit_log
from database import get_db
from models import RegisteredCallback, User
from rate_limit import rate_limit
from callback_client import (
    CallbackUrlError,
    generate_secret,
    hash_secret,
    validate_callback_url,
)

router = APIRouter(prefix="/api/callbacks", tags=["callbacks"])


class CallbackCreate(BaseModel):
    url: str = Field(..., max_length=2048)
    label: str = Field("", max_length=200)


def _public(cb: RegisteredCallback, *, plaintext: str | None = None) -> dict:
    """Serialise a callback row for API responses. Plaintext is included only
    on the create / rotate response that the caller MUST persist client-side."""
    out: dict = {
        "id": cb.id,
        "url": cb.url,
        "label": cb.label,
        "secret_prefix": cb.secret_prefix,
        "created_at": cb.created_at.isoformat() if cb.created_at else None,
        "last_rotated_at": cb.last_rotated_at.isoformat() if cb.last_rotated_at else None,
        "revoked_at": cb.revoked_at.isoformat() if cb.revoked_at else None,
    }
    if plaintext is not None:
        out["secret"] = plaintext
    return out


@router.get("")
async def list_callbacks(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (await db.execute(
        select(RegisteredCallback)
        .where(RegisteredCallback.user_id == user.id)
        .order_by(RegisteredCallback.created_at.desc())
    )).scalars().all()
    return {"callbacks": [_public(cb) for cb in rows]}


@router.post("", dependencies=[Depends(rate_limit("callback_register", 10, 60))])
async def create_callback(
    body: CallbackCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        url = validate_callback_url(body.url)
    except CallbackUrlError as e:
        raise HTTPException(status_code=400, detail=str(e))

    plaintext, prefix, digest = generate_secret()
    cb = RegisteredCallback(
        user_id=user.id,
        url=url,
        label=body.label.strip(),
        secret_hash=digest,
        secret_prefix=prefix,
    )
    db.add(cb)
    await db.commit()
    await db.refresh(cb)

    await audit_log(
        db, user.id, "callback_register", "registered_callback", cb.id,
        {"url": url, "label": body.label, "secret_prefix": prefix}, request,
    )
    await db.commit()

    return _public(cb, plaintext=plaintext)


@router.post("/{cb_id}/rotate", dependencies=[Depends(rate_limit("callback_rotate", 10, 60))])
async def rotate_callback(
    cb_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cb = (await db.execute(
        select(RegisteredCallback).where(
            RegisteredCallback.id == cb_id,
            RegisteredCallback.user_id == user.id,
        )
    )).scalar_one_or_none()
    if not cb or cb.revoked_at is not None:
        raise HTTPException(status_code=404, detail="Callback not found")

    plaintext, prefix, digest = generate_secret()
    cb.previous_secret_hash = cb.secret_hash
    cb.previous_secret_prefix = cb.secret_prefix
    cb.secret_hash = digest
    cb.secret_prefix = prefix
    cb.last_rotated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(cb)

    await audit_log(
        db, user.id, "callback_rotate", "registered_callback", cb.id,
        {"new_prefix": prefix, "previous_prefix": cb.previous_secret_prefix}, request,
    )
    await db.commit()
    return _public(cb, plaintext=plaintext)


@router.delete("/{cb_id}")
async def revoke_callback(
    cb_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cb = (await db.execute(
        select(RegisteredCallback).where(
            RegisteredCallback.id == cb_id,
            RegisteredCallback.user_id == user.id,
        )
    )).scalar_one_or_none()
    if not cb:
        raise HTTPException(status_code=404, detail="Callback not found")
    if cb.revoked_at is None:
        cb.revoked_at = datetime.now(timezone.utc)
        # Wipe secret material on revoke — no reason to keep it after the URL
        # can never be invoked again.
        cb.secret_hash = ""
        cb.previous_secret_hash = ""
        await db.commit()
    await audit_log(
        db, user.id, "callback_revoke", "registered_callback", cb.id, {}, request,
    )
    await db.commit()
    return {"status": "revoked"}


@router.post("/validate")
async def validate_url_only(
    body: CallbackCreate,
    user: User = Depends(get_current_user),
):
    """Pre-flight URL validation for the UI — does not write anything."""
    try:
        validate_callback_url(body.url)
    except CallbackUrlError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True, "url": body.url}
