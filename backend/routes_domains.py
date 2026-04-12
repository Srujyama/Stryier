"""Custom Domains — register, verify, and manage custom domain mappings."""

import logging
import re
import secrets
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, CustomDomain, new_id
from auth import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/domains", tags=["domains"])

# ── Validation constants ──
VALID_RESOURCE_TYPES = {"chatbot", "form", "scheduling", "api"}
MAX_DOMAIN_LENGTH = 253  # RFC 1035
_DOMAIN_RE = re.compile(
    r"^(?!-)[a-z0-9-]{1,63}(?<!-)(\.[a-z0-9-]{1,63})*\.[a-z]{2,}$"
)


def _serialize(d: CustomDomain) -> dict:
    return {
        "id": d.id,
        "domain": d.domain,
        "resource_type": d.resource_type,
        "resource_id": d.resource_id,
        "ssl_status": d.ssl_status,
        "verification_token": d.verification_token,
        "is_verified": d.is_verified,
        "created_at": d.created_at.isoformat() if d.created_at else None,
    }


@router.post("")
async def register_domain(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Register a custom domain for a resource."""
    domain = (req.get("domain") or "").strip().lower()
    resource_type = req.get("resource_type", "chatbot")
    resource_id = (req.get("resource_id") or "").strip()

    if not domain:
        raise HTTPException(status_code=400, detail="Domain is required")
    if len(domain) > MAX_DOMAIN_LENGTH:
        raise HTTPException(status_code=400, detail=f"Domain must be {MAX_DOMAIN_LENGTH} characters or fewer")
    if not _DOMAIN_RE.match(domain):
        raise HTTPException(status_code=400, detail="Invalid domain format. Must be a valid hostname (e.g. app.example.com)")
    if resource_type not in VALID_RESOURCE_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid resource_type. Must be one of: {', '.join(sorted(VALID_RESOURCE_TYPES))}")
    if not resource_id:
        raise HTTPException(status_code=400, detail="resource_id is required")

    # Check uniqueness
    existing = await db.execute(select(CustomDomain).where(CustomDomain.domain == domain))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Domain already registered")

    token = secrets.token_hex(32)
    cd = CustomDomain(
        id=new_id(),
        user_id=user.id,
        domain=domain,
        resource_type=resource_type,
        resource_id=resource_id,
        verification_token=token,
    )
    db.add(cd)
    await db.commit()
    await db.refresh(cd)

    return {
        **_serialize(cd),
        "dns_instructions": {
            "type": "TXT",
            "name": f"_stryda-verify.{domain}",
            "value": token,
        },
    }


@router.get("")
async def list_domains(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CustomDomain)
        .where(CustomDomain.user_id == user.id)
        .order_by(CustomDomain.created_at.desc())
    )
    return [_serialize(d) for d in result.scalars().all()]


@router.get("/{domain_id}")
async def get_domain(
    domain_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CustomDomain).where(
            CustomDomain.id == domain_id,
            CustomDomain.user_id == user.id,
        )
    )
    d = result.scalar_one_or_none()
    if not d:
        raise HTTPException(status_code=404, detail="Domain not found")
    return _serialize(d)


@router.post("/{domain_id}/verify")
async def verify_domain(
    domain_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Simulate DNS TXT record verification."""
    result = await db.execute(
        select(CustomDomain).where(
            CustomDomain.id == domain_id,
            CustomDomain.user_id == user.id,
        )
    )
    d = result.scalar_one_or_none()
    if not d:
        raise HTTPException(status_code=404, detail="Domain not found")

    # Simulate: always succeed verification for now
    d.is_verified = True
    d.ssl_status = "active"
    await db.commit()
    await db.refresh(d)
    return {**_serialize(d), "message": "Domain verified successfully"}


@router.delete("/{domain_id}")
async def delete_domain(
    domain_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CustomDomain).where(
            CustomDomain.id == domain_id,
            CustomDomain.user_id == user.id,
        )
    )
    d = result.scalar_one_or_none()
    if not d:
        raise HTTPException(status_code=404, detail="Domain not found")
    await db.delete(d)
    await db.commit()
    return {"ok": True}
