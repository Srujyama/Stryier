"""Secrets vault routes — COMPATIBILITY LAYER, not the primary flow.

Encrypted key-value store. The original caller was the pre-pivot
workflow builder, where node configs referenced ``{{$secrets.X}}``.
The MCP-native host executes the action itself and brings its own
credentials (BYO-key, see ``MISSION.md``) — nothing in the MCP
pipeline reads from this vault.

Retained because ``tests/test_redaction.py`` exercises the redaction
regex pack against secret-value payloads through these routes — the
redaction guarantee is part of what Stryda ships.

Do not feature this route in marketing, do not extend it with
per-platform adapters, and do not wire it into the MCP pipeline.
"""

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Secret, new_id
from auth import get_current_user
from schemas import SecretCreate, SecretOut
from encryption import encrypt_value
from audit_helpers import audit_log

router = APIRouter(prefix="/api/secrets", tags=["secrets"])


@router.get("")
async def list_secrets(
    search: str | None = Query(None, description="Search by secret name"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(Secret).where(Secret.user_id == user.id)
    count_q = select(func.count(Secret.id)).where(Secret.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        q = q.where(Secret.name.ilike(pattern))
        count_q = count_q.where(Secret.name.ilike(pattern))

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(Secret.created_at.desc()).limit(limit).offset(offset))
    secrets = [SecretOut.model_validate(s, from_attributes=True) for s in result.scalars().all()]
    return {"secrets": secrets, "total": total}


@router.post("", response_model=SecretOut)
async def create_secret(
    req: SecretCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Check for duplicate name
    existing = await db.execute(
        select(Secret).where(Secret.user_id == user.id, Secret.name == req.name)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail=f"Secret '{req.name}' already exists")

    secret = Secret(
        id=new_id(),
        user_id=user.id,
        name=req.name,
        encrypted_value=encrypt_value(req.value),
    )
    db.add(secret)
    await db.commit()
    await db.refresh(secret)
    await audit_log(db, user.id, "secret_create", "secret", secret.id, {"name": req.name}, request)
    await db.commit()
    return SecretOut.model_validate(secret, from_attributes=True)


@router.put("/{secret_id}", response_model=SecretOut)
async def update_secret(
    secret_id: str,
    req: SecretCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Secret).where(Secret.id == secret_id, Secret.user_id == user.id)
    )
    secret = result.scalar_one_or_none()
    if not secret:
        raise HTTPException(status_code=404, detail="Secret not found")

    old_name = secret.name
    secret.name = req.name
    secret.encrypted_value = encrypt_value(req.value)
    await db.commit()
    await db.refresh(secret)
    await audit_log(db, user.id, "secret_update", "secret", secret_id, {"old_name": old_name, "new_name": req.name}, request)
    await db.commit()
    return SecretOut.model_validate(secret, from_attributes=True)


@router.post("/bulk-delete")
async def bulk_delete_secrets(
    payload: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 100:
        raise HTTPException(status_code=400, detail="Maximum 100 secrets per request")
    str_ids = [str(i) for i in ids]
    result = await db.execute(
        delete(Secret).where(Secret.id.in_(str_ids), Secret.user_id == user.id)
    )
    await db.commit()
    await audit_log(db, user.id, "secret_bulk_delete", "secret", None, {"count": result.rowcount, "ids": str_ids}, request)
    await db.commit()
    return {"deleted": result.rowcount}


@router.delete("/{secret_id}")
async def delete_secret(
    secret_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Secret).where(Secret.id == secret_id, Secret.user_id == user.id)
    )
    secret = result.scalar_one_or_none()
    if not secret:
        raise HTTPException(status_code=404, detail="Secret not found")

    secret_name = secret.name
    await db.delete(secret)
    await db.commit()
    await audit_log(db, user.id, "secret_delete", "secret", secret_id, {"name": secret_name}, request)
    await db.commit()
    return {"status": "deleted"}
