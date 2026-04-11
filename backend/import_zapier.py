"""Import Zapier Zap JSON exports into Stryda workflows."""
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


# Zapier app slug -> Stryda integration type
ZAPIER_APP_MAP = {
    "GmailCLI": "gmail",
    "SlackAPI": "slack",
    "SlackBotAPI": "slack",
    "WebhooksCLI": "webhook",
    "WebhooksByZapierCLI": "webhook",
    "FilterCLI": "condition",
    "FormatterCLI": "ai_task",  # Map formatter to AI transform
    "DelayCLI": "delay",
    "GoogleSheetsCLI": "google_sheets",
    "GoogleSheetsV2API": "google_sheets",
    "GoogleCalendarCLI": "google_calendar",
    "GoogleDriveCLI": "google_drive",
    "TrelloCLI": "trello",
    "AsanaCLI": "asana",
    "NotionAPI": "notion",
    "AirtableCLI": "airtable",
    "MailchimpCLI": "mailchimp",
    "HubSpotCLI": "hubspot",
    "StripeCLI": "stripe",
    "ShopifyCLI": "shopify",
    "TypeformCLI": "typeform",
    "DropboxCLI": "dropbox",
    "JIRAAPI": "jira",
    "GithubCLI": "github",
    "TwilioCLI": "twilio",
    "SendGridCLI": "sendgrid",
    "DiscordCLI": "discord",
    "MicrosoftTeamsCLI": "microsoft_teams",
    "SalesforceCLI": "salesforce",
    "ZoomCLI": "zoom",
    "CalendlyCLI": "calendly",
    "IntercomAPI": "intercom",
    "ZendeskCLI": "zendesk",
    "PipedriveAPI": "pipedrive",
    "ClickUpAPI": "clickup",
    "MondayAPI": "monday",
    "LinearAPI": "linear",
    "FigmaAPI": "figma",
    "OpenAICLI": "ai_task",
    "DALL-ECLI": "ai_task",
    "ChatGPTCLI": "ai_task",
}

# Zapier action types -> Stryda node types
ZAPIER_ACTION_MAP = {
    "trigger": "trigger",
    "read": "ai_task",
    "write": "ai_task",
    "search": "ai_task",
    "filter": "condition",
    "delay": "delay",
    "formatter": "ai_task",
}


def import_zapier_zap(zap_json: dict) -> ImportResult:
    """Parse a Zapier Zap JSON export and convert to Stryda workflow format."""
    name = zap_json.get("name", zap_json.get("title", "Imported Zapier Zap"))
    steps = zap_json.get("steps", zap_json.get("nodes", []))

    if not steps:
        # Try alternative format
        steps = zap_json.get("actions", [])

    nodes = []
    edges = []
    unmapped = []
    warnings = []

    for i, step in enumerate(steps):
        app = step.get("app", step.get("selected_api", step.get("type_of", "")))
        action_type = step.get(
            "action", step.get("action_type", step.get("type", "read"))
        )
        params = step.get("params", step.get("parameters", step.get("config", {})))
        label = step.get("title", step.get("name", f"{app} - {action_type}"))

        # Map to Stryda type
        stryda_type = ZAPIER_APP_MAP.get(app)
        if not stryda_type:
            stryda_type = ZAPIER_ACTION_MAP.get(action_type, None)

        node_id = f"node_{i}"
        node = {
            "id": node_id,
            "type": stryda_type or "ai_task",
            "position": {"x": 100 + i * 250, "y": 300},
            "data": {
                "label": label,
                "config": {
                    "original_app": app,
                    "original_action": action_type,
                    **{
                        k: v
                        for k, v in (params or {}).items()
                        if not any(
                            s in k.lower()
                            for s in ["key", "token", "secret", "password"]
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
                    "original_app": app,
                    "original_action": action_type,
                    "node_id": node_id,
                }
            )
            warnings.append(
                f"Step {i+1} ({app}/{action_type}) has no direct Stryda equivalent — mapped to ai_task"
            )

        # Chain: each node connects to the next
        if i > 0:
            edges.append(
                {
                    "id": f"edge_{i-1}_{i}",
                    "source": f"node_{i-1}",
                    "target": node_id,
                    "type": "default",
                }
            )

    canvas_data = {"nodes": nodes, "edges": edges}

    return ImportResult(
        workflow_name=name,
        total_nodes=len(nodes),
        mapped_nodes=len(nodes) - len(unmapped),
        unmapped_nodes=unmapped,
        warnings=warnings,
        canvas_data=canvas_data,
    )
