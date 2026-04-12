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

# ── Validation constants ──
MAX_NAME_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 5000
MAX_INSTRUCTIONS_LENGTH = 50_000
MAX_KNOWLEDGE_TEXT_LENGTH = 500_000
MAX_IMPORT_NODES = 500
MAX_IMPORT_PAYLOAD_KEYS = 5000
VALID_IMPORT_SOURCES = {"zapier", "n8n", "stryda"}
VALID_TRIGGER_TYPES = {"manual", "schedule", "webhook", "form"}
VALID_POSITIONS = {"bottom-right", "bottom-left", "top-right", "top-left"}
MIN_TEMPERATURE = 0.0
MAX_TEMPERATURE = 2.0
MIN_MAX_TOKENS = 1
MAX_MAX_TOKENS = 32_768


def _clamp_str(val, max_len: int, default: str = "") -> str:
    """Truncate a string value to max_len, returning default if not a string."""
    if not isinstance(val, str):
        return default
    return val[:max_len]


def _clamp_float(val, lo: float, hi: float, default: float) -> float:
    """Clamp a numeric value between lo and hi."""
    try:
        v = float(val)
        return max(lo, min(hi, v))
    except (TypeError, ValueError):
        return default


def _clamp_int(val, lo: int, hi: int, default: int) -> int:
    """Clamp an integer value between lo and hi."""
    try:
        v = int(val)
        return max(lo, min(hi, v))
    except (TypeError, ValueError):
        return default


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

    # Validate imported data
    if result.total_nodes > MAX_IMPORT_NODES:
        raise HTTPException(status_code=400, detail=f"Import exceeds max {MAX_IMPORT_NODES} nodes ({result.total_nodes} found)")

    # Create the workflow
    workflow = Workflow(
        id=new_id(),
        user_id=user.id,
        name=_clamp_str(result.workflow_name, MAX_NAME_LENGTH, "Imported Zapier Workflow"),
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
        logger.warning("Failed to log audit for Zapier import of workflow %s", workflow.id, exc_info=True)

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

    # Validate imported data
    if result.total_nodes > MAX_IMPORT_NODES:
        raise HTTPException(status_code=400, detail=f"Import exceeds max {MAX_IMPORT_NODES} nodes ({result.total_nodes} found)")

    # Create the workflow
    workflow = Workflow(
        id=new_id(),
        user_id=user.id,
        name=_clamp_str(result.workflow_name, MAX_NAME_LENGTH, "Imported n8n Workflow"),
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
        logger.warning("Failed to log audit for n8n import of workflow %s", workflow.id, exc_info=True)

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
        if not isinstance(wf_data, dict):
            raise HTTPException(status_code=400, detail="'workflow' must be an object")
        canvas = wf_data.get("canvas_data", {})
        if isinstance(canvas, dict) and len(canvas.get("nodes", [])) > MAX_IMPORT_NODES:
            raise HTTPException(status_code=400, detail=f"Import exceeds max {MAX_IMPORT_NODES} nodes")
        trigger = wf_data.get("trigger_type", "manual")
        if trigger not in VALID_TRIGGER_TYPES:
            trigger = "manual"
        workflow = Workflow(
            id=new_id(),
            user_id=user.id,
            name=_clamp_str(wf_data.get("name"), MAX_NAME_LENGTH, "Imported Workflow"),
            description=_clamp_str(wf_data.get("description"), MAX_DESCRIPTION_LENGTH, ""),
            trigger_type=trigger,
            cron_expression=_clamp_str(wf_data.get("cron_expression"), 100, ""),
            canvas_data=canvas if isinstance(canvas, dict) else {},
            budget_limit_per_run=_clamp_float(wf_data.get("budget_limit_per_run"), 0.0, 1000.0, 1.0),
            daily_budget=_clamp_float(wf_data.get("daily_budget"), 0.0, 10000.0, 10.0),
            monthly_budget=_clamp_float(wf_data.get("monthly_budget"), 0.0, 100000.0, 50.0),
        )
        db.add(workflow)
        await db.commit()
        await db.refresh(workflow)
        return {"type": "workflow", "id": workflow.id, "name": workflow.name}

    elif fmt == STRYDA_AGENT_FORMAT:
        ag_data = data.get("agent", {})
        if not isinstance(ag_data, dict):
            raise HTTPException(status_code=400, detail="'agent' must be an object")
        agent = Agent(
            user_id=user.id,
            name=_clamp_str(ag_data.get("name"), MAX_NAME_LENGTH, "Imported Agent"),
            goal=_clamp_str(ag_data.get("goal"), MAX_DESCRIPTION_LENGTH, ""),
            instructions=_clamp_str(ag_data.get("instructions"), MAX_INSTRUCTIONS_LENGTH, ""),
            model=_clamp_str(ag_data.get("model"), 100, "claude-sonnet-4-20250514"),
            allowed_integrations=ag_data.get("allowed_integrations", []) if isinstance(ag_data.get("allowed_integrations"), list) else [],
            allowed_actions=ag_data.get("allowed_actions", []) if isinstance(ag_data.get("allowed_actions"), list) else [],
            max_actions_per_run=_clamp_int(ag_data.get("max_actions_per_run"), 1, 100, 10),
            max_cost_per_run=_clamp_float(ag_data.get("max_cost_per_run"), 0.0, 1000.0, 1.0),
            require_approval=bool(ag_data.get("require_approval", False)),
            trigger_type=ag_data.get("trigger_type", "manual") if ag_data.get("trigger_type") in VALID_TRIGGER_TYPES else "manual",
        )
        db.add(agent)
        await db.commit()
        await db.refresh(agent)
        return {"type": "agent", "id": agent.id, "name": agent.name}

    elif fmt == STRYDA_CHATBOT_FORMAT:
        cb_data = data.get("chatbot", {})
        if not isinstance(cb_data, dict):
            raise HTTPException(status_code=400, detail="'chatbot' must be an object")
        position = cb_data.get("position", "bottom-right")
        if position not in VALID_POSITIONS:
            position = "bottom-right"
        chatbot = Chatbot(
            user_id=user.id,
            name=_clamp_str(cb_data.get("name"), MAX_NAME_LENGTH, "Imported Chatbot"),
            instructions=_clamp_str(cb_data.get("instructions"), MAX_INSTRUCTIONS_LENGTH, "You are a helpful assistant."),
            model=_clamp_str(cb_data.get("model"), 100, "claude-sonnet-4-20250514"),
            welcome_message=_clamp_str(cb_data.get("welcome_message"), 1000, "Hi! How can I help you today?"),
            placeholder_text=_clamp_str(cb_data.get("placeholder_text"), 200, "Type a message..."),
            primary_color=_clamp_str(cb_data.get("primary_color"), 20, "#7C3AED"),
            position=position,
            knowledge_text=_clamp_str(cb_data.get("knowledge_text"), MAX_KNOWLEDGE_TEXT_LENGTH, ""),
            max_tokens=_clamp_int(cb_data.get("max_tokens"), MIN_MAX_TOKENS, MAX_MAX_TOKENS, 1024),
            temperature=_clamp_float(cb_data.get("temperature"), MIN_TEMPERATURE, MAX_TEMPERATURE, 0.7),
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
    source = req.get("source", "").lower().strip()
    data = req.get("data", {})
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="'data' must be an object")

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
