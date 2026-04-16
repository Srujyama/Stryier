"""Compatibility layer — accept Zapier and n8n webhook formats, list workflows in n8n format."""
import asyncio
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db, async_session
from models import User, Workflow, WorkflowRun, new_id
from auth import get_current_user
from export_engine import export_workflow_as_n8n

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/compat", tags=["compatibility"])


# ── Zapier-format webhook ──
@router.post("/zapier/hooks/{workflow_id}")
async def zapier_compat_webhook(
    workflow_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Accept a Zapier-format webhook payload and trigger a Stryda workflow.

    Zapier typically sends JSON with fields at the top level.
    This endpoint wraps the payload and triggers the workflow.
    """
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.is_active == True)
    )
    workflow = result.scalar_one_or_none()
    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found or inactive")

    # Parse the Zapier payload — read body once since it may not be replayable
    body_bytes = await request.body()
    payload = {}
    content_type = request.headers.get("content-type", "")
    if "json" in content_type:
        try:
            import json
            payload = json.loads(body_bytes)
        except Exception:
            logger.warning("Failed to parse Zapier compat JSON body, falling back to raw text")
            payload = {"raw": body_bytes.decode(errors="replace")[:5000]}
    elif "form" in content_type:
        form = await request.form()
        payload = dict(form)
    else:
        payload = {"raw": body_bytes.decode(errors="replace")[:5000]}

    # Wrap in Stryda format
    input_data = {
        "trigger": "zapier_compat",
        "zapier_payload": payload,
        "_compat": {
            "source": "zapier",
            "received_at": datetime.now(timezone.utc).isoformat(),
            "method": request.method,
        },
    }

    run = WorkflowRun(
        id=new_id(),
        workflow_id=workflow.id,
        status="running",
        input_data=input_data,
        triggered_by="zapier_compat",
    )
    db.add(run)
    await db.commit()

    # Execute in background
    run_id = run.id
    asyncio.create_task(_run_workflow_bg(run_id))

    return {
        "status": "triggered",
        "run_id": run.id,
        "workflow_id": workflow.id,
    }


# ── n8n-format webhook ──
@router.post("/n8n/webhook/{workflow_id}")
async def n8n_compat_webhook(
    workflow_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Accept an n8n-format webhook payload and trigger a Stryda workflow.

    n8n webhooks typically send JSON with the data nested under various keys.
    """
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.is_active == True)
    )
    workflow = result.scalar_one_or_none()
    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found or inactive")

    # Parse the n8n payload — read body once since it may not be replayable
    body_bytes = await request.body()
    payload = {}
    content_type = request.headers.get("content-type", "")
    if "json" in content_type:
        try:
            import json
            payload = json.loads(body_bytes)
        except Exception:
            logger.warning("Failed to parse n8n compat JSON body, falling back to raw text")
            payload = {"raw": body_bytes.decode(errors="replace")[:5000]}
    else:
        payload = {"raw": body_bytes.decode(errors="replace")[:5000]}

    # n8n often sends data in a "body" or top-level structure
    input_data = {
        "trigger": "n8n_compat",
        "n8n_payload": payload,
        "_compat": {
            "source": "n8n",
            "received_at": datetime.now(timezone.utc).isoformat(),
            "method": request.method,
            "headers": {
                k: v
                for k, v in request.headers.items()
                if k.lower().startswith("x-n8n-")
            },
        },
    }

    run = WorkflowRun(
        id=new_id(),
        workflow_id=workflow.id,
        status="running",
        input_data=input_data,
        triggered_by="n8n_compat",
    )
    db.add(run)
    await db.commit()

    # Execute in background
    run_id = run.id
    asyncio.create_task(_run_workflow_bg(run_id))

    return {
        "status": "triggered",
        "run_id": run.id,
        "workflow_id": workflow.id,
    }


# ── List workflows in n8n-compatible format ──
@router.get("/n8n/workflows")
async def list_workflows_n8n_format(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List the authenticated user's active workflows in n8n-compatible response format.

    This enables n8n instances to discover Stryda workflows as if they were
    native n8n workflows, useful for migration tooling.
    """
    result = await db.execute(
        select(Workflow).where(Workflow.user_id == user.id, Workflow.is_active == True).limit(100)
    )
    workflows = result.scalars().all()

    n8n_workflows = []
    for wf in workflows:
        n8n_workflows.append(
            {
                "id": wf.id,
                "name": wf.name,
                "active": wf.is_active,
                "createdAt": wf.created_at.isoformat() if wf.created_at else "",
                "updatedAt": wf.updated_at.isoformat() if wf.updated_at else "",
                **export_workflow_as_n8n(wf),
            }
        )

    return {"data": n8n_workflows}


async def _run_workflow_bg(run_id: str):
    """Execute a workflow run in the background with its own DB session."""
    from engine import execute_workflow

    try:
        async with async_session() as db:
            await execute_workflow(run_id, db)
    except Exception as e:
        logger.error(f"Compat-triggered workflow failed: {e}", exc_info=True)
        try:
            async with async_session() as db:
                result = await db.execute(
                    select(WorkflowRun).where(WorkflowRun.id == run_id)
                )
                run = result.scalar_one_or_none()
                if run and run.status == "running":
                    run.status = "failed"
                    run.output_data = {"error": str(e)}
                    await db.commit()
        except Exception:
            logger.warning("Failed to mark compat run %s as failed after execution error", run_id, exc_info=True)
