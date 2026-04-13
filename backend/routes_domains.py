"""Custom Domains — register, verify, and manage custom domain mappings."""

import logging
import re
import secrets
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, delete, func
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
    search: str | None = Query(None, description="Search by domain name"),
    resource_type: str | None = Query(None, description="Filter by resource type"),
    is_verified: bool | None = Query(None, description="Filter by verification status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(CustomDomain).where(CustomDomain.user_id == user.id)
    count_q = select(func.count(CustomDomain.id)).where(CustomDomain.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        q = q.where(CustomDomain.domain.ilike(pattern))
        count_q = count_q.where(CustomDomain.domain.ilike(pattern))
    if resource_type:
        if resource_type not in VALID_RESOURCE_TYPES:
            raise HTTPException(status_code=400, detail=f"Invalid resource_type filter. Must be one of: {', '.join(sorted(VALID_RESOURCE_TYPES))}")
        q = q.where(CustomDomain.resource_type == resource_type)
        count_q = count_q.where(CustomDomain.resource_type == resource_type)
    if is_verified is not None:
        q = q.where(CustomDomain.is_verified == is_verified)
        count_q = count_q.where(CustomDomain.is_verified == is_verified)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(CustomDomain.created_at.desc()).limit(limit).offset(offset))
    return {"domains": [_serialize(d) for d in result.scalars().all()], "total": total}


@router.post("/bulk-delete")
async def bulk_delete_domains(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple custom domains by ID."""
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 50:
        raise HTTPException(status_code=400, detail="Maximum 50 domains per request")
    str_ids = [str(i) for i in ids]
    result = await db.execute(
        delete(CustomDomain).where(
            CustomDomain.id.in_(str_ids),
            CustomDomain.user_id == user.id,
        )
    )
    await db.commit()
    return {"deleted": result.rowcount}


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
