"""Secrets vault routes — encrypted key-value store for workflow variables.

Secrets can be referenced in workflow node configs as {{$secrets.SECRET_NAME}}.
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Secret, new_id
from auth import get_current_user
from schemas import SecretCreate, SecretOut
from encryption import encrypt_value
from audit_helpers import audit_log

router = APIRouter(prefix="/api/secrets", tags=["secrets"])


@router.get("", response_model=list[SecretOut])
async def list_secrets(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Secret).where(Secret.user_id == user.id).order_by(Secret.created_at.desc())
    )
    return [SecretOut.model_validate(s, from_attributes=True) for s in result.scalars().all()]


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
