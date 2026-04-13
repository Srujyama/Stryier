from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Table, TableRecord, new_id
from auth import get_current_user
from audit_helpers import audit_log

router = APIRouter(prefix="/api/tables", tags=["tables"])

# ── Validation constants ──
MAX_NAME_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 2000
MAX_FIELDS = 100
MAX_VIEWS = 20
MAX_RECORD_DATA_KEYS = 200
MAX_SEARCH_LENGTH = 200
VALID_FIELD_TYPES = {"text", "number", "email", "url", "date", "boolean", "select"}
VALID_SORT_DIRS = {"asc", "desc"}


@router.post("/generate")
async def generate_table(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """AI generates a table configuration from a description."""
    import json
    from engine import _get_user_provider_key
    from ai_service import call_ai
    description = req.get("description", "").strip()
    if not description:
        raise HTTPException(status_code=400, detail="Description is required")

    user_api_key = await _get_user_provider_key(user.id, "claude-sonnet-4-20250514", db)

    system_prompt = """Generate a database table configuration as JSON:
{"name": "...", "description": "...", "fields": [{"id": "f1", "name": "Name", "type": "text", "required": true}, ...]}
Field types: text, number, email, url, date, boolean, select.
Return ONLY valid JSON."""

    result = await call_ai(system_prompt=system_prompt, user_message=f"Create a table for: {description}", model="claude-sonnet-4-20250514", max_tokens=1000, user_api_key=user_api_key)

    # Parse JSON from response
    text = result["text"].strip()
    if "```json" in text: text = text.split("```json")[1].split("```")[0].strip()
    elif "```" in text: text = text.split("```")[1].split("```")[0].strip()
    return json.loads(text)


# ── List tables ──
@router.get("")
async def list_tables(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    base_filter = Table.user_id == user.id
    q = select(Table).where(base_filter)
    count_q = select(func.count(Table.id)).where(base_filter)

    if search:
        if len(search) > MAX_SEARCH_LENGTH:
            raise HTTPException(status_code=400, detail=f"Search query must be under {MAX_SEARCH_LENGTH} characters")
        search_filter = Table.name.ilike(f"%{search}%") | Table.description.ilike(f"%{search}%")
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(Table.updated_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    tables = result.scalars().all()

    # Batch record counts in a single query instead of N+1
    table_ids = [t.id for t in tables]
    record_counts: dict[str, int] = {}
    if table_ids:
        rc_result = await db.execute(
            select(TableRecord.table_id, func.count(TableRecord.id))
            .where(TableRecord.table_id.in_(table_ids))
            .group_by(TableRecord.table_id)
        )
        record_counts = dict(rc_result.all())

    out = []
    for t in tables:
        out.append({
            "id": t.id,
            "name": t.name,
            "description": t.description,
            "fields": t.fields,
            "views": t.views,
            "record_count": record_counts.get(t.id, 0),
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "updated_at": t.updated_at.isoformat() if t.updated_at else None,
        })
    return {"tables": out, "total": total}


def _table_dict(t: Table, record_count: int = 0) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "description": t.description,
        "fields": t.fields,
        "views": t.views,
        "record_count": record_count,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
    }


def _record_dict(r: TableRecord) -> dict:
    return {
        "id": r.id,
        "table_id": r.table_id,
        "data": r.data,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
    }


# ── Create table ──
@router.post("")
async def create_table(
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = (req.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Table name is required")
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Table name must be under {MAX_NAME_LENGTH} characters")

    description = (req.get("description") or "").strip()
    if len(description) > MAX_DESCRIPTION_LENGTH:
        raise HTTPException(status_code=400, detail=f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")

    fields = req.get("fields", [])
    if not isinstance(fields, list):
        raise HTTPException(status_code=400, detail="'fields' must be a list")
    if len(fields) > MAX_FIELDS:
        raise HTTPException(status_code=400, detail=f"Max {MAX_FIELDS} fields per table")
    for f in fields:
        if isinstance(f, dict) and f.get("type") and f["type"] not in VALID_FIELD_TYPES:
            raise HTTPException(status_code=400, detail=f"Invalid field type '{f['type']}'. Valid: {sorted(VALID_FIELD_TYPES)}")

    views = req.get("views", [])
    if not isinstance(views, list):
        raise HTTPException(status_code=400, detail="'views' must be a list")
    if len(views) > MAX_VIEWS:
        raise HTTPException(status_code=400, detail=f"Max {MAX_VIEWS} views per table")

    t = Table(
        id=new_id(),
        user_id=user.id,
        name=name,
        description=description,
        fields=fields,
        views=views,
    )
    db.add(t)
    await db.commit()
    await db.refresh(t)
    await audit_log(db, user.id, "table_create", "table", t.id, {"name": t.name}, request)
    await db.commit()

    return _table_dict(t, 0)


# ── Get table ──
@router.get("/{table_id}")
async def get_table(
    table_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    t = result.scalar_one_or_none()
    if not t:
        raise HTTPException(status_code=404, detail="Table not found")

    count_result = await db.execute(
        select(func.count()).select_from(TableRecord).where(TableRecord.table_id == t.id)
    )
    record_count = count_result.scalar() or 0
    return _table_dict(t, record_count)


# ── Update table ──
@router.put("/{table_id}")
async def update_table(
    table_id: str,
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    t = result.scalar_one_or_none()
    if not t:
        raise HTTPException(status_code=404, detail="Table not found")

    if "name" in req:
        name = (req["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Table name is required")
        if len(name) > MAX_NAME_LENGTH:
            raise HTTPException(status_code=400, detail=f"Table name must be under {MAX_NAME_LENGTH} characters")
        req["name"] = name

    if "description" in req:
        desc = (req["description"] or "").strip()
        if len(desc) > MAX_DESCRIPTION_LENGTH:
            raise HTTPException(status_code=400, detail=f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")
        req["description"] = desc

    if "fields" in req:
        if not isinstance(req["fields"], list):
            raise HTTPException(status_code=400, detail="'fields' must be a list")
        if len(req["fields"]) > MAX_FIELDS:
            raise HTTPException(status_code=400, detail=f"Max {MAX_FIELDS} fields per table")
        for f in req["fields"]:
            if isinstance(f, dict) and f.get("type") and f["type"] not in VALID_FIELD_TYPES:
                raise HTTPException(status_code=400, detail=f"Invalid field type '{f['type']}'. Valid: {sorted(VALID_FIELD_TYPES)}")

    if "views" in req:
        if not isinstance(req["views"], list):
            raise HTTPException(status_code=400, detail="'views' must be a list")
        if len(req["views"]) > MAX_VIEWS:
            raise HTTPException(status_code=400, detail=f"Max {MAX_VIEWS} views per table")

    changed_fields = [f for f in ("name", "description", "fields", "views") if f in req]
    for field in changed_fields:
        setattr(t, field, req[field])

    await db.commit()
    await db.refresh(t)
    await audit_log(db, user.id, "table_update", "table", table_id, {"name": t.name, "changed_fields": changed_fields}, request)
    await db.commit()

    count_result = await db.execute(
        select(func.count()).select_from(TableRecord).where(TableRecord.table_id == t.id)
    )
    record_count = count_result.scalar() or 0
    return _table_dict(t, record_count)


# ── Duplicate table ──
@router.post("/{table_id}/duplicate")
async def duplicate_table(
    table_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    original = result.scalar_one_or_none()
    if not original:
        raise HTTPException(status_code=404, detail="Table not found")

    t = Table(
        id=new_id(),
        user_id=user.id,
        name=f"{original.name} (Copy)",
        description=original.description,
        fields=original.fields,
        views=original.views,
    )
    db.add(t)
    await db.commit()
    await db.refresh(t)
    await audit_log(db, user.id, "table_duplicate", "table", t.id, {"name": t.name, "source_table_id": original.id}, request)
    await db.commit()

    return _table_dict(t, 0)


# ── Delete table ──
@router.delete("/{table_id}")
async def delete_table(
    table_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    t = result.scalar_one_or_none()
    if not t:
        raise HTTPException(status_code=404, detail="Table not found")

    t_name = t.name
    t_id = t.id
    await db.delete(t)
    await db.commit()
    await audit_log(db, user.id, "table_delete", "table", t_id, {"name": t_name}, request)
    await db.commit()

    return {"message": "Deleted"}


# ── List records ──
@router.get("/{table_id}/records")
async def list_records(
    table_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    sort_field: str | None = Query(None),
    sort_dir: str | None = Query("asc"),
):
    if sort_dir and sort_dir not in VALID_SORT_DIRS:
        raise HTTPException(status_code=400, detail=f"sort_dir must be one of {sorted(VALID_SORT_DIRS)}")

    # Verify ownership
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Table not found")

    q = select(TableRecord).where(TableRecord.table_id == table_id)
    q = q.order_by(TableRecord.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    records = result.scalars().all()

    # Total count for pagination
    count_result = await db.execute(
        select(func.count()).select_from(TableRecord).where(TableRecord.table_id == table_id)
    )
    total = count_result.scalar() or 0

    return {
        "records": [_record_dict(r) for r in records],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


# ── Create record ──
@router.post("/{table_id}/records")
async def create_record(
    table_id: str,
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Table not found")

    data = req.get("data", {})
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="'data' must be an object")
    if len(data) > MAX_RECORD_DATA_KEYS:
        raise HTTPException(status_code=400, detail=f"Record data must have at most {MAX_RECORD_DATA_KEYS} keys")

    record = TableRecord(
        id=new_id(),
        table_id=table_id,
        data=data,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    await audit_log(db, user.id, "record_create", "record", record.id, {"table_id": table_id}, request)
    await db.commit()

    return _record_dict(record)


# ── Update record ──
@router.put("/{table_id}/records/{record_id}")
async def update_record(
    table_id: str,
    record_id: str,
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Verify ownership
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Table not found")

    result = await db.execute(
        select(TableRecord).where(TableRecord.id == record_id, TableRecord.table_id == table_id)
    )
    record = result.scalar_one_or_none()
    if not record:
        raise HTTPException(status_code=404, detail="Record not found")

    if "data" in req:
        if not isinstance(req["data"], dict):
            raise HTTPException(status_code=400, detail="'data' must be an object")
        # Merge new data with existing
        merged = {**(record.data or {}), **req["data"]}
        if len(merged) > MAX_RECORD_DATA_KEYS:
            raise HTTPException(status_code=400, detail=f"Record data must have at most {MAX_RECORD_DATA_KEYS} keys")
        record.data = merged

    await db.commit()
    await db.refresh(record)
    await audit_log(db, user.id, "record_update", "record", record_id, {"table_id": table_id}, request)
    await db.commit()
    return _record_dict(record)


# ── Delete record ──
@router.delete("/{table_id}/records/{record_id}")
async def delete_record(
    table_id: str,
    record_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Table not found")

    result = await db.execute(
        select(TableRecord).where(TableRecord.id == record_id, TableRecord.table_id == table_id)
    )
    record = result.scalar_one_or_none()
    if not record:
        raise HTTPException(status_code=404, detail="Record not found")

    await db.delete(record)
    await db.commit()
    await audit_log(db, user.id, "record_delete", "record", record_id, {"table_id": table_id}, request)
    await db.commit()
    return {"message": "Deleted"}


# ── Bulk create records ──
@router.post("/{table_id}/records/bulk")
async def bulk_create_records(
    table_id: str,
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Table not found")

    items = req.get("records", [])
    if not isinstance(items, list):
        raise HTTPException(status_code=400, detail="'records' must be a list")
    if len(items) > 500:
        raise HTTPException(status_code=400, detail="Max 500 records per bulk request")

    created = []
    for item in items:
        record = TableRecord(
            id=new_id(),
            table_id=table_id,
            data=item.get("data", {}) if isinstance(item, dict) else {},
        )
        db.add(record)
        created.append(record)

    await db.commit()
    for r in created:
        await db.refresh(r)

    await audit_log(db, user.id, "record_bulk_create", "record", "", {"table_id": table_id, "count": len(created)}, request)
    await db.commit()

    return {"created": len(created), "records": [_record_dict(r) for r in created]}


# ── Bulk delete records ──
@router.post("/{table_id}/records/bulk-delete")
async def bulk_delete_records(
    table_id: str,
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple records at once by providing a list of record IDs."""
    result = await db.execute(
        select(Table).where(Table.id == table_id, Table.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Table not found")

    record_ids = req.get("record_ids", [])
    if not isinstance(record_ids, list):
        raise HTTPException(status_code=400, detail="'record_ids' must be a list")
    if len(record_ids) == 0:
        raise HTTPException(status_code=400, detail="'record_ids' must not be empty")
    if len(record_ids) > 500:
        raise HTTPException(status_code=400, detail="Max 500 records per bulk delete request")

    # Validate all IDs are strings
    for rid in record_ids:
        if not isinstance(rid, str):
            raise HTTPException(status_code=400, detail="Each record_id must be a string")

    # Fetch matching records that belong to this table
    result = await db.execute(
        select(TableRecord).where(
            TableRecord.table_id == table_id,
            TableRecord.id.in_(record_ids),
        )
    )
    records = result.scalars().all()

    deleted_count = len(records)
    for r in records:
        await db.delete(r)

    await db.commit()
    await audit_log(
        db, user.id, "record_bulk_delete", "record", "",
        {"table_id": table_id, "count": deleted_count, "requested": len(record_ids)},
        request,
    )
    await db.commit()

    return {"deleted": deleted_count, "requested": len(record_ids)}
