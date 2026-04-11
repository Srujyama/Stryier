"""Import routes — import workflows from Zapier, n8n, and Stryda formats."""
import logging
from dataclasses import asdict
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Workflow, Agent, Chatbot, new_id
from auth import get_current_user
from import_zapier import import_zapier_zap
from import_n8n import import_n8n_workflow
from export_engine import STRYDA_WORKFLOW_FORMAT, STRYDA_AGENT_FORMAT, STRYDA_CHATBOT_FORMAT

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/import", tags=["import"])


# ── Import from Zapier ──
@router.post("/zapier")
async def import_from_zapier(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Import a Zapier Zap JSON export into a Stryda workflow.

    Accepts either: { "data": { ...zap json... } }
    or the raw Zap JSON directly at top level.
    """
    zap_data = req.get("data", req)

    try:
        result = import_zapier_zap(zap_data)
    except Exception as e:
        logger.warning(f"Zapier import parse error: {e}")
        raise HTTPException(status_code=400, detail=f"Failed to parse Zapier export: {str(e)}")

    # Create the workflow
    workflow = Workflow(
        id=new_id(),
        user_id=user.id,
        name=result.workflow_name,
        description=f"Imported from Zapier ({result.total_nodes} steps, {result.mapped_nodes} mapped)",
        canvas_data=result.canvas_data,
        trigger_type="manual",
    )
    db.add(workflow)
    await db.commit()
    await db.refresh(workflow)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="imported",
            resource_type="workflow", resource_id=workflow.id,
            resource_name=workflow.name, details={"source": "zapier"},
        )
        await db.commit()
    except Exception:
        pass

    return {
        "workflow_id": workflow.id,
        "workflow_name": result.workflow_name,
        "total_nodes": result.total_nodes,
        "mapped_nodes": result.mapped_nodes,
        "unmapped_nodes": result.unmapped_nodes,
        "warnings": result.warnings,
    }


# ── Import from n8n ──
@router.post("/n8n")
async def import_from_n8n(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Import an n8n workflow JSON export into a Stryda workflow.

    Accepts either: { "data": { ...n8n json... } }
    or the raw n8n JSON directly at top level.
    """
    n8n_data = req.get("data", req)

    try:
        result = import_n8n_workflow(n8n_data)
    except Exception as e:
        logger.warning(f"n8n import parse error: {e}")
        raise HTTPException(status_code=400, detail=f"Failed to parse n8n export: {str(e)}")

    # Create the workflow
    workflow = Workflow(
        id=new_id(),
        user_id=user.id,
        name=result.workflow_name,
        description=f"Imported from n8n ({result.total_nodes} nodes, {result.mapped_nodes} mapped)",
        canvas_data=result.canvas_data,
        trigger_type="manual",
    )
    db.add(workflow)
    await db.commit()
    await db.refresh(workflow)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="imported",
            resource_type="workflow", resource_id=workflow.id,
            resource_name=workflow.name, details={"source": "n8n"},
        )
        await db.commit()
    except Exception:
        pass

    return {
        "workflow_id": workflow.id,
        "workflow_name": result.workflow_name,
        "total_nodes": result.total_nodes,
        "mapped_nodes": result.mapped_nodes,
        "unmapped_nodes": result.unmapped_nodes,
        "warnings": result.warnings,
    }


# ── Import Stryda's own format (workflow, agent, or chatbot) ──
@router.post("/stryda")
async def import_from_stryda(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Import a Stryda-format JSON export (workflow, agent, or chatbot).

    The 'format' field determines the type:
    - stryda-workflow-v1 -> creates a Workflow
    - stryda-agent-v1 -> creates an Agent
    - stryda-chatbot-v1 -> creates a Chatbot
    """
    data = req.get("data", req)
    fmt = data.get("format", "")

    if fmt == STRYDA_WORKFLOW_FORMAT:
        wf_data = data.get("workflow", {})
        workflow = Workflow(
            id=new_id(),
            user_id=user.id,
            name=wf_data.get("name", "Imported Workflow"),
            description=wf_data.get("description", ""),
            trigger_type=wf_data.get("trigger_type", "manual"),
            cron_expression=wf_data.get("cron_expression", ""),
            canvas_data=wf_data.get("canvas_data", {}),
            budget_limit_per_run=wf_data.get("budget_limit_per_run", 1.0),
            daily_budget=wf_data.get("daily_budget", 10.0),
            monthly_budget=wf_data.get("monthly_budget", 50.0),
        )
        db.add(workflow)
        await db.commit()
        await db.refresh(workflow)
        return {"type": "workflow", "id": workflow.id, "name": workflow.name}

    elif fmt == STRYDA_AGENT_FORMAT:
        ag_data = data.get("agent", {})
        agent = Agent(
            user_id=user.id,
            name=ag_data.get("name", "Imported Agent"),
            goal=ag_data.get("goal", ""),
            instructions=ag_data.get("instructions", ""),
            model=ag_data.get("model", "claude-sonnet-4-20250514"),
            allowed_integrations=ag_data.get("allowed_integrations", []),
            allowed_actions=ag_data.get("allowed_actions", []),
            max_actions_per_run=ag_data.get("max_actions_per_run", 10),
            max_cost_per_run=ag_data.get("max_cost_per_run", 1.0),
            require_approval=ag_data.get("require_approval", False),
            trigger_type=ag_data.get("trigger_type", "manual"),
        )
        db.add(agent)
        await db.commit()
        await db.refresh(agent)
        return {"type": "agent", "id": agent.id, "name": agent.name}

    elif fmt == STRYDA_CHATBOT_FORMAT:
        cb_data = data.get("chatbot", {})
        chatbot = Chatbot(
            user_id=user.id,
            name=cb_data.get("name", "Imported Chatbot"),
            instructions=cb_data.get("instructions", "You are a helpful assistant."),
            model=cb_data.get("model", "claude-sonnet-4-20250514"),
            welcome_message=cb_data.get("welcome_message", "Hi! How can I help you today?"),
            placeholder_text=cb_data.get("placeholder_text", "Type a message..."),
            primary_color=cb_data.get("primary_color", "#7C3AED"),
            position=cb_data.get("position", "bottom-right"),
            knowledge_text=cb_data.get("knowledge_text", ""),
            max_tokens=cb_data.get("max_tokens", 1024),
            temperature=cb_data.get("temperature", 0.7),
        )
        db.add(chatbot)
        await db.commit()
        await db.refresh(chatbot)
        return {"type": "chatbot", "id": chatbot.id, "name": chatbot.name}

    else:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown format '{fmt}'. Expected one of: {STRYDA_WORKFLOW_FORMAT}, {STRYDA_AGENT_FORMAT}, {STRYDA_CHATBOT_FORMAT}",
        )


# ── Preview import (dry run — no persistence) ──
@router.post("/preview")
async def preview_import(
    req: dict,
    user: User = Depends(get_current_user),
):
    """Dry-run an import: parse the data and return what would be created, without persisting.

    Body: { "source": "zapier" | "n8n" | "stryda", "data": { ... } }
    """
    source = req.get("source", "").lower()
    data = req.get("data", {})

    if source == "zapier":
        try:
            result = import_zapier_zap(data)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to parse Zapier export: {str(e)}")
        return {
            "source": "zapier",
            "would_create": "workflow",
            "workflow_name": result.workflow_name,
            "total_nodes": result.total_nodes,
            "mapped_nodes": result.mapped_nodes,
            "unmapped_nodes": result.unmapped_nodes,
            "warnings": result.warnings,
            "canvas_data": result.canvas_data,
        }

    elif source == "n8n":
        try:
            result = import_n8n_workflow(data)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to parse n8n export: {str(e)}")
        return {
            "source": "n8n",
            "would_create": "workflow",
            "workflow_name": result.workflow_name,
            "total_nodes": result.total_nodes,
            "mapped_nodes": result.mapped_nodes,
            "unmapped_nodes": result.unmapped_nodes,
            "warnings": result.warnings,
            "canvas_data": result.canvas_data,
        }

    elif source == "stryda":
        fmt = data.get("format", "")
        if fmt == STRYDA_WORKFLOW_FORMAT:
            wf = data.get("workflow", {})
            return {
                "source": "stryda",
                "would_create": "workflow",
                "name": wf.get("name", "Unnamed"),
                "node_count": len((wf.get("canvas_data") or {}).get("nodes", [])),
            }
        elif fmt == STRYDA_AGENT_FORMAT:
            ag = data.get("agent", {})
            return {
                "source": "stryda",
                "would_create": "agent",
                "name": ag.get("name", "Unnamed"),
                "model": ag.get("model", ""),
            }
        elif fmt == STRYDA_CHATBOT_FORMAT:
            cb = data.get("chatbot", {})
            return {
                "source": "stryda",
                "would_create": "chatbot",
                "name": cb.get("name", "Unnamed"),
                "model": cb.get("model", ""),
            }
        else:
            raise HTTPException(status_code=400, detail=f"Unknown Stryda format: '{fmt}'")

    else:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown source '{source}'. Expected: zapier, n8n, or stryda",
        )
