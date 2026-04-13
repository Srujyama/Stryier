"""CRM routes — contacts, companies, deals, activities, pipelines, dashboard."""

import logging
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query

logger = logging.getLogger(__name__)
from sqlalchemy import select, func, or_, String
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from database import get_db
from models import (
    User, CrmContact, CrmCompany, CrmDeal, CrmActivity, CrmPipeline, new_id, utcnow,
)
from auth import get_current_user

router = APIRouter(prefix="/api/crm", tags=["crm"])


# ── Helper serializers ──

def _contact_dict(c: CrmContact, include_company: bool = False) -> dict:
    d = {
        "id": c.id,
        "user_id": c.user_id,
        "company_id": c.company_id,
        "first_name": c.first_name,
        "last_name": c.last_name,
        "email": c.email,
        "phone": c.phone,
        "title": c.title,
        "avatar_url": c.avatar_url,
        "status": c.status,
        "source": c.source,
        "source_id": c.source_id,
        "custom_fields": c.custom_fields,
        "tags": c.tags,
        "last_contacted_at": c.last_contacted_at.isoformat() if c.last_contacted_at else None,
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }
    if include_company and c.company:
        d["company"] = _company_dict(c.company)
    return d


def _company_dict(co: CrmCompany) -> dict:
    return {
        "id": co.id,
        "user_id": co.user_id,
        "name": co.name,
        "domain": co.domain,
        "industry": co.industry,
        "size": co.size,
        "website": co.website,
        "logo_url": co.logo_url,
        "address": co.address,
        "custom_fields": co.custom_fields,
        "tags": co.tags,
        "created_at": co.created_at.isoformat() if co.created_at else None,
        "updated_at": co.updated_at.isoformat() if co.updated_at else None,
    }


def _deal_dict(d: CrmDeal) -> dict:
    return {
        "id": d.id,
        "user_id": d.user_id,
        "contact_id": d.contact_id,
        "company_id": d.company_id,
        "name": d.name,
        "value": d.value,
        "currency": d.currency,
        "stage": d.stage,
        "probability": d.probability,
        "expected_close_date": d.expected_close_date.isoformat() if d.expected_close_date else None,
        "actual_close_date": d.actual_close_date.isoformat() if d.actual_close_date else None,
        "assigned_to": d.assigned_to,
        "custom_fields": d.custom_fields,
        "tags": d.tags,
        "created_at": d.created_at.isoformat() if d.created_at else None,
        "updated_at": d.updated_at.isoformat() if d.updated_at else None,
    }


def _activity_dict(a: CrmActivity) -> dict:
    return {
        "id": a.id,
        "user_id": a.user_id,
        "contact_id": a.contact_id,
        "deal_id": a.deal_id,
        "type": a.type,
        "subject": a.subject,
        "body": a.body,
        "metadata": a.extra_data,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


def _pipeline_dict(p: CrmPipeline) -> dict:
    return {
        "id": p.id,
        "user_id": p.user_id,
        "name": p.name,
        "stages": p.stages,
        "is_default": p.is_default,
        "created_at": p.created_at.isoformat() if p.created_at else None,
    }


# ═══════════════════════════════════════════════
#  CONTACTS
# ═══════════════════════════════════════════════

VALID_CONTACT_STATUSES = {"lead", "prospect", "customer", "churned", "archived"}
VALID_ACTIVITY_TYPES = {"note", "call", "email", "meeting", "task", "deal_update", "status_change", "system"}
VALID_DEAL_STAGES = {"lead", "qualified", "proposal", "negotiation", "won", "lost"}
MAX_IMPORT_BATCH = 500


@router.post("/contacts")
async def create_contact(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    first_name = (req.get("first_name") or "").strip()
    last_name = (req.get("last_name") or "").strip()
    email = (req.get("email") or "").strip()
    if not first_name and not last_name and not email:
        raise HTTPException(status_code=400, detail="At least one of first_name, last_name, or email is required")
    status = req.get("status", "lead")
    if status not in VALID_CONTACT_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {', '.join(sorted(VALID_CONTACT_STATUSES))}")
    contact = CrmContact(
        id=new_id(),
        user_id=user.id,
        company_id=req.get("company_id"),
        first_name=first_name,
        last_name=last_name,
        email=email,
        phone=req.get("phone", ""),
        title=req.get("title", ""),
        avatar_url=req.get("avatar_url", ""),
        status=req.get("status", "lead"),
        source=req.get("source", "manual"),
        source_id=req.get("source_id", ""),
        custom_fields=req.get("custom_fields", {}),
        tags=req.get("tags", []),
    )
    db.add(contact)
    await db.commit()
    await db.refresh(contact)
    return _contact_dict(contact)


@router.get("/contacts")
async def list_contacts(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(None),
    status: str | None = Query(None),
    company_id: str | None = Query(None),
    tags: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    q = select(CrmContact).where(CrmContact.user_id == user.id)
    if search:
        pattern = f"%{search}%"
        q = q.where(
            or_(
                CrmContact.first_name.ilike(pattern),
                CrmContact.last_name.ilike(pattern),
                CrmContact.email.ilike(pattern),
            )
        )
    if status:
        q = q.where(CrmContact.status == status)
    if company_id:
        q = q.where(CrmContact.company_id == company_id)
    # Tag filtering — SQLite JSON: check if tags column contains the tag string
    if tags:
        for tag in tags.split(","):
            tag = tag.strip()
            if tag:
                q = q.where(CrmContact.tags.cast(String).contains(tag))

    total_q = select(func.count()).select_from(q.subquery())
    total = (await db.execute(total_q)).scalar() or 0

    q = q.order_by(CrmContact.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    contacts = result.scalars().all()
    return {"items": [_contact_dict(c) for c in contacts], "total": total}


@router.get("/contacts/{contact_id}")
async def get_contact(
    contact_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmContact)
        .options(selectinload(CrmContact.company), selectinload(CrmContact.deals))
        .where(CrmContact.id == contact_id, CrmContact.user_id == user.id)
    )
    contact = result.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    d = _contact_dict(contact, include_company=True)

    # Recent activities
    act_result = await db.execute(
        select(CrmActivity)
        .where(CrmActivity.contact_id == contact_id)
        .order_by(CrmActivity.created_at.desc())
        .limit(20)
    )
    d["activities"] = [_activity_dict(a) for a in act_result.scalars().all()]
    d["deals"] = [_deal_dict(dl) for dl in contact.deals]
    return d


@router.put("/contacts/{contact_id}")
async def update_contact(
    contact_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmContact).where(CrmContact.id == contact_id, CrmContact.user_id == user.id)
    )
    contact = result.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    if "status" in req and req["status"] not in VALID_CONTACT_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {', '.join(sorted(VALID_CONTACT_STATUSES))}")
    updatable = [
        "company_id", "first_name", "last_name", "email", "phone", "title",
        "avatar_url", "status", "source", "source_id", "custom_fields", "tags",
        "last_contacted_at",
    ]
    for field in updatable:
        if field in req:
            setattr(contact, field, req[field])
    contact.updated_at = utcnow()
    await db.commit()
    await db.refresh(contact)
    return _contact_dict(contact)


@router.delete("/contacts/{contact_id}")
async def delete_contact(
    contact_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmContact).where(CrmContact.id == contact_id, CrmContact.user_id == user.id)
    )
    contact = result.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")
    await db.delete(contact)
    await db.commit()
    return {"ok": True}


@router.post("/contacts/bulk-delete")
async def bulk_delete_contacts(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Bulk delete contacts by list of IDs."""
    contact_ids = req.get("contact_ids", [])
    if not isinstance(contact_ids, list):
        raise HTTPException(status_code=400, detail="contact_ids must be a list")
    if len(contact_ids) == 0:
        raise HTTPException(status_code=400, detail="contact_ids list is empty")
    if len(contact_ids) > 500:
        raise HTTPException(status_code=400, detail="Maximum 500 contacts per bulk delete")
    if not all(isinstance(cid, str) for cid in contact_ids):
        raise HTTPException(status_code=400, detail="All contact_ids must be strings")

    result = await db.execute(
        select(CrmContact).where(CrmContact.id.in_(contact_ids), CrmContact.user_id == user.id)
    )
    contacts = result.scalars().all()
    deleted = 0
    for contact in contacts:
        await db.delete(contact)
        deleted += 1
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="bulk_deleted", resource_type="crm_contact", resource_id=f"batch:{deleted}", resource_name=f"{deleted} contacts")
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for bulk contact delete: {e}")

    return {"deleted": deleted, "requested": len(contact_ids)}


@router.post("/contacts/import")
async def import_contacts(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Bulk import contacts from a JSON array."""
    contacts_data = req.get("contacts", [])
    if not isinstance(contacts_data, list):
        raise HTTPException(status_code=400, detail="contacts must be a list")
    if len(contacts_data) == 0:
        raise HTTPException(status_code=400, detail="contacts list is empty")
    if len(contacts_data) > MAX_IMPORT_BATCH:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_IMPORT_BATCH} contacts per import batch")

    created = []
    for item in contacts_data:
        contact = CrmContact(
            id=new_id(),
            user_id=user.id,
            company_id=item.get("company_id"),
            first_name=item.get("first_name", ""),
            last_name=item.get("last_name", ""),
            email=item.get("email", ""),
            phone=item.get("phone", ""),
            title=item.get("title", ""),
            avatar_url=item.get("avatar_url", ""),
            status=item.get("status", "lead") if item.get("status", "lead") in VALID_CONTACT_STATUSES else "lead",
            source=item.get("source", "import"),
            source_id=item.get("source_id", ""),
            custom_fields=item.get("custom_fields", {}),
            tags=item.get("tags", []),
        )
        db.add(contact)
        created.append(contact)

    await db.commit()
    return {"imported": len(created)}


# ═══════════════════════════════════════════════
#  COMPANIES
# ═══════════════════════════════════════════════

@router.post("/companies")
async def create_company(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    company = CrmCompany(
        id=new_id(),
        user_id=user.id,
        name=req.get("name", ""),
        domain=req.get("domain", ""),
        industry=req.get("industry", ""),
        size=req.get("size", ""),
        website=req.get("website", ""),
        logo_url=req.get("logo_url", ""),
        address=req.get("address", {}),
        custom_fields=req.get("custom_fields", {}),
        tags=req.get("tags", []),
    )
    if not company.name:
        raise HTTPException(status_code=400, detail="name is required")
    db.add(company)
    await db.commit()
    await db.refresh(company)
    return _company_dict(company)


@router.get("/companies")
async def list_companies(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    q = select(CrmCompany).where(CrmCompany.user_id == user.id)
    if search:
        pattern = f"%{search}%"
        q = q.where(
            or_(CrmCompany.name.ilike(pattern), CrmCompany.domain.ilike(pattern))
        )
    total_q = select(func.count()).select_from(q.subquery())
    total = (await db.execute(total_q)).scalar() or 0

    q = q.order_by(CrmCompany.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    companies = result.scalars().all()
    return {"items": [_company_dict(co) for co in companies], "total": total}


@router.get("/companies/{company_id}")
async def get_company(
    company_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmCompany)
        .options(selectinload(CrmCompany.contacts), selectinload(CrmCompany.deals))
        .where(CrmCompany.id == company_id, CrmCompany.user_id == user.id)
    )
    company = result.scalar_one_or_none()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")

    d = _company_dict(company)
    d["contacts"] = [_contact_dict(c) for c in company.contacts]
    d["deals"] = [_deal_dict(dl) for dl in company.deals]
    return d


@router.put("/companies/{company_id}")
async def update_company(
    company_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmCompany).where(CrmCompany.id == company_id, CrmCompany.user_id == user.id)
    )
    company = result.scalar_one_or_none()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")

    updatable = [
        "name", "domain", "industry", "size", "website", "logo_url",
        "address", "custom_fields", "tags",
    ]
    for field in updatable:
        if field in req:
            setattr(company, field, req[field])
    company.updated_at = utcnow()
    await db.commit()
    await db.refresh(company)
    return _company_dict(company)


@router.delete("/companies/{company_id}")
async def delete_company(
    company_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmCompany).where(CrmCompany.id == company_id, CrmCompany.user_id == user.id)
    )
    company = result.scalar_one_or_none()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    await db.delete(company)
    await db.commit()
    return {"ok": True}


# ═══════════════════════════════════════════════
#  DEALS
# ═══════════════════════════════════════════════

@router.post("/deals")
async def create_deal(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = (req.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="name is required")
    if len(name) > 200:
        raise HTTPException(status_code=400, detail="name must be 200 characters or fewer")
    stage = req.get("stage", "lead")
    if stage not in VALID_DEAL_STAGES:
        raise HTTPException(status_code=400, detail=f"Invalid stage. Must be one of: {', '.join(sorted(VALID_DEAL_STAGES))}")
    value = req.get("value", 0.0)
    if not isinstance(value, (int, float)) or value < 0:
        raise HTTPException(status_code=400, detail="value must be a non-negative number")
    probability = req.get("probability", 0)
    if not isinstance(probability, (int, float)) or probability < 0 or probability > 100:
        raise HTTPException(status_code=400, detail="probability must be between 0 and 100")
    deal = CrmDeal(
        id=new_id(),
        user_id=user.id,
        contact_id=req.get("contact_id"),
        company_id=req.get("company_id"),
        name=name,
        value=value,
        currency=req.get("currency", "USD"),
        stage=stage,
        probability=probability,
        expected_close_date=req.get("expected_close_date"),
        actual_close_date=req.get("actual_close_date"),
        assigned_to=req.get("assigned_to", ""),
        custom_fields=req.get("custom_fields", {}),
        tags=req.get("tags", []),
    )
    db.add(deal)
    await db.commit()
    await db.refresh(deal)
    return _deal_dict(deal)


@router.get("/deals")
async def list_deals(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    stage: str | None = Query(None),
    contact_id: str | None = Query(None),
    company_id: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    q = select(CrmDeal).where(CrmDeal.user_id == user.id)
    if stage:
        q = q.where(CrmDeal.stage == stage)
    if contact_id:
        q = q.where(CrmDeal.contact_id == contact_id)
    if company_id:
        q = q.where(CrmDeal.company_id == company_id)

    total_q = select(func.count()).select_from(q.subquery())
    total = (await db.execute(total_q)).scalar() or 0

    q = q.order_by(CrmDeal.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    deals = result.scalars().all()
    return {"items": [_deal_dict(d) for d in deals], "total": total}


@router.get("/deals/pipeline")
async def deals_pipeline(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return deals grouped by stage for Kanban view, with totals per stage."""
    stages = ["lead", "qualified", "proposal", "negotiation", "won", "lost"]
    pipeline = {}
    for s in stages:
        result = await db.execute(
            select(CrmDeal)
            .where(CrmDeal.user_id == user.id, CrmDeal.stage == s)
            .order_by(CrmDeal.created_at.desc())
        )
        deals = result.scalars().all()
        total_value = sum(d.value for d in deals)
        pipeline[s] = {
            "deals": [_deal_dict(d) for d in deals],
            "count": len(deals),
            "total_value": total_value,
        }
    return pipeline


@router.put("/deals/{deal_id}")
async def update_deal(
    deal_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmDeal).where(CrmDeal.id == deal_id, CrmDeal.user_id == user.id)
    )
    deal = result.scalar_one_or_none()
    if not deal:
        raise HTTPException(status_code=404, detail="Deal not found")

    if "name" in req and not (req["name"] or "").strip():
        raise HTTPException(status_code=400, detail="name cannot be empty")
    if "stage" in req and req["stage"] not in VALID_DEAL_STAGES:
        raise HTTPException(status_code=400, detail=f"Invalid stage. Must be one of: {', '.join(sorted(VALID_DEAL_STAGES))}")
    if "value" in req and (not isinstance(req["value"], (int, float)) or req["value"] < 0):
        raise HTTPException(status_code=400, detail="value must be a non-negative number")
    if "probability" in req and (not isinstance(req["probability"], (int, float)) or req["probability"] < 0 or req["probability"] > 100):
        raise HTTPException(status_code=400, detail="probability must be between 0 and 100")
    updatable = [
        "contact_id", "company_id", "name", "value", "currency", "stage",
        "probability", "expected_close_date", "actual_close_date",
        "assigned_to", "custom_fields", "tags",
    ]
    for field in updatable:
        if field in req:
            setattr(deal, field, req[field])
    deal.updated_at = utcnow()
    await db.commit()
    await db.refresh(deal)
    return _deal_dict(deal)


@router.put("/deals/{deal_id}/stage")
async def update_deal_stage(
    deal_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Move a deal to a new stage (just stage + probability)."""
    result = await db.execute(
        select(CrmDeal).where(CrmDeal.id == deal_id, CrmDeal.user_id == user.id)
    )
    deal = result.scalar_one_or_none()
    if not deal:
        raise HTTPException(status_code=404, detail="Deal not found")

    if "stage" in req:
        if req["stage"] not in VALID_DEAL_STAGES:
            raise HTTPException(status_code=400, detail=f"Invalid stage. Must be one of: {', '.join(sorted(VALID_DEAL_STAGES))}")
        deal.stage = req["stage"]
    if "probability" in req:
        if not isinstance(req["probability"], (int, float)) or req["probability"] < 0 or req["probability"] > 100:
            raise HTTPException(status_code=400, detail="probability must be between 0 and 100")
        deal.probability = req["probability"]
    deal.updated_at = utcnow()
    await db.commit()
    await db.refresh(deal)
    return _deal_dict(deal)


@router.delete("/deals/{deal_id}")
async def delete_deal(
    deal_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmDeal).where(CrmDeal.id == deal_id, CrmDeal.user_id == user.id)
    )
    deal = result.scalar_one_or_none()
    if not deal:
        raise HTTPException(status_code=404, detail="Deal not found")
    await db.delete(deal)
    await db.commit()
    return {"ok": True}


# ═══════════════════════════════════════════════
#  ACTIVITIES
# ═══════════════════════════════════════════════

@router.post("/activities")
async def create_activity(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not req.get("contact_id") and not req.get("deal_id"):
        raise HTTPException(status_code=400, detail="At least one of contact_id or deal_id is required")
    activity_type = req.get("type", "note")
    if activity_type not in VALID_ACTIVITY_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid type. Must be one of: {', '.join(sorted(VALID_ACTIVITY_TYPES))}")
    activity = CrmActivity(
        id=new_id(),
        user_id=user.id,
        contact_id=req.get("contact_id"),
        deal_id=req.get("deal_id"),
        type=activity_type,
        subject=req.get("subject", ""),
        body=req.get("body", ""),
        extra_data=req.get("metadata", {}),
    )
    db.add(activity)
    await db.commit()
    await db.refresh(activity)
    return _activity_dict(activity)


@router.get("/activities")
async def list_activities(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    contact_id: str | None = Query(None),
    deal_id: str | None = Query(None),
    type: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    q = select(CrmActivity).where(CrmActivity.user_id == user.id)
    if contact_id:
        q = q.where(CrmActivity.contact_id == contact_id)
    if deal_id:
        q = q.where(CrmActivity.deal_id == deal_id)
    if type:
        q = q.where(CrmActivity.type == type)

    total_q = select(func.count()).select_from(q.subquery())
    total = (await db.execute(total_q)).scalar() or 0

    q = q.order_by(CrmActivity.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    activities = result.scalars().all()
    return {"items": [_activity_dict(a) for a in activities], "total": total}


@router.get("/contacts/{contact_id}/timeline")
async def contact_timeline(
    contact_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(100, ge=1, le=500),
):
    """All activities for a contact in chronological order."""
    # Verify contact belongs to user
    result = await db.execute(
        select(CrmContact).where(CrmContact.id == contact_id, CrmContact.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Contact not found")

    total = (await db.execute(
        select(func.count(CrmActivity.id)).where(CrmActivity.contact_id == contact_id)
    )).scalar() or 0
    result = await db.execute(
        select(CrmActivity)
        .where(CrmActivity.contact_id == contact_id)
        .order_by(CrmActivity.created_at.asc())
        .limit(limit)
    )
    activities = result.scalars().all()
    return {"activities": [_activity_dict(a) for a in activities], "total": total}


# ═══════════════════════════════════════════════
#  PIPELINES
# ═══════════════════════════════════════════════

@router.get("/pipelines")
async def list_pipelines(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    total = (await db.execute(
        select(func.count(CrmPipeline.id)).where(CrmPipeline.user_id == user.id)
    )).scalar() or 0
    result = await db.execute(
        select(CrmPipeline)
        .where(CrmPipeline.user_id == user.id)
        .order_by(CrmPipeline.created_at.asc())
    )
    pipelines = result.scalars().all()
    return {"pipelines": [_pipeline_dict(p) for p in pipelines], "total": total}


@router.post("/pipelines")
async def create_pipeline(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not req.get("name"):
        raise HTTPException(status_code=400, detail="name is required")
    pipeline = CrmPipeline(
        id=new_id(),
        user_id=user.id,
        name=req["name"],
        stages=req.get("stages", []),
        is_default=req.get("is_default", False),
    )
    db.add(pipeline)
    await db.commit()
    await db.refresh(pipeline)
    return _pipeline_dict(pipeline)


@router.put("/pipelines/{pipeline_id}")
async def update_pipeline(
    pipeline_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmPipeline).where(CrmPipeline.id == pipeline_id, CrmPipeline.user_id == user.id)
    )
    pipeline = result.scalar_one_or_none()
    if not pipeline:
        raise HTTPException(status_code=404, detail="Pipeline not found")

    for field in ["name", "stages", "is_default"]:
        if field in req:
            setattr(pipeline, field, req[field])
    await db.commit()
    await db.refresh(pipeline)
    return _pipeline_dict(pipeline)


@router.delete("/pipelines/{pipeline_id}")
async def delete_pipeline(
    pipeline_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CrmPipeline).where(CrmPipeline.id == pipeline_id, CrmPipeline.user_id == user.id)
    )
    pipeline = result.scalar_one_or_none()
    if not pipeline:
        raise HTTPException(status_code=404, detail="Pipeline not found")
    await db.delete(pipeline)
    await db.commit()
    return {"ok": True}


# ═══════════════════════════════════════════════
#  DASHBOARD
# ═══════════════════════════════════════════════

@router.get("/dashboard")
async def crm_dashboard(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """CRM dashboard: totals, deals by stage, pipeline value, recent activities, new contacts this week."""
    # Total contacts
    total_contacts = (await db.execute(
        select(func.count()).select_from(CrmContact).where(CrmContact.user_id == user.id)
    )).scalar() or 0

    # Total companies
    total_companies = (await db.execute(
        select(func.count()).select_from(CrmCompany).where(CrmCompany.user_id == user.id)
    )).scalar() or 0

    # Deals by stage
    stages = ["lead", "qualified", "proposal", "negotiation", "won", "lost"]
    deals_by_stage = {}
    total_pipeline_value = 0.0
    for s in stages:
        row = (await db.execute(
            select(func.count(), func.coalesce(func.sum(CrmDeal.value), 0.0))
            .where(CrmDeal.user_id == user.id, CrmDeal.stage == s)
        )).one()
        count, value = row[0], float(row[1])
        deals_by_stage[s] = {"count": count, "value": value}
        if s not in ("won", "lost"):
            total_pipeline_value += value

    # Recent activities
    recent_result = await db.execute(
        select(CrmActivity)
        .where(CrmActivity.user_id == user.id)
        .order_by(CrmActivity.created_at.desc())
        .limit(10)
    )
    recent_activities = [_activity_dict(a) for a in recent_result.scalars().all()]

    # Contacts created this week
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    new_contacts_this_week = (await db.execute(
        select(func.count()).select_from(CrmContact)
        .where(CrmContact.user_id == user.id, CrmContact.created_at >= week_ago)
    )).scalar() or 0

    return {
        "total_contacts": total_contacts,
        "total_companies": total_companies,
        "deals_by_stage": deals_by_stage,
        "total_pipeline_value": total_pipeline_value,
        "recent_activities": recent_activities,
        "new_contacts_this_week": new_contacts_this_week,
    }
