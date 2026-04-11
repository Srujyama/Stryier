"""Import n8n workflow JSON exports into Stryda workflows."""
import logging
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)


@dataclass
class ImportResult:
    workflow_name: str
    total_nodes: int
    mapped_nodes: int
    unmapped_nodes: list[dict] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    canvas_data: dict = field(default_factory=dict)


# n8n node types -> Stryda types
N8N_NODE_MAP = {
    "n8n-nodes-base.slack": "slack",
    "n8n-nodes-base.gmail": "gmail",
    "n8n-nodes-base.googleSheets": "google_sheets",
    "n8n-nodes-base.httpRequest": "http_request",
    "n8n-nodes-base.webhook": "webhook",
    "n8n-nodes-base.if": "condition",
    "n8n-nodes-base.switch": "condition",
    "n8n-nodes-base.set": "set_variable",
    "n8n-nodes-base.code": "code",
    "n8n-nodes-base.wait": "delay",
    "n8n-nodes-base.emailSend": "email",
    "n8n-nodes-base.manualTrigger": "trigger",
    "n8n-nodes-base.scheduleTrigger": "trigger",
    "n8n-nodes-base.cronTrigger": "trigger",
    "n8n-nodes-base.noOp": "ai_task",
    "n8n-nodes-base.function": "code",
    "n8n-nodes-base.functionItem": "code",
    "n8n-nodes-base.merge": "ai_task",
    "n8n-nodes-base.splitInBatches": "ai_task",
    "@n8n/n8n-nodes-langchain.openAi": "ai_task",
    "@n8n/n8n-nodes-langchain.lmChatOpenAi": "ai_task",
    "@n8n/n8n-nodes-langchain.lmChatAnthropic": "ai_task",
    "n8n-nodes-base.notion": "notion",
    "n8n-nodes-base.airtable": "airtable",
    "n8n-nodes-base.trello": "trello",
    "n8n-nodes-base.jira": "jira",
    "n8n-nodes-base.github": "github",
    "n8n-nodes-base.discord": "discord",
    "n8n-nodes-base.microsoftTeams": "microsoft_teams",
    "n8n-nodes-base.googleCalendar": "google_calendar",
    "n8n-nodes-base.googleDrive": "google_drive",
    "n8n-nodes-base.hubspot": "hubspot",
    "n8n-nodes-base.salesforce": "salesforce",
    "n8n-nodes-base.stripe": "stripe",
    "n8n-nodes-base.twilio": "twilio",
    "n8n-nodes-base.sendGrid": "sendgrid",
}


def import_n8n_workflow(n8n_json: dict) -> ImportResult:
    """Parse an n8n workflow JSON export and convert to Stryda format."""
    name = n8n_json.get("name", "Imported n8n Workflow")
    n8n_nodes = n8n_json.get("nodes", [])
    n8n_connections = n8n_json.get("connections", {})

    nodes = []
    edges = []
    unmapped = []
    warnings = []
    node_id_map = {}  # n8n node name -> stryda node id

    for i, n8n_node in enumerate(n8n_nodes):
        n8n_type = n8n_node.get("type", "")
        n8n_name = n8n_node.get("name", f"Node {i}")
        params = n8n_node.get("parameters", {})
        position = n8n_node.get("position", [i * 250, 300])

        stryda_type = N8N_NODE_MAP.get(n8n_type)
        node_id = f"node_{i}"
        node_id_map[n8n_name] = node_id

        node = {
            "id": node_id,
            "type": stryda_type or "ai_task",
            "position": {
                "x": position[0]
                if isinstance(position, list)
                else position.get("x", 0),
                "y": position[1]
                if isinstance(position, list)
                else position.get("y", 0),
            },
            "data": {
                "label": n8n_name,
                "config": {
                    "original_n8n_type": n8n_type,
                    **{
                        k: v
                        for k, v in params.items()
                        if not any(
                            s in k.lower()
                            for s in ["key", "token", "secret", "credential"]
                        )
                    },
                },
                "integration": stryda_type or "custom",
            },
        }
        nodes.append(node)

        if not stryda_type:
            unmapped.append(
                {
                    "original_type": n8n_type,
                    "original_name": n8n_name,
                    "node_id": node_id,
                }
            )
            warnings.append(
                f"n8n node '{n8n_name}' ({n8n_type}) has no direct Stryda equivalent — mapped to ai_task"
            )

    # Convert n8n connections to Stryda edges
    edge_count = 0
    for source_name, outputs in n8n_connections.items():
        source_id = node_id_map.get(source_name)
        if not source_id:
            continue
        main_outputs = outputs.get("main", [])
        for output_group in main_outputs:
            for connection in output_group or []:
                target_name = connection.get("node", "")
                target_id = node_id_map.get(target_name)
                if target_id:
                    edges.append(
                        {
                            "id": f"edge_{edge_count}",
                            "source": source_id,
                            "target": target_id,
                            "type": "default",
                        }
                    )
                    edge_count += 1

    return ImportResult(
        workflow_name=name,
        total_nodes=len(nodes),
        mapped_nodes=len(nodes) - len(unmapped),
        unmapped_nodes=unmapped,
        warnings=warnings,
        canvas_data={"nodes": nodes, "edges": edges},
    )
