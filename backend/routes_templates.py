import re
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Workflow
from auth import get_current_user
from schemas import TemplateOut, WorkflowOut

router = APIRouter(prefix="/api/templates", tags=["templates"])

# ── Validation constants ──────────────────────────────────────────────
MAX_LIMIT = 200
DEFAULT_LIMIT = 100
MAX_CATEGORY_LENGTH = 100
_ID_RE = re.compile(r"^[a-zA-Z0-9_\-]{1,64}$")


@router.get("")
async def list_templates(
    category: str = "",
    search: str | None = Query(None, description="Search by template name or description"),
    limit: int = Query(DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    """List all public workflow templates with search, filter, and pagination."""
    category = (category or "").strip()
    if len(category) > MAX_CATEGORY_LENGTH:
        raise HTTPException(status_code=400, detail=f"category must be at most {MAX_CATEGORY_LENGTH} characters")

    query = select(Workflow).where(Workflow.is_template == True)
    count_q = select(func.count(Workflow.id)).where(Workflow.is_template == True)

    if category:
        query = query.where(Workflow.template_category == category)
        count_q = count_q.where(Workflow.template_category == category)
    if search:
        pattern = f"%{search}%"
        search_filter = Workflow.name.ilike(pattern) | Workflow.description.ilike(pattern)
        query = query.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    query = query.order_by(Workflow.created_at.desc()).offset(offset).limit(limit)
    result = await db.execute(query)
    templates = [TemplateOut.model_validate(w, from_attributes=True) for w in result.scalars().all()]
    return {"templates": templates, "total": total}


@router.post("/{template_id}/clone", response_model=WorkflowOut)
async def clone_template(
    template_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Clone a template into the user's workflows."""
    template_id = (template_id or "").strip()
    if not template_id or not _ID_RE.match(template_id):
        raise HTTPException(status_code=400, detail="Invalid template_id: must be 1-64 alphanumeric/dash/underscore characters")

    result = await db.execute(
        select(Workflow).where(Workflow.id == template_id, Workflow.is_template == True)
    )
    template = result.scalar_one_or_none()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    new_wf = Workflow(
        user_id=user.id,
        name=f"{template.name} (copy)",
        description=template.description,
        canvas_data=template.canvas_data,
        budget_limit_per_run=template.budget_limit_per_run,
        monthly_budget=template.monthly_budget,
    )
    db.add(new_wf)
    await db.commit()
    await db.refresh(new_wf)
    return WorkflowOut.model_validate(new_wf, from_attributes=True)


@router.get("/categories")
async def list_categories(db: AsyncSession = Depends(get_db)):
    """List all template categories."""
    result = await db.execute(
        select(Workflow.template_category)
        .where(Workflow.is_template == True, Workflow.template_category != "")
        .distinct()
    )
    return [r[0] for r in result.all()]
