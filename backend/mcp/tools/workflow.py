"""Workflow-platform tools — Zapier / n8n / Make.

These exist for retrofits: when a user has an existing Zap, n8n workflow, or
Make scenario, they can drive it from an MCP client without rebuilding it
natively. Every invocation still passes through Stryda policy + audit.
"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

from ..adapters.base import Adapter
from ..adapters.workflow import make_adapter, n8n_adapter, zapier_adapter
from ..registry import ToolDef, register


def _make_handler():
    async def _handler(user: User, args: dict, db: AsyncSession, adapter: Adapter) -> dict:
        result = await adapter.execute(user, "trigger", args, db)
        return {
            **result.data,
            "_provider_ref": result.provider_ref,
            "_cost_usd": result.cost_usd,
        }
    return _handler


_TRIGGER_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "connection_id": {"type": "string", "description": "Stryda platform connection ID."},
        "workflow_id": {"type": "string", "description": "The Zap / scenario / workflow ID on the platform."},
        # ``input_data`` is forwarded verbatim to the user's downstream
        # workflow (Zapier / n8n / Make), which accepts arbitrary shapes. Opt
        # out of the additionalProperties lockdown by marking pass-through —
        # the redactor's regex pack still catches PII inside.
        "input_data": {
            "type": "object",
            "description": "Optional payload forwarded to the workflow.",
            "x-pass-through": True,
        },
    },
    "required": ["connection_id", "workflow_id"],
}


register(ToolDef(
    name="workflow.zapier_action",
    description="Trigger a Zap on the user's connected Zapier account.",
    input_schema=_TRIGGER_SCHEMA,
    handler=_make_handler(),
    adapter=zapier_adapter,
    category="workflow",
    risk="medium",
    action_type="workflow_trigger",
    tags=["workflow", "zapier"],
))

register(ToolDef(
    name="workflow.n8n_trigger",
    description="Trigger an n8n workflow on the user's connected n8n instance.",
    input_schema=_TRIGGER_SCHEMA,
    handler=_make_handler(),
    adapter=n8n_adapter,
    category="workflow",
    risk="medium",
    action_type="workflow_trigger",
    tags=["workflow", "n8n"],
))

register(ToolDef(
    name="workflow.make_scenario",
    description="Run a Make scenario on the user's connected Make account.",
    input_schema=_TRIGGER_SCHEMA,
    handler=_make_handler(),
    adapter=make_adapter,
    category="workflow",
    risk="medium",
    action_type="workflow_trigger",
    tags=["workflow", "make"],
))
