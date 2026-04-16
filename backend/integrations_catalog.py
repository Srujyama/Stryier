"""Integration catalog — defines all available apps, their auth methods, and actions.

This is the static registry of every app Stryda can connect to.
Each entry defines: name, category, auth type, OAuth URLs, scopes, and available actions/triggers.

To add a new app: add an entry to APP_CATALOG below. No code changes needed.
"""

from __future__ import annotations
from dataclasses import dataclass, field


@dataclass
class ActionField:
    """A parameter/field that an action accepts."""
    key: str               # Field name in the API request (e.g., "channel", "text")
    label: str             # Human-readable label (e.g., "Channel", "Message Text")
    type: str = "string"   # "string", "number", "boolean", "email", "url", "text" (long), "select"
    required: bool = True
    default: str = ""
    description: str = ""
    options: list[str] = field(default_factory=list)  # For "select" type


@dataclass
class AppAction:
    """A single action or trigger an app supports."""
    key: str
    label: str
    description: str
    type: str = "action"       # "action" or "trigger"
    endpoint: str = ""         # API path (e.g., "/chat.postMessage"); empty = use /{key}
    method: str = "POST"       # HTTP method
    fields: list[ActionField] = field(default_factory=list)  # Parameters this action accepts


@dataclass
class AppDefinition:
    """Full definition of an integrable app."""
    id: str
    name: str
    description: str
    category: str
    icon_url: str  # URL to app icon (we use simple-icons CDN or brand URLs)
    color: str  # Brand color hex
    auth_type: str  # "oauth2", "api_key", "webhook", "none"
    # OAuth2 config (only if auth_type == "oauth2")
    oauth_authorize_url: str = ""
    oauth_token_url: str = ""
    oauth_scopes: list[str] = field(default_factory=list)
    # API key config (only if auth_type == "api_key")
    api_key_header: str = ""
    api_key_url: str = ""  # URL to get an API key
    # Base URL for API calls
    base_url: str = ""
    # Available actions and triggers
    actions: list[AppAction] = field(default_factory=list)
    # Whether this app has a working execution handler (False = "coming soon")
    is_available: bool = False
    is_popular: bool = False


# ═══════════════════════════════════════════════════════════════
# THE CATALOG
# ═══════════════════════════════════════════════════════════════

APP_CATALOG: list[AppDefinition] = [
    # ──────────── Communication ────────────
    AppDefinition(
        id="slack", name="Slack", description="Send messages, create channels, manage notifications",
        category="Communication", icon_url="https://cdn.simpleicons.org/slack", color="#4A154B",
        auth_type="oauth2", is_popular=True, is_available=True,
        api_key_url="https://api.slack.com/apps",
        oauth_authorize_url="https://slack.com/oauth/v2/authorize",
        oauth_token_url="https://slack.com/api/oauth.v2.access",
        oauth_scopes=["chat:write", "channels:read", "users:read"],
        base_url="https://slack.com/api",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a channel or user",
                endpoint="/chat.postMessage", method="POST", fields=[
                    ActionField(key="channel", label="Channel", description="Channel ID or name (e.g., #general)"),
                    ActionField(key="text", label="Message Text", type="text", description="The message content"),
                ]),
            AppAction(key="create_channel", label="Create Channel", description="Create a new Slack channel",
                endpoint="/conversations.create", method="POST", fields=[
                    ActionField(key="name", label="Channel Name", description="Name for the new channel (lowercase, no spaces)"),
                    ActionField(key="is_private", label="Private", type="boolean", required=False, default="false"),
                ]),
            AppAction(key="add_reaction", label="Add Reaction", description="Add an emoji reaction to a message",
                endpoint="/reactions.add", method="POST", fields=[
                    ActionField(key="channel", label="Channel", description="Channel containing the message"),
                    ActionField(key="timestamp", label="Message Timestamp", description="Timestamp of the message"),
                    ActionField(key="name", label="Emoji Name", description="Emoji name without colons (e.g., thumbsup)"),
                ]),
            AppAction(key="new_message", label="New Message", description="Triggers when a new message is posted", type="trigger"),
        ],
    ),
    AppDefinition(
        id="discord", name="Discord", description="Send messages, manage servers, create channels",
        category="Communication", icon_url="https://cdn.simpleicons.org/discord", color="#5865F2",
        auth_type="oauth2", is_popular=True, is_available=True,
        api_key_url="https://discord.com/developers/applications",
        oauth_authorize_url="https://discord.com/api/oauth2/authorize",
        oauth_token_url="https://discord.com/api/oauth2/token",
        oauth_scopes=["bot", "guilds"],
        base_url="https://discord.com/api/v10",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a channel",
                endpoint="/channels/{channel_id}/messages", method="POST", fields=[
                    ActionField(key="channel_id", label="Channel ID", description="The Discord channel ID"),
                    ActionField(key="content", label="Message Content", type="text", description="The message text"),
                ]),
            AppAction(key="create_channel", label="Create Channel", description="Create a new channel in a server",
                endpoint="/guilds/{guild_id}/channels", method="POST", fields=[
                    ActionField(key="guild_id", label="Server ID", description="The Discord server (guild) ID"),
                    ActionField(key="name", label="Channel Name", description="Name for the new channel"),
                    ActionField(key="type", label="Channel Type", type="select", required=False, default="0",
                        options=["0:Text", "2:Voice"], description="Type of channel"),
                ]),
        ],
    ),
    AppDefinition(
        id="microsoft_teams", name="Microsoft Teams", description="Send messages, create teams and channels",
        category="Communication", icon_url="https://cdn.simpleicons.org/microsoftteams", color="#6264A7",
        auth_type="oauth2",
        api_key_url="https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps",
        oauth_authorize_url="https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        oauth_token_url="https://login.microsoftonline.com/common/oauth2/v2.0/token",
        oauth_scopes=["https://graph.microsoft.com/Chat.ReadWrite"],
        base_url="https://graph.microsoft.com/v1.0",
        actions=[AppAction(key="send_message", label="Send Message", description="Send a message in a channel",
            endpoint="/teams/{team_id}/channels/{channel_id}/messages", method="POST", fields=[
                ActionField(key="team_id", label="Team ID", description="Microsoft Teams team ID"),
                ActionField(key="channel_id", label="Channel ID", description="Channel ID within the team"),
                ActionField(key="body", label="Message Content", type="text", description="Message content"),
            ])],
    ),
    AppDefinition(
        id="twilio", name="Twilio", description="Send SMS, make calls, WhatsApp messaging",
        category="Communication", icon_url="https://cdn.simpleicons.org/twilio", color="#F22F46",
        auth_type="api_key",
        api_key_url="https://console.twilio.com",
        base_url="https://api.twilio.com/2010-04-01",
        actions=[
            AppAction(key="send_sms", label="Send SMS", description="Send an SMS message",
                endpoint="/Accounts/{account_sid}/Messages.json", method="POST", fields=[
                    ActionField(key="To", label="To Phone Number", description="Recipient phone number (E.164 format, e.g., +15551234567)"),
                    ActionField(key="From", label="From Phone Number", description="Your Twilio phone number"),
                    ActionField(key="Body", label="Message Body", type="text", description="The SMS message text"),
                ]),
            AppAction(key="send_whatsapp", label="Send WhatsApp", description="Send a WhatsApp message",
                endpoint="/Accounts/{account_sid}/Messages.json", method="POST", fields=[
                    ActionField(key="To", label="To", description="Recipient (whatsapp:+15551234567)"),
                    ActionField(key="From", label="From", description="Your Twilio WhatsApp number (whatsapp:+...)"),
                    ActionField(key="Body", label="Message Body", type="text", description="The WhatsApp message text"),
                ]),
        ],
    ),

    # ──────────── Email ────────────
    AppDefinition(
        id="gmail", name="Gmail", description="Send emails, read inbox, manage labels",
        category="Email", icon_url="https://cdn.simpleicons.org/gmail", color="#EA4335",
        auth_type="oauth2", is_popular=True, is_available=True,
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"],
        base_url="https://gmail.googleapis.com/gmail/v1",
        actions=[
            AppAction(key="send_email", label="Send Email", description="Send an email",
                endpoint="/users/me/messages/send", method="POST", fields=[
                    ActionField(key="to", label="To", type="email", description="Recipient email address"),
                    ActionField(key="subject", label="Subject", description="Email subject line"),
                    ActionField(key="body", label="Body", type="text", description="Email body (plain text or HTML)"),
                    ActionField(key="cc", label="CC", type="email", required=False, description="CC recipients (comma-separated)"),
                ]),
            AppAction(key="new_email", label="New Email", description="Triggers on new email", type="trigger"),
        ],
    ),
    AppDefinition(
        id="outlook", name="Microsoft Outlook", description="Send emails, manage calendar, read inbox",
        category="Email", icon_url="https://cdn.simpleicons.org/microsoftoutlook", color="#0078D4",
        auth_type="oauth2", is_available=True,
        api_key_url="https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps",
        oauth_authorize_url="https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        oauth_token_url="https://login.microsoftonline.com/common/oauth2/v2.0/token",
        oauth_scopes=["Mail.Send", "Mail.Read"],
        base_url="https://graph.microsoft.com/v1.0",
        actions=[AppAction(key="send_email", label="Send Email", description="Send an email via Outlook",
            endpoint="/me/sendMail", method="POST", fields=[
                ActionField(key="to", label="To", type="email", description="Recipient email address"),
                ActionField(key="subject", label="Subject", description="Email subject line"),
                ActionField(key="body", label="Body", type="text", description="Email body content"),
            ])],
    ),
    AppDefinition(
        id="sendgrid", name="SendGrid", description="Send transactional and marketing emails at scale",
        category="Email", icon_url="https://cdn.simpleicons.org/sendgrid", color="#1A82E2",
        auth_type="api_key", api_key_url="https://app.sendgrid.com/settings/api_keys",
        base_url="https://api.sendgrid.com/v3",
        actions=[
            AppAction(key="send_email", label="Send Email", description="Send a transactional email",
                endpoint="/mail/send", method="POST", fields=[
                    ActionField(key="to", label="To Email", type="email", description="Recipient email address"),
                    ActionField(key="subject", label="Subject", description="Email subject line"),
                    ActionField(key="content", label="Content", type="text", description="Email body (HTML or plain text)"),
                    ActionField(key="from", label="From Email", type="email", description="Verified sender email"),
                ]),
        ],
    ),
    AppDefinition(
        id="mailchimp", name="Mailchimp", description="Manage email lists, send campaigns, track analytics",
        category="Email", icon_url="https://cdn.simpleicons.org/mailchimp", color="#FFE01B",
        auth_type="oauth2",
        api_key_url="https://mailchimp.com/developer/marketing/guides/quick-start/#generate-your-api-key",
        oauth_authorize_url="https://login.mailchimp.com/oauth2/authorize",
        oauth_token_url="https://login.mailchimp.com/oauth2/token",
        actions=[AppAction(key="add_subscriber", label="Add Subscriber", description="Add a contact to a list",
            endpoint="/3.0/lists/{list_id}/members", method="POST", fields=[
                ActionField(key="list_id", label="List ID", description="The Mailchimp list/audience ID"),
                ActionField(key="email_address", label="Email Address", type="email", description="Subscriber email address"),
                ActionField(key="status", label="Status", type="select", default="subscribed",
                    options=["subscribed", "pending"], description="Subscription status"),
            ])],
    ),

    # ──────────── Productivity ────────────
    AppDefinition(
        id="google_sheets", name="Google Sheets", description="Read, write, and update spreadsheet data",
        category="Productivity", icon_url="https://cdn.simpleicons.org/googlesheets", color="#34A853",
        auth_type="oauth2", is_popular=True, is_available=True,
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/spreadsheets"],
        base_url="https://sheets.googleapis.com/v4",
        actions=[
            AppAction(key="append_row", label="Append Row", description="Add a row to a spreadsheet",
                endpoint="/spreadsheets/{spreadsheet_id}/values/{range}:append", method="POST", fields=[
                    ActionField(key="spreadsheet_id", label="Spreadsheet ID", description="The ID from the spreadsheet URL"),
                    ActionField(key="range", label="Range", description="Sheet range (e.g., Sheet1!A:Z)", default="Sheet1"),
                    ActionField(key="values", label="Row Values", type="text", description="Comma-separated values for the new row"),
                ]),
            AppAction(key="update_row", label="Update Row", description="Update an existing row",
                endpoint="/spreadsheets/{spreadsheet_id}/values/{range}", method="PUT", fields=[
                    ActionField(key="spreadsheet_id", label="Spreadsheet ID", description="The ID from the spreadsheet URL"),
                    ActionField(key="range", label="Range", description="Cell range to update (e.g., Sheet1!A2:D2)"),
                    ActionField(key="values", label="Values", type="text", description="Comma-separated values to write"),
                ]),
            AppAction(key="read_rows", label="Read Rows", description="Read rows from a sheet",
                endpoint="/spreadsheets/{spreadsheet_id}/values/{range}", method="GET", fields=[
                    ActionField(key="spreadsheet_id", label="Spreadsheet ID", description="The ID from the spreadsheet URL"),
                    ActionField(key="range", label="Range", description="Range to read (e.g., Sheet1!A1:D10)"),
                ]),
            AppAction(key="new_row", label="New Row", description="Triggers when a row is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="google_docs", name="Google Docs", description="Create and edit documents",
        category="Productivity", icon_url="https://cdn.simpleicons.org/googledocs", color="#4285F4",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/documents"],
        base_url="https://docs.googleapis.com/v1",
        actions=[AppAction(key="create_doc", label="Create Document", description="Create a new Google Doc",
            endpoint="/documents", method="POST", fields=[
                ActionField(key="title", label="Document Title", description="Title for the new document"),
            ])],
    ),
    AppDefinition(
        id="google_drive", name="Google Drive", description="Upload, organize, and share files",
        category="Productivity", icon_url="https://cdn.simpleicons.org/googledrive", color="#4285F4",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/drive"],
        base_url="https://www.googleapis.com/drive/v3",
        actions=[
            AppAction(key="upload_file", label="Upload File", description="Upload a file to Drive",
                endpoint="/files", method="POST", fields=[
                    ActionField(key="name", label="File Name", description="Name for the file"),
                    ActionField(key="mimeType", label="MIME Type", required=False, description="MIME type of the file"),
                ]),
            AppAction(key="new_file", label="New File", description="Triggers when a file is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="notion", name="Notion", description="Create pages, update databases, manage workspace",
        category="Productivity", icon_url="https://cdn.simpleicons.org/notion/white", color="#000000",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://www.notion.so/my-integrations",
        oauth_authorize_url="https://api.notion.com/v1/oauth/authorize",
        oauth_token_url="https://api.notion.com/v1/oauth/token",
        base_url="https://api.notion.com/v1",
        actions=[
            AppAction(key="create_page", label="Create Page", description="Create a new Notion page",
                endpoint="/pages", method="POST", fields=[
                    ActionField(key="parent_id", label="Parent Page/DB ID", description="ID of the parent page or database"),
                    ActionField(key="title", label="Title", description="Page title"),
                    ActionField(key="content", label="Content", type="text", required=False, description="Page content (markdown)"),
                ]),
            AppAction(key="update_page", label="Update Page", description="Update a page's properties",
                endpoint="/pages/{page_id}", method="PATCH", fields=[
                    ActionField(key="page_id", label="Page ID", description="The Notion page ID to update"),
                    ActionField(key="properties", label="Properties", type="text", description="JSON object of properties to update"),
                ]),
            AppAction(key="add_db_row", label="Add Database Row", description="Add a row to a Notion database",
                endpoint="/pages", method="POST", fields=[
                    ActionField(key="database_id", label="Database ID", description="The Notion database ID"),
                    ActionField(key="properties", label="Properties", type="text", description="JSON object of row properties"),
                ]),
            AppAction(key="new_db_row", label="New Database Row", description="Triggers on new row", type="trigger"),
        ],
    ),
    AppDefinition(
        id="airtable", name="Airtable", description="Create, read, update records in bases",
        category="Productivity", icon_url="https://cdn.simpleicons.org/airtable", color="#18BFFF",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://airtable.com/create/tokens",
        oauth_authorize_url="https://airtable.com/oauth2/v1/authorize",
        oauth_token_url="https://airtable.com/oauth2/v1/token",
        base_url="https://api.airtable.com/v0",
        actions=[
            AppAction(key="create_record", label="Create Record", description="Create a new record",
                endpoint="/{base_id}/{table_name}", method="POST", fields=[
                    ActionField(key="base_id", label="Base ID", description="The Airtable base ID"),
                    ActionField(key="table_name", label="Table Name", description="Name of the table"),
                    ActionField(key="fields", label="Fields", type="text", description="JSON object of field name → value pairs"),
                ]),
            AppAction(key="update_record", label="Update Record", description="Update an existing record",
                endpoint="/{base_id}/{table_name}/{record_id}", method="PATCH", fields=[
                    ActionField(key="base_id", label="Base ID", description="The Airtable base ID"),
                    ActionField(key="table_name", label="Table Name", description="Name of the table"),
                    ActionField(key="record_id", label="Record ID", description="The record ID to update"),
                    ActionField(key="fields", label="Fields", type="text", description="JSON object of field name → value pairs"),
                ]),
            AppAction(key="new_record", label="New Record", description="Triggers on new record", type="trigger"),
        ],
    ),
    AppDefinition(
        id="todoist", name="Todoist", description="Create tasks, manage projects, set reminders",
        category="Productivity", icon_url="https://cdn.simpleicons.org/todoist", color="#E44332",
        auth_type="oauth2",
        api_key_url="https://app.todoist.com/app/settings/integrations/developer",
        oauth_authorize_url="https://todoist.com/oauth/authorize",
        oauth_token_url="https://todoist.com/oauth/access_token",
        base_url="https://api.todoist.com/rest/v2",
        actions=[AppAction(key="create_task", label="Create Task", description="Create a new task",
            endpoint="/tasks", method="POST", fields=[
                ActionField(key="content", label="Task Content", description="The task content/title"),
                ActionField(key="due_string", label="Due Date", required=False, description="Due date in natural language (e.g., 'tomorrow', 'every monday')"),
                ActionField(key="priority", label="Priority", type="number", required=False, description="Priority level (1-4, where 4 is highest)"),
                ActionField(key="project_id", label="Project ID", required=False, description="The project to add the task to"),
            ])],
    ),
    AppDefinition(
        id="asana", name="Asana", description="Create tasks, manage projects, track work",
        category="Productivity", icon_url="https://cdn.simpleicons.org/asana", color="#F06A6A",
        auth_type="oauth2",
        api_key_url="https://app.asana.com/0/my-apps",
        oauth_authorize_url="https://app.asana.com/-/oauth_authorize",
        oauth_token_url="https://app.asana.com/-/oauth_token",
        base_url="https://app.asana.com/api/1.0",
        actions=[AppAction(key="create_task", label="Create Task", description="Create a new Asana task",
            endpoint="/tasks", method="POST", fields=[
                ActionField(key="name", label="Task Name", description="Name of the task"),
                ActionField(key="workspace", label="Workspace ID", description="The workspace to create the task in"),
                ActionField(key="projects", label="Project ID", required=False, description="Project to add the task to"),
                ActionField(key="notes", label="Notes", type="text", required=False, description="Task description/notes"),
                ActionField(key="due_on", label="Due Date", required=False, description="Due date (YYYY-MM-DD)"),
            ])],
    ),
    AppDefinition(
        id="trello", name="Trello", description="Create cards, manage boards, move lists",
        category="Productivity", icon_url="https://cdn.simpleicons.org/trello", color="#0052CC",
        auth_type="oauth2",
        api_key_url="https://trello.com/power-ups/admin",
        oauth_authorize_url="https://trello.com/1/authorize",
        oauth_token_url="https://trello.com/1/OAuthGetAccessToken",
        base_url="https://api.trello.com/1",
        actions=[AppAction(key="create_card", label="Create Card", description="Create a new Trello card",
            endpoint="/cards", method="POST", fields=[
                ActionField(key="name", label="Card Name", description="Name of the card"),
                ActionField(key="idList", label="List ID", description="ID of the list to add the card to"),
                ActionField(key="desc", label="Description", type="text", required=False, description="Card description"),
                ActionField(key="due", label="Due Date", required=False, description="Due date (ISO 8601)"),
            ])],
    ),

    # ──────────── CRM & Sales ────────────
    AppDefinition(
        id="hubspot", name="HubSpot", description="Manage contacts, deals, companies, and tickets",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/hubspot", color="#FF7A59",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://developers.hubspot.com/docs/api/private-apps",
        oauth_authorize_url="https://app.hubspot.com/oauth/authorize",
        oauth_token_url="https://api.hubapi.com/oauth/v1/token",
        oauth_scopes=["crm.objects.contacts.write", "crm.objects.deals.write"],
        base_url="https://api.hubapi.com",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact",
                endpoint="/crm/v3/objects/contacts", method="POST", fields=[
                    ActionField(key="email", label="Email", type="email", description="Contact email address"),
                    ActionField(key="firstname", label="First Name", required=False, description="Contact first name"),
                    ActionField(key="lastname", label="Last Name", required=False, description="Contact last name"),
                    ActionField(key="phone", label="Phone", required=False, description="Phone number"),
                    ActionField(key="company", label="Company", required=False, description="Company name"),
                ]),
            AppAction(key="create_deal", label="Create Deal", description="Create a new deal",
                endpoint="/crm/v3/objects/deals", method="POST", fields=[
                    ActionField(key="dealname", label="Deal Name", description="Name of the deal"),
                    ActionField(key="amount", label="Amount", type="number", required=False, description="Deal amount"),
                    ActionField(key="pipeline", label="Pipeline", required=False, default="default", description="Pipeline ID"),
                    ActionField(key="dealstage", label="Deal Stage", required=False, description="Stage ID in the pipeline"),
                ]),
            AppAction(key="update_contact", label="Update Contact", description="Update a contact's properties",
                endpoint="/crm/v3/objects/contacts/{contact_id}", method="PATCH", fields=[
                    ActionField(key="contact_id", label="Contact ID", description="The HubSpot contact ID"),
                    ActionField(key="properties", label="Properties", type="text", description="JSON object of properties to update"),
                ]),
            AppAction(key="new_contact", label="New Contact", description="Triggers on new contact", type="trigger"),
        ],
    ),
    AppDefinition(
        id="salesforce", name="Salesforce", description="Manage leads, contacts, opportunities, cases",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/salesforce", color="#00A1E0",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://help.salesforce.com/s/articleView?id=sf.user_security_token.htm",
        oauth_authorize_url="https://login.salesforce.com/services/oauth2/authorize",
        oauth_token_url="https://login.salesforce.com/services/oauth2/token",
        base_url="https://your-instance.salesforce.com/services/data/v59.0",
        actions=[
            AppAction(key="create_lead", label="Create Lead", description="Create a new lead",
                endpoint="/sobjects/Lead", method="POST", fields=[
                    ActionField(key="FirstName", label="First Name", required=False, description="Lead first name"),
                    ActionField(key="LastName", label="Last Name", description="Lead last name"),
                    ActionField(key="Company", label="Company", description="Company name"),
                    ActionField(key="Email", label="Email", type="email", required=False, description="Lead email"),
                    ActionField(key="Phone", label="Phone", required=False, description="Phone number"),
                ]),
            AppAction(key="create_opportunity", label="Create Opportunity", description="Create a new opportunity",
                endpoint="/sobjects/Opportunity", method="POST", fields=[
                    ActionField(key="Name", label="Opportunity Name", description="Name of the opportunity"),
                    ActionField(key="StageName", label="Stage", description="Opportunity stage (e.g., Prospecting)"),
                    ActionField(key="CloseDate", label="Close Date", description="Expected close date (YYYY-MM-DD)"),
                    ActionField(key="Amount", label="Amount", type="number", required=False, description="Deal amount"),
                ]),
            AppAction(key="update_record", label="Update Record", description="Update any Salesforce record",
                endpoint="/sobjects/{object_type}/{record_id}", method="PATCH", fields=[
                    ActionField(key="object_type", label="Object Type", description="Salesforce object (Lead, Contact, etc.)"),
                    ActionField(key="record_id", label="Record ID", description="The Salesforce record ID"),
                    ActionField(key="fields", label="Fields", type="text", description="JSON object of fields to update"),
                ]),
        ],
    ),
    AppDefinition(
        id="pipedrive", name="Pipedrive", description="Manage deals, contacts, activities",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/pipedrive", color="#1E1E1E",
        auth_type="oauth2",
        api_key_url="https://app.pipedrive.com/settings/api",
        oauth_authorize_url="https://oauth.pipedrive.com/oauth/authorize",
        oauth_token_url="https://oauth.pipedrive.com/oauth/token",
        base_url="https://api.pipedrive.com/v1",
        actions=[AppAction(key="create_deal", label="Create Deal", description="Create a new deal",
            endpoint="/deals", method="POST", fields=[
                ActionField(key="title", label="Deal Title", description="Title of the deal"),
                ActionField(key="value", label="Value", type="number", required=False, description="Deal monetary value"),
                ActionField(key="currency", label="Currency", required=False, default="USD", description="Deal currency code"),
                ActionField(key="person_id", label="Person ID", required=False, description="ID of the associated person"),
            ])],
    ),
    AppDefinition(
        id="intercom", name="Intercom", description="Manage conversations, contacts, and articles",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/intercom", color="#6AFDEF",
        auth_type="oauth2",
        api_key_url="https://app.intercom.com/a/apps/_/developer-hub",
        oauth_authorize_url="https://app.intercom.com/oauth",
        oauth_token_url="https://api.intercom.io/auth/eagle/token",
        base_url="https://api.intercom.io",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a user",
                endpoint="/messages", method="POST", fields=[
                    ActionField(key="body", label="Message Body", type="text", description="Message content"),
                    ActionField(key="from_type", label="From Type", default="admin", description="Sender type"),
                    ActionField(key="to_type", label="To Type", default="user", description="Recipient type"),
                    ActionField(key="to_id", label="To ID", description="Recipient user/lead ID"),
                ]),
            AppAction(key="create_contact", label="Create Contact", description="Create or update a contact",
                endpoint="/contacts", method="POST", fields=[
                    ActionField(key="email", label="Email", type="email", description="Contact email address"),
                    ActionField(key="name", label="Name", required=False, description="Contact full name"),
                    ActionField(key="role", label="Role", type="select", required=False,
                        options=["user", "lead"], description="Contact role"),
                ]),
        ],
    ),

    # ──────────── Developer Tools ────────────
    AppDefinition(
        id="github", name="GitHub", description="Create issues, PRs, manage repos, trigger on events",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/github/white", color="#181717",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://github.com/settings/tokens",
        oauth_authorize_url="https://github.com/login/oauth/authorize",
        oauth_token_url="https://github.com/login/oauth/access_token",
        oauth_scopes=["repo", "issues:write"],
        base_url="https://api.github.com",
        actions=[
            AppAction(key="create_issue", label="Create Issue", description="Create a new issue",
                endpoint="/repos/{owner}/{repo}/issues", method="POST", fields=[
                    ActionField(key="owner", label="Owner", description="Repository owner (user or org)"),
                    ActionField(key="repo", label="Repository", description="Repository name"),
                    ActionField(key="title", label="Title", description="Issue title"),
                    ActionField(key="body", label="Body", type="text", required=False, description="Issue description (Markdown)"),
                    ActionField(key="labels", label="Labels", required=False, description="Comma-separated label names"),
                ]),
            AppAction(key="create_pr_comment", label="Comment on PR", description="Add a comment to a pull request",
                endpoint="/repos/{owner}/{repo}/issues/{issue_number}/comments", method="POST", fields=[
                    ActionField(key="owner", label="Owner", description="Repository owner"),
                    ActionField(key="repo", label="Repository", description="Repository name"),
                    ActionField(key="issue_number", label="PR Number", description="The pull request number"),
                    ActionField(key="body", label="Comment", type="text", description="Comment text (Markdown)"),
                ]),
            AppAction(key="new_issue", label="New Issue", description="Triggers on new issue", type="trigger"),
            AppAction(key="new_pr", label="New Pull Request", description="Triggers on new PR", type="trigger"),
        ],
    ),
    AppDefinition(
        id="gitlab", name="GitLab", description="Manage issues, merge requests, pipelines",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/gitlab", color="#FC6D26",
        auth_type="oauth2",
        api_key_url="https://gitlab.com/-/profile/personal_access_tokens",
        oauth_authorize_url="https://gitlab.com/oauth/authorize",
        oauth_token_url="https://gitlab.com/oauth/token",
        base_url="https://gitlab.com/api/v4",
        actions=[AppAction(key="create_issue", label="Create Issue", description="Create a new issue",
            endpoint="/projects/{project_id}/issues", method="POST", fields=[
                ActionField(key="title", label="Title", description="Issue title"),
                ActionField(key="description", label="Description", type="text", required=False, description="Issue description"),
                ActionField(key="labels", label="Labels", required=False, description="Comma-separated label names"),
            ])],
    ),
    AppDefinition(
        id="jira", name="Jira", description="Create issues, manage sprints, track projects",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/jira", color="#0052CC",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://id.atlassian.com/manage-profile/security/api-tokens",
        oauth_authorize_url="https://auth.atlassian.com/authorize",
        oauth_token_url="https://auth.atlassian.com/oauth/token",
        base_url="https://your-domain.atlassian.net/rest/api/3",
        actions=[
            AppAction(key="create_issue", label="Create Issue", description="Create a new Jira issue",
                endpoint="/rest/api/3/issue", method="POST", fields=[
                    ActionField(key="project_key", label="Project Key", description="Jira project key (e.g., PROJ)"),
                    ActionField(key="summary", label="Summary", description="Issue title/summary"),
                    ActionField(key="description", label="Description", type="text", required=False, description="Issue description"),
                    ActionField(key="issuetype", label="Issue Type", type="select", default="Task",
                        options=["Task", "Bug", "Story", "Epic"], description="Type of issue"),
                    ActionField(key="priority", label="Priority", type="select", required=False,
                        options=["Highest", "High", "Medium", "Low", "Lowest"], description="Issue priority"),
                ]),
            AppAction(key="update_issue", label="Update Issue", description="Update an issue's fields",
                endpoint="/rest/api/3/issue/{issue_key}", method="PUT", fields=[
                    ActionField(key="issue_key", label="Issue Key", description="Issue key (e.g., PROJ-123)"),
                    ActionField(key="fields", label="Fields", type="text", description="JSON object of fields to update"),
                ]),
            AppAction(key="new_issue", label="New Issue", description="Triggers on new issue", type="trigger"),
        ],
    ),
    AppDefinition(
        id="linear", name="Linear", description="Create issues, manage projects, track cycles",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/linear", color="#5E6AD2",
        auth_type="oauth2",
        api_key_url="https://linear.app/settings/api",
        oauth_authorize_url="https://linear.app/oauth/authorize",
        oauth_token_url="https://api.linear.app/oauth/token",
        base_url="https://api.linear.app/graphql",
        actions=[AppAction(key="create_issue", label="Create Issue", description="Create a new Linear issue",
            endpoint="/graphql", method="POST", fields=[
                ActionField(key="title", label="Title", description="Issue title"),
                ActionField(key="description", label="Description", type="text", required=False, description="Issue description"),
                ActionField(key="teamId", label="Team ID", description="The team to create the issue in"),
            ])],
    ),
    AppDefinition(
        id="pagerduty", name="PagerDuty", description="Trigger incidents, manage on-call schedules",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/pagerduty", color="#06AC38",
        auth_type="api_key", api_key_url="https://support.pagerduty.com/docs/api-access-keys",
        base_url="https://api.pagerduty.com",
        actions=[AppAction(key="trigger_incident", label="Trigger Incident", description="Create a new incident",
            endpoint="/incidents", method="POST", fields=[
                ActionField(key="title", label="Title", description="Incident title"),
                ActionField(key="service_id", label="Service ID", description="PagerDuty service ID"),
                ActionField(key="urgency", label="Urgency", type="select", required=False,
                    options=["high", "low"], description="Incident urgency level"),
            ])],
    ),

    # ──────────── Databases & Storage ────────────
    AppDefinition(
        id="supabase", name="Supabase", description="Query tables, insert rows, manage storage",
        category="Databases", icon_url="https://cdn.simpleicons.org/supabase", color="#3FCF8E",
        auth_type="api_key", api_key_url="https://supabase.com/dashboard",
        base_url="https://your-project.supabase.co/rest/v1",
        actions=[
            AppAction(key="insert_row", label="Insert Row", description="Insert a row into a table"),
            AppAction(key="query_rows", label="Query Rows", description="Query rows from a table"),
        ],
    ),
    AppDefinition(
        id="firebase_db", name="Firebase", description="Read/write Firestore, manage Realtime Database",
        category="Databases", icon_url="https://cdn.simpleicons.org/firebase", color="#FFCA28",
        auth_type="api_key", api_key_url="https://console.firebase.google.com",
        actions=[AppAction(key="add_document", label="Add Document", description="Add a Firestore document")],
    ),
    AppDefinition(
        id="mongodb", name="MongoDB Atlas", description="Query collections, insert documents",
        category="Databases", icon_url="https://cdn.simpleicons.org/mongodb", color="#47A248",
        auth_type="api_key", api_key_url="https://cloud.mongodb.com",
        actions=[AppAction(key="insert_document", label="Insert Document", description="Insert a document")],
    ),

    # ──────────── AI & ML ────────────
    AppDefinition(
        id="openai_app", name="OpenAI", description="Generate text, images, embeddings, and more",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/openai/white", color="#412991",
        auth_type="api_key", is_popular=True, api_key_url="https://platform.openai.com/api-keys",
        base_url="https://api.openai.com/v1",
        actions=[
            AppAction(key="chat_completion", label="Chat Completion", description="Generate a chat response",
                endpoint="/chat/completions", method="POST", fields=[
                    ActionField(key="model", label="Model", default="gpt-4o", description="Model ID (e.g., gpt-4o, gpt-4o-mini)"),
                    ActionField(key="messages", label="Messages", type="text", description="JSON array of messages [{role, content}]"),
                    ActionField(key="temperature", label="Temperature", type="number", required=False, default="0.7", description="Sampling temperature (0-2)"),
                ]),
            AppAction(key="create_embedding", label="Create Embedding", description="Create text embeddings",
                endpoint="/embeddings", method="POST", fields=[
                    ActionField(key="model", label="Model", default="text-embedding-3-small", description="Embedding model ID"),
                    ActionField(key="input", label="Input Text", type="text", description="Text to embed"),
                ]),
        ],
    ),
    AppDefinition(
        id="anthropic_app", name="Anthropic", description="Claude AI for text generation and analysis",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/anthropic/white", color="#191919",
        auth_type="api_key", is_popular=True, api_key_url="https://console.anthropic.com/settings/keys",
        base_url="https://api.anthropic.com/v1",
        actions=[
            AppAction(key="create_message", label="Create Message", description="Generate a response with Claude",
                endpoint="/messages", method="POST", fields=[
                    ActionField(key="model", label="Model", default="claude-sonnet-4-20250514", description="Model ID"),
                    ActionField(key="messages", label="Messages", type="text", description="JSON array of messages [{role, content}]"),
                    ActionField(key="max_tokens", label="Max Tokens", type="number", default="1024", description="Maximum tokens to generate"),
                ]),
        ],
    ),
    AppDefinition(
        id="replicate", name="Replicate", description="Run ML models — image generation, audio, video",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/replicate/white", color="#000000",
        auth_type="api_key", api_key_url="https://replicate.com/account/api-tokens",
        base_url="https://api.replicate.com/v1",
        actions=[AppAction(key="run_model", label="Run Model", description="Run a prediction on a model")],
    ),
    AppDefinition(
        id="elevenlabs", name="ElevenLabs", description="Text-to-speech and voice cloning",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/elevenlabs/white", color="#000000",
        auth_type="api_key", api_key_url="https://elevenlabs.io",
        base_url="https://api.elevenlabs.io/v1",
        actions=[AppAction(key="text_to_speech", label="Text to Speech", description="Convert text to audio")],
    ),

    # ──────────── Payments ────────────
    AppDefinition(
        id="stripe", name="Stripe", description="Create charges, manage subscriptions, handle invoices",
        category="Payments", icon_url="https://cdn.simpleicons.org/stripe", color="#635BFF",
        auth_type="api_key", is_popular=True, api_key_url="https://dashboard.stripe.com/apikeys",
        base_url="https://api.stripe.com/v1",
        actions=[
            AppAction(key="create_charge", label="Create Charge", description="Create a one-time charge",
                endpoint="/charges", method="POST", fields=[
                    ActionField(key="amount", label="Amount (cents)", type="number", description="Charge amount in cents (e.g., 1000 = $10.00)"),
                    ActionField(key="currency", label="Currency", default="usd", description="Three-letter currency code"),
                    ActionField(key="source", label="Source/Token", description="Payment source token or card ID"),
                    ActionField(key="description", label="Description", required=False, description="Charge description"),
                ]),
            AppAction(key="create_customer", label="Create Customer", description="Create a new customer",
                endpoint="/customers", method="POST", fields=[
                    ActionField(key="email", label="Email", type="email", description="Customer email address"),
                    ActionField(key="name", label="Name", required=False, description="Customer full name"),
                    ActionField(key="description", label="Description", required=False, description="Customer description"),
                ]),
            AppAction(key="new_payment", label="New Payment", description="Triggers on successful payment", type="trigger"),
        ],
    ),
    AppDefinition(
        id="paypal", name="PayPal", description="Process payments, manage orders, send payouts",
        category="Payments", icon_url="https://cdn.simpleicons.org/paypal", color="#003087",
        auth_type="oauth2",
        api_key_url="https://developer.paypal.com/dashboard/applications",
        oauth_authorize_url="https://www.paypal.com/signin/authorize",
        oauth_token_url="https://api-m.paypal.com/v1/oauth2/token",
        base_url="https://api-m.paypal.com",
        actions=[AppAction(key="create_order", label="Create Order", description="Create a new payment order")],
    ),

    # ──────────── Marketing ────────────
    AppDefinition(
        id="google_ads", name="Google Ads", description="Manage campaigns, ad groups, keywords",
        category="Marketing", icon_url="https://cdn.simpleicons.org/googleads", color="#4285F4",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        actions=[AppAction(key="create_campaign", label="Create Campaign", description="Create a new ad campaign")],
    ),
    AppDefinition(
        id="facebook_ads", name="Meta Ads", description="Manage Facebook and Instagram ad campaigns",
        category="Marketing", icon_url="https://cdn.simpleicons.org/meta", color="#0081FB",
        auth_type="oauth2",
        api_key_url="https://developers.facebook.com/tools/explorer/",
        oauth_authorize_url="https://www.facebook.com/v18.0/dialog/oauth",
        oauth_token_url="https://graph.facebook.com/v18.0/oauth/access_token",
        actions=[AppAction(key="create_campaign", label="Create Campaign", description="Create an ad campaign")],
    ),

    # ──────────── Analytics ────────────
    AppDefinition(
        id="google_analytics", name="Google Analytics", description="Track website traffic and user behavior",
        category="Analytics", icon_url="https://cdn.simpleicons.org/googleanalytics", color="#E37400",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        actions=[AppAction(key="get_report", label="Get Report", description="Fetch an analytics report")],
    ),
    AppDefinition(
        id="mixpanel", name="Mixpanel", description="Track events, analyze user funnels",
        category="Analytics", icon_url="https://cdn.simpleicons.org/mixpanel", color="#7856FF",
        auth_type="api_key", api_key_url="https://mixpanel.com/settings/project",
        actions=[AppAction(key="track_event", label="Track Event", description="Track a custom event",
            endpoint="/track", method="POST", fields=[
                ActionField(key="event", label="Event Name", description="Name of the event"),
                ActionField(key="distinct_id", label="Distinct ID", description="Unique user identifier"),
                ActionField(key="properties", label="Properties", type="text", required=False, description="JSON event properties"),
            ])],
    ),
    AppDefinition(
        id="segment", name="Segment", description="Collect, clean, and route customer data",
        category="Analytics", icon_url="https://cdn.simpleicons.org/segment", color="#52BD95",
        auth_type="api_key", api_key_url="https://app.segment.com",
        actions=[AppAction(key="track_event", label="Track Event", description="Send a track call to Segment",
            endpoint="/v1/track", method="POST", fields=[
                ActionField(key="event", label="Event Name", description="Name of the event to track"),
                ActionField(key="userId", label="User ID", description="The user ID performing the event"),
                ActionField(key="properties", label="Properties", type="text", required=False, description="JSON properties for the event"),
            ])],
    ),
    AppDefinition(
        id="amplitude", name="Amplitude", description="Product analytics and user behavior tracking",
        category="Analytics", icon_url="https://cdn.simpleicons.org/amplitude", color="#1E61D5",
        auth_type="api_key",
        actions=[AppAction(key="track_event", label="Track Event", description="Log an event to Amplitude")],
    ),

    # ──────────── Support ────────────
    AppDefinition(
        id="zendesk", name="Zendesk", description="Create tickets, manage support conversations",
        category="Support", icon_url="https://cdn.simpleicons.org/zendesk", color="#03363D",
        auth_type="oauth2",
        api_key_url="https://support.zendesk.com/hc/en-us/articles/4408889192858",
        oauth_authorize_url="https://your-subdomain.zendesk.com/oauth/authorizations/new",
        oauth_token_url="https://your-subdomain.zendesk.com/oauth/tokens",
        base_url="https://your-domain.zendesk.com/api/v2",
        actions=[
            AppAction(key="create_ticket", label="Create Ticket", description="Create a new support ticket",
                endpoint="/tickets", method="POST", fields=[
                    ActionField(key="subject", label="Subject", description="Ticket subject line"),
                    ActionField(key="comment_body", label="Description", type="text", description="Ticket description"),
                    ActionField(key="priority", label="Priority", type="select", required=False,
                        options=["urgent", "high", "normal", "low"], description="Ticket priority"),
                    ActionField(key="type", label="Type", type="select", required=False,
                        options=["problem", "incident", "question", "task"], description="Ticket type"),
                ]),
            AppAction(key="update_ticket", label="Update Ticket", description="Update an existing ticket"),
            AppAction(key="new_ticket", label="New Ticket", description="Triggers on new ticket", type="trigger"),
        ],
    ),
    AppDefinition(
        id="freshdesk", name="Freshdesk", description="Manage support tickets, contacts, and agents",
        category="Support", icon_url="https://cdn.simpleicons.org/freshdesk", color="#25C16F",
        auth_type="api_key",
        api_key_url="https://support.freshdesk.com/en/support/solutions/articles/215517",
        actions=[AppAction(key="create_ticket", label="Create Ticket", description="Create a new ticket")],
    ),

    # ──────────── Social Media ────────────
    AppDefinition(
        id="twitter", name="X (Twitter)", description="Post tweets, read timelines, manage DMs",
        category="Social Media", icon_url="https://cdn.simpleicons.org/x/white", color="#000000",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://developer.twitter.com/en/portal/dashboard",
        oauth_authorize_url="https://twitter.com/i/oauth2/authorize",
        oauth_token_url="https://api.twitter.com/2/oauth2/token",
        base_url="https://api.twitter.com/2",
        actions=[
            AppAction(key="create_tweet", label="Create Tweet", description="Post a new tweet",
                endpoint="/tweets", method="POST", fields=[
                    ActionField(key="text", label="Tweet Text", type="text", description="The tweet content (max 280 characters)"),
                ]),
            AppAction(key="send_dm", label="Send DM", description="Send a direct message",
                endpoint="/dm_conversations/with/{participant_id}/messages", method="POST", fields=[
                    ActionField(key="participant_id", label="User ID", description="Twitter user ID of the recipient"),
                    ActionField(key="text", label="Message Text", type="text", description="The DM content"),
                ]),
        ],
    ),
    AppDefinition(
        id="linkedin", name="LinkedIn", description="Post updates, manage company pages",
        category="Social Media", icon_url="https://cdn.simpleicons.org/linkedin", color="#0A66C2",
        auth_type="oauth2",
        api_key_url="https://www.linkedin.com/developers/apps",
        oauth_authorize_url="https://www.linkedin.com/oauth/v2/authorization",
        oauth_token_url="https://www.linkedin.com/oauth/v2/accessToken",
        actions=[AppAction(key="create_post", label="Create Post", description="Share a post on LinkedIn")],
    ),
    AppDefinition(
        id="instagram", name="Instagram", description="Post media, manage comments, track insights",
        category="Social Media", icon_url="https://cdn.simpleicons.org/instagram", color="#E4405F",
        auth_type="oauth2",
        api_key_url="https://developers.facebook.com/tools/explorer/",
        oauth_authorize_url="https://api.instagram.com/oauth/authorize",
        oauth_token_url="https://api.instagram.com/oauth/access_token",
        actions=[AppAction(key="create_post", label="Create Post", description="Create a media post")],
    ),

    # ──────────── E-commerce ────────────
    AppDefinition(
        id="shopify", name="Shopify", description="Manage products, orders, customers, inventory",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/shopify", color="#7AB55C",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://admin.shopify.com/settings/apps/development",
        oauth_authorize_url="https://your-store.myshopify.com/admin/oauth/authorize",
        oauth_token_url="https://your-store.myshopify.com/admin/oauth/access_token",
        base_url="https://your-store.myshopify.com/admin/api/2024-01",
        actions=[
            AppAction(key="create_product", label="Create Product", description="Create a new product",
                endpoint="/products.json", method="POST", fields=[
                    ActionField(key="title", label="Product Title", description="Name of the product"),
                    ActionField(key="body_html", label="Description", type="text", required=False, description="Product description (HTML)"),
                    ActionField(key="vendor", label="Vendor", required=False, description="Product vendor name"),
                    ActionField(key="product_type", label="Product Type", required=False, description="Product category/type"),
                ]),
            AppAction(key="create_order", label="Create Order", description="Create a new order",
                endpoint="/orders.json", method="POST", fields=[
                    ActionField(key="email", label="Customer Email", type="email", description="Customer email address"),
                    ActionField(key="line_items", label="Line Items", type="text", description="JSON array of line items [{variant_id, quantity}]"),
                ]),
            AppAction(key="new_order", label="New Order", description="Triggers on new order", type="trigger"),
        ],
    ),
    AppDefinition(
        id="woocommerce", name="WooCommerce", description="Manage WordPress e-commerce store",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/woocommerce", color="#96588A",
        auth_type="api_key",
        actions=[AppAction(key="create_product", label="Create Product", description="Create a new product")],
    ),

    # ──────────── Cloud & Infrastructure ────────────
    AppDefinition(
        id="aws_s3", name="AWS S3", description="Upload, download, and manage files in S3 buckets",
        category="Cloud", icon_url="https://cdn.simpleicons.org/amazons3", color="#569A31",
        auth_type="api_key", api_key_url="https://console.aws.amazon.com",
        actions=[
            AppAction(key="upload_file", label="Upload File", description="Upload a file to an S3 bucket"),
            AppAction(key="download_file", label="Download File", description="Download a file from S3"),
        ],
    ),
    AppDefinition(
        id="cloudflare", name="Cloudflare", description="Manage DNS, workers, and KV storage",
        category="Cloud", icon_url="https://cdn.simpleicons.org/cloudflare", color="#F38020",
        auth_type="api_key", api_key_url="https://dash.cloudflare.com/profile/api-tokens",
        actions=[AppAction(key="purge_cache", label="Purge Cache", description="Purge cache for a zone")],
    ),
    AppDefinition(
        id="vercel", name="Vercel", description="Deploy projects, manage domains, check deployments",
        category="Cloud", icon_url="https://cdn.simpleicons.org/vercel/white", color="#000000",
        auth_type="api_key", api_key_url="https://vercel.com/account/tokens",
        base_url="https://api.vercel.com",
        actions=[AppAction(key="create_deployment", label="Create Deployment", description="Trigger a deployment")],
    ),

    # ──────────── Automation & Webhooks ────────────
    AppDefinition(
        id="webhook", name="Webhooks", description="Send and receive HTTP webhooks to any URL",
        category="Automation", icon_url="https://cdn.simpleicons.org/webhook/white", color="#000000",
        auth_type="none", is_popular=True,
        actions=[
            AppAction(key="send_request", label="Send HTTP Request", description="Make a custom HTTP request to any URL",
                endpoint="", method="POST", fields=[
                    ActionField(key="url", label="URL", type="url", description="The full URL to send the request to"),
                    ActionField(key="method", label="HTTP Method", type="select", default="POST",
                        options=["GET", "POST", "PUT", "PATCH", "DELETE"], description="HTTP method"),
                    ActionField(key="headers", label="Headers", type="text", required=False, description="JSON object of headers"),
                    ActionField(key="body", label="Body", type="text", required=False, description="Request body (JSON)"),
                ]),
            AppAction(key="receive_webhook", label="Receive Webhook", description="Triggers on incoming webhook", type="trigger"),
        ],
    ),
    AppDefinition(
        id="cron", name="Schedule (Cron)", description="Run workflows on a time-based schedule",
        category="Automation", icon_url="https://cdn.simpleicons.org/clockify/white", color="#000000",
        auth_type="none",
        actions=[AppAction(key="schedule_run", label="Scheduled Run", description="Run at a specified interval", type="trigger")],
    ),

    # ──────────── Communication (additional) ────────────
    AppDefinition(
        id="zoom", name="Zoom", description="Schedule meetings, manage webinars, send chat messages",
        category="Communication", icon_url="https://cdn.simpleicons.org/zoom", color="#0B5CFF",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://marketplace.zoom.us/develop/create",
        oauth_authorize_url="https://zoom.us/oauth/authorize",
        oauth_token_url="https://zoom.us/oauth/token",
        oauth_scopes=["meeting:write", "user:read"],
        base_url="https://api.zoom.us/v2",
        actions=[
            AppAction(key="create_meeting", label="Create Meeting", description="Schedule a new Zoom meeting",
                endpoint="/users/me/meetings", method="POST", fields=[
                    ActionField(key="topic", label="Topic", description="Meeting topic/title"),
                    ActionField(key="type", label="Type", type="number", required=False, default="2", description="Meeting type (1=instant, 2=scheduled)"),
                    ActionField(key="start_time", label="Start Time", required=False, description="Start time (ISO 8601 datetime)"),
                    ActionField(key="duration", label="Duration", type="number", required=False, default="30", description="Duration in minutes"),
                ]),
            AppAction(key="list_recordings", label="List Recordings", description="Get cloud recordings for a user"),
            AppAction(key="new_meeting", label="New Meeting", description="Triggers when a new meeting starts", type="trigger"),
        ],
    ),
    AppDefinition(
        id="whatsapp_business", name="WhatsApp Business", description="Send template messages and manage conversations",
        category="Communication", icon_url="https://cdn.simpleicons.org/whatsapp", color="#25D366",
        auth_type="api_key",
        api_key_url="https://business.facebook.com",
        base_url="https://graph.facebook.com/v18.0",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a WhatsApp message to a phone number",
                endpoint="/{phone_number_id}/messages", method="POST", fields=[
                    ActionField(key="phone_number_id", label="Phone Number ID", description="WhatsApp Business phone number ID"),
                    ActionField(key="to", label="To", description="Recipient phone number in international format"),
                    ActionField(key="text", label="Message Text", type="text", description="Message content"),
                ]),
            AppAction(key="send_template", label="Send Template Message", description="Send a pre-approved template message"),
        ],
    ),
    AppDefinition(
        id="telegram", name="Telegram", description="Send messages and manage bots via the Telegram Bot API",
        category="Communication", icon_url="https://cdn.simpleicons.org/telegram", color="#26A5E4",
        auth_type="api_key",
        api_key_url="https://core.telegram.org/bots#botfather",
        base_url="https://api.telegram.org",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a chat",
                endpoint="/bot{token}/sendMessage", method="POST", fields=[
                    ActionField(key="chat_id", label="Chat ID", description="Target chat ID"),
                    ActionField(key="text", label="Message Text", type="text", description="Message content"),
                    ActionField(key="parse_mode", label="Parse Mode", type="select", required=False,
                        options=["HTML", "Markdown"], description="Text formatting mode"),
                ]),
            AppAction(key="new_message", label="New Message", description="Triggers when a new message is received", type="trigger"),
        ],
    ),
    AppDefinition(
        id="ringcentral", name="RingCentral", description="Make calls, send SMS, and manage communications",
        category="Communication", icon_url="https://cdn.simpleicons.org/ringcentral", color="#F80000",
        auth_type="oauth2",
        api_key_url="https://developers.ringcentral.com/my/apps",
        oauth_authorize_url="https://platform.ringcentral.com/restapi/oauth/authorize",
        oauth_token_url="https://platform.ringcentral.com/restapi/oauth/token",
        base_url="https://platform.ringcentral.com/restapi/v1.0",
        actions=[
            AppAction(key="send_sms", label="Send SMS", description="Send an SMS message"),
            AppAction(key="make_call", label="Make Call", description="Initiate a phone call via RingOut"),
        ],
    ),
    AppDefinition(
        id="vonage", name="Vonage", description="Send SMS, voice calls, and messaging via Vonage APIs",
        category="Communication", icon_url="https://cdn.simpleicons.org/vonage", color="#FFFFFF",
        auth_type="api_key",
        api_key_url="https://dashboard.nexmo.com",
        base_url="https://api.nexmo.com",
        actions=[
            AppAction(key="send_sms", label="Send SMS", description="Send an SMS message"),
        ],
    ),
    AppDefinition(
        id="lark", name="Lark", description="Send messages and manage tasks in Lark workspace",
        category="Communication", icon_url="https://cdn.simpleicons.org/lark", color="#00D6B9",
        auth_type="oauth2",
        oauth_authorize_url="https://open.larksuite.com/open-apis/authen/v1/authorize",
        oauth_token_url="https://open.larksuite.com/open-apis/authen/v1/access_token",
        base_url="https://open.larksuite.com/open-apis",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a chat"),
        ],
    ),

    # ──────────── Email (additional) ────────────
    AppDefinition(
        id="mailgun", name="Mailgun", description="Send transactional emails and manage mailing lists",
        category="Email", icon_url="https://cdn.simpleicons.org/mailgun", color="#F06B66",
        auth_type="api_key",
        api_key_url="https://app.mailgun.com/settings/api_security",
        base_url="https://api.mailgun.net/v3",
        actions=[
            AppAction(key="send_email", label="Send Email", description="Send a transactional email",
                endpoint="/{domain}/messages", method="POST", fields=[
                    ActionField(key="from", label="From", type="email", description="Sender email address"),
                    ActionField(key="to", label="To", type="email", description="Recipient email address"),
                    ActionField(key="subject", label="Subject", description="Email subject line"),
                    ActionField(key="text", label="Text Body", type="text", description="Plain text email body"),
                ]),
            AppAction(key="add_to_list", label="Add to Mailing List", description="Add a member to a mailing list"),
        ],
    ),
    AppDefinition(
        id="postmark", name="Postmark", description="Send and receive transactional emails with high deliverability",
        category="Email", icon_url="https://cdn.simpleicons.org/postmark", color="#FFDE00",
        auth_type="api_key",
        api_key_header="X-Postmark-Server-Token",
        api_key_url="https://account.postmarkapp.com",
        base_url="https://api.postmarkapp.com",
        actions=[
            AppAction(key="send_email", label="Send Email", description="Send a transactional email",
                endpoint="/email", method="POST", fields=[
                    ActionField(key="From", label="From", type="email", description="Sender email address"),
                    ActionField(key="To", label="To", type="email", description="Recipient email address"),
                    ActionField(key="Subject", label="Subject", description="Email subject line"),
                    ActionField(key="TextBody", label="Text Body", type="text", description="Plain text email body"),
                ]),
        ],
    ),
    AppDefinition(
        id="convertkit", name="ConvertKit", description="Manage email subscribers, sequences, and broadcasts",
        category="Email", icon_url="https://cdn.simpleicons.org/convertkit", color="#FB6970",
        auth_type="api_key",
        api_key_url="https://app.convertkit.com/account/edit",
        base_url="https://api.convertkit.com/v3",
        actions=[
            AppAction(key="add_subscriber", label="Add Subscriber", description="Add or update a subscriber",
                endpoint="/subscribers", method="POST", fields=[
                    ActionField(key="email", label="Email", type="email", description="Subscriber email address"),
                    ActionField(key="first_name", label="First Name", required=False, description="Subscriber first name"),
                ]),
            AppAction(key="add_to_sequence", label="Add to Sequence", description="Subscribe a user to an email sequence"),
            AppAction(key="new_subscriber", label="New Subscriber", description="Triggers when a new subscriber is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="drip", name="Drip", description="E-commerce CRM and email marketing automation",
        category="Email", icon_url="https://cdn.simpleicons.org/drip", color="#6C3FC5",
        auth_type="api_key",
        api_key_url="https://www.getdrip.com/user/edit",
        base_url="https://api.getdrip.com/v2",
        actions=[
            AppAction(key="create_subscriber", label="Create/Update Subscriber", description="Create or update a subscriber"),
            AppAction(key="record_event", label="Record Event", description="Record a custom event for a subscriber"),
        ],
    ),
    AppDefinition(
        id="activecampaign", name="ActiveCampaign", description="Email marketing, automation, and CRM platform",
        category="Email", icon_url="https://cdn.simpleicons.org/activecampaign", color="#004CFF",
        auth_type="api_key",
        api_key_url="https://www.activecampaign.com",
        base_url="https://youraccountname.api-us1.com/api/3",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
            AppAction(key="add_tag", label="Add Tag", description="Add a tag to a contact"),
            AppAction(key="new_contact", label="New Contact", description="Triggers when a new contact is created", type="trigger"),
        ],
    ),
    AppDefinition(
        id="constant_contact", name="Constant Contact", description="Email marketing and online survey tool",
        category="Email", icon_url="https://cdn.simpleicons.org/constantcontact", color="#0054A6",
        auth_type="oauth2",
        api_key_url="https://app.constantcontact.com/pages/dma/portal/",
        oauth_authorize_url="https://authz.constantcontact.com/oauth2/default/v1/authorize",
        oauth_token_url="https://authz.constantcontact.com/oauth2/default/v1/token",
        base_url="https://api.cc.email/v3",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Add a new contact to your account"),
        ],
    ),
    AppDefinition(
        id="campaign_monitor", name="Campaign Monitor", description="Email marketing with beautiful templates",
        category="Email", icon_url="https://cdn.simpleicons.org/campaignmonitor", color="#509CF6",
        auth_type="api_key",
        api_key_url="https://www.campaignmonitor.com",
        base_url="https://api.createsend.com/api/v3.3",
        actions=[
            AppAction(key="add_subscriber", label="Add Subscriber", description="Add a subscriber to a list"),
        ],
    ),
    AppDefinition(
        id="brevo", name="Brevo (ex-Sendinblue)", description="Email, SMS, and marketing automation platform",
        category="Email", icon_url="https://cdn.simpleicons.org/brevo", color="#0B996E",
        auth_type="api_key",
        api_key_header="api-key",
        api_key_url="https://app.brevo.com/settings/keys/api",
        base_url="https://api.brevo.com/v3",
        actions=[
            AppAction(key="send_email", label="Send Transactional Email", description="Send a transactional email"),
            AppAction(key="create_contact", label="Create Contact", description="Create or update a contact"),
        ],
    ),
    AppDefinition(
        id="aws_ses", name="AWS SES", description="Scalable email sending via Amazon Simple Email Service",
        category="Email", icon_url="https://cdn.simpleicons.org/amazonses", color="#DD344C",
        auth_type="api_key",
        api_key_url="https://console.aws.amazon.com/iam",
        base_url="https://email.us-east-1.amazonaws.com",
        actions=[
            AppAction(key="send_email", label="Send Email", description="Send an email via SES"),
        ],
    ),

    # ──────────── Productivity (additional) ────────────
    AppDefinition(
        id="monday_com", name="Monday.com", description="Work OS for managing projects, tasks, and workflows",
        category="Productivity", icon_url="https://cdn.simpleicons.org/mondaydotcom", color="#FF3D57",
        auth_type="api_key", is_popular=True,
        api_key_url="https://monday.com",
        base_url="https://api.monday.com/v2",
        actions=[
            AppAction(key="create_item", label="Create Item", description="Create a new item in a board",
                endpoint="/v2", method="POST", fields=[
                    ActionField(key="board_id", label="Board ID", description="The Monday.com board ID"),
                    ActionField(key="item_name", label="Item Name", description="Name of the new item"),
                    ActionField(key="column_values", label="Column Values", type="text", required=False, description="JSON column values"),
                ]),
            AppAction(key="update_item", label="Update Item", description="Update column values on an item"),
            AppAction(key="new_item", label="New Item", description="Triggers when a new item is created", type="trigger"),
        ],
    ),
    AppDefinition(
        id="clickup", name="ClickUp", description="Project management with tasks, docs, goals, and whiteboards",
        category="Productivity", icon_url="https://cdn.simpleicons.org/clickup", color="#7B68EE",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://app.clickup.com/settings/apps",
        oauth_authorize_url="https://app.clickup.com/api",
        oauth_token_url="https://api.clickup.com/api/v2/oauth/token",
        base_url="https://api.clickup.com/api/v2",
        actions=[
            AppAction(key="create_task", label="Create Task", description="Create a new task in a list",
                endpoint="/list/{list_id}/task", method="POST", fields=[
                    ActionField(key="name", label="Task Name", description="Name of the task"),
                    ActionField(key="description", label="Description", type="text", required=False, description="Task description"),
                    ActionField(key="priority", label="Priority", type="number", required=False, description="Priority level"),
                    ActionField(key="status", label="Status", required=False, description="Task status"),
                ]),
            AppAction(key="update_task", label="Update Task", description="Update an existing task"),
            AppAction(key="new_task", label="New Task", description="Triggers when a new task is created", type="trigger"),
        ],
    ),
    AppDefinition(
        id="basecamp", name="Basecamp", description="Project management and team communication tool",
        category="Productivity", icon_url="https://cdn.simpleicons.org/basecamp", color="#1D2D35",
        auth_type="oauth2",
        api_key_url="https://launchpad.37signals.com/integrations",
        oauth_authorize_url="https://launchpad.37signals.com/authorization/new",
        oauth_token_url="https://launchpad.37signals.com/authorization/token",
        base_url="https://3.basecampapi.com",
        actions=[
            AppAction(key="create_todo", label="Create To-Do", description="Create a new to-do item"),
            AppAction(key="create_message", label="Create Message", description="Post a message to a message board"),
        ],
    ),
    AppDefinition(
        id="coda", name="Coda", description="All-in-one doc that combines documents, spreadsheets, and apps",
        category="Productivity", icon_url="https://cdn.simpleicons.org/coda", color="#F46A54",
        auth_type="api_key",
        api_key_url="https://coda.io/account",
        base_url="https://coda.io/apis/v1",
        actions=[
            AppAction(key="add_row", label="Add Row", description="Add a new row to a table"),
            AppAction(key="update_row", label="Update Row", description="Update an existing row"),
        ],
    ),
    AppDefinition(
        id="smartsheet", name="Smartsheet", description="Collaborative work management and automation platform",
        category="Productivity", icon_url="https://cdn.simpleicons.org/smartsheet", color="#44546A",
        auth_type="api_key",
        api_key_url="https://app.smartsheet.com/b/home",
        base_url="https://api.smartsheet.com/2.0",
        actions=[
            AppAction(key="add_row", label="Add Row", description="Add a new row to a sheet"),
            AppAction(key="update_row", label="Update Row", description="Update an existing row"),
        ],
    ),
    AppDefinition(
        id="miro", name="Miro", description="Visual collaboration platform for distributed teams",
        category="Productivity", icon_url="https://cdn.simpleicons.org/miro", color="#FFD02F",
        auth_type="oauth2",
        api_key_url="https://miro.com/app/settings/user-profile/apps",
        oauth_authorize_url="https://miro.com/oauth/authorize",
        oauth_token_url="https://api.miro.com/v1/oauth/token",
        base_url="https://api.miro.com/v2",
        actions=[
            AppAction(key="create_board", label="Create Board", description="Create a new Miro board"),
            AppAction(key="create_sticky", label="Create Sticky Note", description="Add a sticky note to a board"),
        ],
    ),
    AppDefinition(
        id="confluence", name="Confluence", description="Team workspace for documentation and knowledge sharing",
        category="Productivity", icon_url="https://cdn.simpleicons.org/confluence", color="#172B4D",
        auth_type="oauth2",
        api_key_url="https://id.atlassian.com/manage-profile/security/api-tokens",
        oauth_authorize_url="https://auth.atlassian.com/authorize",
        oauth_token_url="https://auth.atlassian.com/oauth/token",
        base_url="https://your-domain.atlassian.net/wiki/rest/api",
        actions=[
            AppAction(key="create_page", label="Create Page", description="Create a new Confluence page"),
            AppAction(key="update_page", label="Update Page", description="Update an existing page"),
        ],
    ),
    AppDefinition(
        id="google_calendar", name="Google Calendar", description="Manage events, calendars, and scheduling",
        category="Productivity", icon_url="https://cdn.simpleicons.org/googlecalendar", color="#4285F4",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/calendar"],
        base_url="https://www.googleapis.com/calendar/v3",
        actions=[
            AppAction(key="create_event", label="Create Event", description="Create a new calendar event",
                endpoint="/calendars/primary/events", method="POST", fields=[
                    ActionField(key="summary", label="Event Title", description="Title of the event"),
                    ActionField(key="start_datetime", label="Start Time", description="Start time (ISO 8601, e.g., 2024-01-15T09:00:00-05:00)"),
                    ActionField(key="end_datetime", label="End Time", description="End time (ISO 8601)"),
                    ActionField(key="description", label="Description", type="text", required=False, description="Event description"),
                    ActionField(key="location", label="Location", required=False, description="Event location"),
                    ActionField(key="attendees", label="Attendees", required=False, description="Comma-separated email addresses"),
                ]),
            AppAction(key="new_event", label="New Event", description="Triggers when a new event is created", type="trigger"),
        ],
    ),
    AppDefinition(
        id="microsoft_planner", name="Microsoft Planner", description="Task management for Microsoft 365 teams",
        category="Productivity", icon_url="https://cdn.simpleicons.org/microsoft", color="#0078D4",
        auth_type="oauth2",
        api_key_url="https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps",
        oauth_authorize_url="https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        oauth_token_url="https://login.microsoftonline.com/common/oauth2/v2.0/token",
        base_url="https://graph.microsoft.com/v1.0",
        actions=[
            AppAction(key="create_task", label="Create Task", description="Create a new Planner task"),
        ],
    ),
    AppDefinition(
        id="evernote", name="Evernote", description="Note-taking and organization tool",
        category="Productivity", icon_url="https://cdn.simpleicons.org/evernote", color="#00A82D",
        auth_type="oauth2",
        oauth_authorize_url="https://www.evernote.com/OAuth.action",
        oauth_token_url="https://www.evernote.com/oauth",
        base_url="https://api.evernote.com",
        actions=[
            AppAction(key="create_note", label="Create Note", description="Create a new note"),
        ],
    ),
    AppDefinition(
        id="bear", name="Bear", description="Elegant markdown note-taking app for Apple devices",
        category="Productivity", icon_url="https://cdn.simpleicons.org/bear", color="#C86442",
        auth_type="api_key",
        base_url="https://bear.app",
        actions=[
            AppAction(key="create_note", label="Create Note", description="Create a new note in Bear"),
        ],
    ),
    AppDefinition(
        id="obsidian", name="Obsidian", description="Knowledge base and note-taking with linked markdown files",
        category="Productivity", icon_url="https://cdn.simpleicons.org/obsidian", color="#7C3AED",
        auth_type="api_key",
        base_url="https://obsidian.md",
        actions=[
            AppAction(key="create_note", label="Create Note", description="Create a new markdown note"),
        ],
    ),

    # ──────────── CRM (additional) ────────────
    AppDefinition(
        id="zoho_crm", name="Zoho CRM", description="Customer relationship management for sales teams",
        category="CRM", icon_url="https://cdn.simpleicons.org/zoho", color="#E42527",
        auth_type="oauth2",
        api_key_url="https://accounts.zoho.com/developerconsole",
        oauth_authorize_url="https://accounts.zoho.com/oauth/v2/auth",
        oauth_token_url="https://accounts.zoho.com/oauth/v2/token",
        base_url="https://www.zohoapis.com/crm/v2",
        actions=[
            AppAction(key="create_record", label="Create Record", description="Create a new record in any module"),
            AppAction(key="update_record", label="Update Record", description="Update an existing record"),
            AppAction(key="new_record", label="New Record", description="Triggers when a new record is created", type="trigger"),
        ],
    ),
    AppDefinition(
        id="close", name="Close", description="CRM built for inside sales teams with calling and email",
        category="CRM", icon_url="https://cdn.simpleicons.org/close", color="#6540D7",
        auth_type="api_key",
        api_key_url="https://app.close.com/settings",
        base_url="https://api.close.com/api/v1",
        actions=[
            AppAction(key="create_lead", label="Create Lead", description="Create a new lead"),
            AppAction(key="create_activity", label="Log Activity", description="Log an activity on a lead"),
        ],
    ),
    AppDefinition(
        id="copper", name="Copper", description="CRM built for Google Workspace with deep Gmail integration",
        category="CRM", icon_url="https://cdn.simpleicons.org/copper", color="#F36C21",
        auth_type="api_key",
        api_key_url="https://app.copper.com",
        base_url="https://api.copper.com/developer_api/v1",
        actions=[
            AppAction(key="create_person", label="Create Person", description="Create a new person record"),
            AppAction(key="create_opportunity", label="Create Opportunity", description="Create a new opportunity"),
        ],
    ),
    AppDefinition(
        id="freshsales", name="Freshsales", description="AI-powered CRM for sales teams by Freshworks",
        category="CRM", icon_url="https://cdn.simpleicons.org/freshworks", color="#F36C21",
        auth_type="api_key",
        api_key_url="https://www.freshworks.com",
        base_url="https://domain.freshsales.io/api",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
            AppAction(key="create_deal", label="Create Deal", description="Create a new deal"),
        ],
    ),
    AppDefinition(
        id="keap", name="Keap (Infusionsoft)", description="CRM, sales, and marketing automation for small businesses",
        category="CRM", icon_url="https://cdn.simpleicons.org/keap", color="#159B6D",
        auth_type="oauth2",
        oauth_authorize_url="https://accounts.infusionsoft.com/app/oauth/authorize",
        oauth_token_url="https://api.infusionsoft.com/token",
        base_url="https://api.infusionsoft.com/crm/rest/v1",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
            AppAction(key="apply_tag", label="Apply Tag", description="Apply a tag to a contact"),
        ],
    ),
    AppDefinition(
        id="insightly", name="Insightly", description="CRM and project management for growing businesses",
        category="CRM", icon_url="https://cdn.simpleicons.org/insightly", color="#2196F3",
        auth_type="api_key",
        api_key_url="https://crm.insightly.com/users/usersettings",
        base_url="https://api.insightly.com/v3.1",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
        ],
    ),
    AppDefinition(
        id="agile_crm", name="Agile CRM", description="All-in-one CRM with sales, marketing, and service",
        category="CRM", icon_url="https://cdn.simpleicons.org/agile", color="#1797C0",
        auth_type="api_key",
        api_key_url="https://www.agilecrm.com",
        base_url="https://domain.agilecrm.com/dev/api",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
        ],
    ),
    AppDefinition(
        id="capsule_crm", name="Capsule CRM", description="Simple and smart online CRM",
        category="CRM", icon_url="https://cdn.simpleicons.org/capsule", color="#1A8BCB",
        auth_type="oauth2",
        oauth_authorize_url="https://api.capsulecrm.com/oauth/authorise",
        oauth_token_url="https://api.capsulecrm.com/oauth/token",
        base_url="https://api.capsulecrm.com/api/v2",
        actions=[
            AppAction(key="create_party", label="Create Party", description="Create a new person or organization"),
        ],
    ),

    # ──────────── Developer (additional) ────────────
    AppDefinition(
        id="bitbucket", name="Bitbucket", description="Git repository hosting and CI/CD by Atlassian",
        category="Developer", icon_url="https://cdn.simpleicons.org/bitbucket", color="#0052CC",
        auth_type="oauth2",
        api_key_url="https://bitbucket.org/account/settings/app-passwords/",
        oauth_authorize_url="https://bitbucket.org/site/oauth2/authorize",
        oauth_token_url="https://bitbucket.org/site/oauth2/access_token",
        base_url="https://api.bitbucket.org/2.0",
        actions=[
            AppAction(key="create_issue", label="Create Issue", description="Create a new issue in a repository"),
            AppAction(key="new_push", label="New Push", description="Triggers when code is pushed", type="trigger"),
        ],
    ),
    AppDefinition(
        id="sentry", name="Sentry", description="Application monitoring and error tracking",
        category="Developer", icon_url="https://cdn.simpleicons.org/sentry", color="#362D59",
        auth_type="api_key",
        api_key_url="https://sentry.io/settings/account/api/auth-tokens/",
        base_url="https://sentry.io/api/0",
        actions=[
            AppAction(key="create_issue", label="Create Issue", description="Create a new issue"),
            AppAction(key="new_error", label="New Error", description="Triggers on a new unresolved error", type="trigger"),
        ],
    ),
    AppDefinition(
        id="datadog", name="Datadog", description="Cloud monitoring, APM, and log management",
        category="Developer", icon_url="https://cdn.simpleicons.org/datadog", color="#632CA6",
        auth_type="api_key",
        api_key_url="https://app.datadoghq.com/organization-settings/api-keys",
        base_url="https://api.datadoghq.com/api/v1",
        actions=[
            AppAction(key="post_event", label="Post Event", description="Post an event to Datadog",
                endpoint="/events", method="POST", fields=[
                    ActionField(key="title", label="Title", description="Event title"),
                    ActionField(key="text", label="Text", type="text", description="Event body text"),
                    ActionField(key="alert_type", label="Alert Type", type="select", required=False,
                        options=["error", "warning", "info", "success"], description="Event alert type"),
                ]),
            AppAction(key="submit_metrics", label="Submit Metrics", description="Submit custom metrics"),
        ],
    ),
    AppDefinition(
        id="new_relic", name="New Relic", description="Full-stack observability platform",
        category="Developer", icon_url="https://cdn.simpleicons.org/newrelic", color="#1CE783",
        auth_type="api_key",
        api_key_url="https://one.newrelic.com/admin-portal/api-keys",
        base_url="https://api.newrelic.com/v2",
        actions=[
            AppAction(key="create_dashboard", label="Create Dashboard", description="Create a new dashboard"),
        ],
    ),
    AppDefinition(
        id="circleci", name="CircleCI", description="Continuous integration and delivery platform",
        category="Developer", icon_url="https://cdn.simpleicons.org/circleci", color="#343434",
        auth_type="api_key",
        api_key_url="https://app.circleci.com/settings/user/tokens",
        base_url="https://circleci.com/api/v2",
        actions=[
            AppAction(key="trigger_pipeline", label="Trigger Pipeline", description="Trigger a new pipeline run"),
            AppAction(key="pipeline_completed", label="Pipeline Completed", description="Triggers when a pipeline completes", type="trigger"),
        ],
    ),
    AppDefinition(
        id="travis_ci", name="Travis CI", description="Continuous integration for open source and private projects",
        category="Developer", icon_url="https://cdn.simpleicons.org/travisci", color="#3EAAAF",
        auth_type="api_key",
        api_key_url="https://app.travis-ci.com/account/preferences",
        base_url="https://api.travis-ci.com",
        actions=[
            AppAction(key="trigger_build", label="Trigger Build", description="Trigger a new build"),
        ],
    ),
    AppDefinition(
        id="jenkins", name="Jenkins", description="Open-source automation server for CI/CD",
        category="Developer", icon_url="https://cdn.simpleicons.org/jenkins", color="#D24939",
        auth_type="api_key",
        base_url="https://your-jenkins.com/api",
        actions=[
            AppAction(key="trigger_build", label="Trigger Build", description="Trigger a Jenkins job build"),
        ],
    ),
    AppDefinition(
        id="render", name="Render", description="Unified cloud to build and run apps and websites",
        category="Developer", icon_url="https://cdn.simpleicons.org/render", color="#46E3B7",
        auth_type="api_key",
        api_key_url="https://dashboard.render.com/u/settings#api-keys",
        base_url="https://api.render.com/v1",
        actions=[
            AppAction(key="deploy_service", label="Deploy Service", description="Trigger a deploy for a service"),
        ],
    ),
    AppDefinition(
        id="railway", name="Railway", description="Infrastructure platform for deploying apps instantly",
        category="Developer", icon_url="https://cdn.simpleicons.org/railway", color="#0B0D0E",
        auth_type="api_key",
        api_key_url="https://railway.app/account/tokens",
        base_url="https://backboard.railway.app/graphql/v2",
        actions=[
            AppAction(key="deploy", label="Deploy", description="Trigger a deployment"),
        ],
    ),
    AppDefinition(
        id="netlify", name="Netlify", description="Web development platform for deploying modern web projects",
        category="Developer", icon_url="https://cdn.simpleicons.org/netlify", color="#00C7B7",
        auth_type="oauth2",
        api_key_url="https://app.netlify.com/user/applications#personal-access-tokens",
        oauth_authorize_url="https://app.netlify.com/authorize",
        oauth_token_url="https://api.netlify.com/oauth/token",
        base_url="https://api.netlify.com/api/v1",
        actions=[
            AppAction(key="create_deploy", label="Create Deploy", description="Trigger a new deploy"),
            AppAction(key="deploy_succeeded", label="Deploy Succeeded", description="Triggers on successful deploy", type="trigger"),
        ],
    ),
    AppDefinition(
        id="digitalocean", name="DigitalOcean", description="Cloud infrastructure provider for developers",
        category="Developer", icon_url="https://cdn.simpleicons.org/digitalocean", color="#0080FF",
        auth_type="api_key",
        api_key_url="https://cloud.digitalocean.com/account/api/tokens",
        base_url="https://api.digitalocean.com/v2",
        actions=[
            AppAction(key="create_droplet", label="Create Droplet", description="Create a new droplet"),
        ],
    ),
    AppDefinition(
        id="heroku", name="Heroku", description="Cloud platform for building, running, and scaling apps",
        category="Developer", icon_url="https://cdn.simpleicons.org/heroku", color="#430098",
        auth_type="oauth2",
        api_key_url="https://dashboard.heroku.com/account/applications",
        oauth_authorize_url="https://id.heroku.com/oauth/authorize",
        oauth_token_url="https://id.heroku.com/oauth/token",
        base_url="https://api.heroku.com",
        actions=[
            AppAction(key="deploy", label="Deploy", description="Deploy an application"),
        ],
    ),
    AppDefinition(
        id="terraform_cloud", name="Terraform Cloud", description="Infrastructure as code collaboration platform",
        category="Developer", icon_url="https://cdn.simpleicons.org/terraform", color="#844FBA",
        auth_type="api_key",
        api_key_url="https://app.terraform.io/app/settings/tokens",
        base_url="https://app.terraform.io/api/v2",
        actions=[
            AppAction(key="create_run", label="Create Run", description="Queue a new plan and apply run"),
        ],
    ),

    # ──────────── Databases ────────────
    AppDefinition(
        id="postgresql", name="PostgreSQL", description="Connect and query PostgreSQL databases",
        category="Databases", icon_url="https://cdn.simpleicons.org/postgresql", color="#4169E1",
        auth_type="api_key",
        base_url="",
        actions=[
            AppAction(key="run_query", label="Run Query", description="Execute a SQL query"),
            AppAction(key="insert_row", label="Insert Row", description="Insert a new row into a table"),
        ],
    ),
    AppDefinition(
        id="mysql", name="MySQL", description="Connect and query MySQL databases",
        category="Databases", icon_url="https://cdn.simpleicons.org/mysql", color="#4479A1",
        auth_type="api_key",
        base_url="",
        actions=[
            AppAction(key="run_query", label="Run Query", description="Execute a SQL query"),
            AppAction(key="insert_row", label="Insert Row", description="Insert a new row into a table"),
        ],
    ),
    AppDefinition(
        id="redis", name="Redis", description="In-memory data store used as database, cache, and broker",
        category="Databases", icon_url="https://cdn.simpleicons.org/redis", color="#FF4438",
        auth_type="api_key",
        base_url="",
        actions=[
            AppAction(key="set_value", label="Set Value", description="Set a key-value pair"),
            AppAction(key="get_value", label="Get Value", description="Get the value of a key"),
        ],
    ),
    AppDefinition(
        id="amazon_dynamodb", name="Amazon DynamoDB", description="Fully managed NoSQL database by AWS",
        category="Databases", icon_url="https://cdn.simpleicons.org/amazondynamodb", color="#4053D6",
        auth_type="api_key",
        api_key_url="https://console.aws.amazon.com/iam",
        base_url="https://dynamodb.us-east-1.amazonaws.com",
        actions=[
            AppAction(key="put_item", label="Put Item", description="Add or replace an item in a table"),
            AppAction(key="query", label="Query", description="Query items from a table"),
        ],
    ),
    AppDefinition(
        id="snowflake", name="Snowflake", description="Cloud data platform for analytics and data warehousing",
        category="Databases", icon_url="https://cdn.simpleicons.org/snowflake", color="#29B5E8",
        auth_type="api_key",
        base_url="https://account.snowflakecomputing.com/api/v2",
        actions=[
            AppAction(key="run_query", label="Run Query", description="Execute a SQL query"),
        ],
    ),
    AppDefinition(
        id="bigquery", name="BigQuery", description="Google Cloud serverless data warehouse",
        category="Databases", icon_url="https://cdn.simpleicons.org/googlebigquery", color="#669DF6",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        base_url="https://bigquery.googleapis.com/bigquery/v2",
        actions=[
            AppAction(key="run_query", label="Run Query", description="Run a BigQuery SQL query"),
        ],
    ),
    AppDefinition(
        id="elasticsearch", name="Elasticsearch", description="Distributed search and analytics engine",
        category="Databases", icon_url="https://cdn.simpleicons.org/elasticsearch", color="#005571",
        auth_type="api_key",
        base_url="https://your-cluster.es.io",
        actions=[
            AppAction(key="index_document", label="Index Document", description="Add or update a document"),
            AppAction(key="search", label="Search", description="Search for documents"),
        ],
    ),
    AppDefinition(
        id="fauna", name="Fauna", description="Distributed serverless database with native GraphQL",
        category="Databases", icon_url="https://cdn.simpleicons.org/fauna", color="#3A1AB6",
        auth_type="api_key",
        api_key_url="https://dashboard.fauna.com",
        base_url="https://db.fauna.com",
        actions=[
            AppAction(key="create_document", label="Create Document", description="Create a new document in a collection"),
        ],
    ),
    AppDefinition(
        id="cockroachdb", name="CockroachDB", description="Distributed SQL database for cloud-native apps",
        category="Databases", icon_url="https://cdn.simpleicons.org/cockroachdb", color="#6933FF",
        auth_type="api_key",
        api_key_url="https://cockroachlabs.cloud",
        base_url="https://cockroachlabs.cloud/api",
        actions=[
            AppAction(key="run_query", label="Run Query", description="Execute a SQL query"),
        ],
    ),
    AppDefinition(
        id="planetscale", name="PlanetScale", description="Serverless MySQL-compatible database platform",
        category="Databases", icon_url="https://cdn.simpleicons.org/planetscale", color="#000000",
        auth_type="api_key",
        api_key_url="https://app.planetscale.com",
        base_url="https://api.planetscale.com/v1",
        actions=[
            AppAction(key="run_query", label="Run Query", description="Execute a SQL query"),
        ],
    ),
    AppDefinition(
        id="neon", name="Neon", description="Serverless Postgres with branching and autoscaling",
        category="Databases", icon_url="https://cdn.simpleicons.org/neon", color="#00E599",
        auth_type="api_key",
        api_key_url="https://console.neon.tech/app/settings/api-keys",
        base_url="https://console.neon.tech/api/v2",
        actions=[
            AppAction(key="run_query", label="Run Query", description="Execute a SQL query on a branch"),
        ],
    ),

    # ──────────── Payments (additional) ────────────
    AppDefinition(
        id="square", name="Square", description="Payment processing, POS, and business management",
        category="Payments", icon_url="https://cdn.simpleicons.org/square", color="#3E4348",
        auth_type="oauth2",
        api_key_url="https://developer.squareup.com/apps",
        oauth_authorize_url="https://connect.squareup.com/oauth2/authorize",
        oauth_token_url="https://connect.squareup.com/oauth2/token",
        base_url="https://connect.squareup.com/v2",
        actions=[
            AppAction(key="create_payment", label="Create Payment", description="Process a payment"),
            AppAction(key="create_invoice", label="Create Invoice", description="Create a new invoice"),
        ],
    ),
    AppDefinition(
        id="braintree", name="Braintree", description="Payment platform by PayPal for online and mobile commerce",
        category="Payments", icon_url="https://cdn.simpleicons.org/braintree", color="#003366",
        auth_type="api_key",
        api_key_url="https://www.braintreegateway.com",
        base_url="https://payments.braintree-api.com/graphql",
        actions=[
            AppAction(key="create_transaction", label="Create Transaction", description="Process a payment transaction"),
        ],
    ),
    AppDefinition(
        id="recurly", name="Recurly", description="Subscription billing and revenue management",
        category="Payments", icon_url="https://cdn.simpleicons.org/recurly", color="#F56B2A",
        auth_type="api_key",
        api_key_url="https://app.recurly.com",
        base_url="https://v3.recurly.com",
        actions=[
            AppAction(key="create_subscription", label="Create Subscription", description="Create a new subscription"),
            AppAction(key="new_subscription", label="New Subscription", description="Triggers on new subscription", type="trigger"),
        ],
    ),
    AppDefinition(
        id="chargebee", name="Chargebee", description="Subscription billing and revenue operations",
        category="Payments", icon_url="https://cdn.simpleicons.org/chargebee", color="#FF6600",
        auth_type="api_key",
        api_key_url="https://www.chargebee.com",
        base_url="https://site.chargebee.com/api/v2",
        actions=[
            AppAction(key="create_subscription", label="Create Subscription", description="Create a new subscription"),
            AppAction(key="create_invoice", label="Create Invoice", description="Create a new invoice"),
        ],
    ),
    AppDefinition(
        id="paddle", name="Paddle", description="Payment infrastructure for SaaS companies",
        category="Payments", icon_url="https://cdn.simpleicons.org/paddle", color="#FFCE00",
        auth_type="api_key",
        api_key_url="https://vendors.paddle.com/authentication",
        base_url="https://api.paddle.com",
        actions=[
            AppAction(key="create_product", label="Create Product", description="Create a new product"),
            AppAction(key="new_payment", label="New Payment", description="Triggers on a successful payment", type="trigger"),
        ],
    ),
    AppDefinition(
        id="lemonsqueezy", name="LemonSqueezy", description="Payments, tax, and subscriptions for software companies",
        category="Payments", icon_url="https://cdn.simpleicons.org/lemonsqueezy", color="#FFC233",
        auth_type="api_key",
        api_key_url="https://app.lemonsqueezy.com/settings/api",
        base_url="https://api.lemonsqueezy.com/v1",
        actions=[
            AppAction(key="create_checkout", label="Create Checkout", description="Create a checkout link"),
        ],
    ),
    AppDefinition(
        id="plaid", name="Plaid", description="Financial data connectivity for banking and fintech",
        category="Payments", icon_url="https://cdn.simpleicons.org/plaid", color="#000000",
        auth_type="api_key",
        api_key_url="https://dashboard.plaid.com/developers/keys",
        base_url="https://production.plaid.com",
        actions=[
            AppAction(key="get_transactions", label="Get Transactions", description="Retrieve account transactions"),
        ],
    ),
    AppDefinition(
        id="wise", name="Wise", description="International money transfers and multi-currency accounts",
        category="Payments", icon_url="https://cdn.simpleicons.org/wise", color="#9FE870",
        auth_type="api_key",
        api_key_url="https://wise.com/settings/api-tokens",
        base_url="https://api.transferwise.com/v2",
        actions=[
            AppAction(key="create_transfer", label="Create Transfer", description="Create a new money transfer"),
        ],
    ),

    # ──────────── Marketing (additional) ────────────
    AppDefinition(
        id="klaviyo", name="Klaviyo", description="Marketing automation for e-commerce email and SMS",
        category="Marketing", icon_url="https://cdn.simpleicons.org/klaviyo", color="#000000",
        auth_type="api_key",
        api_key_url="https://www.klaviyo.com/account#api-keys-tab",
        base_url="https://a.klaviyo.com/api",
        actions=[
            AppAction(key="add_profile", label="Add/Update Profile", description="Create or update a profile"),
            AppAction(key="track_event", label="Track Event", description="Track a custom event"),
        ],
    ),
    AppDefinition(
        id="customer_io", name="Customer.io", description="Messaging platform for marketing automation",
        category="Marketing", icon_url="https://cdn.simpleicons.org/customerdotio", color="#1AB394",
        auth_type="api_key",
        api_key_url="https://fly.customer.io/settings/api_credentials",
        base_url="https://track.customer.io/api/v1",
        actions=[
            AppAction(key="identify_customer", label="Identify Customer", description="Create or update a customer"),
            AppAction(key="track_event", label="Track Event", description="Track a customer event"),
        ],
    ),
    AppDefinition(
        id="braze", name="Braze", description="Customer engagement platform for messaging at scale",
        category="Marketing", icon_url="https://cdn.simpleicons.org/braze", color="#000000",
        auth_type="api_key",
        api_key_url="https://dashboard.braze.com",
        base_url="https://rest.iad-01.braze.com",
        actions=[
            AppAction(key="track_user", label="Track User", description="Track user attributes and events"),
            AppAction(key="send_message", label="Send Message", description="Send a triggered campaign message"),
        ],
    ),
    AppDefinition(
        id="iterable", name="Iterable", description="Cross-channel marketing platform for growth",
        category="Marketing", icon_url="https://cdn.simpleicons.org/iterable", color="#5B47DB",
        auth_type="api_key",
        api_key_url="https://app.iterable.com/settings/apiKeys",
        base_url="https://api.iterable.com/api",
        actions=[
            AppAction(key="update_user", label="Update User", description="Update a user profile"),
            AppAction(key="track_event", label="Track Event", description="Track a custom event"),
        ],
    ),
    AppDefinition(
        id="marketo", name="Marketo", description="Enterprise marketing automation by Adobe",
        category="Marketing", icon_url="https://cdn.simpleicons.org/marketo", color="#5C4C9F",
        auth_type="oauth2",
        oauth_authorize_url="https://identity.marketo.com/oauth/authorize",
        oauth_token_url="https://identity.marketo.com/oauth/token",
        base_url="https://your-instance.mktorest.com/rest",
        actions=[
            AppAction(key="create_lead", label="Create/Update Lead", description="Create or update a lead record"),
        ],
    ),
    AppDefinition(
        id="pardot", name="Pardot", description="B2B marketing automation by Salesforce",
        category="Marketing", icon_url="https://cdn.simpleicons.org/salesforce", color="#00A1E0",
        auth_type="oauth2",
        oauth_authorize_url="https://login.salesforce.com/services/oauth2/authorize",
        oauth_token_url="https://login.salesforce.com/services/oauth2/token",
        base_url="https://pi.pardot.com/api",
        actions=[
            AppAction(key="create_prospect", label="Create Prospect", description="Create a new prospect"),
        ],
    ),
    AppDefinition(
        id="autopilot", name="Autopilot", description="Visual marketing automation and customer journey builder",
        category="Marketing", icon_url="https://cdn.simpleicons.org/autopilot", color="#4AC2E0",
        auth_type="api_key",
        api_key_url="https://app.autopilothq.com",
        base_url="https://api2.autopilothq.com/v1",
        actions=[
            AppAction(key="add_contact", label="Add Contact", description="Add or update a contact"),
        ],
    ),
    AppDefinition(
        id="beehiiv", name="Beehiiv", description="Newsletter platform for creators and publishers",
        category="Marketing", icon_url="https://cdn.simpleicons.org/beehiiv", color="#000000",
        auth_type="api_key",
        api_key_url="https://app.beehiiv.com/settings/integrations",
        base_url="https://api.beehiiv.com/v2",
        actions=[
            AppAction(key="create_subscriber", label="Create Subscriber", description="Add a new subscriber"),
        ],
    ),
    AppDefinition(
        id="substack", name="Substack", description="Platform for independent writers and newsletters",
        category="Marketing", icon_url="https://cdn.simpleicons.org/substack", color="#FF6719",
        auth_type="api_key",
        base_url="https://substack.com/api/v1",
        actions=[
            AppAction(key="new_post", label="New Post", description="Triggers when a new post is published", type="trigger"),
        ],
    ),

    # ──────────── Social (additional) ────────────
    AppDefinition(
        id="youtube", name="YouTube", description="Video platform for uploading, sharing, and analytics",
        category="Social", icon_url="https://cdn.simpleicons.org/youtube", color="#FF0000",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/youtube"],
        base_url="https://www.googleapis.com/youtube/v3",
        actions=[
            AppAction(key="upload_video", label="Upload Video", description="Upload a video to YouTube"),
            AppAction(key="new_video", label="New Video", description="Triggers when a new video is uploaded", type="trigger"),
        ],
    ),
    AppDefinition(
        id="tiktok", name="TikTok", description="Short-form video platform for creators and brands",
        category="Social", icon_url="https://cdn.simpleicons.org/tiktok", color="#000000",
        auth_type="oauth2",
        api_key_url="https://developers.tiktok.com/",
        oauth_authorize_url="https://www.tiktok.com/auth/authorize/",
        oauth_token_url="https://open-api.tiktok.com/oauth/access_token/",
        base_url="https://open-api.tiktok.com",
        actions=[
            AppAction(key="post_video", label="Post Video", description="Publish a video to TikTok"),
        ],
    ),
    AppDefinition(
        id="pinterest", name="Pinterest", description="Visual discovery and bookmarking platform",
        category="Social", icon_url="https://cdn.simpleicons.org/pinterest", color="#BD081C",
        auth_type="oauth2",
        api_key_url="https://developers.pinterest.com/apps/",
        oauth_authorize_url="https://api.pinterest.com/oauth/",
        oauth_token_url="https://api.pinterest.com/v5/oauth/token",
        base_url="https://api.pinterest.com/v5",
        actions=[
            AppAction(key="create_pin", label="Create Pin", description="Create a new pin on a board"),
        ],
    ),
    AppDefinition(
        id="reddit", name="Reddit", description="Social news and discussion platform",
        category="Social", icon_url="https://cdn.simpleicons.org/reddit", color="#FF4500",
        auth_type="oauth2",
        api_key_url="https://www.reddit.com/prefs/apps",
        oauth_authorize_url="https://www.reddit.com/api/v1/authorize",
        oauth_token_url="https://www.reddit.com/api/v1/access_token",
        base_url="https://oauth.reddit.com/api",
        actions=[
            AppAction(key="submit_post", label="Submit Post", description="Submit a new post to a subreddit"),
            AppAction(key="new_post", label="New Post in Subreddit", description="Triggers on a new post in a subreddit", type="trigger"),
        ],
    ),
    AppDefinition(
        id="buffer", name="Buffer", description="Social media scheduling and publishing platform",
        category="Social", icon_url="https://cdn.simpleicons.org/buffer", color="#231F20",
        auth_type="oauth2",
        api_key_url="https://buffer.com/developers/api",
        oauth_authorize_url="https://bufferapp.com/oauth2/authorize",
        oauth_token_url="https://api.bufferapp.com/1/oauth2/token.json",
        base_url="https://api.bufferapp.com/1",
        actions=[
            AppAction(key="create_update", label="Create Post", description="Schedule a social media post"),
        ],
    ),
    AppDefinition(
        id="hootsuite", name="Hootsuite", description="Social media management and scheduling",
        category="Social", icon_url="https://cdn.simpleicons.org/hootsuite", color="#143059",
        auth_type="oauth2",
        api_key_url="https://developer.hootsuite.com/",
        oauth_authorize_url="https://platform.hootsuite.com/oauth2/auth",
        oauth_token_url="https://platform.hootsuite.com/oauth2/token",
        base_url="https://platform.hootsuite.com/v1",
        actions=[
            AppAction(key="schedule_message", label="Schedule Message", description="Schedule a social media message"),
        ],
    ),
    AppDefinition(
        id="later", name="Later", description="Visual social media planning and scheduling",
        category="Social", icon_url="https://cdn.simpleicons.org/later", color="#000000",
        auth_type="oauth2",
        base_url="https://api.later.com/v1",
        actions=[
            AppAction(key="schedule_post", label="Schedule Post", description="Schedule a social media post"),
        ],
    ),
    AppDefinition(
        id="mastodon", name="Mastodon", description="Decentralized open-source social network",
        category="Social", icon_url="https://cdn.simpleicons.org/mastodon", color="#6364FF",
        auth_type="oauth2",
        oauth_authorize_url="https://mastodon.social/oauth/authorize",
        oauth_token_url="https://mastodon.social/oauth/token",
        base_url="https://mastodon.social/api/v1",
        actions=[
            AppAction(key="post_status", label="Post Status", description="Publish a new status/toot"),
        ],
    ),

    # ──────────── E-commerce (additional) ────────────
    AppDefinition(
        id="bigcommerce", name="BigCommerce", description="E-commerce platform for online stores",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/bigcommerce", color="#121118",
        auth_type="oauth2",
        api_key_url="https://developer.bigcommerce.com/api-docs",
        oauth_authorize_url="https://login.bigcommerce.com/oauth2/authorize",
        oauth_token_url="https://login.bigcommerce.com/oauth2/token",
        base_url="https://api.bigcommerce.com/stores/{store_hash}/v3",
        actions=[
            AppAction(key="create_product", label="Create Product", description="Create a new product"),
            AppAction(key="new_order", label="New Order", description="Triggers when a new order is placed", type="trigger"),
        ],
    ),
    AppDefinition(
        id="magento", name="Magento", description="Open-source e-commerce platform by Adobe",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/magento", color="#EE672F",
        auth_type="oauth2",
        base_url="https://your-store.com/rest/V1",
        actions=[
            AppAction(key="create_product", label="Create Product", description="Create a new product"),
            AppAction(key="new_order", label="New Order", description="Triggers when a new order is created", type="trigger"),
        ],
    ),
    AppDefinition(
        id="etsy", name="Etsy", description="Marketplace for handmade, vintage, and unique goods",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/etsy", color="#F16521",
        auth_type="oauth2",
        api_key_url="https://www.etsy.com/developers/your-apps",
        oauth_authorize_url="https://www.etsy.com/oauth/connect",
        oauth_token_url="https://api.etsy.com/v3/public/oauth/token",
        base_url="https://openapi.etsy.com/v3",
        actions=[
            AppAction(key="create_listing", label="Create Listing", description="Create a new product listing"),
            AppAction(key="new_order", label="New Order", description="Triggers when a new order is received", type="trigger"),
        ],
    ),
    AppDefinition(
        id="amazon_seller", name="Amazon Seller", description="Sell products on the Amazon marketplace",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/amazon", color="#FF9900",
        auth_type="oauth2",
        oauth_authorize_url="https://sellercentral.amazon.com/apps/authorize/consent",
        oauth_token_url="https://api.amazon.com/auth/o2/token",
        base_url="https://sellingpartnerapi-na.amazon.com",
        actions=[
            AppAction(key="new_order", label="New Order", description="Triggers when a new order is placed", type="trigger"),
        ],
    ),
    AppDefinition(
        id="squarespace_commerce", name="Squarespace Commerce", description="E-commerce built into Squarespace websites",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/squarespace", color="#000000",
        auth_type="oauth2",
        oauth_authorize_url="https://login.squarespace.com/api/1/login/oauth/provider/authorize",
        oauth_token_url="https://login.squarespace.com/api/1/login/oauth/provider/tokens",
        base_url="https://api.squarespace.com/1.0",
        actions=[
            AppAction(key="new_order", label="New Order", description="Triggers when a new order is placed", type="trigger"),
        ],
    ),
    AppDefinition(
        id="gumroad", name="Gumroad", description="Sell digital products directly to your audience",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/gumroad", color="#36A9AE",
        auth_type="oauth2",
        api_key_url="https://app.gumroad.com/settings/advanced#application-form",
        oauth_authorize_url="https://gumroad.com/oauth/authorize",
        oauth_token_url="https://api.gumroad.com/oauth/token",
        base_url="https://api.gumroad.com/v2",
        actions=[
            AppAction(key="new_sale", label="New Sale", description="Triggers when a new sale occurs", type="trigger"),
        ],
    ),
    AppDefinition(
        id="lemonsqueezy_ecom", name="LemonSqueezy", description="Payments, tax, and subscriptions for digital products",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/lemonsqueezy", color="#FFC233",
        auth_type="api_key",
        api_key_url="https://app.lemonsqueezy.com/settings/api",
        base_url="https://api.lemonsqueezy.com/v1",
        actions=[
            AppAction(key="new_order", label="New Order", description="Triggers when a new order is placed", type="trigger"),
        ],
    ),
    AppDefinition(
        id="printful", name="Printful", description="Print-on-demand and dropshipping service",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/printful", color="#000000",
        auth_type="api_key",
        api_key_url="https://www.printful.com/dashboard/developer/api",
        base_url="https://api.printful.com",
        actions=[
            AppAction(key="create_order", label="Create Order", description="Create a new fulfillment order"),
        ],
    ),

    # ──────────── Support (additional) ────────────
    AppDefinition(
        id="help_scout", name="Help Scout", description="Customer service platform with shared inboxes",
        category="Support", icon_url="https://cdn.simpleicons.org/helpscout", color="#1292EE",
        auth_type="oauth2",
        api_key_url="https://secure.helpscout.net/authentication/api-keys",
        oauth_authorize_url="https://secure.helpscout.net/authentication/authorizeClientApplication",
        oauth_token_url="https://api.helpscout.net/v2/oauth2/token",
        base_url="https://api.helpscout.net/v2",
        actions=[
            AppAction(key="create_conversation", label="Create Conversation", description="Create a new conversation"),
            AppAction(key="new_conversation", label="New Conversation", description="Triggers on a new conversation", type="trigger"),
        ],
    ),
    AppDefinition(
        id="front", name="Front", description="Shared inbox and customer communication platform",
        category="Support", icon_url="https://cdn.simpleicons.org/front", color="#001B38",
        auth_type="oauth2",
        api_key_url="https://app.frontapp.com/settings/tools/api",
        oauth_authorize_url="https://app.frontapp.com/oauth/authorize",
        oauth_token_url="https://app.frontapp.com/oauth/token",
        base_url="https://api2.frontapp.com",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message from a channel"),
            AppAction(key="new_message", label="New Message", description="Triggers on a new inbound message", type="trigger"),
        ],
    ),
    AppDefinition(
        id="livechat", name="LiveChat", description="Online customer service with live chat support",
        category="Support", icon_url="https://cdn.simpleicons.org/livechat", color="#FFD000",
        auth_type="oauth2",
        oauth_authorize_url="https://accounts.livechat.com/oauth/authorize",
        oauth_token_url="https://accounts.livechat.com/oauth/token",
        base_url="https://api.livechatinc.com/v3.5",
        actions=[
            AppAction(key="send_event", label="Send Event", description="Send an event to a chat"),
        ],
    ),
    AppDefinition(
        id="drift", name="Drift", description="Conversational marketing and sales platform",
        category="Support", icon_url="https://cdn.simpleicons.org/drift", color="#0176FF",
        auth_type="oauth2",
        api_key_url="https://dev.drift.com/",
        oauth_authorize_url="https://dev.drift.com/authorize",
        oauth_token_url="https://driftapi.com/oauth2/token",
        base_url="https://driftapi.com",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
        ],
    ),
    AppDefinition(
        id="crisp", name="Crisp", description="All-in-one business messaging platform",
        category="Support", icon_url="https://cdn.simpleicons.org/crisp", color="#0082FF",
        auth_type="api_key",
        api_key_url="https://app.crisp.chat/settings/tokens/",
        base_url="https://api.crisp.chat/v1",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message in a conversation"),
        ],
    ),
    AppDefinition(
        id="olark", name="Olark", description="Live chat software for sales and customer support",
        category="Support", icon_url="https://cdn.simpleicons.org/olark", color="#55B146",
        auth_type="api_key",
        base_url="https://api.olark.com/1",
        actions=[
            AppAction(key="send_notification", label="Send Notification", description="Send a targeted chat notification"),
        ],
    ),
    AppDefinition(
        id="tawk_to", name="Tawk.to", description="Free live chat and messaging for websites",
        category="Support", icon_url="https://cdn.simpleicons.org/tawkto", color="#03C853",
        auth_type="api_key",
        api_key_url="https://dashboard.tawk.to",
        base_url="https://api.tawk.to/v1",
        actions=[
            AppAction(key="new_chat", label="New Chat", description="Triggers when a new chat starts", type="trigger"),
        ],
    ),
    AppDefinition(
        id="freshchat", name="Freshchat", description="Modern messaging for customer engagement by Freshworks",
        category="Support", icon_url="https://cdn.simpleicons.org/freshworks", color="#F36C21",
        auth_type="api_key",
        api_key_url="https://www.freshworks.com",
        base_url="https://domain.freshchat.com/v2",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a conversation"),
        ],
    ),

    # ──────────── HR & People ────────────
    AppDefinition(
        id="bamboohr", name="BambooHR", description="HR software for small and medium businesses",
        category="HR & People", icon_url="https://cdn.simpleicons.org/bamboohr", color="#73C41D",
        auth_type="api_key",
        api_key_url="https://www.bamboohr.com",
        base_url="https://api.bamboohr.com/api/gateway.php/{company}/v1",
        actions=[
            AppAction(key="create_employee", label="Create Employee", description="Add a new employee record"),
            AppAction(key="new_employee", label="New Employee", description="Triggers when a new employee is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="gusto", name="Gusto", description="Payroll, benefits, and HR platform for businesses",
        category="HR & People", icon_url="https://cdn.simpleicons.org/gusto", color="#F45D48",
        auth_type="oauth2",
        oauth_authorize_url="https://api.gusto.com/oauth/authorize",
        oauth_token_url="https://api.gusto.com/oauth/token",
        base_url="https://api.gusto.com/v1",
        actions=[
            AppAction(key="create_employee", label="Create Employee", description="Create a new employee"),
        ],
    ),
    AppDefinition(
        id="workday", name="Workday", description="Enterprise HR, finance, and planning platform",
        category="HR & People", icon_url="https://cdn.simpleicons.org/workday", color="#0875E1",
        auth_type="oauth2",
        base_url="https://wd2-impl-services1.workday.com/ccx/api/v1",
        actions=[
            AppAction(key="create_worker", label="Create Worker", description="Create a new worker record"),
        ],
    ),
    AppDefinition(
        id="rippling", name="Rippling", description="Unified workforce management for HR, IT, and finance",
        category="HR & People", icon_url="https://cdn.simpleicons.org/rippling", color="#FED100",
        auth_type="oauth2",
        base_url="https://api.rippling.com",
        actions=[
            AppAction(key="create_employee", label="Create Employee", description="Create a new employee"),
        ],
    ),
    AppDefinition(
        id="deel", name="Deel", description="Global payroll and compliance for remote teams",
        category="HR & People", icon_url="https://cdn.simpleicons.org/deel", color="#15357A",
        auth_type="api_key",
        api_key_url="https://app.deel.com",
        base_url="https://api.deel.com/rest/v2",
        actions=[
            AppAction(key="create_contract", label="Create Contract", description="Create a new contractor agreement"),
        ],
    ),
    AppDefinition(
        id="adp", name="ADP", description="Human capital management and payroll services",
        category="HR & People", icon_url="https://cdn.simpleicons.org/adp", color="#D0271D",
        auth_type="oauth2",
        base_url="https://api.adp.com",
        actions=[
            AppAction(key="get_workers", label="Get Workers", description="Retrieve worker information"),
        ],
    ),
    AppDefinition(
        id="lattice", name="Lattice", description="People management platform for performance and engagement",
        category="HR & People", icon_url="https://cdn.simpleicons.org/lattice", color="#6C47FF",
        auth_type="api_key",
        api_key_url="https://app.lattice.com",
        base_url="https://api.lattice.com/v1",
        actions=[
            AppAction(key="create_goal", label="Create Goal", description="Create a new goal for an employee"),
        ],
    ),
    AppDefinition(
        id="culture_amp", name="Culture Amp", description="Employee experience platform for engagement and performance",
        category="HR & People", icon_url="https://cdn.simpleicons.org/cultureamp", color="#7B2D8E",
        auth_type="api_key",
        base_url="https://api.cultureamp.com/v1",
        actions=[
            AppAction(key="get_surveys", label="Get Surveys", description="Retrieve engagement survey results"),
        ],
    ),
    AppDefinition(
        id="fifteen_five", name="15Five", description="Performance management with continuous feedback",
        category="HR & People", icon_url="https://cdn.simpleicons.org/15five", color="#3CC28A",
        auth_type="api_key",
        api_key_url="https://app.15five.com",
        base_url="https://my.15five.com/api/public",
        actions=[
            AppAction(key="create_high_five", label="Create High Five", description="Give a colleague a high five"),
        ],
    ),

    # ──────────── Storage & Files ────────────
    AppDefinition(
        id="dropbox", name="Dropbox", description="Cloud file storage, sync, and sharing",
        category="Storage & Files", icon_url="https://cdn.simpleicons.org/dropbox", color="#0061FF",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://www.dropbox.com/developers/apps",
        oauth_authorize_url="https://www.dropbox.com/oauth2/authorize",
        oauth_token_url="https://api.dropboxapi.com/oauth2/token",
        base_url="https://api.dropboxapi.com/2",
        actions=[
            AppAction(key="upload_file", label="Upload File", description="Upload a file to Dropbox"),
            AppAction(key="new_file", label="New File", description="Triggers when a new file is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="box", name="Box", description="Cloud content management and file sharing platform",
        category="Storage & Files", icon_url="https://cdn.simpleicons.org/box", color="#0061D5",
        auth_type="oauth2",
        api_key_url="https://developer.box.com/guides/authentication/tokens/developer-tokens/",
        oauth_authorize_url="https://account.box.com/api/oauth2/authorize",
        oauth_token_url="https://api.box.com/oauth2/token",
        base_url="https://api.box.com/2.0",
        actions=[
            AppAction(key="upload_file", label="Upload File", description="Upload a file to Box"),
            AppAction(key="new_file", label="New File", description="Triggers when a new file is uploaded", type="trigger"),
        ],
    ),
    AppDefinition(
        id="onedrive", name="OneDrive", description="Microsoft cloud storage and file synchronization",
        category="Storage & Files", icon_url="https://cdn.simpleicons.org/microsoftonedrive", color="#0078D4",
        auth_type="oauth2",
        api_key_url="https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps",
        oauth_authorize_url="https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        oauth_token_url="https://login.microsoftonline.com/common/oauth2/v2.0/token",
        base_url="https://graph.microsoft.com/v1.0/me/drive",
        actions=[
            AppAction(key="upload_file", label="Upload File", description="Upload a file to OneDrive"),
            AppAction(key="new_file", label="New File", description="Triggers when a new file is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="google_cloud_storage", name="Google Cloud Storage", description="Object storage for any amount of data",
        category="Storage & Files", icon_url="https://cdn.simpleicons.org/googlecloud", color="#4285F4",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        base_url="https://storage.googleapis.com/storage/v1",
        actions=[
            AppAction(key="upload_object", label="Upload Object", description="Upload an object to a bucket"),
        ],
    ),
    AppDefinition(
        id="backblaze_b2", name="Backblaze B2", description="Affordable cloud object storage",
        category="Storage & Files", icon_url="https://cdn.simpleicons.org/backblaze", color="#E21E29",
        auth_type="api_key",
        api_key_url="https://secure.backblaze.com/app_keys.htm",
        base_url="https://api.backblazeb2.com/b2api/v2",
        actions=[
            AppAction(key="upload_file", label="Upload File", description="Upload a file to a B2 bucket"),
        ],
    ),
    AppDefinition(
        id="wasabi", name="Wasabi", description="Hot cloud storage with no egress fees",
        category="Storage & Files", icon_url="https://cdn.simpleicons.org/wasabi", color="#56B946",
        auth_type="api_key",
        api_key_url="https://console.wasabisys.com",
        base_url="https://s3.wasabisys.com",
        actions=[
            AppAction(key="upload_object", label="Upload Object", description="Upload an object to a bucket"),
        ],
    ),

    # ──────────── Forms & Surveys ────────────
    AppDefinition(
        id="typeform", name="Typeform", description="Beautiful online forms, surveys, and quizzes",
        category="Forms & Surveys", icon_url="https://cdn.simpleicons.org/typeform", color="#262627",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://admin.typeform.com/user/tokens",
        oauth_authorize_url="https://api.typeform.com/oauth/authorize",
        oauth_token_url="https://api.typeform.com/oauth/token",
        base_url="https://api.typeform.com",
        actions=[
            AppAction(key="new_response", label="New Response", description="Triggers when a new form response is submitted", type="trigger"),
        ],
    ),
    AppDefinition(
        id="jotform", name="JotForm", description="Easy-to-use online form builder",
        category="Forms & Surveys", icon_url="https://cdn.simpleicons.org/jotform", color="#0A1551",
        auth_type="api_key",
        api_key_url="https://www.jotform.com/myaccount/api",
        base_url="https://api.jotform.com",
        actions=[
            AppAction(key="new_submission", label="New Submission", description="Triggers when a new submission is received", type="trigger"),
        ],
    ),
    AppDefinition(
        id="google_forms", name="Google Forms", description="Free online forms and surveys by Google",
        category="Forms & Surveys", icon_url="https://cdn.simpleicons.org/googleforms", color="#7A1FA2",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        base_url="https://forms.googleapis.com/v1",
        actions=[
            AppAction(key="new_response", label="New Response", description="Triggers when a new form response is received", type="trigger"),
        ],
    ),
    AppDefinition(
        id="surveymonkey", name="SurveyMonkey", description="Online survey and questionnaire platform",
        category="Forms & Surveys", icon_url="https://cdn.simpleicons.org/surveymonkey", color="#00BF6F",
        auth_type="oauth2",
        api_key_url="https://developer.surveymonkey.com/apps",
        oauth_authorize_url="https://api.surveymonkey.com/oauth/authorize",
        oauth_token_url="https://api.surveymonkey.com/oauth/token",
        base_url="https://api.surveymonkey.com/v3",
        actions=[
            AppAction(key="new_response", label="New Response", description="Triggers when a new survey response is received", type="trigger"),
        ],
    ),
    AppDefinition(
        id="tally", name="Tally", description="Simple and free form builder",
        category="Forms & Surveys", icon_url="https://cdn.simpleicons.org/tally", color="#000000",
        auth_type="api_key",
        base_url="https://api.tally.so",
        actions=[
            AppAction(key="new_submission", label="New Submission", description="Triggers when a new submission is received", type="trigger"),
        ],
    ),
    AppDefinition(
        id="paperform", name="Paperform", description="Smart forms for landing pages, payments, and scheduling",
        category="Forms & Surveys", icon_url="https://cdn.simpleicons.org/paperform", color="#000000",
        auth_type="api_key",
        api_key_url="https://paperform.co/account/developer",
        base_url="https://api.paperform.co/v1",
        actions=[
            AppAction(key="new_submission", label="New Submission", description="Triggers when a new form submission is received", type="trigger"),
        ],
    ),
    AppDefinition(
        id="formspark", name="Formspark", description="Simple form backend for static sites",
        category="Forms & Surveys", icon_url="https://cdn.simpleicons.org/formspark", color="#F4B942",
        auth_type="api_key",
        base_url="https://submit-form.com",
        actions=[
            AppAction(key="new_submission", label="New Submission", description="Triggers when a new form is submitted", type="trigger"),
        ],
    ),

    # ──────────── Scheduling ────────────
    AppDefinition(
        id="calendly", name="Calendly", description="Online scheduling and appointment booking",
        category="Scheduling", icon_url="https://cdn.simpleicons.org/calendly", color="#006BFF",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://calendly.com/integrations/api_webhooks",
        oauth_authorize_url="https://auth.calendly.com/oauth/authorize",
        oauth_token_url="https://auth.calendly.com/oauth/token",
        base_url="https://api.calendly.com",
        actions=[
            AppAction(key="new_event", label="New Event", description="Triggers when a new event is scheduled", type="trigger"),
        ],
    ),
    AppDefinition(
        id="cal_com", name="Cal.com", description="Open-source scheduling infrastructure",
        category="Scheduling", icon_url="https://cdn.simpleicons.org/caldotcom", color="#292929",
        auth_type="api_key",
        api_key_url="https://app.cal.com/settings/developer/api-keys",
        base_url="https://api.cal.com/v1",
        actions=[
            AppAction(key="new_booking", label="New Booking", description="Triggers when a new booking is made", type="trigger"),
        ],
    ),
    AppDefinition(
        id="acuity_scheduling", name="Acuity Scheduling", description="Online appointment scheduling by Squarespace",
        category="Scheduling", icon_url="https://cdn.simpleicons.org/acuityscheduling", color="#3E8ACC",
        auth_type="oauth2",
        api_key_url="https://developers.acuityscheduling.com/",
        oauth_authorize_url="https://acuityscheduling.com/oauth2/authorize",
        oauth_token_url="https://acuityscheduling.com/oauth2/token",
        base_url="https://acuityscheduling.com/api/v1",
        actions=[
            AppAction(key="new_appointment", label="New Appointment", description="Triggers on a new appointment", type="trigger"),
        ],
    ),
    AppDefinition(
        id="savvycal", name="SavvyCal", description="Scheduling tool that prioritizes finding the best time",
        category="Scheduling", icon_url="https://cdn.simpleicons.org/savvycal", color="#1A56DB",
        auth_type="api_key",
        base_url="https://api.savvycal.com/v1",
        actions=[
            AppAction(key="new_event", label="New Event", description="Triggers when a new event is booked", type="trigger"),
        ],
    ),
    AppDefinition(
        id="doodle", name="Doodle", description="Group scheduling and meeting polls",
        category="Scheduling", icon_url="https://cdn.simpleicons.org/doodle", color="#4353FF",
        auth_type="api_key",
        base_url="https://doodle.com/api/v2.0",
        actions=[
            AppAction(key="create_poll", label="Create Poll", description="Create a new scheduling poll"),
        ],
    ),
    AppDefinition(
        id="reclaim_ai", name="Reclaim.ai", description="AI-powered calendar and time management",
        category="Scheduling", icon_url="https://cdn.simpleicons.org/reclaim", color="#4285F4",
        auth_type="api_key",
        api_key_url="https://app.reclaim.ai/settings/integrations",
        base_url="https://api.app.reclaim.ai/api",
        actions=[
            AppAction(key="create_task", label="Create Task", description="Create a new task to be scheduled"),
        ],
    ),

    # ──────────── Accounting & Finance ────────────
    AppDefinition(
        id="quickbooks", name="QuickBooks", description="Accounting software for small businesses by Intuit",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/quickbooks", color="#2CA01C",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://developer.intuit.com/app/developer/dashboard",
        oauth_authorize_url="https://appcenter.intuit.com/connect/oauth2",
        oauth_token_url="https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
        base_url="https://quickbooks.api.intuit.com/v3",
        actions=[
            AppAction(key="create_invoice", label="Create Invoice", description="Create a new invoice"),
            AppAction(key="create_customer", label="Create Customer", description="Create a new customer record"),
            AppAction(key="new_invoice", label="New Invoice", description="Triggers when a new invoice is created", type="trigger"),
        ],
    ),
    AppDefinition(
        id="xero", name="Xero", description="Cloud-based accounting software for small businesses",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/xero", color="#13B5EA",
        auth_type="oauth2",
        api_key_url="https://developer.xero.com/app/manage",
        oauth_authorize_url="https://login.xero.com/identity/connect/authorize",
        oauth_token_url="https://identity.xero.com/connect/token",
        base_url="https://api.xero.com/api.xro/2.0",
        actions=[
            AppAction(key="create_invoice", label="Create Invoice", description="Create a new sales invoice"),
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
        ],
    ),
    AppDefinition(
        id="freshbooks", name="FreshBooks", description="Cloud accounting and invoicing for freelancers",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/freshbooks", color="#0075DD",
        auth_type="oauth2",
        api_key_url="https://my.freshbooks.com/#/developer",
        oauth_authorize_url="https://auth.freshbooks.com/oauth/authorize",
        oauth_token_url="https://api.freshbooks.com/auth/oauth/token",
        base_url="https://api.freshbooks.com/accounting/account/{account_id}",
        actions=[
            AppAction(key="create_invoice", label="Create Invoice", description="Create a new invoice"),
            AppAction(key="create_client", label="Create Client", description="Create a new client"),
        ],
    ),
    AppDefinition(
        id="wave", name="Wave", description="Free invoicing and accounting for small businesses",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/wave", color="#2E3191",
        auth_type="oauth2",
        oauth_authorize_url="https://api.waveapps.com/oauth2/authorize/",
        oauth_token_url="https://api.waveapps.com/oauth2/token/",
        base_url="https://gql.waveapps.com/graphql/public",
        actions=[
            AppAction(key="create_invoice", label="Create Invoice", description="Create a new invoice"),
        ],
    ),
    AppDefinition(
        id="bench", name="Bench", description="Online bookkeeping service for small businesses",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/bench", color="#000000",
        auth_type="api_key",
        base_url="https://api.bench.co/v1",
        actions=[
            AppAction(key="get_financials", label="Get Financials", description="Retrieve financial reports"),
        ],
    ),
    AppDefinition(
        id="brex", name="Brex", description="Financial stack for growing businesses with corporate cards",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/brex", color="#000000",
        auth_type="api_key",
        api_key_url="https://dashboard.brex.com/settings/developer",
        base_url="https://platform.brexapis.com",
        actions=[
            AppAction(key="create_expense", label="Create Expense", description="Create a new expense"),
            AppAction(key="new_transaction", label="New Transaction", description="Triggers on a new card transaction", type="trigger"),
        ],
    ),
    AppDefinition(
        id="ramp", name="Ramp", description="Corporate card and spend management platform",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/ramp", color="#76FC8F",
        auth_type="api_key",
        api_key_url="https://app.ramp.com/settings/developer",
        base_url="https://api.ramp.com/developer/v1",
        actions=[
            AppAction(key="new_transaction", label="New Transaction", description="Triggers on a new card transaction", type="trigger"),
        ],
    ),
    AppDefinition(
        id="mercury", name="Mercury", description="Banking for startups and scaling businesses",
        category="Accounting & Finance", icon_url="https://cdn.simpleicons.org/mercury", color="#3D00FF",
        auth_type="api_key",
        api_key_url="https://app.mercury.com/settings/tokens",
        base_url="https://backend.mercury.com/api/v1",
        actions=[
            AppAction(key="get_transactions", label="Get Transactions", description="Retrieve account transactions"),
        ],
    ),

    # ──────────── Legal & Documents ────────────
    AppDefinition(
        id="docusign", name="DocuSign", description="Electronic signature and agreement management platform",
        category="Legal & Documents", icon_url="https://cdn.simpleicons.org/docusign", color="#FFCC22",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://developers.docusign.com/platform/auth/",
        oauth_authorize_url="https://account-d.docusign.com/oauth/auth",
        oauth_token_url="https://account-d.docusign.com/oauth/token",
        base_url="https://na4.docusign.net/restapi/v2.1",
        actions=[
            AppAction(key="send_envelope", label="Send Envelope", description="Create and send an envelope for signing"),
            AppAction(key="envelope_completed", label="Envelope Completed", description="Triggers when signing is completed", type="trigger"),
        ],
    ),
    AppDefinition(
        id="pandadoc", name="PandaDoc", description="Document automation for proposals, quotes, and contracts",
        category="Legal & Documents", icon_url="https://cdn.simpleicons.org/pandadoc", color="#4FCC5A",
        auth_type="oauth2",
        api_key_url="https://developers.pandadoc.com/",
        oauth_authorize_url="https://app.pandadoc.com/oauth2/authorize",
        oauth_token_url="https://api.pandadoc.com/oauth2/access_token",
        base_url="https://api.pandadoc.com/public/v1",
        actions=[
            AppAction(key="create_document", label="Create Document", description="Create a new document from a template"),
            AppAction(key="document_completed", label="Document Completed", description="Triggers when a document is completed", type="trigger"),
        ],
    ),
    AppDefinition(
        id="hellosign", name="HelloSign", description="E-signature solution by Dropbox",
        category="Legal & Documents", icon_url="https://cdn.simpleicons.org/hellosign", color="#00B2E2",
        auth_type="api_key",
        api_key_url="https://app.hellosign.com/home/myAccount",
        base_url="https://api.hellosign.com/v3",
        actions=[
            AppAction(key="send_signature_request", label="Send Signature Request", description="Send a document for e-signature"),
        ],
    ),
    AppDefinition(
        id="contractbook", name="Contractbook", description="Contract lifecycle management platform",
        category="Legal & Documents", icon_url="https://cdn.simpleicons.org/contractbook", color="#465AFF",
        auth_type="api_key",
        api_key_url="https://app.contractbook.com",
        base_url="https://api.contractbook.com/v1",
        actions=[
            AppAction(key="create_contract", label="Create Contract", description="Create a new contract from a template"),
        ],
    ),
    AppDefinition(
        id="ironclad", name="Ironclad", description="Digital contracting platform for legal teams",
        category="Legal & Documents", icon_url="https://cdn.simpleicons.org/ironclad", color="#000000",
        auth_type="api_key",
        base_url="https://ironcladapp.com/public/api/v1",
        actions=[
            AppAction(key="create_workflow", label="Create Workflow", description="Launch a new contract workflow"),
        ],
    ),

    # ──────────── Video & Media ────────────
    AppDefinition(
        id="loom", name="Loom", description="Video messaging and screen recording for work",
        category="Video & Media", icon_url="https://cdn.simpleicons.org/loom", color="#625DF5",
        auth_type="oauth2",
        api_key_url="https://www.loom.com/developer-portal",
        oauth_authorize_url="https://www.loom.com/oauth/authorize",
        oauth_token_url="https://www.loom.com/oauth/token",
        base_url="https://developer.loom.com/v1",
        actions=[
            AppAction(key="new_video", label="New Video", description="Triggers when a new video is recorded", type="trigger"),
        ],
    ),
    AppDefinition(
        id="wistia", name="Wistia", description="Video hosting and analytics for business",
        category="Video & Media", icon_url="https://cdn.simpleicons.org/wistia", color="#54BBFF",
        auth_type="api_key",
        api_key_url="https://my.wistia.com/account/api",
        base_url="https://api.wistia.com/v1",
        actions=[
            AppAction(key="upload_video", label="Upload Video", description="Upload a video to Wistia"),
            AppAction(key="new_video", label="New Video", description="Triggers when a new video is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="vimeo", name="Vimeo", description="Video hosting, sharing, and streaming platform",
        category="Video & Media", icon_url="https://cdn.simpleicons.org/vimeo", color="#1AB7EA",
        auth_type="oauth2",
        api_key_url="https://developer.vimeo.com/apps",
        oauth_authorize_url="https://api.vimeo.com/oauth/authorize",
        oauth_token_url="https://api.vimeo.com/oauth/access_token",
        base_url="https://api.vimeo.com",
        actions=[
            AppAction(key="upload_video", label="Upload Video", description="Upload a video to Vimeo"),
        ],
    ),
    AppDefinition(
        id="mux", name="Mux", description="Video infrastructure API for developers",
        category="Video & Media", icon_url="https://cdn.simpleicons.org/mux", color="#FF2D55",
        auth_type="api_key",
        api_key_url="https://dashboard.mux.com/settings/access-tokens",
        base_url="https://api.mux.com",
        actions=[
            AppAction(key="create_asset", label="Create Asset", description="Upload a video asset"),
            AppAction(key="asset_ready", label="Asset Ready", description="Triggers when a video is ready to stream", type="trigger"),
        ],
    ),
    AppDefinition(
        id="cloudinary", name="Cloudinary", description="Cloud-based image and video management platform",
        category="Video & Media", icon_url="https://cdn.simpleicons.org/cloudinary", color="#3448C5",
        auth_type="api_key",
        api_key_url="https://console.cloudinary.com/settings/api-keys",
        base_url="https://api.cloudinary.com/v1_1",
        actions=[
            AppAction(key="upload_image", label="Upload Image", description="Upload an image or video"),
            AppAction(key="transform", label="Transform", description="Apply transformations to a media asset"),
        ],
    ),
    AppDefinition(
        id="imgix", name="Imgix", description="Real-time image processing and CDN",
        category="Video & Media", icon_url="https://cdn.simpleicons.org/imgix", color="#FF2243",
        auth_type="api_key",
        api_key_url="https://dashboard.imgix.com/api-keys",
        base_url="https://api.imgix.com/api/v1",
        actions=[
            AppAction(key="purge_image", label="Purge Image", description="Purge an image from the CDN cache"),
        ],
    ),

    # ──────────── AI & ML (additional) ────────────
    AppDefinition(
        id="cohere", name="Cohere", description="Enterprise AI platform for text generation and embeddings",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/cohere", color="#39594D",
        auth_type="api_key",
        api_key_url="https://dashboard.cohere.com/api-keys",
        base_url="https://api.cohere.ai/v1",
        actions=[
            AppAction(key="generate_text", label="Generate Text", description="Generate text using Cohere models"),
            AppAction(key="embed", label="Create Embeddings", description="Generate text embeddings"),
        ],
    ),
    AppDefinition(
        id="mistral_ai", name="Mistral AI", description="Open and frontier AI models for developers",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/mistral", color="#FF7000",
        auth_type="api_key",
        api_key_url="https://console.mistral.ai/api-keys",
        base_url="https://api.mistral.ai/v1",
        actions=[
            AppAction(key="chat_completion", label="Chat Completion", description="Generate a chat completion"),
        ],
    ),
    AppDefinition(
        id="hugging_face", name="Hugging Face", description="ML model hub and inference API",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/huggingface", color="#FFD21E",
        auth_type="api_key",
        api_key_url="https://huggingface.co/settings/tokens",
        base_url="https://api-inference.huggingface.co",
        actions=[
            AppAction(key="run_inference", label="Run Inference", description="Run inference on a hosted model"),
        ],
    ),
    AppDefinition(
        id="stability_ai", name="Stability AI", description="Open generative AI for image, video, and language",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/stabilityai", color="#000000",
        auth_type="api_key",
        api_key_url="https://platform.stability.ai/account/keys",
        base_url="https://api.stability.ai/v1",
        actions=[
            AppAction(key="generate_image", label="Generate Image", description="Generate an image from a text prompt"),
        ],
    ),
    AppDefinition(
        id="perplexity", name="Perplexity", description="AI-powered answer engine with citations",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/perplexity", color="#1FB8CD",
        auth_type="api_key",
        api_key_url="https://www.perplexity.ai/settings/api",
        base_url="https://api.perplexity.ai",
        actions=[
            AppAction(key="chat_completion", label="Chat Completion", description="Generate a grounded answer with sources"),
        ],
    ),
    AppDefinition(
        id="google_gemini", name="Google Gemini", description="Multimodal AI models by Google DeepMind",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/googlegemini", color="#8E75B2",
        auth_type="api_key",
        api_key_url="https://aistudio.google.com/app/apikey",
        base_url="https://generativelanguage.googleapis.com/v1",
        actions=[
            AppAction(key="generate_content", label="Generate Content", description="Generate text or multimodal content"),
        ],
    ),
    AppDefinition(
        id="groq", name="Groq", description="Ultra-fast AI inference on LPU hardware",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/groq", color="#F55036",
        auth_type="api_key",
        api_key_url="https://console.groq.com/keys",
        base_url="https://api.groq.com/openai/v1",
        actions=[
            AppAction(key="chat_completion", label="Chat Completion", description="Run a fast chat completion"),
        ],
    ),
    AppDefinition(
        id="together_ai", name="Together AI", description="Cloud platform for running open-source AI models",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/together", color="#000000",
        auth_type="api_key",
        api_key_url="https://api.together.xyz/settings/api-keys",
        base_url="https://api.together.xyz/v1",
        actions=[
            AppAction(key="chat_completion", label="Chat Completion", description="Generate a chat completion"),
        ],
    ),
    AppDefinition(
        id="deepgram", name="Deepgram", description="AI speech recognition and transcription API",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/deepgram", color="#13EF93",
        auth_type="api_key",
        api_key_url="https://console.deepgram.com",
        base_url="https://api.deepgram.com/v1",
        actions=[
            AppAction(key="transcribe", label="Transcribe Audio", description="Transcribe an audio file or stream"),
        ],
    ),
    AppDefinition(
        id="assembly_ai", name="AssemblyAI", description="AI-powered audio transcription and understanding",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/assemblyai", color="#000000",
        auth_type="api_key",
        api_key_url="https://www.assemblyai.com/app/account",
        base_url="https://api.assemblyai.com/v2",
        actions=[
            AppAction(key="transcribe", label="Transcribe Audio", description="Transcribe an audio file"),
            AppAction(key="summarize", label="Summarize", description="Generate a summary of transcribed content"),
        ],
    ),

    # ──────────── No-code & Website ────────────
    AppDefinition(
        id="webflow", name="Webflow", description="Visual website builder and CMS",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/webflow", color="#4353FF",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://developers.webflow.com/data/reference/authorization",
        oauth_authorize_url="https://webflow.com/oauth/authorize",
        oauth_token_url="https://api.webflow.com/oauth/access_token",
        base_url="https://api.webflow.com/v2",
        actions=[
            AppAction(key="create_item", label="Create CMS Item", description="Create a new CMS collection item"),
            AppAction(key="update_item", label="Update CMS Item", description="Update an existing CMS item"),
            AppAction(key="new_form", label="New Form Submission", description="Triggers on a new form submission", type="trigger"),
        ],
    ),
    AppDefinition(
        id="bubble", name="Bubble", description="No-code platform for building web applications",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/bubble", color="#0015FF",
        auth_type="api_key",
        base_url="https://your-app.bubbleapps.io/api/1.1",
        actions=[
            AppAction(key="create_thing", label="Create Thing", description="Create a new database entry"),
        ],
    ),
    AppDefinition(
        id="retool", name="Retool", description="Low-code platform for building internal tools",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/retool", color="#3D3D3D",
        auth_type="api_key",
        api_key_url="https://retool.com/",
        base_url="https://api.retool.com/api/v1",
        actions=[
            AppAction(key="trigger_workflow", label="Trigger Workflow", description="Trigger a Retool workflow"),
        ],
    ),
    AppDefinition(
        id="framer", name="Framer", description="Website builder with design and CMS capabilities",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/framer", color="#0055FF",
        auth_type="api_key",
        base_url="https://api.framer.com/v1",
        actions=[
            AppAction(key="create_item", label="Create CMS Item", description="Add a new item to a CMS collection"),
        ],
    ),
    AppDefinition(
        id="wordpress", name="WordPress", description="Content management system powering the web",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/wordpress", color="#21759B",
        auth_type="api_key", is_popular=True,
        base_url="https://your-site.com/wp-json/wp/v2",
        actions=[
            AppAction(key="create_post", label="Create Post", description="Create a new blog post"),
            AppAction(key="update_post", label="Update Post", description="Update an existing post"),
            AppAction(key="new_post", label="New Post", description="Triggers when a new post is published", type="trigger"),
        ],
    ),
    AppDefinition(
        id="ghost", name="Ghost", description="Professional publishing platform for creators",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/ghost", color="#15171A",
        auth_type="api_key",
        api_key_url="https://your-site.ghost.io/ghost/#/settings/integrations",
        base_url="https://your-site.ghost.io/ghost/api/v3",
        actions=[
            AppAction(key="create_post", label="Create Post", description="Create a new blog post"),
            AppAction(key="new_post", label="New Post", description="Triggers when a new post is published", type="trigger"),
        ],
    ),
    AppDefinition(
        id="sanity", name="Sanity", description="Structured content platform and headless CMS",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/sanity", color="#F03E2F",
        auth_type="api_key",
        api_key_url="https://www.sanity.io/manage",
        base_url="https://projectid.api.sanity.io/v2021-06-07",
        actions=[
            AppAction(key="create_document", label="Create Document", description="Create a new content document"),
            AppAction(key="update_document", label="Update Document", description="Update an existing document"),
        ],
    ),
    AppDefinition(
        id="contentful", name="Contentful", description="API-first content management platform",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/contentful", color="#2478CC",
        auth_type="api_key",
        api_key_url="https://app.contentful.com/account/profile/cma_tokens",
        base_url="https://api.contentful.com",
        actions=[
            AppAction(key="create_entry", label="Create Entry", description="Create a new content entry"),
            AppAction(key="publish_entry", label="Publish Entry", description="Publish a content entry"),
        ],
    ),
    AppDefinition(
        id="strapi", name="Strapi", description="Open-source headless CMS for building APIs",
        category="No-code & Website", icon_url="https://cdn.simpleicons.org/strapi", color="#4945FF",
        auth_type="api_key",
        base_url="https://your-strapi.com/api",
        actions=[
            AppAction(key="create_entry", label="Create Entry", description="Create a new content entry"),
            AppAction(key="update_entry", label="Update Entry", description="Update an existing entry"),
        ],
    ),

    # ──────────── Security ────────────
    AppDefinition(
        id="onepassword", name="1Password", description="Password manager and secure credential storage",
        category="Security", icon_url="https://cdn.simpleicons.org/1password", color="#3B66BC",
        auth_type="api_key",
        api_key_url="https://my.1password.com/developer",
        base_url="https://events.1password.com/api/v1",
        actions=[
            AppAction(key="get_item", label="Get Item", description="Retrieve a vault item"),
            AppAction(key="create_item", label="Create Item", description="Create a new vault item"),
        ],
    ),
    AppDefinition(
        id="okta", name="Okta", description="Identity and access management platform",
        category="Security", icon_url="https://cdn.simpleicons.org/okta", color="#007DC1",
        auth_type="api_key",
        api_key_url="https://your-org.okta.com/admin/access/api/tokens",
        base_url="https://your-org.okta.com/api/v1",
        actions=[
            AppAction(key="create_user", label="Create User", description="Create a new user"),
            AppAction(key="assign_group", label="Assign to Group", description="Assign a user to a group"),
        ],
    ),
    AppDefinition(
        id="auth0", name="Auth0", description="Authentication and authorization platform by Okta",
        category="Security", icon_url="https://cdn.simpleicons.org/auth0", color="#EB5424",
        auth_type="api_key",
        api_key_url="https://manage.auth0.com",
        base_url="https://your-tenant.auth0.com/api/v2",
        actions=[
            AppAction(key="create_user", label="Create User", description="Create a new user"),
            AppAction(key="assign_role", label="Assign Role", description="Assign a role to a user"),
        ],
    ),
    AppDefinition(
        id="snyk", name="Snyk", description="Developer security platform for finding and fixing vulnerabilities",
        category="Security", icon_url="https://cdn.simpleicons.org/snyk", color="#4C4A73",
        auth_type="api_key",
        api_key_url="https://app.snyk.io/account",
        base_url="https://api.snyk.io/v1",
        actions=[
            AppAction(key="test_project", label="Test Project", description="Run a security test on a project"),
            AppAction(key="new_vulnerability", label="New Vulnerability", description="Triggers on a new vulnerability found", type="trigger"),
        ],
    ),
    AppDefinition(
        id="vault", name="Vault by HashiCorp", description="Secrets management and data protection",
        category="Security", icon_url="https://cdn.simpleicons.org/vault", color="#FFEC6E",
        auth_type="api_key",
        base_url="https://your-vault.com/v1",
        actions=[
            AppAction(key="read_secret", label="Read Secret", description="Read a secret from a path"),
            AppAction(key="write_secret", label="Write Secret", description="Write a secret to a path"),
        ],
    ),

    # ──────────── Design ────────────
    AppDefinition(
        id="figma", name="Figma", description="Design tool for creating interfaces and prototypes",
        category="Design", icon_url="https://cdn.simpleicons.org/figma", color="#F24E1E",
        auth_type="oauth2", is_popular=True,
        api_key_url="https://www.figma.com/developers/api#access-tokens",
        oauth_authorize_url="https://www.figma.com/oauth",
        oauth_token_url="https://www.figma.com/api/oauth/token",
        base_url="https://api.figma.com/v1",
        actions=[
            AppAction(key="get_file", label="Get File", description="Get a Figma file's data",
                endpoint="/files/{file_key}", method="GET", fields=[
                    ActionField(key="file_key", label="File Key", description="The file key from the Figma URL"),
                ]),
            AppAction(key="post_comment", label="Post Comment", description="Post a comment on a file",
                endpoint="/files/{file_key}/comments", method="POST", fields=[
                    ActionField(key="file_key", label="File Key", description="The file key"),
                    ActionField(key="message", label="Comment", type="text", description="Comment text"),
                ]),
        ],
    ),

    # ──────────── Cloud (additional) ────────────
    AppDefinition(
        id="aws_lambda", name="AWS Lambda", description="Run serverless functions on AWS",
        category="Cloud", icon_url="https://cdn.simpleicons.org/awslambda", color="#FF9900",
        auth_type="api_key", api_key_url="https://console.aws.amazon.com/iam/home#/security_credentials",
        base_url="https://lambda.us-east-1.amazonaws.com/2015-03-31",
        actions=[
            AppAction(key="invoke_function", label="Invoke Function", description="Invoke a Lambda function",
                endpoint="/functions/{function_name}/invocations", method="POST", fields=[
                    ActionField(key="function_name", label="Function Name", description="Lambda function name or ARN"),
                    ActionField(key="payload", label="Payload", type="text", required=False, description="JSON payload to send"),
                ]),
        ],
    ),
    AppDefinition(
        id="google_cloud_functions", name="Google Cloud Functions", description="Run serverless functions on GCP",
        category="Cloud", icon_url="https://cdn.simpleicons.org/googlecloud", color="#4285F4",
        auth_type="oauth2",
        api_key_url="https://console.cloud.google.com/apis/credentials",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        base_url="https://cloudfunctions.googleapis.com/v2",
        actions=[
            AppAction(key="call_function", label="Call Function", description="Call a Cloud Function via HTTP",
                endpoint="", method="POST", fields=[
                    ActionField(key="url", label="Function URL", type="url", description="The Cloud Function's HTTP trigger URL"),
                    ActionField(key="body", label="Request Body", type="text", required=False, description="JSON payload"),
                ]),
        ],
    ),

    # ──────────── Email (developer) ────────────
    AppDefinition(
        id="resend", name="Resend", description="Modern email API for developers",
        category="Email", icon_url="https://cdn.simpleicons.org/resend/white", color="#000000",
        auth_type="api_key", is_popular=True, api_key_url="https://resend.com/api-keys",
        base_url="https://api.resend.com",
        actions=[
            AppAction(key="send_email", label="Send Email", description="Send a transactional email",
                endpoint="/emails", method="POST", fields=[
                    ActionField(key="from", label="From", type="email", description="Sender email (verified domain)"),
                    ActionField(key="to", label="To", type="email", description="Recipient email address"),
                    ActionField(key="subject", label="Subject", description="Email subject line"),
                    ActionField(key="html", label="HTML Body", type="text", description="Email body in HTML"),
                ]),
        ],
    ),

    # ──────────── Cloud (serverless) ────────────
    AppDefinition(
        id="supabase_functions", name="Supabase Edge Functions", description="Run serverless functions on Supabase",
        category="Cloud", icon_url="https://cdn.simpleicons.org/supabase", color="#3FCF8E",
        auth_type="api_key", api_key_url="https://supabase.com/dashboard",
        base_url="https://your-project.supabase.co/functions/v1",
        actions=[
            AppAction(key="invoke_function", label="Invoke Function", description="Invoke an edge function",
                endpoint="/{function_name}", method="POST", fields=[
                    ActionField(key="function_name", label="Function Name", description="Name of the edge function"),
                    ActionField(key="body", label="Request Body", type="text", required=False, description="JSON payload"),
                ]),
        ],
    ),
]


# ═══════════════════════════════════════════════════════════════
# Helper functions
# ═══════════════════════════════════════════════════════════════

_catalog_by_id: dict[str, AppDefinition] = {app.id: app for app in APP_CATALOG}

def get_app(app_id: str) -> AppDefinition | None:
    return _catalog_by_id.get(app_id)

def get_all_apps() -> list[AppDefinition]:
    return APP_CATALOG

def get_categories() -> list[str]:
    seen: dict[str, bool] = {}
    cats: list[str] = []
    for app in APP_CATALOG:
        if app.category not in seen:
            seen[app.category] = True
            cats.append(app.category)
    return cats

def search_apps(query: str) -> list[AppDefinition]:
    q = query.lower()
    return [app for app in APP_CATALOG if q in app.name.lower() or q in app.description.lower() or q in app.category.lower()]
