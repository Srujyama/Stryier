"""Integration catalog — defines all available apps, their auth methods, and actions.

This is the static registry of every app Stryda can connect to.
Each entry defines: name, category, auth type, OAuth URLs, scopes, and available actions/triggers.

To add a new app: add an entry to APP_CATALOG below. No code changes needed.
"""

from dataclasses import dataclass, field


@dataclass
class AppAction:
    """A single action or trigger an app supports."""
    key: str
    label: str
    description: str
    type: str = "action"  # "action" or "trigger"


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
    # Whether this app is available (some are "coming soon")
    is_available: bool = True
    is_popular: bool = False


# ═══════════════════════════════════════════════════════════════
# THE CATALOG
# ═══════════════════════════════════════════════════════════════

APP_CATALOG: list[AppDefinition] = [
    # ──────────── Communication ────────────
    AppDefinition(
        id="slack", name="Slack", description="Send messages, create channels, manage notifications",
        category="Communication", icon_url="https://cdn.simpleicons.org/slack", color="#4A154B",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://slack.com/oauth/v2/authorize",
        oauth_token_url="https://slack.com/api/oauth.v2.access",
        oauth_scopes=["chat:write", "channels:read", "users:read"],
        base_url="https://slack.com/api",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a channel or user"),
            AppAction(key="create_channel", label="Create Channel", description="Create a new Slack channel"),
            AppAction(key="add_reaction", label="Add Reaction", description="Add an emoji reaction to a message"),
            AppAction(key="new_message", label="New Message", description="Triggers when a new message is posted", type="trigger"),
        ],
    ),
    AppDefinition(
        id="discord", name="Discord", description="Send messages, manage servers, create channels",
        category="Communication", icon_url="https://cdn.simpleicons.org/discord", color="#5865F2",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://discord.com/api/oauth2/authorize",
        oauth_token_url="https://discord.com/api/oauth2/token",
        oauth_scopes=["bot", "guilds"],
        base_url="https://discord.com/api/v10",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a channel"),
            AppAction(key="create_channel", label="Create Channel", description="Create a new channel in a server"),
        ],
    ),
    AppDefinition(
        id="microsoft_teams", name="Microsoft Teams", description="Send messages, create teams and channels",
        category="Communication", icon_url="https://cdn.simpleicons.org/microsoftteams", color="#6264A7",
        auth_type="oauth2",
        oauth_authorize_url="https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        oauth_token_url="https://login.microsoftonline.com/common/oauth2/v2.0/token",
        oauth_scopes=["https://graph.microsoft.com/Chat.ReadWrite"],
        base_url="https://graph.microsoft.com/v1.0",
        actions=[AppAction(key="send_message", label="Send Message", description="Send a message in a channel")],
    ),
    AppDefinition(
        id="twilio", name="Twilio", description="Send SMS, make calls, WhatsApp messaging",
        category="Communication", icon_url="https://cdn.simpleicons.org/twilio", color="#F22F46",
        auth_type="api_key",
        api_key_url="https://console.twilio.com",
        base_url="https://api.twilio.com/2010-04-01",
        actions=[
            AppAction(key="send_sms", label="Send SMS", description="Send an SMS message"),
            AppAction(key="send_whatsapp", label="Send WhatsApp", description="Send a WhatsApp message"),
        ],
    ),

    # ──────────── Email ────────────
    AppDefinition(
        id="gmail", name="Gmail", description="Send emails, read inbox, manage labels",
        category="Email", icon_url="https://cdn.simpleicons.org/gmail", color="#EA4335",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"],
        base_url="https://gmail.googleapis.com/gmail/v1",
        actions=[
            AppAction(key="send_email", label="Send Email", description="Send an email"),
            AppAction(key="new_email", label="New Email", description="Triggers on new email", type="trigger"),
        ],
    ),
    AppDefinition(
        id="outlook", name="Microsoft Outlook", description="Send emails, manage calendar, read inbox",
        category="Email", icon_url="https://cdn.simpleicons.org/microsoftoutlook", color="#0078D4",
        auth_type="oauth2",
        oauth_authorize_url="https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        oauth_token_url="https://login.microsoftonline.com/common/oauth2/v2.0/token",
        oauth_scopes=["Mail.Send", "Mail.Read"],
        base_url="https://graph.microsoft.com/v1.0",
        actions=[AppAction(key="send_email", label="Send Email", description="Send an email via Outlook")],
    ),
    AppDefinition(
        id="sendgrid", name="SendGrid", description="Send transactional and marketing emails at scale",
        category="Email", icon_url="https://cdn.simpleicons.org/sendgrid", color="#1A82E2",
        auth_type="api_key", api_key_url="https://app.sendgrid.com/settings/api_keys",
        base_url="https://api.sendgrid.com/v3",
        actions=[AppAction(key="send_email", label="Send Email", description="Send a transactional email")],
    ),
    AppDefinition(
        id="mailchimp", name="Mailchimp", description="Manage email lists, send campaigns, track analytics",
        category="Email", icon_url="https://cdn.simpleicons.org/mailchimp", color="#FFE01B",
        auth_type="oauth2",
        oauth_authorize_url="https://login.mailchimp.com/oauth2/authorize",
        oauth_token_url="https://login.mailchimp.com/oauth2/token",
        actions=[AppAction(key="add_subscriber", label="Add Subscriber", description="Add a contact to a list")],
    ),

    # ──────────── Productivity ────────────
    AppDefinition(
        id="google_sheets", name="Google Sheets", description="Read, write, and update spreadsheet data",
        category="Productivity", icon_url="https://cdn.simpleicons.org/googlesheets", color="#34A853",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/spreadsheets"],
        base_url="https://sheets.googleapis.com/v4",
        actions=[
            AppAction(key="append_row", label="Append Row", description="Add a row to a spreadsheet"),
            AppAction(key="update_row", label="Update Row", description="Update an existing row"),
            AppAction(key="read_rows", label="Read Rows", description="Read rows from a sheet"),
            AppAction(key="new_row", label="New Row", description="Triggers when a row is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="google_docs", name="Google Docs", description="Create and edit documents",
        category="Productivity", icon_url="https://cdn.simpleicons.org/googledocs", color="#4285F4",
        auth_type="oauth2",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/documents"],
        base_url="https://docs.googleapis.com/v1",
        actions=[AppAction(key="create_doc", label="Create Document", description="Create a new Google Doc")],
    ),
    AppDefinition(
        id="google_drive", name="Google Drive", description="Upload, organize, and share files",
        category="Productivity", icon_url="https://cdn.simpleicons.org/googledrive", color="#4285F4",
        auth_type="oauth2",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        oauth_scopes=["https://www.googleapis.com/auth/drive"],
        base_url="https://www.googleapis.com/drive/v3",
        actions=[
            AppAction(key="upload_file", label="Upload File", description="Upload a file to Drive"),
            AppAction(key="new_file", label="New File", description="Triggers when a file is added", type="trigger"),
        ],
    ),
    AppDefinition(
        id="notion", name="Notion", description="Create pages, update databases, manage workspace",
        category="Productivity", icon_url="https://cdn.simpleicons.org/notion/white", color="#000000",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://api.notion.com/v1/oauth/authorize",
        oauth_token_url="https://api.notion.com/v1/oauth/token",
        base_url="https://api.notion.com/v1",
        actions=[
            AppAction(key="create_page", label="Create Page", description="Create a new Notion page"),
            AppAction(key="update_page", label="Update Page", description="Update a page's properties"),
            AppAction(key="add_db_row", label="Add Database Row", description="Add a row to a Notion database"),
            AppAction(key="new_db_row", label="New Database Row", description="Triggers on new row", type="trigger"),
        ],
    ),
    AppDefinition(
        id="airtable", name="Airtable", description="Create, read, update records in bases",
        category="Productivity", icon_url="https://cdn.simpleicons.org/airtable", color="#18BFFF",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://airtable.com/oauth2/v1/authorize",
        oauth_token_url="https://airtable.com/oauth2/v1/token",
        base_url="https://api.airtable.com/v0",
        actions=[
            AppAction(key="create_record", label="Create Record", description="Create a new record"),
            AppAction(key="update_record", label="Update Record", description="Update an existing record"),
            AppAction(key="new_record", label="New Record", description="Triggers on new record", type="trigger"),
        ],
    ),
    AppDefinition(
        id="todoist", name="Todoist", description="Create tasks, manage projects, set reminders",
        category="Productivity", icon_url="https://cdn.simpleicons.org/todoist", color="#E44332",
        auth_type="oauth2",
        oauth_authorize_url="https://todoist.com/oauth/authorize",
        oauth_token_url="https://todoist.com/oauth/access_token",
        base_url="https://api.todoist.com/rest/v2",
        actions=[AppAction(key="create_task", label="Create Task", description="Create a new task")],
    ),
    AppDefinition(
        id="asana", name="Asana", description="Create tasks, manage projects, track work",
        category="Productivity", icon_url="https://cdn.simpleicons.org/asana", color="#F06A6A",
        auth_type="oauth2",
        oauth_authorize_url="https://app.asana.com/-/oauth_authorize",
        oauth_token_url="https://app.asana.com/-/oauth_token",
        base_url="https://app.asana.com/api/1.0",
        actions=[AppAction(key="create_task", label="Create Task", description="Create a new Asana task")],
    ),
    AppDefinition(
        id="trello", name="Trello", description="Create cards, manage boards, move lists",
        category="Productivity", icon_url="https://cdn.simpleicons.org/trello", color="#0052CC",
        auth_type="oauth2",
        oauth_authorize_url="https://trello.com/1/authorize",
        oauth_token_url="https://trello.com/1/OAuthGetAccessToken",
        base_url="https://api.trello.com/1",
        actions=[AppAction(key="create_card", label="Create Card", description="Create a new Trello card")],
    ),

    # ──────────── CRM & Sales ────────────
    AppDefinition(
        id="hubspot", name="HubSpot", description="Manage contacts, deals, companies, and tickets",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/hubspot", color="#FF7A59",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://app.hubspot.com/oauth/authorize",
        oauth_token_url="https://api.hubapi.com/oauth/v1/token",
        oauth_scopes=["crm.objects.contacts.write", "crm.objects.deals.write"],
        base_url="https://api.hubapi.com",
        actions=[
            AppAction(key="create_contact", label="Create Contact", description="Create a new contact"),
            AppAction(key="create_deal", label="Create Deal", description="Create a new deal"),
            AppAction(key="update_contact", label="Update Contact", description="Update a contact's properties"),
            AppAction(key="new_contact", label="New Contact", description="Triggers on new contact", type="trigger"),
        ],
    ),
    AppDefinition(
        id="salesforce", name="Salesforce", description="Manage leads, contacts, opportunities, cases",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/salesforce", color="#00A1E0",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://login.salesforce.com/services/oauth2/authorize",
        oauth_token_url="https://login.salesforce.com/services/oauth2/token",
        base_url="https://your-instance.salesforce.com/services/data/v59.0",
        actions=[
            AppAction(key="create_lead", label="Create Lead", description="Create a new lead"),
            AppAction(key="create_opportunity", label="Create Opportunity", description="Create a new opportunity"),
            AppAction(key="update_record", label="Update Record", description="Update any Salesforce record"),
        ],
    ),
    AppDefinition(
        id="pipedrive", name="Pipedrive", description="Manage deals, contacts, activities",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/pipedrive", color="#1E1E1E",
        auth_type="oauth2",
        oauth_authorize_url="https://oauth.pipedrive.com/oauth/authorize",
        oauth_token_url="https://oauth.pipedrive.com/oauth/token",
        base_url="https://api.pipedrive.com/v1",
        actions=[AppAction(key="create_deal", label="Create Deal", description="Create a new deal")],
    ),
    AppDefinition(
        id="intercom", name="Intercom", description="Manage conversations, contacts, and articles",
        category="CRM & Sales", icon_url="https://cdn.simpleicons.org/intercom", color="#6AFDEF",
        auth_type="oauth2",
        oauth_authorize_url="https://app.intercom.com/oauth",
        oauth_token_url="https://api.intercom.io/auth/eagle/token",
        base_url="https://api.intercom.io",
        actions=[
            AppAction(key="send_message", label="Send Message", description="Send a message to a user"),
            AppAction(key="create_contact", label="Create Contact", description="Create or update a contact"),
        ],
    ),

    # ──────────── Developer Tools ────────────
    AppDefinition(
        id="github", name="GitHub", description="Create issues, PRs, manage repos, trigger on events",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/github/white", color="#181717",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://github.com/login/oauth/authorize",
        oauth_token_url="https://github.com/login/oauth/access_token",
        oauth_scopes=["repo", "issues:write"],
        base_url="https://api.github.com",
        actions=[
            AppAction(key="create_issue", label="Create Issue", description="Create a new issue"),
            AppAction(key="create_pr_comment", label="Comment on PR", description="Add a comment to a pull request"),
            AppAction(key="new_issue", label="New Issue", description="Triggers on new issue", type="trigger"),
            AppAction(key="new_pr", label="New Pull Request", description="Triggers on new PR", type="trigger"),
        ],
    ),
    AppDefinition(
        id="gitlab", name="GitLab", description="Manage issues, merge requests, pipelines",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/gitlab", color="#FC6D26",
        auth_type="oauth2",
        oauth_authorize_url="https://gitlab.com/oauth/authorize",
        oauth_token_url="https://gitlab.com/oauth/token",
        base_url="https://gitlab.com/api/v4",
        actions=[AppAction(key="create_issue", label="Create Issue", description="Create a new issue")],
    ),
    AppDefinition(
        id="jira", name="Jira", description="Create issues, manage sprints, track projects",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/jira", color="#0052CC",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://auth.atlassian.com/authorize",
        oauth_token_url="https://auth.atlassian.com/oauth/token",
        base_url="https://your-domain.atlassian.net/rest/api/3",
        actions=[
            AppAction(key="create_issue", label="Create Issue", description="Create a new Jira issue"),
            AppAction(key="update_issue", label="Update Issue", description="Update an issue's fields"),
            AppAction(key="new_issue", label="New Issue", description="Triggers on new issue", type="trigger"),
        ],
    ),
    AppDefinition(
        id="linear", name="Linear", description="Create issues, manage projects, track cycles",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/linear", color="#5E6AD2",
        auth_type="oauth2",
        oauth_authorize_url="https://linear.app/oauth/authorize",
        oauth_token_url="https://api.linear.app/oauth/token",
        base_url="https://api.linear.app/graphql",
        actions=[AppAction(key="create_issue", label="Create Issue", description="Create a new Linear issue")],
    ),
    AppDefinition(
        id="pagerduty", name="PagerDuty", description="Trigger incidents, manage on-call schedules",
        category="Developer Tools", icon_url="https://cdn.simpleicons.org/pagerduty", color="#06AC38",
        auth_type="api_key", api_key_url="https://support.pagerduty.com/docs/api-access-keys",
        base_url="https://api.pagerduty.com",
        actions=[AppAction(key="trigger_incident", label="Trigger Incident", description="Create a new incident")],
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
            AppAction(key="chat_completion", label="Chat Completion", description="Generate a chat response"),
            AppAction(key="create_embedding", label="Create Embedding", description="Create text embeddings"),
        ],
    ),
    AppDefinition(
        id="anthropic_app", name="Anthropic", description="Claude AI for text generation and analysis",
        category="AI & ML", icon_url="https://cdn.simpleicons.org/anthropic/white", color="#191919",
        auth_type="api_key", is_popular=True, api_key_url="https://console.anthropic.com/settings/keys",
        base_url="https://api.anthropic.com/v1",
        actions=[AppAction(key="create_message", label="Create Message", description="Generate a response with Claude")],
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
            AppAction(key="create_charge", label="Create Charge", description="Create a one-time charge"),
            AppAction(key="create_customer", label="Create Customer", description="Create a new customer"),
            AppAction(key="new_payment", label="New Payment", description="Triggers on successful payment", type="trigger"),
        ],
    ),
    AppDefinition(
        id="paypal", name="PayPal", description="Process payments, manage orders, send payouts",
        category="Payments", icon_url="https://cdn.simpleicons.org/paypal", color="#003087",
        auth_type="oauth2",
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
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        actions=[AppAction(key="create_campaign", label="Create Campaign", description="Create a new ad campaign")],
    ),
    AppDefinition(
        id="facebook_ads", name="Meta Ads", description="Manage Facebook and Instagram ad campaigns",
        category="Marketing", icon_url="https://cdn.simpleicons.org/meta", color="#0081FB",
        auth_type="oauth2",
        oauth_authorize_url="https://www.facebook.com/v18.0/dialog/oauth",
        oauth_token_url="https://graph.facebook.com/v18.0/oauth/access_token",
        actions=[AppAction(key="create_campaign", label="Create Campaign", description="Create an ad campaign")],
    ),

    # ──────────── Analytics ────────────
    AppDefinition(
        id="google_analytics", name="Google Analytics", description="Track website traffic and user behavior",
        category="Analytics", icon_url="https://cdn.simpleicons.org/googleanalytics", color="#E37400",
        auth_type="oauth2",
        oauth_authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        oauth_token_url="https://oauth2.googleapis.com/token",
        actions=[AppAction(key="get_report", label="Get Report", description="Fetch an analytics report")],
    ),
    AppDefinition(
        id="mixpanel", name="Mixpanel", description="Track events, analyze user funnels",
        category="Analytics", icon_url="https://cdn.simpleicons.org/mixpanel", color="#7856FF",
        auth_type="api_key", api_key_url="https://mixpanel.com/settings/project",
        actions=[AppAction(key="track_event", label="Track Event", description="Track a custom event")],
    ),
    AppDefinition(
        id="segment", name="Segment", description="Collect, clean, and route customer data",
        category="Analytics", icon_url="https://cdn.simpleicons.org/segment", color="#52BD95",
        auth_type="api_key", api_key_url="https://app.segment.com",
        actions=[AppAction(key="track_event", label="Track Event", description="Send a track call to Segment")],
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
        oauth_authorize_url="https://your-subdomain.zendesk.com/oauth/authorizations/new",
        oauth_token_url="https://your-subdomain.zendesk.com/oauth/tokens",
        base_url="https://your-subdomain.zendesk.com/api/v2",
        actions=[
            AppAction(key="create_ticket", label="Create Ticket", description="Create a new support ticket"),
            AppAction(key="update_ticket", label="Update Ticket", description="Update an existing ticket"),
            AppAction(key="new_ticket", label="New Ticket", description="Triggers on new ticket", type="trigger"),
        ],
    ),
    AppDefinition(
        id="freshdesk", name="Freshdesk", description="Manage support tickets, contacts, and agents",
        category="Support", icon_url="https://cdn.simpleicons.org/freshdesk", color="#25C16F",
        auth_type="api_key",
        actions=[AppAction(key="create_ticket", label="Create Ticket", description="Create a new ticket")],
    ),

    # ──────────── Social Media ────────────
    AppDefinition(
        id="twitter", name="X (Twitter)", description="Post tweets, read timelines, manage DMs",
        category="Social Media", icon_url="https://cdn.simpleicons.org/x/white", color="#000000",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://twitter.com/i/oauth2/authorize",
        oauth_token_url="https://api.twitter.com/2/oauth2/token",
        base_url="https://api.twitter.com/2",
        actions=[
            AppAction(key="create_tweet", label="Create Tweet", description="Post a new tweet"),
            AppAction(key="send_dm", label="Send DM", description="Send a direct message"),
        ],
    ),
    AppDefinition(
        id="linkedin", name="LinkedIn", description="Post updates, manage company pages",
        category="Social Media", icon_url="https://cdn.simpleicons.org/linkedin", color="#0A66C2",
        auth_type="oauth2",
        oauth_authorize_url="https://www.linkedin.com/oauth/v2/authorization",
        oauth_token_url="https://www.linkedin.com/oauth/v2/accessToken",
        actions=[AppAction(key="create_post", label="Create Post", description="Share a post on LinkedIn")],
    ),
    AppDefinition(
        id="instagram", name="Instagram", description="Post media, manage comments, track insights",
        category="Social Media", icon_url="https://cdn.simpleicons.org/instagram", color="#E4405F",
        auth_type="oauth2",
        oauth_authorize_url="https://api.instagram.com/oauth/authorize",
        oauth_token_url="https://api.instagram.com/oauth/access_token",
        actions=[AppAction(key="create_post", label="Create Post", description="Create a media post")],
    ),

    # ──────────── E-commerce ────────────
    AppDefinition(
        id="shopify", name="Shopify", description="Manage products, orders, customers, inventory",
        category="E-commerce", icon_url="https://cdn.simpleicons.org/shopify", color="#7AB55C",
        auth_type="oauth2", is_popular=True,
        oauth_authorize_url="https://your-store.myshopify.com/admin/oauth/authorize",
        oauth_token_url="https://your-store.myshopify.com/admin/oauth/access_token",
        base_url="https://your-store.myshopify.com/admin/api/2024-01",
        actions=[
            AppAction(key="create_product", label="Create Product", description="Create a new product"),
            AppAction(key="create_order", label="Create Order", description="Create a new order"),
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
            AppAction(key="send_request", label="Send HTTP Request", description="Make a custom HTTP request to any URL"),
            AppAction(key="receive_webhook", label="Receive Webhook", description="Triggers on incoming webhook", type="trigger"),
        ],
    ),
    AppDefinition(
        id="cron", name="Schedule (Cron)", description="Run workflows on a time-based schedule",
        category="Automation", icon_url="https://cdn.simpleicons.org/clockify/white", color="#000000",
        auth_type="none",
        actions=[AppAction(key="schedule_run", label="Scheduled Run", description="Run at a specified interval", type="trigger")],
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
