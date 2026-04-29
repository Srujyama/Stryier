"""Export engine — serialize Stryda resources to portable JSON formats."""
import json
from datetime import datetime, timezone

STRYDA_WORKFLOW_FORMAT = "stryda-workflow-v1"
STRYDA_AGENT_FORMAT = "stryda-agent-v1"
STRYDA_CHATBOT_FORMAT = "stryda-chatbot-v1"


def export_workflow(workflow) -> dict:
    """Export a workflow to Stryda open format."""
    return {
        "format": STRYDA_WORKFLOW_FORMAT,
        "version": "1.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "workflow": {
            "name": workflow.name,
            "description": workflow.description,
            "trigger_type": workflow.trigger_type,
            "cron_expression": workflow.cron_expression,
            "canvas_data": workflow.canvas_data or {},
            "budget_limit_per_run": workflow.budget_limit_per_run,
            "daily_budget": workflow.daily_budget,
            "monthly_budget": workflow.monthly_budget,
        },
    }


def export_agent(agent) -> dict:
    """Export an agent to Stryda open format."""
    return {
        "format": STRYDA_AGENT_FORMAT,
        "version": "1.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "agent": {
            "name": agent.name,
            "goal": agent.goal,
            "instructions": agent.instructions,
            "model": agent.model,
            "allowed_integrations": agent.allowed_integrations or [],
            "allowed_actions": agent.allowed_actions or [],
            "max_actions_per_run": agent.max_actions_per_run,
            "max_cost_per_run": agent.max_cost_per_run,
            "require_approval": agent.require_approval,
            "trigger_type": agent.trigger_type,
        },
    }


def export_chatbot(chatbot) -> dict:
    """Export a chatbot to Stryda open format."""
    return {
        "format": STRYDA_CHATBOT_FORMAT,
        "version": "1.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "chatbot": {
            "name": chatbot.name,
            "instructions": chatbot.instructions,
            "model": chatbot.model,
            "welcome_message": chatbot.welcome_message,
            "placeholder_text": chatbot.placeholder_text,
            "primary_color": chatbot.primary_color,
            "position": chatbot.position,
            "knowledge_text": chatbot.knowledge_text,
            "max_tokens": chatbot.max_tokens,
            "temperature": chatbot.temperature,
        },
    }
