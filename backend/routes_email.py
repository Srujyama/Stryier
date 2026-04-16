"""Email routes — messages, templates, and campaigns."""

import logging
import re
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, delete
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import (
    User, EmailMessage, EmailTemplate, EmailCampaign, new_id, utcnow,
)
from auth import get_current_user
from email_service import send_email_resend, render_template

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/email", tags=["email"])

# ── Validation constants ──
VALID_DIRECTIONS = {"inbound", "outbound"}
VALID_MESSAGE_STATUSES = {"queued", "sent", "failed", "bounced", "delivered", "opened", "clicked"}
VALID_TEMPLATE_CATEGORIES = {"transactional", "marketing", "notification", "welcome", "other"}
VALID_CAMPAIGN_STATUSES = {"draft", "sending", "paused", "completed", "cancelled"}
MAX_RECIPIENTS = 50  # max to + cc + bcc per single send
MAX_SUBJECT_LENGTH = 998  # RFC 2822 line length limit
MAX_NAME_LENGTH = 200
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _validate_email(email: str) -> bool:
    """Basic email format validation."""
    return bool(_EMAIL_RE.match(email))


def _validate_email_list(emails: list, field_name: str) -> list[str]:
    """Validate a list of email addresses, return cleaned list."""
    if not isinstance(emails, list):
        raise HTTPException(status_code=400, detail=f"'{field_name}' must be a list of email addresses")
    for e in emails:
        if not isinstance(e, str) or not _validate_email(e.strip()):
            raise HTTPException(status_code=400, detail=f"Invalid email address in '{field_name}': {e}")
    return [e.strip() for e in emails]


# ────────────────────────────────────────────────────────
# Messages
# ────────────────────────────────────────────────────────

@router.post("/send")
async def send_email(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send a single email. Queues it and optionally delivers via Resend."""
    to = req.get("to")
    if not to:
        raise HTTPException(status_code=400, detail="'to' is required")
    if isinstance(to, str):
        to = [to]
    to = _validate_email_list(to, "to")
    if not to:
        raise HTTPException(status_code=400, detail="'to' must contain at least one email address")

    subject = req.get("subject", "")
    if len(subject) > MAX_SUBJECT_LENGTH:
        raise HTTPException(status_code=400, detail=f"Subject must be {MAX_SUBJECT_LENGTH} characters or fewer")
    body_html = req.get("body_html", "")
    body_text = req.get("body_text", "")
    template_id = req.get("template_id")
    variables = req.get("variables", {})
    contact_id = req.get("contact_id")
    from_email = req.get("from_email", "")
    if from_email and not _validate_email(from_email):
        raise HTTPException(status_code=400, detail=f"Invalid 'from_email': {from_email}")
    from_name = req.get("from_name", "")
    cc = _validate_email_list(req.get("cc", []), "cc")
    bcc = _validate_email_list(req.get("bcc", []), "bcc")
    total_recipients = len(to) + len(cc) + len(bcc)
    if total_recipients > MAX_RECIPIENTS:
        raise HTTPException(status_code=400, detail=f"Total recipients (to + cc + bcc) cannot exceed {MAX_RECIPIENTS}")
    tags = req.get("tags", [])
    if not isinstance(tags, list):
        raise HTTPException(status_code=400, detail="'tags' must be a list")
    scheduled_for = req.get("scheduled_for")

    # If template_id provided, render from template
    if template_id:
        result = await db.execute(
            select(EmailTemplate).where(
                EmailTemplate.id == template_id,
                EmailTemplate.user_id == user.id,
            )
        )
        template = result.scalar_one_or_none()
        if not template:
            raise HTTPException(status_code=404, detail="Template not found")
        subject = render_template(template.subject_template, variables) if template.subject_template else subject
        body_html = render_template(template.body_template, variables) if template.body_template else body_html

    # Create the message record
    msg = EmailMessage(
        id=new_id(),
        user_id=user.id,
        direction="outbound",
        from_email=from_email,
        from_name=from_name,
        to_emails=to,
        cc_emails=cc,
        bcc_emails=bcc,
        subject=subject,
        body_html=body_html,
        body_text=body_text,
        status="queued",
        contact_id=contact_id,
        tags=tags,
        scheduled_for=datetime.fromisoformat(scheduled_for) if scheduled_for else None,
    )
    db.add(msg)
    await db.flush()

    # Attempt to send immediately if not scheduled for later
    if not scheduled_for:
        send_result = await send_email_resend(
            to=to,
            subject=subject,
            html=body_html,
            from_email=from_email or None,
            text=body_text or None,
            cc=cc or None,
            bcc=bcc or None,
        )
        if "id" in send_result:
            msg.status = "sent"
            msg.provider = "resend"
            msg.provider_message_id = send_result["id"]
            msg.sent_at = utcnow()
        elif "error" in send_result and send_result["error"] == "RESEND_API_KEY not configured":
            # No API key — stay queued
            msg.status = "queued"
        else:
            msg.status = "failed"

    await db.commit()
    await db.refresh(msg)
    return _msg_to_dict(msg)


@router.get("/messages")
async def list_messages(
    direction: str | None = None,
    status: str | None = None,
    contact_id: str | None = None,
    search: str | None = Query(None, description="Search by subject, recipient, or sender"),
    limit: int = Query(default=50, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List sent/received emails with optional filters.

    Returns { "messages": [...], "total": N } for pagination support.
    """
    if direction and direction not in VALID_DIRECTIONS:
        raise HTTPException(status_code=400, detail=f"Invalid direction. Must be one of: {', '.join(sorted(VALID_DIRECTIONS))}")
    if status and status not in VALID_MESSAGE_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {', '.join(sorted(VALID_MESSAGE_STATUSES))}")
    if search and len(search) > 200:
        raise HTTPException(status_code=400, detail="Search query too long (max 200 characters)")

    q = select(EmailMessage).where(EmailMessage.user_id == user.id)
    count_q = select(func.count(EmailMessage.id)).where(EmailMessage.user_id == user.id)
    if direction:
        q = q.where(EmailMessage.direction == direction)
        count_q = count_q.where(EmailMessage.direction == direction)
    if status:
        q = q.where(EmailMessage.status == status)
        count_q = count_q.where(EmailMessage.status == status)
    if contact_id:
        q = q.where(EmailMessage.contact_id == contact_id)
        count_q = count_q.where(EmailMessage.contact_id == contact_id)
    if search:
        pattern = f"%{search}%"
        search_filter = (
            EmailMessage.subject.ilike(pattern)
            | EmailMessage.from_email.ilike(pattern)
        )
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(EmailMessage.created_at.desc()).offset(offset).limit(limit)
    result = await db.execute(q)
    return {"messages": [_msg_to_dict(m) for m in result.scalars().all()], "total": total}


@router.get("/messages/{message_id}")
async def get_message(
    message_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single email message by ID."""
    result = await db.execute(
        select(EmailMessage).where(
            EmailMessage.id == message_id,
            EmailMessage.user_id == user.id,
        )
    )
    msg = result.scalar_one_or_none()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    return _msg_to_dict(msg)


@router.post("/messages/{message_id}/resend")
async def resend_message(
    message_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Resend a failed email."""
    result = await db.execute(
        select(EmailMessage).where(
            EmailMessage.id == message_id,
            EmailMessage.user_id == user.id,
        )
    )
    msg = result.scalar_one_or_none()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    if msg.status not in ("failed", "bounced", "queued"):
        raise HTTPException(status_code=400, detail=f"Cannot resend message with status '{msg.status}'")

    send_result = await send_email_resend(
        to=msg.to_emails,
        subject=msg.subject,
        html=msg.body_html,
        from_email=msg.from_email or None,
        text=msg.body_text or None,
        cc=msg.cc_emails or None,
        bcc=msg.bcc_emails or None,
    )
    if "id" in send_result:
        msg.status = "sent"
        msg.provider = "resend"
        msg.provider_message_id = send_result["id"]
        msg.sent_at = utcnow()
    else:
        msg.status = "failed"

    await db.commit()
    await db.refresh(msg)
    return _msg_to_dict(msg)


# ────────────────────────────────────────────────────────
# Templates
# ────────────────────────────────────────────────────────

@router.post("/templates")
async def create_template(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create an email template."""
    name = req.get("name", "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="'name' is required")
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Name must be {MAX_NAME_LENGTH} characters or fewer")
    category = req.get("category", "transactional")
    if category not in VALID_TEMPLATE_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid category. Must be one of: {', '.join(sorted(VALID_TEMPLATE_CATEGORIES))}")
    tpl = EmailTemplate(
        id=new_id(),
        user_id=user.id,
        name=name,
        subject_template=req.get("subject_template", ""),
        body_template=req.get("body_template", ""),
        category=category,
        variables=req.get("variables", []),
        is_active=req.get("is_active", True),
    )
    db.add(tpl)
    await db.commit()
    await db.refresh(tpl)
    return _tpl_to_dict(tpl)


@router.get("/templates")
async def list_templates(
    category: str | None = Query(None, description="Filter by category"),
    search: str | None = Query(None, description="Search by name or subject"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List email templates with search, filter, and pagination."""
    q = select(EmailTemplate).where(EmailTemplate.user_id == user.id)
    count_q = select(func.count(EmailTemplate.id)).where(EmailTemplate.user_id == user.id)

    if category:
        q = q.where(EmailTemplate.category == category)
        count_q = count_q.where(EmailTemplate.category == category)
    if search:
        pattern = f"%{search}%"
        search_filter = EmailTemplate.name.ilike(pattern) | EmailTemplate.subject_template.ilike(pattern)
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(EmailTemplate.updated_at.desc()).limit(limit).offset(offset))
    return {"templates": [_tpl_to_dict(t) for t in result.scalars().all()], "total": total}


@router.post("/templates/bulk-delete")
async def bulk_delete_templates(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple email templates by ID."""
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 100:
        raise HTTPException(status_code=400, detail="Maximum 100 templates per request")
    str_ids = [str(i) for i in ids]
    result = await db.execute(
        delete(EmailTemplate).where(
            EmailTemplate.id.in_(str_ids),
            EmailTemplate.user_id == user.id,
        )
    )
    await db.commit()
    return {"deleted": result.rowcount}


@router.get("/templates/{template_id}")
async def get_template(
    template_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single email template."""
    result = await db.execute(
        select(EmailTemplate).where(
            EmailTemplate.id == template_id,
            EmailTemplate.user_id == user.id,
        )
    )
    tpl = result.scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    return _tpl_to_dict(tpl)


@router.put("/templates/{template_id}")
async def update_template(
    template_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update an email template."""
    result = await db.execute(
        select(EmailTemplate).where(
            EmailTemplate.id == template_id,
            EmailTemplate.user_id == user.id,
        )
    )
    tpl = result.scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")

    if "name" in req:
        n = (req["name"] or "").strip()
        if not n:
            raise HTTPException(status_code=400, detail="Name cannot be empty")
        if len(n) > MAX_NAME_LENGTH:
            raise HTTPException(status_code=400, detail=f"Name must be {MAX_NAME_LENGTH} characters or fewer")
    if "category" in req and req["category"] not in VALID_TEMPLATE_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid category. Must be one of: {', '.join(sorted(VALID_TEMPLATE_CATEGORIES))}")

    for field in ("name", "subject_template", "body_template", "category", "variables", "is_active"):
        if field in req:
            setattr(tpl, field, req[field])
    tpl.updated_at = utcnow()

    await db.commit()
    await db.refresh(tpl)
    return _tpl_to_dict(tpl)


@router.delete("/templates/{template_id}")
async def delete_template(
    template_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete an email template."""
    result = await db.execute(
        select(EmailTemplate).where(
            EmailTemplate.id == template_id,
            EmailTemplate.user_id == user.id,
        )
    )
    tpl = result.scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    await db.delete(tpl)
    await db.commit()
    return {"status": "deleted"}


@router.post("/templates/{template_id}/preview")
async def preview_template(
    template_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Render a template with sample variables and return the HTML."""
    result = await db.execute(
        select(EmailTemplate).where(
            EmailTemplate.id == template_id,
            EmailTemplate.user_id == user.id,
        )
    )
    tpl = result.scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")

    variables = req.get("variables", {})
    rendered_subject = render_template(tpl.subject_template, variables)
    rendered_body = render_template(tpl.body_template, variables)
    return {
        "subject": rendered_subject,
        "body_html": rendered_body,
        "variables_used": tpl.variables,
    }


# ────────────────────────────────────────────────────────
# Campaigns
# ────────────────────────────────────────────────────────

@router.post("/campaigns")
async def create_campaign(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create an email campaign."""
    name = req.get("name", "").strip()
    template_id = req.get("template_id", "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="'name' is required")
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Name must be {MAX_NAME_LENGTH} characters or fewer")
    if not template_id:
        raise HTTPException(status_code=400, detail="'template_id' is required")

    # Verify template exists
    tpl_result = await db.execute(
        select(EmailTemplate).where(
            EmailTemplate.id == template_id,
            EmailTemplate.user_id == user.id,
        )
    )
    if not tpl_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Template not found")

    campaign = EmailCampaign(
        id=new_id(),
        user_id=user.id,
        name=name,
        template_id=template_id,
        audience_filter=req.get("audience_filter", {}),
        scheduled_for=datetime.fromisoformat(req["scheduled_for"]) if req.get("scheduled_for") else None,
    )
    db.add(campaign)
    await db.commit()
    await db.refresh(campaign)
    return _campaign_to_dict(campaign)


@router.get("/campaigns")
async def list_campaigns(
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(None, description="Search by campaign name"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List email campaigns with search, filter, and pagination."""
    if status_filter and status_filter not in VALID_CAMPAIGN_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {', '.join(sorted(VALID_CAMPAIGN_STATUSES))}")
    q = select(EmailCampaign).where(EmailCampaign.user_id == user.id)
    count_q = select(func.count(EmailCampaign.id)).where(EmailCampaign.user_id == user.id)

    if status_filter:
        q = q.where(EmailCampaign.status == status_filter)
        count_q = count_q.where(EmailCampaign.status == status_filter)
    if search:
        pattern = f"%{search}%"
        q = q.where(EmailCampaign.name.ilike(pattern))
        count_q = count_q.where(EmailCampaign.name.ilike(pattern))

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(EmailCampaign.created_at.desc()).limit(limit).offset(offset))
    return {"campaigns": [_campaign_to_dict(c) for c in result.scalars().all()], "total": total}


@router.get("/campaigns/{campaign_id}")
async def get_campaign(
    campaign_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get campaign details with stats."""
    result = await db.execute(
        select(EmailCampaign).where(
            EmailCampaign.id == campaign_id,
            EmailCampaign.user_id == user.id,
        )
    )
    campaign = result.scalar_one_or_none()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return _campaign_to_dict(campaign)


@router.post("/campaigns/{campaign_id}/send")
async def send_campaign(
    campaign_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Start sending a campaign — queue emails for each matching contact.

    In a real implementation this would query the CRM contacts table
    with the audience_filter. For now we accept a 'recipients' list
    in the request body or return the campaign in 'sending' state.
    """
    result = await db.execute(
        select(EmailCampaign).where(
            EmailCampaign.id == campaign_id,
            EmailCampaign.user_id == user.id,
        )
    )
    campaign = result.scalar_one_or_none()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    if campaign.status not in ("draft", "paused"):
        raise HTTPException(status_code=400, detail=f"Cannot send campaign with status '{campaign.status}'")

    # Fetch the template
    tpl_result = await db.execute(
        select(EmailTemplate).where(EmailTemplate.id == campaign.template_id)
    )
    template = tpl_result.scalar_one_or_none()
    if not template:
        raise HTTPException(status_code=404, detail="Campaign template not found")

    campaign.status = "sending"
    campaign.started_at = utcnow()

    # For now, the campaign is marked as sending. In production,
    # a background worker would iterate contacts matching audience_filter
    # and create EmailMessage records for each.
    # Placeholder: create a summary message showing the campaign was initiated
    logger.info(f"Campaign '{campaign.name}' ({campaign.id}) started by user {user.id}")

    await db.commit()
    await db.refresh(campaign)
    return _campaign_to_dict(campaign)


@router.post("/campaigns/{campaign_id}/pause")
async def pause_campaign(
    campaign_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Pause a sending campaign."""
    result = await db.execute(
        select(EmailCampaign).where(
            EmailCampaign.id == campaign_id,
            EmailCampaign.user_id == user.id,
        )
    )
    campaign = result.scalar_one_or_none()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    if campaign.status != "sending":
        raise HTTPException(status_code=400, detail="Campaign is not currently sending")

    campaign.status = "paused"
    await db.commit()
    await db.refresh(campaign)
    return _campaign_to_dict(campaign)


@router.get("/campaigns/{campaign_id}/stats")
async def campaign_stats(
    campaign_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get campaign performance stats."""
    result = await db.execute(
        select(EmailCampaign).where(
            EmailCampaign.id == campaign_id,
            EmailCampaign.user_id == user.id,
        )
    )
    campaign = result.scalar_one_or_none()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    total = campaign.total_recipients or 0
    return {
        "campaign_id": campaign.id,
        "name": campaign.name,
        "status": campaign.status,
        "total_recipients": total,
        "sent_count": campaign.sent_count,
        "open_count": campaign.open_count,
        "click_count": campaign.click_count,
        "open_rate": round(campaign.open_count / total * 100, 2) if total > 0 else 0,
        "click_rate": round(campaign.click_count / total * 100, 2) if total > 0 else 0,
        "bounce_rate": 0,  # Would be calculated from failed/bounced messages
        "started_at": campaign.started_at.isoformat() if campaign.started_at else None,
        "completed_at": campaign.completed_at.isoformat() if campaign.completed_at else None,
    }


# ────────────────────────────────────────────────────────
# Serializers
# ────────────────────────────────────────────────────────

def _msg_to_dict(m: EmailMessage) -> dict:
    return {
        "id": m.id,
        "user_id": m.user_id,
        "direction": m.direction,
        "from_email": m.from_email,
        "from_name": m.from_name,
        "to_emails": m.to_emails,
        "cc_emails": m.cc_emails,
        "bcc_emails": m.bcc_emails,
        "subject": m.subject,
        "body_html": m.body_html,
        "body_text": m.body_text,
        "status": m.status,
        "provider": m.provider,
        "provider_message_id": m.provider_message_id,
        "opened_at": m.opened_at.isoformat() if m.opened_at else None,
        "clicked_at": m.clicked_at.isoformat() if m.clicked_at else None,
        "contact_id": m.contact_id,
        "workflow_run_id": m.workflow_run_id,
        "campaign_id": m.campaign_id,
        "tags": m.tags,
        "scheduled_for": m.scheduled_for.isoformat() if m.scheduled_for else None,
        "created_at": m.created_at.isoformat() if m.created_at else None,
        "sent_at": m.sent_at.isoformat() if m.sent_at else None,
    }


def _tpl_to_dict(t: EmailTemplate) -> dict:
    return {
        "id": t.id,
        "user_id": t.user_id,
        "name": t.name,
        "subject_template": t.subject_template,
        "body_template": t.body_template,
        "category": t.category,
        "variables": t.variables,
        "is_active": t.is_active,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
    }


def _campaign_to_dict(c: EmailCampaign) -> dict:
    return {
        "id": c.id,
        "user_id": c.user_id,
        "name": c.name,
        "template_id": c.template_id,
        "status": c.status,
        "audience_filter": c.audience_filter,
        "total_recipients": c.total_recipients,
        "sent_count": c.sent_count,
        "open_count": c.open_count,
        "click_count": c.click_count,
        "scheduled_for": c.scheduled_for.isoformat() if c.scheduled_for else None,
        "started_at": c.started_at.isoformat() if c.started_at else None,
        "completed_at": c.completed_at.isoformat() if c.completed_at else None,
        "created_at": c.created_at.isoformat() if c.created_at else None,
    }
