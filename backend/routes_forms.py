import asyncio
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Form, FormSubmission, Table, TableRecord, Workflow, WorkflowRun, new_id
from auth import get_current_user

# ── Authenticated routes (user's forms) ──
router = APIRouter(prefix="/api/forms", tags=["forms"])

# ── Public routes (form submissions) ──
form_public_router = APIRouter(prefix="/api/f", tags=["forms-public"])


@router.post("/generate")
async def generate_form(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """AI generates a form configuration from a description."""
    import json
    from engine import _get_user_provider_key
    from ai_service import call_ai
    description = req.get("description", "").strip()
    if not description:
        raise HTTPException(status_code=400, detail="Description is required")

    user_api_key = await _get_user_provider_key(user.id, "claude-sonnet-4-20250514", db)

    system_prompt = """Generate a form configuration as JSON:
{"name": "...", "description": "...", "fields": [{"id": "f1", "label": "Full Name", "type": "text", "required": true, "placeholder": "Enter your name"}, ...], "submit_text": "Submit", "success_message": "Thank you!"}
Field types: text, email, number, textarea, select, checkbox, date, file, url, phone.
Return ONLY valid JSON."""

    result = await call_ai(system_prompt=system_prompt, user_message=f"Create a form for: {description}", model="claude-sonnet-4-20250514", max_tokens=1000, user_api_key=user_api_key)

    # Parse JSON from response
    text = result["text"].strip()
    if "```json" in text: text = text.split("```json")[1].split("```")[0].strip()
    elif "```" in text: text = text.split("```")[1].split("```")[0].strip()
    return json.loads(text)


# ────────────────────────────────────────────────────────
# Authenticated endpoints
# ────────────────────────────────────────────────────────

@router.get("")
async def list_forms(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = (
        select(Form)
        .where(Form.user_id == user.id)
        .order_by(Form.updated_at.desc())
    )
    result = await db.execute(q)
    forms = result.scalars().all()
    return [
        {
            "id": f.id,
            "name": f.name,
            "description": f.description,
            "slug": f.slug,
            "is_active": f.is_active,
            "submission_count": f.submission_count,
            "fields": f.fields,
            "primary_color": f.primary_color,
            "submit_text": f.submit_text,
            "success_message": f.success_message,
            "connected_table_id": f.connected_table_id,
            "connected_workflow_id": f.connected_workflow_id,
            "created_at": f.created_at.isoformat() if f.created_at else None,
            "updated_at": f.updated_at.isoformat() if f.updated_at else None,
        }
        for f in forms
    ]


@router.post("")
async def create_form(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    form = Form(
        user_id=user.id,
        name=req.get("name", "Untitled Form"),
        description=req.get("description", ""),
        fields=req.get("fields", []),
    )
    db.add(form)
    await db.commit()
    await db.refresh(form)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="created", resource_type="form", resource_id=form.id, resource_name=form.name)
        await db.commit()
    except Exception:
        pass

    return {
        "id": form.id,
        "name": form.name,
        "description": form.description,
        "slug": form.slug,
        "is_active": form.is_active,
        "submission_count": form.submission_count,
        "fields": form.fields,
        "primary_color": form.primary_color,
        "submit_text": form.submit_text,
        "success_message": form.success_message,
        "connected_table_id": form.connected_table_id,
        "connected_workflow_id": form.connected_workflow_id,
        "created_at": form.created_at.isoformat() if form.created_at else None,
        "updated_at": form.updated_at.isoformat() if form.updated_at else None,
    }


@router.get("/{form_id}")
async def get_form(
    form_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Form).where(Form.id == form_id, Form.user_id == user.id)
    )
    form = result.scalar_one_or_none()
    if not form:
        raise HTTPException(status_code=404, detail="Form not found")

    # Count submissions
    count_result = await db.execute(
        select(func.count()).select_from(FormSubmission).where(FormSubmission.form_id == form_id)
    )
    submission_count = count_result.scalar() or 0

    return {
        "id": form.id,
        "name": form.name,
        "description": form.description,
        "slug": form.slug,
        "is_active": form.is_active,
        "submission_count": submission_count,
        "fields": form.fields,
        "primary_color": form.primary_color,
        "submit_text": form.submit_text,
        "success_message": form.success_message,
        "connected_table_id": form.connected_table_id,
        "connected_workflow_id": form.connected_workflow_id,
        "created_at": form.created_at.isoformat() if form.created_at else None,
        "updated_at": form.updated_at.isoformat() if form.updated_at else None,
    }


@router.put("/{form_id}")
async def update_form(
    form_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Form).where(Form.id == form_id, Form.user_id == user.id)
    )
    form = result.scalar_one_or_none()
    if not form:
        raise HTTPException(status_code=404, detail="Form not found")

    allowed_fields = {
        "name", "description", "fields", "primary_color", "submit_text",
        "success_message", "connected_table_id", "connected_workflow_id", "is_active",
    }
    for key, value in req.items():
        if key in allowed_fields:
            setattr(form, key, value)

    await db.commit()
    await db.refresh(form)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated", resource_type="form", resource_id=form.id, resource_name=form.name)
        await db.commit()
    except Exception:
        pass

    return {
        "id": form.id,
        "name": form.name,
        "description": form.description,
        "slug": form.slug,
        "is_active": form.is_active,
        "submission_count": form.submission_count,
        "fields": form.fields,
        "primary_color": form.primary_color,
        "submit_text": form.submit_text,
        "success_message": form.success_message,
        "connected_table_id": form.connected_table_id,
        "connected_workflow_id": form.connected_workflow_id,
        "created_at": form.created_at.isoformat() if form.created_at else None,
        "updated_at": form.updated_at.isoformat() if form.updated_at else None,
    }


@router.delete("/{form_id}")
async def delete_form(
    form_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Form).where(Form.id == form_id, Form.user_id == user.id)
    )
    form = result.scalar_one_or_none()
    if not form:
        raise HTTPException(status_code=404, detail="Form not found")

    form_name = form.name
    form_id_val = form.id
    db.delete(form)
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="deleted", resource_type="form", resource_id=form_id_val, resource_name=form_name)
        await db.commit()
    except Exception:
        pass

    return {"message": "Deleted"}


@router.get("/{form_id}/submissions")
async def list_submissions(
    form_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    # Verify ownership
    result = await db.execute(
        select(Form).where(Form.id == form_id, Form.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Form not found")

    result = await db.execute(
        select(FormSubmission)
        .where(FormSubmission.form_id == form_id)
        .order_by(FormSubmission.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    submissions = result.scalars().all()

    # Total count
    count_result = await db.execute(
        select(func.count()).select_from(FormSubmission).where(FormSubmission.form_id == form_id)
    )
    total = count_result.scalar() or 0

    return {
        "submissions": [
            {
                "id": s.id,
                "data": s.data,
                "visitor_info": s.visitor_info,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in submissions
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


# ────────────────────────────────────────────────────────
# Public endpoints (no auth — for form visitors)
# ────────────────────────────────────────────────────────

@form_public_router.get("/{slug}")
async def get_public_form(
    slug: str,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Form).where(Form.slug == slug)
    )
    form = result.scalar_one_or_none()
    if not form:
        raise HTTPException(status_code=404, detail="Form not found")
    if not form.is_active:
        raise HTTPException(status_code=404, detail="This form is not currently accepting responses")

    return {
        "name": form.name,
        "description": form.description,
        "fields": form.fields,
        "primary_color": form.primary_color,
        "submit_text": form.submit_text,
    }


@form_public_router.post("/{slug}/submit")
async def submit_form(
    slug: str,
    req: dict,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Form).where(Form.slug == slug)
    )
    form = result.scalar_one_or_none()
    if not form:
        raise HTTPException(status_code=404, detail="Form not found")
    if not form.is_active:
        raise HTTPException(status_code=400, detail="This form is not currently accepting responses")

    submission_data = req.get("data", {})
    visitor_info = {
        "ip": request.client.host if request.client else "unknown",
        "user_agent": request.headers.get("user-agent", ""),
    }

    # Create submission
    submission = FormSubmission(
        form_id=form.id,
        data=submission_data,
        visitor_info=visitor_info,
    )
    db.add(submission)

    # Increment submission count
    form.submission_count = (form.submission_count or 0) + 1
    await db.commit()
    await db.refresh(submission)

    # If connected to a table, create a record
    if form.connected_table_id:
        try:
            table_result = await db.execute(
                select(Table).where(Table.id == form.connected_table_id)
            )
            table = table_result.scalar_one_or_none()
            if table:
                record = TableRecord(
                    table_id=table.id,
                    data=submission_data,
                )
                db.add(record)
                table.record_count = (table.record_count or 0) + 1
                await db.commit()
        except Exception:
            pass  # Don't fail the submission if table insert fails

    # If connected to a workflow, trigger it
    if form.connected_workflow_id:
        try:
            wf_result = await db.execute(
                select(Workflow).where(Workflow.id == form.connected_workflow_id)
            )
            wf = wf_result.scalar_one_or_none()
            if wf:
                run = WorkflowRun(
                    workflow_id=wf.id,
                    input_data={"form_submission": submission_data, "form_name": form.name},
                    triggered_by="form",
                )
                db.add(run)
                await db.commit()
                await db.refresh(run)

                # Execute in background
                asyncio.create_task(_run_workflow_in_background(run.id))
        except Exception:
            pass  # Don't fail the submission if workflow trigger fails

    return {
        "success": True,
        "message": form.success_message,
        "submission_id": submission.id,
    }


async def _run_workflow_in_background(run_id: str):
    """Execute a workflow run in the background with its own DB session."""
    from database import async_session
    from engine import execute_workflow
    async with async_session() as db:
        await execute_workflow(run_id, db)
