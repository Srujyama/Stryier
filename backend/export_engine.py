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


def export_workflow_as_n8n(workflow) -> dict:
    """Export a workflow in n8n-compatible format."""
    canvas = workflow.canvas_data or {}
    nodes_data = canvas.get("nodes", [])
    edges_data = canvas.get("edges", [])

    # Map Stryda node types to n8n node types
    STRYDA_TO_N8N = {
        "ai_task": "n8n-nodes-base.openAi",
        "condition": "n8n-nodes-base.if",
        "webhook": "n8n-nodes-base.webhook",
        "delay": "n8n-nodes-base.wait",
        "code": "n8n-nodes-base.code",
        "email": "n8n-nodes-base.emailSend",
        "slack": "n8n-nodes-base.slack",
        "gmail": "n8n-nodes-base.gmail",
        "http_request": "n8n-nodes-base.httpRequest",
        "google_sheets": "n8n-nodes-base.googleSheets",
        "set_variable": "n8n-nodes-base.set",
        "trigger": "n8n-nodes-base.manualTrigger",
    }

    n8n_nodes = []
    for i, node in enumerate(nodes_data):
        node_type = node.get("type", "unknown")
        n8n_type = STRYDA_TO_N8N.get(node_type, "n8n-nodes-base.noOp")
        position = node.get("position", {})
        n8n_nodes.append(
            {
                "id": node.get("id", str(i)),
                "name": node.get("data", {}).get("label", f"Node {i}"),
                "type": n8n_type,
                "position": [position.get("x", i * 200), position.get("y", 300)],
                "parameters": node.get("data", {}).get("config", {}),
            }
        )

    # Build connections from edges
    connections = {}
    for edge in edges_data:
        source = edge.get("source", "")
        target = edge.get("target", "")
        if source not in connections:
            connections[source] = {"main": [[]]}
        connections[source]["main"][0].append(
            {"node": target, "type": "main", "index": 0}
        )

    return {
        "name": workflow.name,
        "nodes": n8n_nodes,
        "connections": connections,
        "settings": {"executionOrder": "v1"},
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
