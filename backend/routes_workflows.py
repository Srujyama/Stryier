import asyncio
import json
import logging
from fastapi import APIRouter, Depends, HTTPException, Query

logger = logging.getLogger(__name__)
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Workflow, WorkflowRun, WorkflowVersion, WorkflowApprovalChain, new_id
from auth import get_current_user
from schemas import (
    WorkflowCreate, WorkflowUpdate, WorkflowOut,
    RunOut, RunWorkflowRequest,
)
from engine import execute_workflow

router = APIRouter(prefix="/api/workflows", tags=["workflows"])

# ── Validation constants ──
MAX_NAME_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 5000
MAX_SEARCH_LENGTH = 200
MAX_GENERATE_DESC_LENGTH = 2000
MAX_BUDGET_PER_RUN = 1000.0
MAX_MONTHLY_BUDGET = 100_000.0
VALID_RUN_STATUSES = {"running", "completed", "failed", "paused_budget", "paused_approval"}
VALID_EXPORT_FORMATS = {"stryda", "n8n"}


# ── AI Copilot: Generate workflow from natural language ──
@router.post("/generate")
async def generate_workflow(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Use Claude to generate a workflow canvas from a natural language description."""
    from ai_service import call_ai
    from engine import _get_user_provider_key

    description = req.get("description", "").strip()
    if not description:
        raise HTTPException(status_code=400, detail="Description is required")
    if len(description) > MAX_GENERATE_DESC_LENGTH:
        raise HTTPException(status_code=400, detail=f"Description must be under {MAX_GENERATE_DESC_LENGTH} characters")

    # Use the user's own API key if they have one saved
    user_api_key = await _get_user_provider_key(user.id, "claude-sonnet-4-20250514", db)

    system_prompt = """You are a workflow automation expert. Given a user's description, generate a workflow as a JSON object.

Return ONLY valid JSON with this exact structure:
{
  "name": "Short workflow name",
  "description": "One-line description",
  "canvas_data": {
    "nodes": [
      {"id": "node-1", "type": "custom", "position": {"x": 400, "y": 50}, "data": {"type": "trigger", "label": "Manual Trigger"}},
      {"id": "node-2", "type": "custom", "position": {"x": 400, "y": 200}, "data": {"type": "ai_action", "label": "...", "model": "claude-sonnet-4-20250514", "systemPrompt": "...", "prompt": "...", "maxTokens": 1024}},
      ...more nodes
    ],
    "edges": [
      {"id": "edge-1", "source": "node-1", "target": "node-2"},
      ...
    ]
  }
}

Available node types and their data fields:
- trigger: {type:"trigger", label:"Manual Trigger"} — always the first node
- schedule: {type:"schedule", label:"...", cronExpression:"0 9 * * 1"}
- ai_action: {type:"ai_action", label:"...", model:"claude-sonnet-4-20250514", systemPrompt:"...", prompt:"...", maxTokens:1024}
- ai_decision: {type:"ai_decision", label:"...", model:"claude-sonnet-4-20250514", prompt:"..."}
- ai_transform: {type:"ai_transform", label:"...", model:"claude-sonnet-4-20250514", prompt:"..."}
- condition: {type:"condition", label:"...", conditionField:"field_name", conditionOperator:"equals", conditionValue:"value"}
- email_send: {type:"email_send", label:"Send Email", emailTo:"...", emailSubject:"...", emailBody:"..."}
- slack: {type:"slack", label:"Post to Slack", channel:"#general", message:"..."}
- webhook: {type:"webhook", label:"...", webhookUrl:"https://...", webhookMethod:"POST"}
- code: {type:"code", label:"...", codeBody:"return input;", codeLanguage:"javascript"}
- pdf_generate: {type:"pdf_generate", label:"Generate PDF", title:"..."}
- output: {type:"output", label:"Done"} — always the last node
- filter: {type:"filter", label:"...", filterField:"...", filterOperator:"contains", filterValue:"..."}
- delay: {type:"delay", label:"Wait", delaySeconds:60}
- set_variable: {type:"set_variable", label:"...", variableName:"...", variableValue:"..."}

Position nodes vertically spaced 150px apart starting at y:50. Keep x around 400 for a clean vertical layout.
Connect nodes sequentially with edges. Every workflow must start with a trigger and end with an output.
Use descriptive labels. Make prompts specific and useful, not generic."""

    try:
        result = await call_ai(
            system_prompt=system_prompt,
            user_message=f"Build a workflow for: {description}",
            model="claude-sonnet-4-20250514",
            max_tokens=2000,
            user_api_key=user_api_key,
        )

        # Parse the JSON from Claude's response
        text = result["text"].strip()
        # Extract JSON from markdown code blocks if present
        if "```json" in text:
            text = text.split("```json")[1].split("```")[0].strip()
        elif "```" in text:
            text = text.split("```")[1].split("```")[0].strip()

        workflow_data = json.loads(text)
        return workflow_data

    except json.JSONDecodeError as e:
        raise HTTPException(status_code=500, detail=f"AI generated invalid JSON: {str(e)}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Generation failed: {str(e)}")


@router.get("")
async def list_workflows(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(None, description="Search by name or description"),
    is_active: bool | None = Query(None, description="Filter by active status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    if search and len(search) > MAX_SEARCH_LENGTH:
        raise HTTPException(status_code=400, detail=f"Search query must be under {MAX_SEARCH_LENGTH} characters")

    q = select(Workflow).where(Workflow.user_id == user.id)
    count_q = select(func.count(Workflow.id)).where(Workflow.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        search_filter = Workflow.name.ilike(pattern) | Workflow.description.ilike(pattern)
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)
    if is_active is not None:
        q = q.where(Workflow.is_active == is_active)
        count_q = count_q.where(Workflow.is_active == is_active)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(Workflow.updated_at.desc()).limit(limit).offset(offset)
    )
    items = [WorkflowOut.model_validate(w, from_attributes=True) for w in result.scalars().all()]
    return {"items": items, "total": total}


@router.post("", response_model=WorkflowOut)
async def create_workflow(
    req: WorkflowCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Validate name
    name = (req.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Workflow name is required")
    if len(name) > MAX_NAME_LENGTH:
        raise HTTPException(status_code=400, detail=f"Workflow name must be under {MAX_NAME_LENGTH} characters")

    description = (req.description or "").strip()
    if len(description) > MAX_DESCRIPTION_LENGTH:
        raise HTTPException(status_code=400, detail=f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")

    if req.budget_limit_per_run is not None and (req.budget_limit_per_run < 0 or req.budget_limit_per_run > MAX_BUDGET_PER_RUN):
        raise HTTPException(status_code=400, detail=f"Per-run budget must be between 0 and {MAX_BUDGET_PER_RUN}")
    if req.monthly_budget is not None and (req.monthly_budget < 0 or req.monthly_budget > MAX_MONTHLY_BUDGET):
        raise HTTPException(status_code=400, detail=f"Monthly budget must be between 0 and {MAX_MONTHLY_BUDGET}")

    wf = Workflow(
        user_id=user.id,
        name=name,
        description=description,
        canvas_data=req.canvas_data,
        budget_limit_per_run=req.budget_limit_per_run,
        monthly_budget=req.monthly_budget,
    )
    db.add(wf)
    await db.commit()
    await db.refresh(wf)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="created", resource_type="workflow", resource_id=wf.id, resource_name=wf.name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for workflow create: {e}")

    return WorkflowOut.model_validate(wf, from_attributes=True)


# ── Bulk delete workflows (must be before /{workflow_id} routes) ──
@router.post("/bulk-delete")
async def bulk_delete_workflows(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple workflows by list of IDs."""
    workflow_ids = req.get("workflow_ids", [])
    if not isinstance(workflow_ids, list):
        raise HTTPException(status_code=400, detail="workflow_ids must be a list")
    if len(workflow_ids) == 0:
        raise HTTPException(status_code=400, detail="workflow_ids list is empty")
    if len(workflow_ids) > 100:
        raise HTTPException(status_code=400, detail="Maximum 100 workflows per bulk delete")
    if not all(isinstance(wid, str) for wid in workflow_ids):
        raise HTTPException(status_code=400, detail="All workflow_ids must be strings")

    result = await db.execute(
        select(Workflow).where(Workflow.id.in_(workflow_ids), Workflow.user_id == user.id)
    )
    workflows = result.scalars().all()
    deleted = 0
    for wf in workflows:
        await db.delete(wf)
        deleted += 1
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="bulk_deleted",
            resource_type="workflow", resource_id=f"batch:{deleted}",
            resource_name=f"{deleted} workflows",
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for bulk workflow delete: {e}")

    return {"deleted": deleted, "requested": len(workflow_ids)}


@router.get("/{workflow_id}", response_model=WorkflowOut)
async def get_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return WorkflowOut.model_validate(wf, from_attributes=True)


@router.get("/{workflow_id}/export")
async def export_workflow_endpoint(
    workflow_id: str,
    format: str = Query("stryda", description="Export format: stryda or n8n"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export a workflow in Stryda open format or n8n-compatible format."""
    if format not in VALID_EXPORT_FORMATS:
        raise HTTPException(status_code=400, detail=f"Invalid export format '{format}'. Valid: {sorted(VALID_EXPORT_FORMATS)}")

    from export_engine import export_workflow, export_workflow_as_n8n

    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    if format == "n8n":
        return export_workflow_as_n8n(wf)
    else:
        return export_workflow(wf)


@router.put("/{workflow_id}", response_model=WorkflowOut)
async def update_workflow(
    workflow_id: str,
    req: WorkflowUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    updates = req.model_dump(exclude_unset=True)
    # Validate name if being updated
    if "name" in updates:
        name = (updates["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Workflow name is required")
        if len(name) > MAX_NAME_LENGTH:
            raise HTTPException(status_code=400, detail=f"Workflow name must be under {MAX_NAME_LENGTH} characters")
        updates["name"] = name
    if "description" in updates:
        desc = (updates["description"] or "").strip()
        if len(desc) > MAX_DESCRIPTION_LENGTH:
            raise HTTPException(status_code=400, detail=f"Description must be under {MAX_DESCRIPTION_LENGTH} characters")
        updates["description"] = desc
    if "budget_limit_per_run" in updates and updates["budget_limit_per_run"] is not None:
        if updates["budget_limit_per_run"] < 0 or updates["budget_limit_per_run"] > MAX_BUDGET_PER_RUN:
            raise HTTPException(status_code=400, detail=f"Per-run budget must be between 0 and {MAX_BUDGET_PER_RUN}")
    if "monthly_budget" in updates and updates["monthly_budget"] is not None:
        if updates["monthly_budget"] < 0 or updates["monthly_budget"] > MAX_MONTHLY_BUDGET:
            raise HTTPException(status_code=400, detail=f"Monthly budget must be between 0 and {MAX_MONTHLY_BUDGET}")

    for field, value in updates.items():
        setattr(wf, field, value)

    await db.commit()
    await db.refresh(wf)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated", resource_type="workflow", resource_id=wf.id, resource_name=wf.name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for workflow update: {e}")

    return WorkflowOut.model_validate(wf, from_attributes=True)


@router.delete("/{workflow_id}")
async def delete_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    wf_name = wf.name
    wf_id = wf.id
    await db.delete(wf)
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="deleted", resource_type="workflow", resource_id=wf_id, resource_name=wf_name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for workflow delete: {e}")

    return {"message": "Deleted"}


# ── Run a workflow ──
@router.post("/{workflow_id}/run", response_model=RunOut)
async def run_workflow(
    workflow_id: str,
    req: RunWorkflowRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    run = WorkflowRun(
        workflow_id=wf.id,
        input_data=req.input_data,
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    # Execute in background (non-blocking)
    asyncio.create_task(_run_in_background(run.id))

    return RunOut.model_validate(run, from_attributes=True)


async def _run_in_background(run_id: str):
    """Execute a workflow run in the background with its own DB session."""
    from database import async_session
    try:
        async with async_session() as db:
            await execute_workflow(run_id, db)
    except Exception as e:
        # If execution crashes, mark the run as failed so it doesn't stay stuck on "running"
        logger.error(f"Background workflow execution failed for run {run_id}: {e}", exc_info=True)
        try:
            async with async_session() as db:
                from sqlalchemy import select
                result = await db.execute(select(WorkflowRun).where(WorkflowRun.id == run_id))
                run = result.scalar_one_or_none()
                if run and run.status == "running":
                    run.status = "failed"
                    run.output_data = {"error": str(e)}
                    from datetime import datetime, timezone
                    run.completed_at = datetime.now(timezone.utc)
                    await db.commit()
        except Exception:
            logger.warning("Failed to persist run failure status for run %s", run_id, exc_info=True)


@router.get("/{workflow_id}/runs")
async def list_runs(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    status: str | None = Query(None, description="Filter by status: running, completed, failed, paused_budget"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    # Validate status filter
    if status and status not in VALID_RUN_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status '{status}'. Valid: {sorted(VALID_RUN_STATUSES)}")

    # Verify ownership
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    q = select(WorkflowRun).where(WorkflowRun.workflow_id == workflow_id)
    count_q = select(func.count(WorkflowRun.id)).where(WorkflowRun.workflow_id == workflow_id)
    if status:
        q = q.where(WorkflowRun.status == status)
        count_q = count_q.where(WorkflowRun.status == status)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(WorkflowRun.started_at.desc()).limit(limit).offset(offset)
    )
    items = [RunOut.model_validate(r, from_attributes=True) for r in result.scalars().all()]
    return {"items": items, "total": total}


@router.get("/{workflow_id}/runs/{run_id}", response_model=RunOut)
async def get_run(
    workflow_id: str,
    run_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowRun).where(WorkflowRun.id == run_id, WorkflowRun.workflow_id == workflow_id)
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    return RunOut.model_validate(run, from_attributes=True)


# ── Download PDF from a run ──
@router.get("/{workflow_id}/runs/{run_id}/pdf/{node_id}")
async def download_pdf(
    workflow_id: str,
    run_id: str,
    node_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Download a PDF generated by a workflow node."""
    import base64
    from fastapi.responses import Response

    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowRun).where(WorkflowRun.id == run_id, WorkflowRun.workflow_id == workflow_id)
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    # Find the PDF in node_results
    node_result = (run.node_results or {}).get(node_id, {})
    if isinstance(node_result, dict):
        node_result = node_result.get("result", node_result)
    if not isinstance(node_result, dict) or "pdf_base64" not in node_result:
        raise HTTPException(status_code=404, detail="No PDF found for this node")

    pdf_bytes = base64.b64decode(node_result["pdf_base64"])
    filename = node_result.get("download_filename", "document.pdf")

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ── Publish a workflow ──
@router.post("/{workflow_id}/publish", response_model=WorkflowOut)
async def publish_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    wf.published_canvas_data = wf.canvas_data
    wf.status = "published"

    # Create a WorkflowVersion snapshot
    max_version_result = await db.execute(
        select(func.max(WorkflowVersion.version_number)).where(
            WorkflowVersion.workflow_id == wf.id
        )
    )
    max_version = max_version_result.scalar() or 0
    new_version = WorkflowVersion(
        workflow_id=wf.id,
        version_number=max_version + 1,
        canvas_data=wf.canvas_data,
        published_by=user.email,
        change_summary=f"Published v{max_version + 1}",
        status="published",
    )
    db.add(new_version)

    await db.commit()
    await db.refresh(wf)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="published", resource_type="workflow", resource_id=wf.id, resource_name=wf.name)
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for workflow publish %s", wf.id, exc_info=True)

    return WorkflowOut.model_validate(wf, from_attributes=True)


# ── Duplicate a workflow ──
@router.post("/{workflow_id}/duplicate", response_model=WorkflowOut)
async def duplicate_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    duplicate = Workflow(
        id=new_id(),
        user_id=user.id,
        name=f"{wf.name} (copy)",
        description=wf.description,
        canvas_data=wf.canvas_data,
        budget_limit_per_run=wf.budget_limit_per_run,
        monthly_budget=wf.monthly_budget,
        trigger_type=wf.trigger_type,
    )
    db.add(duplicate)
    await db.commit()
    await db.refresh(duplicate)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="duplicated", resource_type="workflow", resource_id=duplicate.id, resource_name=duplicate.name, details={"source_workflow_id": wf.id})
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for workflow duplicate %s", duplicate.id, exc_info=True)

    return WorkflowOut.model_validate(duplicate, from_attributes=True)


# ── Cancel a running workflow ──
@router.post("/{workflow_id}/runs/{run_id}/cancel")
async def cancel_run(
    workflow_id: str,
    run_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowRun).where(WorkflowRun.id == run_id, WorkflowRun.workflow_id == workflow_id)
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    if run.status in ("completed", "failed", "cancelled"):
        return {"message": f"Run already {run.status}"}

    from datetime import datetime, timezone
    run.status = "cancelled"
    run.output_data = {"message": "Cancelled by user"}
    run.completed_at = datetime.now(timezone.utc)
    await db.commit()
    return {"message": "Run cancelled", "status": "cancelled"}


# ── Error summary for a workflow ──
@router.get("/{workflow_id}/error-summary")
async def get_error_summary(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return error analytics for a workflow over the last 30 days.

    Includes:
      - Total errors by category
      - Error rate (failed runs / total runs)
      - Most recent errors with timestamps
      - Error trend (increasing/decreasing)
    """
    from datetime import datetime, timezone, timedelta

    # Verify ownership
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    cutoff = datetime.now(timezone.utc) - timedelta(days=30)

    # Fetch all runs in the last 30 days
    result = await db.execute(
        select(WorkflowRun)
        .where(
            WorkflowRun.workflow_id == workflow_id,
            WorkflowRun.started_at >= cutoff,
        )
        .order_by(WorkflowRun.started_at.desc())
    )
    runs = result.scalars().all()

    total_runs = len(runs)
    failed_runs = [r for r in runs if r.status == "failed"]
    total_failed = len(failed_runs)
    error_rate = round(total_failed / total_runs, 4) if total_runs > 0 else 0.0

    # Count errors by category and collect recent errors
    errors_by_category: dict[str, int] = {}
    recent_errors: list[dict] = []

    for run in failed_runs:
        output = run.output_data or {}
        category = output.get("error_category", "unknown")
        errors_by_category[category] = errors_by_category.get(category, 0) + 1

        # Also scan node_results for per-node error categories
        for node_id, node_res in (run.node_results or {}).items():
            if isinstance(node_res, dict) and node_res.get("status") == "failed":
                node_cat = node_res.get("error_category", "unknown")
                if node_cat != category:
                    errors_by_category[node_cat] = errors_by_category.get(node_cat, 0) + 1

        if len(recent_errors) < 20:
            recent_errors.append({
                "run_id": run.id,
                "error": output.get("error", "Unknown error"),
                "error_category": output.get("error_category", "unknown"),
                "failed_at_node": output.get("failed_at"),
                "failed_node_label": output.get("failed_node_label"),
                "timestamp": run.completed_at.isoformat() if run.completed_at else run.started_at.isoformat(),
            })

    # Error trend: compare first half vs second half of the 30-day window
    # Use naive UTC to match SQLite datetime storage (which strips timezone)
    midpoint = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=15)
    first_half_errors = sum(1 for r in failed_runs if r.started_at and r.started_at < midpoint)
    second_half_errors = sum(1 for r in failed_runs if r.started_at and r.started_at >= midpoint)

    if second_half_errors > first_half_errors:
        trend = "increasing"
    elif second_half_errors < first_half_errors:
        trend = "decreasing"
    else:
        trend = "stable"

    return {
        "workflow_id": workflow_id,
        "workflow_name": wf.name,
        "period_days": 30,
        "total_runs": total_runs,
        "total_failed": total_failed,
        "error_rate": error_rate,
        "errors_by_category": errors_by_category,
        "error_trend": trend,
        "trend_detail": {
            "first_half_errors": first_half_errors,
            "second_half_errors": second_half_errors,
        },
        "recent_errors": recent_errors,
    }


# ── Version Management ──

@router.get("/{workflow_id}/versions")
async def list_versions(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all versions of a workflow, ordered by version_number descending."""
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    total = (await db.execute(
        select(func.count(WorkflowVersion.id)).where(WorkflowVersion.workflow_id == workflow_id)
    )).scalar() or 0
    result = await db.execute(
        select(WorkflowVersion)
        .where(WorkflowVersion.workflow_id == workflow_id)
        .order_by(WorkflowVersion.version_number.desc())
    )
    versions = result.scalars().all()
    return {"versions": [
        {
            "id": v.id,
            "workflow_id": v.workflow_id,
            "version_number": v.version_number,
            "canvas_data": v.canvas_data,
            "published_by": v.published_by,
            "change_summary": v.change_summary,
            "status": v.status,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        }
        for v in versions
    ], "total": total}


@router.get("/{workflow_id}/versions/{version_id}")
async def get_version(
    workflow_id: str,
    version_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a specific workflow version."""
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowVersion).where(
            WorkflowVersion.id == version_id,
            WorkflowVersion.workflow_id == workflow_id,
        )
    )
    v = result.scalar_one_or_none()
    if not v:
        raise HTTPException(status_code=404, detail="Version not found")

    return {
        "id": v.id,
        "workflow_id": v.workflow_id,
        "version_number": v.version_number,
        "canvas_data": v.canvas_data,
        "published_by": v.published_by,
        "change_summary": v.change_summary,
        "status": v.status,
        "created_at": v.created_at.isoformat() if v.created_at else None,
    }


@router.post("/{workflow_id}/versions/{version_id}/rollback")
async def rollback_to_version(
    workflow_id: str,
    version_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Rollback a workflow to a specific version.

    Sets the workflow's canvas_data and published_canvas_data to the version's
    canvas_data, then creates a new version recording the rollback.
    """
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowVersion).where(
            WorkflowVersion.id == version_id,
            WorkflowVersion.workflow_id == workflow_id,
        )
    )
    target_version = result.scalar_one_or_none()
    if not target_version:
        raise HTTPException(status_code=404, detail="Version not found")

    # Apply rollback
    wf.canvas_data = target_version.canvas_data
    wf.published_canvas_data = target_version.canvas_data

    # Create a new version to record the rollback
    max_version_result = await db.execute(
        select(func.max(WorkflowVersion.version_number)).where(
            WorkflowVersion.workflow_id == wf.id
        )
    )
    max_version = max_version_result.scalar() or 0
    rollback_version = WorkflowVersion(
        workflow_id=wf.id,
        version_number=max_version + 1,
        canvas_data=target_version.canvas_data,
        published_by=user.email,
        change_summary=f"Rollback to v{target_version.version_number}",
        status="published",
    )
    db.add(rollback_version)
    await db.commit()
    await db.refresh(wf)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="rollback", resource_type="workflow",
            resource_id=wf.id, resource_name=wf.name,
            details={"rolled_back_to_version": target_version.version_number},
        )
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for workflow rollback %s", wf.id, exc_info=True)

    return {
        "message": f"Rolled back to v{target_version.version_number}",
        "new_version_number": max_version + 1,
        "workflow": WorkflowOut.model_validate(wf, from_attributes=True),
    }


@router.get("/{workflow_id}/versions/{v1_id}/diff/{v2_id}")
async def diff_versions(
    workflow_id: str,
    v1_id: str,
    v2_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return a JSON diff of two versions' canvas_data (added/removed/changed nodes)."""
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowVersion).where(
            WorkflowVersion.id == v1_id, WorkflowVersion.workflow_id == workflow_id,
        )
    )
    v1 = result.scalar_one_or_none()
    if not v1:
        raise HTTPException(status_code=404, detail="Version v1 not found")

    result = await db.execute(
        select(WorkflowVersion).where(
            WorkflowVersion.id == v2_id, WorkflowVersion.workflow_id == workflow_id,
        )
    )
    v2 = result.scalar_one_or_none()
    if not v2:
        raise HTTPException(status_code=404, detail="Version v2 not found")

    canvas1 = v1.canvas_data or {}
    canvas2 = v2.canvas_data or {}

    nodes1 = {n["id"]: n for n in canvas1.get("nodes", []) if isinstance(n, dict) and "id" in n}
    nodes2 = {n["id"]: n for n in canvas2.get("nodes", []) if isinstance(n, dict) and "id" in n}

    added = [nodes2[nid] for nid in nodes2 if nid not in nodes1]
    removed = [nodes1[nid] for nid in nodes1 if nid not in nodes2]
    changed = []
    for nid in nodes1:
        if nid in nodes2 and nodes1[nid] != nodes2[nid]:
            changed.append({"node_id": nid, "before": nodes1[nid], "after": nodes2[nid]})

    edges1 = {e.get("id", f"{e.get('source')}-{e.get('target')}"): e for e in canvas1.get("edges", []) if isinstance(e, dict)}
    edges2 = {e.get("id", f"{e.get('source')}-{e.get('target')}"): e for e in canvas2.get("edges", []) if isinstance(e, dict)}

    edges_added = [edges2[eid] for eid in edges2 if eid not in edges1]
    edges_removed = [edges1[eid] for eid in edges1 if eid not in edges2]

    return {
        "v1": {"id": v1.id, "version_number": v1.version_number},
        "v2": {"id": v2.id, "version_number": v2.version_number},
        "nodes": {
            "added": added,
            "removed": removed,
            "changed": changed,
        },
        "edges": {
            "added": edges_added,
            "removed": edges_removed,
        },
    }


# ── Execution Policy ──

@router.get("/{workflow_id}/policy")
async def get_execution_policy(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return the execution policy for a workflow."""
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    return {
        "workflow_id": wf.id,
        "rate_limit_per_minute": wf.rate_limit_per_minute,
        "max_execution_timeout_seconds": wf.max_execution_timeout_seconds,
        "retry_policy": wf.retry_policy or {},
        "compliance_tags": wf.compliance_tags or [],
    }


@router.put("/{workflow_id}/policy")
async def update_execution_policy(
    workflow_id: str,
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update execution policy fields for a workflow."""
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    allowed_fields = {"rate_limit_per_minute", "max_execution_timeout_seconds", "retry_policy", "compliance_tags"}
    for field, value in req.items():
        if field in allowed_fields:
            setattr(wf, field, value)

    await db.commit()
    await db.refresh(wf)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="updated_policy", resource_type="workflow",
            resource_id=wf.id, resource_name=wf.name, details=req,
        )
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for workflow policy update %s", wf.id, exc_info=True)

    return {
        "workflow_id": wf.id,
        "rate_limit_per_minute": wf.rate_limit_per_minute,
        "max_execution_timeout_seconds": wf.max_execution_timeout_seconds,
        "retry_policy": wf.retry_policy or {},
        "compliance_tags": wf.compliance_tags or [],
    }


# ── Approval Chain ──

@router.get("/{workflow_id}/approval-chain")
async def get_approval_chain(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List approval chain steps for a workflow, ordered by step_order."""
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    total = (await db.execute(
        select(func.count(WorkflowApprovalChain.id)).where(WorkflowApprovalChain.workflow_id == workflow_id)
    )).scalar() or 0
    result = await db.execute(
        select(WorkflowApprovalChain)
        .where(WorkflowApprovalChain.workflow_id == workflow_id)
        .order_by(WorkflowApprovalChain.step_order.asc())
    )
    steps = result.scalars().all()
    return {"steps": [
        {
            "id": s.id,
            "workflow_id": s.workflow_id,
            "step_order": s.step_order,
            "approver_email": s.approver_email,
            "approver_role": s.approver_role,
            "is_required": s.is_required,
            "timeout_minutes": s.timeout_minutes,
            "timeout_action": s.timeout_action,
            "created_at": s.created_at.isoformat() if s.created_at else None,
        }
        for s in steps
    ], "total": total}


@router.put("/{workflow_id}/approval-chain")
async def replace_approval_chain(
    workflow_id: str,
    req: list[dict],
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace the entire approval chain for a workflow.

    Accepts an array of step objects with fields:
    - step_order (int)
    - approver_email (str)
    - approver_role (str, optional)
    - is_required (bool, optional)
    - timeout_minutes (int, optional)
    - timeout_action (str, optional)
    """
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    # Delete existing chain
    existing = await db.execute(
        select(WorkflowApprovalChain).where(
            WorkflowApprovalChain.workflow_id == workflow_id
        )
    )
    for step in existing.scalars().all():
        await db.delete(step)

    # Create new chain
    new_steps = []
    for i, step_data in enumerate(req):
        step = WorkflowApprovalChain(
            workflow_id=workflow_id,
            step_order=step_data.get("step_order", i + 1),
            approver_email=step_data.get("approver_email", ""),
            approver_role=step_data.get("approver_role", "specific_user"),
            is_required=step_data.get("is_required", True),
            timeout_minutes=step_data.get("timeout_minutes", 60),
            timeout_action=step_data.get("timeout_action", "reject"),
        )
        db.add(step)
        new_steps.append(step)

    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="updated_approval_chain",
            resource_type="workflow", resource_id=workflow_id,
            details={"steps_count": len(new_steps)},
        )
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for approval chain update on workflow %s", workflow_id, exc_info=True)

    return {"steps": [
        {
            "id": s.id,
            "workflow_id": s.workflow_id,
            "step_order": s.step_order,
            "approver_email": s.approver_email,
            "approver_role": s.approver_role,
            "is_required": s.is_required,
            "timeout_minutes": s.timeout_minutes,
            "timeout_action": s.timeout_action,
            "created_at": s.created_at.isoformat() if s.created_at else None,
        }
        for s in new_steps
    ], "total": len(new_steps)}
