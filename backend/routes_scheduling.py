"""Scheduling / Calendar module — Calendly-like booking system."""

import logging
import re
import uuid
from datetime import datetime, timezone, timedelta, date, time
from fastapi import APIRouter, Depends, HTTPException, Query

logger = logging.getLogger(__name__)
from fastapi.responses import HTMLResponse
from sqlalchemy import select, func, and_
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import (
    User, SchedulingPage, Booking, CrmContact, CrmActivity,
    Workflow, WorkflowRun, new_id, utcnow,
)
from auth import get_current_user

router = APIRouter(prefix="/api/scheduling", tags=["scheduling"])

# ── Validation constants ──
MAX_NAME_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 2000
MAX_MESSAGE_LENGTH = 2000
MAX_CUSTOM_FIELDS = 20
MIN_DURATION = 5
MAX_DURATION = 480
MIN_BUFFER = 0
MAX_BUFFER = 120
MIN_DAYS_AHEAD = 1
MAX_DAYS_AHEAD = 365
VALID_DAYS = {"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"}
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
VALID_BOOKING_STATUSES = {"confirmed", "pending", "cancelled", "rescheduled", "no_show"}


# ────────────────────────────────────────────────────────
#  Helper: slugify
# ────────────────────────────────────────────────────────

def _make_slug(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug[:80] + "-" + uuid.uuid4().hex[:6]


# ────────────────────────────────────────────────────────
#  Helper: compute available time slots for a date
# ────────────────────────────────────────────────────────

def _compute_slots(
    page: SchedulingPage,
    target_date: date,
    existing_bookings: list[Booking],
) -> list[dict]:
    """Return list of {start, end} ISO strings for available slots on target_date."""
    day_name = target_date.strftime("%A").lower()  # monday, tuesday, etc.
    available = page.available_hours or {}
    day_windows = available.get(day_name, [])
    if not day_windows:
        return []

    duration = timedelta(minutes=page.duration_minutes)
    buffer = timedelta(minutes=page.buffer_minutes)
    now_utc = datetime.now(timezone.utc)

    # Build list of booked intervals (start, end) in naive datetime for comparison
    booked = []
    for b in existing_bookings:
        if b.status in ("confirmed", "rescheduled"):
            booked.append((b.start_time, b.end_time))

    slots = []
    for window in day_windows:
        start_parts = window.get("start", "09:00").split(":")
        end_parts = window.get("end", "17:00").split(":")
        try:
            window_start = datetime.combine(target_date, time(int(start_parts[0]), int(start_parts[1])), tzinfo=timezone.utc)
            window_end = datetime.combine(target_date, time(int(end_parts[0]), int(end_parts[1])), tzinfo=timezone.utc)
        except (ValueError, IndexError):
            continue  # Skip malformed availability windows

        cursor = window_start
        while cursor + duration <= window_end:
            slot_start = cursor
            slot_end = cursor + duration

            # Check if slot is in the past
            if slot_start < now_utc:
                cursor = cursor + duration + buffer
                continue

            # Check overlap with existing bookings
            conflict = False
            for bs, be in booked:
                # Also account for buffer around existing bookings
                if slot_start < be + buffer and slot_end + buffer > bs:
                    conflict = True
                    break

            if not conflict:
                slots.append({
                    "start": slot_start.isoformat(),
                    "end": slot_end.isoformat(),
                })

            cursor = cursor + duration + buffer

    return slots


def _serialize_page(page: SchedulingPage, booking_count: int = 0) -> dict:
    return {
        "id": page.id,
        "user_id": page.user_id,
        "name": page.name,
        "slug": page.slug,
        "description": page.description,
        "duration_minutes": page.duration_minutes,
        "available_hours": page.available_hours,
        "timezone": page.timezone,
        "buffer_minutes": page.buffer_minutes,
        "max_days_ahead": page.max_days_ahead,
        "primary_color": page.primary_color,
        "welcome_message": page.welcome_message,
        "confirmation_message": page.confirmation_message,
        "is_active": page.is_active,
        "embed_id": page.embed_id,
        "connected_workflow_id": page.connected_workflow_id,
        "connected_calendar_integration_id": page.connected_calendar_integration_id,
        "custom_fields": page.custom_fields,
        "booking_count": booking_count,
        "created_at": page.created_at.isoformat() if page.created_at else None,
        "updated_at": page.updated_at.isoformat() if page.updated_at else None,
    }


def _serialize_booking(b: Booking) -> dict:
    return {
        "id": b.id,
        "scheduling_page_id": b.scheduling_page_id,
        "booker_name": b.booker_name,
        "booker_email": b.booker_email,
        "booker_phone": b.booker_phone,
        "start_time": b.start_time.isoformat() if b.start_time else None,
        "end_time": b.end_time.isoformat() if b.end_time else None,
        "status": b.status,
        "notes": b.notes,
        "custom_field_values": b.custom_field_values,
        "contact_id": b.contact_id,
        "meeting_url": b.meeting_url,
        "cancellation_reason": b.cancellation_reason,
        "created_at": b.created_at.isoformat() if b.created_at else None,
        "updated_at": b.updated_at.isoformat() if b.updated_at else None,
    }


# ────────────────────────────────────────────────────────
#  Authenticated: Scheduling Pages CRUD
# ────────────────────────────────────────────────────────

@router.post("/pages")
async def create_scheduling_page(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = req.get("name", "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Name must be under {MAX_NAME_LENGTH} characters")

    description = (req.get("description") or "").strip()
    if len(description) > MAX_DESCRIPTION_LENGTH:
        raise HTTPException(status_code=400, detail=f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")

    duration = req.get("duration_minutes", 30)
    if not isinstance(duration, int) or duration < MIN_DURATION or duration > MAX_DURATION:
        raise HTTPException(status_code=400, detail=f"Duration must be between {MIN_DURATION} and {MAX_DURATION} minutes")

    buffer = req.get("buffer_minutes", 15)
    if not isinstance(buffer, int) or buffer < MIN_BUFFER or buffer > MAX_BUFFER:
        raise HTTPException(status_code=400, detail=f"Buffer must be between {MIN_BUFFER} and {MAX_BUFFER} minutes")

    max_days = req.get("max_days_ahead", 30)
    if not isinstance(max_days, int) or max_days < MIN_DAYS_AHEAD or max_days > MAX_DAYS_AHEAD:
        raise HTTPException(status_code=400, detail=f"Max days ahead must be between {MIN_DAYS_AHEAD} and {MAX_DAYS_AHEAD}")

    primary_color = req.get("primary_color", "#7C3AED")
    if primary_color and not _HEX_COLOR_RE.match(primary_color):
        raise HTTPException(status_code=400, detail="primary_color must be a valid hex color (e.g. #7C3AED)")

    welcome_msg = (req.get("welcome_message") or "").strip()
    if len(welcome_msg) > MAX_MESSAGE_LENGTH:
        raise HTTPException(status_code=400, detail=f"Welcome message must be under {MAX_MESSAGE_LENGTH} characters")

    confirmation_msg = (req.get("confirmation_message") or "Your meeting has been booked!").strip()
    if len(confirmation_msg) > MAX_MESSAGE_LENGTH:
        raise HTTPException(status_code=400, detail=f"Confirmation message must be under {MAX_MESSAGE_LENGTH} characters")

    custom_fields = req.get("custom_fields", [])
    if not isinstance(custom_fields, list):
        raise HTTPException(status_code=400, detail="custom_fields must be a list")
    if len(custom_fields) > MAX_CUSTOM_FIELDS:
        raise HTTPException(status_code=400, detail=f"Max {MAX_CUSTOM_FIELDS} custom fields")

    slug = req.get("slug") or _make_slug(name)
    # Ensure slug uniqueness
    existing = await db.execute(select(SchedulingPage).where(SchedulingPage.slug == slug))
    if existing.scalar_one_or_none():
        slug = slug + "-" + uuid.uuid4().hex[:6]

    page = SchedulingPage(
        user_id=user.id,
        name=name,
        slug=slug,
        description=description,
        duration_minutes=duration,
        available_hours=req.get("available_hours", {
            "monday": [{"start": "09:00", "end": "17:00"}],
            "tuesday": [{"start": "09:00", "end": "17:00"}],
            "wednesday": [{"start": "09:00", "end": "17:00"}],
            "thursday": [{"start": "09:00", "end": "17:00"}],
            "friday": [{"start": "09:00", "end": "17:00"}],
        }),
        timezone=req.get("timezone", "America/Los_Angeles"),
        buffer_minutes=buffer,
        max_days_ahead=max_days,
        primary_color=primary_color,
        welcome_message=welcome_msg,
        confirmation_message=confirmation_msg,
        connected_workflow_id=req.get("connected_workflow_id"),
        connected_calendar_integration_id=req.get("connected_calendar_integration_id"),
        custom_fields=custom_fields,
    )
    db.add(page)
    await db.commit()
    await db.refresh(page)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="created", resource_type="scheduling_page", resource_id=page.id, resource_name=page.name)
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for scheduling page creation %s", page.id, exc_info=True)

    return _serialize_page(page)


@router.get("/pages")
async def list_scheduling_pages(
    search: str | None = Query(None, description="Search by page name or description"),
    is_active: bool | None = Query(None, description="Filter by active status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(SchedulingPage).where(SchedulingPage.user_id == user.id)
    count_q = select(func.count(SchedulingPage.id)).where(SchedulingPage.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        search_filter = SchedulingPage.name.ilike(pattern) | SchedulingPage.description.ilike(pattern)
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)
    if is_active is not None:
        q = q.where(SchedulingPage.is_active == is_active)
        count_q = count_q.where(SchedulingPage.is_active == is_active)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(q.order_by(SchedulingPage.updated_at.desc()).limit(limit).offset(offset))
    pages = result.scalars().all()

    # Batch booking counts in a single query instead of N+1
    page_ids = [p.id for p in pages]
    booking_counts: dict[str, int] = {}
    if page_ids:
        bc_result = await db.execute(
            select(Booking.scheduling_page_id, func.count(Booking.id))
            .where(Booking.scheduling_page_id.in_(page_ids))
            .group_by(Booking.scheduling_page_id)
        )
        booking_counts = dict(bc_result.all())

    out = []
    for page in pages:
        out.append(_serialize_page(page, booking_counts.get(page.id, 0)))
    return {"pages": out, "total": total}


# ── Bulk delete scheduling pages (must be before /pages/{page_id}) ──
@router.post("/pages/bulk-delete")
async def bulk_delete_scheduling_pages(
    payload: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ids = payload.get("ids")
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(400, "ids must be a non-empty list")
    if len(ids) > 100:
        raise HTTPException(400, "Maximum 100 pages per bulk delete")
    if not all(isinstance(i, str) for i in ids):
        raise HTTPException(400, "All ids must be strings")

    result = await db.execute(
        select(SchedulingPage)
        .where(SchedulingPage.id.in_(ids), SchedulingPage.user_id == user.id)
    )
    pages = result.scalars().all()
    deleted = []
    for page in pages:
        # Delete associated bookings first
        await db.execute(
            select(Booking).where(Booking.scheduling_page_id == page.id)
        )
        bookings = (await db.execute(
            select(Booking).where(Booking.scheduling_page_id == page.id)
        )).scalars().all()
        for b in bookings:
            await db.delete(b)
        await db.delete(page)
        deleted.append(page.id)
    await db.commit()
    logger.info("User %s bulk-deleted %d scheduling pages", user.id, len(deleted))
    return {"deleted": deleted, "count": len(deleted)}


@router.get("/pages/{page_id}")
async def get_scheduling_page(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.id == page_id, SchedulingPage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")

    # Get upcoming bookings
    now = datetime.now(timezone.utc)
    bookings_result = await db.execute(
        select(Booking).where(
            Booking.scheduling_page_id == page.id,
            Booking.start_time >= now,
            Booking.status.in_(["confirmed", "rescheduled"]),
        ).order_by(Booking.start_time.asc()).limit(20)
    )
    upcoming = bookings_result.scalars().all()

    data = _serialize_page(page)
    data["upcoming_bookings"] = [_serialize_booking(b) for b in upcoming]
    return data


@router.put("/pages/{page_id}")
async def update_scheduling_page(
    page_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.id == page_id, SchedulingPage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")

    # Validate individual fields before applying
    if "name" in req:
        n = (req["name"] or "").strip()
        if not n:
            raise HTTPException(status_code=400, detail="Name is required")
        if len(n) > MAX_NAME_LENGTH:
            raise HTTPException(status_code=400, detail=f"Name must be under {MAX_NAME_LENGTH} characters")
        req["name"] = n
    if "description" in req:
        d = (req["description"] or "").strip()
        if len(d) > MAX_DESCRIPTION_LENGTH:
            raise HTTPException(status_code=400, detail=f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")
        req["description"] = d
    if "duration_minutes" in req:
        dur = req["duration_minutes"]
        if not isinstance(dur, int) or dur < MIN_DURATION or dur > MAX_DURATION:
            raise HTTPException(status_code=400, detail=f"Duration must be between {MIN_DURATION} and {MAX_DURATION} minutes")
    if "buffer_minutes" in req:
        buf = req["buffer_minutes"]
        if not isinstance(buf, int) or buf < MIN_BUFFER or buf > MAX_BUFFER:
            raise HTTPException(status_code=400, detail=f"Buffer must be between {MIN_BUFFER} and {MAX_BUFFER} minutes")
    if "max_days_ahead" in req:
        md = req["max_days_ahead"]
        if not isinstance(md, int) or md < MIN_DAYS_AHEAD or md > MAX_DAYS_AHEAD:
            raise HTTPException(status_code=400, detail=f"Max days ahead must be between {MIN_DAYS_AHEAD} and {MAX_DAYS_AHEAD}")
    if "primary_color" in req and req["primary_color"] and not _HEX_COLOR_RE.match(req["primary_color"]):
        raise HTTPException(status_code=400, detail="primary_color must be a valid hex color (e.g. #7C3AED)")
    if "welcome_message" in req and len((req["welcome_message"] or "")) > MAX_MESSAGE_LENGTH:
        raise HTTPException(status_code=400, detail=f"Welcome message must be under {MAX_MESSAGE_LENGTH} characters")
    if "confirmation_message" in req and len((req["confirmation_message"] or "")) > MAX_MESSAGE_LENGTH:
        raise HTTPException(status_code=400, detail=f"Confirmation message must be under {MAX_MESSAGE_LENGTH} characters")
    if "custom_fields" in req:
        if not isinstance(req["custom_fields"], list):
            raise HTTPException(status_code=400, detail="custom_fields must be a list")
        if len(req["custom_fields"]) > MAX_CUSTOM_FIELDS:
            raise HTTPException(status_code=400, detail=f"Max {MAX_CUSTOM_FIELDS} custom fields")

    allowed = {
        "name", "description", "duration_minutes", "available_hours", "timezone",
        "buffer_minutes", "max_days_ahead", "primary_color", "welcome_message",
        "confirmation_message", "is_active", "connected_workflow_id",
        "connected_calendar_integration_id", "custom_fields",
    }
    for key, value in req.items():
        if key in allowed:
            setattr(page, key, value)

    await db.commit()
    await db.refresh(page)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated", resource_type="scheduling_page", resource_id=page.id, resource_name=page.name)
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for scheduling page update %s", page.id, exc_info=True)

    return _serialize_page(page)


@router.delete("/pages/{page_id}")
async def delete_scheduling_page(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.id == page_id, SchedulingPage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")

    page_name = page.name
    page_id_val = page.id
    await db.delete(page)
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="deleted", resource_type="scheduling_page", resource_id=page_id_val, resource_name=page_name)
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for scheduling page deletion %s", page_id_val, exc_info=True)

    return {"message": "Deleted"}


@router.post("/pages/{page_id}/duplicate")
async def duplicate_scheduling_page(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Duplicate a scheduling page with all settings (bookings are not copied)."""
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.id == page_id, SchedulingPage.user_id == user.id)
    )
    original = result.scalar_one_or_none()
    if not original:
        raise HTTPException(status_code=404, detail="Scheduling page not found")

    new_page = SchedulingPage(
        id=new_id(),
        user_id=user.id,
        name=f"{original.name} (Copy)",
        slug=f"{original.slug}-copy-{new_id()[:6]}",
        description=original.description,
        duration_minutes=original.duration_minutes,
        available_hours=original.available_hours,
        timezone=original.timezone,
        buffer_minutes=original.buffer_minutes,
        max_days_ahead=original.max_days_ahead,
        primary_color=original.primary_color,
        welcome_message=original.welcome_message,
        confirmation_message=original.confirmation_message,
        is_active=False,
        connected_workflow_id=original.connected_workflow_id,
        connected_calendar_integration_id=original.connected_calendar_integration_id,
        custom_fields=original.custom_fields,
    )
    db.add(new_page)
    await db.commit()
    await db.refresh(new_page)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="duplicated", resource_type="scheduling_page", resource_id=new_page.id, resource_name=new_page.name)
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for scheduling page duplication %s", new_page.id, exc_info=True)

    return _serialize_page(new_page)


@router.get("/bookings")
async def list_all_bookings(
    search: str | None = Query(None, description="Search by guest name or email"),
    status: str | None = Query(None, description="Filter by status: confirmed, pending, cancelled"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all bookings across all scheduling pages owned by the user.

    Returns { "bookings": [...], "total": N } for pagination support.
    """
    # Validate status filter
    VALID_BOOKING_STATUSES = {"confirmed", "pending", "cancelled"}
    if status and status not in VALID_BOOKING_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status '{status}'. Must be one of: {', '.join(sorted(VALID_BOOKING_STATUSES))}",
        )

    # Validate search length
    if search and len(search) > 200:
        raise HTTPException(status_code=400, detail="Search query too long (max 200 characters)")

    # Get user's page IDs
    pages_result = await db.execute(
        select(SchedulingPage.id).where(SchedulingPage.user_id == user.id)
    )
    page_ids = [r[0] for r in pages_result.all()]
    if not page_ids:
        return {"bookings": [], "total": 0}

    base_filter = Booking.scheduling_page_id.in_(page_ids)
    q = select(Booking).where(base_filter)
    count_q = select(func.count(Booking.id)).where(base_filter)

    if status:
        q = q.where(Booking.status == status)
        count_q = count_q.where(Booking.status == status)
    if search:
        pattern = f"%{search}%"
        search_filter = Booking.guest_name.ilike(pattern) | Booking.guest_email.ilike(pattern)
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(Booking.start_time.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    return {"bookings": [_serialize_booking(b) for b in result.scalars().all()], "total": total}


@router.get("/pages/{page_id}/bookings")
async def list_page_bookings(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    status: str | None = Query(None),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    # Verify ownership
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.id == page_id, SchedulingPage.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Scheduling page not found")

    base_filter = Booking.scheduling_page_id == page_id
    q = select(Booking).where(base_filter)
    count_q = select(func.count(Booking.id)).where(base_filter)
    if status:
        q = q.where(Booking.status == status)
        count_q = count_q.where(Booking.status == status)
    if start_date:
        try:
            sd = datetime.fromisoformat(start_date)
            q = q.where(Booking.start_time >= sd)
            count_q = count_q.where(Booking.start_time >= sd)
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Invalid start_date format: '{start_date}'. Use ISO 8601 format (e.g. 2024-01-15 or 2024-01-15T09:00:00).")
    if end_date:
        try:
            ed = datetime.fromisoformat(end_date)
            q = q.where(Booking.start_time <= ed)
            count_q = count_q.where(Booking.start_time <= ed)
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Invalid end_date format: '{end_date}'. Use ISO 8601 format (e.g. 2024-01-15 or 2024-01-15T17:00:00).")

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(Booking.start_time.desc()).offset(offset).limit(limit)
    bookings_result = await db.execute(q)
    bookings = bookings_result.scalars().all()
    return {"bookings": [_serialize_booking(b) for b in bookings], "total": total}


@router.get("/pages/{page_id}/availability")
async def get_page_availability(
    page_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    start_date: str = Query(...),
    end_date: str = Query(...),
):
    """Return available slots for a date range (authenticated)."""
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.id == page_id, SchedulingPage.user_id == user.id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")

    try:
        sd = date.fromisoformat(start_date)
        ed = date.fromisoformat(end_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD.")

    # Get bookings in range
    bookings_result = await db.execute(
        select(Booking).where(
            Booking.scheduling_page_id == page.id,
            Booking.start_time >= datetime.combine(sd, time.min),
            Booking.start_time <= datetime.combine(ed, time.max),
        )
    )
    existing = bookings_result.scalars().all()

    availability = {}
    current = sd
    while current <= ed:
        day_bookings = [
            b for b in existing
            if b.start_time.date() == current
        ]
        slots = _compute_slots(page, current, day_bookings)
        if slots:
            availability[current.isoformat()] = slots
        current += timedelta(days=1)

    return {"availability": availability}


# ────────────────────────────────────────────────────────
#  Public: Booking endpoints (no auth)
# ────────────────────────────────────────────────────────

@router.get("/book/{slug}")
async def get_public_scheduling_page(
    slug: str,
    db: AsyncSession = Depends(get_db),
):
    """Return scheduling page config for public booking page."""
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.slug == slug)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")
    if not page.is_active:
        raise HTTPException(status_code=403, detail="This scheduling page is currently inactive")

    return {
        "name": page.name,
        "slug": page.slug,
        "description": page.description,
        "duration_minutes": page.duration_minutes,
        "timezone": page.timezone,
        "max_days_ahead": page.max_days_ahead,
        "primary_color": page.primary_color,
        "welcome_message": page.welcome_message,
        "custom_fields": page.custom_fields,
        "available_hours": page.available_hours,
    }


@router.get("/book/{slug}/slots")
async def get_public_slots(
    slug: str,
    db: AsyncSession = Depends(get_db),
    date_str: str = Query(..., alias="date"),
):
    """Get available time slots for a specific date (public)."""
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.slug == slug)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")
    if not page.is_active:
        raise HTTPException(status_code=403, detail="This scheduling page is currently inactive")

    try:
        target_date = date.fromisoformat(date_str)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD.")

    # Check max_days_ahead (use UTC date for consistency)
    today = datetime.now(timezone.utc).date()
    if target_date < today:
        raise HTTPException(status_code=400, detail="Cannot book in the past")
    if (target_date - today).days > page.max_days_ahead:
        raise HTTPException(status_code=400, detail=f"Cannot book more than {page.max_days_ahead} days ahead")

    # Get existing bookings for that date
    bookings_result = await db.execute(
        select(Booking).where(
            Booking.scheduling_page_id == page.id,
            Booking.start_time >= datetime.combine(target_date, time.min),
            Booking.start_time <= datetime.combine(target_date, time.max),
        )
    )
    existing = bookings_result.scalars().all()

    slots = _compute_slots(page, target_date, existing)
    return {"date": date_str, "slots": slots}


@router.post("/book/{slug}")
async def create_public_booking(
    slug: str,
    req: dict,
    db: AsyncSession = Depends(get_db),
):
    """Create a booking on a scheduling page (public, no auth)."""
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.slug == slug)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")
    if not page.is_active:
        raise HTTPException(status_code=403, detail="This scheduling page is currently inactive")

    name = req.get("name", "").strip()
    email = req.get("email", "").strip()
    if not name or not email:
        raise HTTPException(status_code=400, detail="Name and email are required")

    start_time_str = req.get("start_time", "")
    if not start_time_str:
        raise HTTPException(status_code=400, detail="start_time is required")

    try:
        start_time = datetime.fromisoformat(start_time_str)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid start_time format")

    end_time = start_time + timedelta(minutes=page.duration_minutes)

    # Check the slot is still available (no overlapping confirmed bookings)
    overlap_result = await db.execute(
        select(Booking).where(
            Booking.scheduling_page_id == page.id,
            Booking.status.in_(["confirmed", "rescheduled"]),
            Booking.start_time < end_time,
            Booking.end_time > start_time,
        )
    )
    if overlap_result.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="This time slot is no longer available")

    # Generate meeting URL
    meeting_id = uuid.uuid4().hex[:10]
    meeting_url = f"/meet/{meeting_id}"

    # Auto-create or link CRM contact
    contact_id = None
    try:
        contact_result = await db.execute(
            select(CrmContact).where(
                CrmContact.user_id == page.user_id,
                CrmContact.email == email,
            )
        )
        contact = contact_result.scalar_one_or_none()
        if not contact:
            contact = CrmContact(
                user_id=page.user_id,
                first_name=name.split(" ")[0] if name else "",
                last_name=" ".join(name.split(" ")[1:]) if " " in name else "",
                email=email,
                phone=req.get("phone", ""),
                source="scheduling",
                source_id=page.id,
            )
            db.add(contact)
            await db.flush()
        contact_id = contact.id
    except Exception:
        logger.warning("Failed to create/find CRM contact for booking by %s", email, exc_info=True)

    booking = Booking(
        scheduling_page_id=page.id,
        booker_name=name,
        booker_email=email,
        booker_phone=req.get("phone", ""),
        start_time=start_time,
        end_time=end_time,
        notes=req.get("notes", ""),
        custom_field_values=req.get("custom_fields", {}),
        contact_id=contact_id,
        meeting_url=meeting_url,
    )
    db.add(booking)
    await db.commit()
    await db.refresh(booking)

    # Log CRM activity
    if contact_id:
        try:
            activity = CrmActivity(
                user_id=page.user_id,
                contact_id=contact_id,
                type="meeting",
                subject=f"Meeting booked: {page.name}",
                body=f"Booked via scheduling page '{page.name}' for {start_time.isoformat()}",
                metadata={"booking_id": booking.id, "scheduling_page_id": page.id},
            )
            db.add(activity)
            await db.commit()
        except Exception:
            logger.warning("Failed to create CRM activity for booking %s", booking.id, exc_info=True)

    # Trigger connected workflow if set
    if page.connected_workflow_id:
        try:
            wf_result = await db.execute(
                select(Workflow).where(Workflow.id == page.connected_workflow_id)
            )
            wf = wf_result.scalar_one_or_none()
            if wf and wf.is_active:
                import asyncio
                from engine import execute_workflow
                run = WorkflowRun(
                    id=new_id(),
                    workflow_id=wf.id,
                    status="running",
                    input_data={
                        "trigger": "scheduling",
                        "booking_id": booking.id,
                        "booker_name": name,
                        "booker_email": email,
                        "start_time": start_time.isoformat(),
                        "end_time": end_time.isoformat(),
                        "scheduling_page": page.name,
                    },
                    triggered_by="scheduling",
                )
                db.add(run)
                await db.commit()

                async def _run_workflow(rid: str):
                    from database import async_session
                    async with async_session() as session:
                        await execute_workflow(rid, session)
                asyncio.create_task(_run_workflow(run.id))
        except Exception:
            logger.warning("Failed to trigger connected workflow for booking on page %s", page.id, exc_info=True)

    return {
        **_serialize_booking(booking),
        "confirmation_message": page.confirmation_message,
    }


# ────────────────────────────────────────────────────────
#  Booking management (authenticated)
# ────────────────────────────────────────────────────────

@router.put("/bookings/{booking_id}/cancel")
async def cancel_booking(
    booking_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Booking).join(SchedulingPage).where(
            Booking.id == booking_id,
            SchedulingPage.user_id == user.id,
        )
    )
    booking = result.scalar_one_or_none()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")

    booking.status = "cancelled"
    booking.cancellation_reason = req.get("reason", "")
    await db.commit()
    await db.refresh(booking)
    return _serialize_booking(booking)


@router.put("/bookings/{booking_id}/reschedule")
async def reschedule_booking(
    booking_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Booking).join(SchedulingPage).where(
            Booking.id == booking_id,
            SchedulingPage.user_id == user.id,
        )
    )
    booking = result.scalar_one_or_none()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")

    new_start_str = req.get("start_time", "")
    if not new_start_str:
        raise HTTPException(status_code=400, detail="start_time is required")

    try:
        new_start = datetime.fromisoformat(new_start_str)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid start_time format")

    # Load scheduling page to get duration
    page_result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.id == booking.scheduling_page_id)
    )
    page = page_result.scalar_one_or_none()
    duration = page.duration_minutes if page else 30

    new_end = new_start + timedelta(minutes=duration)

    # Check for conflicts
    overlap_result = await db.execute(
        select(Booking).where(
            Booking.scheduling_page_id == booking.scheduling_page_id,
            Booking.id != booking.id,
            Booking.status.in_(["confirmed", "rescheduled"]),
            Booking.start_time < new_end,
            Booking.end_time > new_start,
        )
    )
    if overlap_result.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="New time slot is not available")

    booking.start_time = new_start
    booking.end_time = new_end
    booking.status = "rescheduled"
    await db.commit()
    await db.refresh(booking)
    return _serialize_booking(booking)


@router.put("/bookings/{booking_id}/complete")
async def complete_booking(
    booking_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Booking).join(SchedulingPage).where(
            Booking.id == booking_id,
            SchedulingPage.user_id == user.id,
        )
    )
    booking = result.scalar_one_or_none()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")

    booking.status = "completed"
    await db.commit()
    await db.refresh(booking)
    return _serialize_booking(booking)


# ────────────────────────────────────────────────────────
#  Embed: scheduling widget
# ────────────────────────────────────────────────────────

@router.get("/embed/{embed_id}", response_class=HTMLResponse)
async def get_scheduling_embed(
    embed_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Return embeddable HTML widget for a scheduling page."""
    result = await db.execute(
        select(SchedulingPage).where(SchedulingPage.embed_id == embed_id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Scheduling page not found")
    if not page.is_active:
        raise HTTPException(status_code=403, detail="Scheduling page is inactive")

    primary = page.primary_color or "#7C3AED"
    name = page.name or "Book a Meeting"
    welcome = page.welcome_message or f"Schedule a {page.duration_minutes}-minute meeting"
    slug = page.slug

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{name} — Book a Meeting</title>
    <style>
        * {{ margin: 0; padding: 0; box-sizing: border-box; }}
        body {{
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: #f9fafb;
            color: #111827;
        }}
        .container {{
            max-width: 600px;
            margin: 40px auto;
            padding: 32px;
            background: white;
            border-radius: 16px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        }}
        h1 {{
            font-size: 24px;
            font-weight: 700;
            margin-bottom: 8px;
            color: {primary};
        }}
        .welcome {{ color: #6b7280; margin-bottom: 24px; }}
        .duration {{ display: inline-block; background: #f3f4f6; padding: 4px 12px; border-radius: 20px; font-size: 14px; margin-bottom: 20px; }}
        label {{ display: block; font-weight: 600; margin-top: 16px; margin-bottom: 4px; font-size: 14px; }}
        input, textarea {{ width: 100%; padding: 10px 12px; border: 1px solid #d1d5db; border-radius: 8px; font-size: 14px; }}
        input:focus, textarea:focus {{ outline: none; border-color: {primary}; box-shadow: 0 0 0 3px {primary}33; }}
        .slots {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; margin-top: 8px; }}
        .slot {{
            padding: 10px;
            border: 2px solid #e5e7eb;
            border-radius: 8px;
            text-align: center;
            cursor: pointer;
            font-size: 14px;
            transition: all 0.15s;
        }}
        .slot:hover {{ border-color: {primary}; background: {primary}11; }}
        .slot.selected {{ border-color: {primary}; background: {primary}; color: white; }}
        .btn {{
            display: block;
            width: 100%;
            margin-top: 24px;
            padding: 12px;
            background: {primary};
            color: white;
            border: none;
            border-radius: 8px;
            font-size: 16px;
            font-weight: 600;
            cursor: pointer;
        }}
        .btn:hover {{ opacity: 0.9; }}
        .btn:disabled {{ opacity: 0.5; cursor: not-allowed; }}
        .success {{ text-align: center; padding: 40px 0; }}
        .success h2 {{ color: #059669; margin-bottom: 8px; }}
        #loading {{ text-align: center; padding: 20px; color: #6b7280; }}
    </style>
</head>
<body>
<div class="container" id="app">
    <h1>{name}</h1>
    <p class="welcome">{welcome}</p>
    <span class="duration">{page.duration_minutes} min</span>

    <label for="date">Select a date</label>
    <input type="date" id="date" min="" />

    <div id="slots-container" style="display:none;">
        <label>Available times</label>
        <div class="slots" id="slots"></div>
    </div>

    <div id="form-container" style="display:none;">
        <label for="bname">Your name *</label>
        <input type="text" id="bname" placeholder="Jane Smith" required />

        <label for="bemail">Email *</label>
        <input type="email" id="bemail" placeholder="jane@example.com" required />

        <label for="bphone">Phone</label>
        <input type="tel" id="bphone" placeholder="+1 (555) 000-0000" />

        <label for="bnotes">Notes</label>
        <textarea id="bnotes" rows="3" placeholder="Anything you'd like us to know..."></textarea>

        <button class="btn" id="bookBtn" onclick="submitBooking()">Book Meeting</button>
    </div>

    <div id="success" class="success" style="display:none;">
        <h2>Booked!</h2>
        <p id="confirm-msg"></p>
    </div>

    <div id="loading" style="display:none;">Loading...</div>
</div>

<script>
    const SLUG = "{slug}";
    const API_BASE = window.location.origin + "/api/scheduling";
    let selectedSlot = null;

    // Set min date to today
    const dateInput = document.getElementById("date");
    const today = new Date().toISOString().split("T")[0];
    dateInput.setAttribute("min", today);
    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + {page.max_days_ahead});
    dateInput.setAttribute("max", maxDate.toISOString().split("T")[0]);

    dateInput.addEventListener("change", async () => {{
        const d = dateInput.value;
        if (!d) return;
        document.getElementById("loading").style.display = "block";
        document.getElementById("slots-container").style.display = "none";
        document.getElementById("form-container").style.display = "none";
        selectedSlot = null;

        const res = await fetch(API_BASE + "/book/" + SLUG + "/slots?date=" + d);
        const data = await res.json();
        document.getElementById("loading").style.display = "none";

        const slotsDiv = document.getElementById("slots");
        slotsDiv.innerHTML = "";
        if (data.slots && data.slots.length > 0) {{
            data.slots.forEach(s => {{
                const el = document.createElement("div");
                el.className = "slot";
                const t = new Date(s.start);
                el.textContent = t.toLocaleTimeString([], {{hour: "2-digit", minute: "2-digit"}});
                el.dataset.start = s.start;
                el.addEventListener("click", () => {{
                    document.querySelectorAll(".slot").forEach(x => x.classList.remove("selected"));
                    el.classList.add("selected");
                    selectedSlot = s.start;
                    document.getElementById("form-container").style.display = "block";
                }});
                slotsDiv.appendChild(el);
            }});
            document.getElementById("slots-container").style.display = "block";
        }} else {{
            slotsDiv.innerHTML = "<p style='color:#6b7280;grid-column:1/-1;'>No available slots for this date.</p>";
            document.getElementById("slots-container").style.display = "block";
        }}
    }});

    async function submitBooking() {{
        if (!selectedSlot) return;
        const btn = document.getElementById("bookBtn");
        btn.disabled = true;
        btn.textContent = "Booking...";

        const body = {{
            name: document.getElementById("bname").value,
            email: document.getElementById("bemail").value,
            phone: document.getElementById("bphone").value,
            notes: document.getElementById("bnotes").value,
            start_time: selectedSlot,
        }};

        const res = await fetch(API_BASE + "/book/" + SLUG, {{
            method: "POST",
            headers: {{"Content-Type": "application/json"}},
            body: JSON.stringify(body),
        }});
        const data = await res.json();

        if (res.ok) {{
            document.getElementById("slots-container").style.display = "none";
            document.getElementById("form-container").style.display = "none";
            document.getElementById("confirm-msg").textContent = data.confirmation_message || "Your meeting has been booked!";
            document.getElementById("success").style.display = "block";
        }} else {{
            alert(data.detail || "Booking failed. Please try again.");
            btn.disabled = false;
            btn.textContent = "Book Meeting";
        }}
    }}
</script>
</body>
</html>"""
    return HTMLResponse(content=html)
