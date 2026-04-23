# OAuth & Integration Setup

> **COMPATIBILITY LAYER — not the primary flow.** This guide documents the
> legacy credential-brokering surface backed by `backend/integrations_catalog.py`,
> `backend/platform_clients.py`, and `backend/credential_validators.py`. It
> exists for the `/connections/setup` retrofit path only. The MCP-native
> flow (see `docs/mcp-architecture.md` and `backend/mcp_server.py`) never
> holds provider credentials — the host executes the action itself. Do not
> extend this surface without confirming against `MISSION.md`, and do not
> feature it in marketing.

This guide walks through enabling third-party integrations (Slack, Gmail, GitHub, etc.) for a
fresh deployment. Without these, the Connections page will show the provider as "Coming soon"
and `GET /api/integrations/oauth/authorize-url/{app_id}` returns **503**.

## How it works

- Credentials live as server-side environment variables (see `backend/.env.example`).
- Naming convention is **`{APP_ID}_CLIENT_ID`** and **`{APP_ID}_CLIENT_SECRET`**, where
  `APP_ID` is the `id` field from `backend/integrations_catalog.py`, uppercased.
  e.g. the `slack` entry reads `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET`.
- `routes_integrations.list_catalog` reports an app as `is_available=true` only when its
  client ID env var is present (for OAuth2 apps). API-key and webhook apps are always
  available.
- Token exchange + refresh code is generic — pointing at `app_def.oauth_authorize_url` /
  `oauth_token_url` — so no code changes are needed to enable an OAuth provider that's
  already in the catalog. Set the env vars, restart the backend, done.

## Redirect URI

Every OAuth provider requires you to allow-list the redirect URI. Use:

```
{FRONTEND_URL}/connections
```

For local development: `http://localhost:5173/connections`.
For production: whatever `FRONTEND_URL` is set to in `backend/.env`.

The Connections page initiates the flow in `src/pages/ConnectionsPage.tsx` with
`${window.location.origin}/connections`, so the redirect URI must match the host the user
is visiting.

## Required scopes

Scopes are already defined per app in `integrations_catalog.py` (`oauth_scopes`). You don't
need to reconfigure them — just make sure the provider's OAuth app is allowed to request
them. The defaults for popular apps:

| App              | Scopes                                                      |
| ---------------- | ----------------------------------------------------------- |
| Slack            | `chat:write`, `channels:read`, `users:read`                 |
| Gmail            | `https://www.googleapis.com/auth/gmail.send` + read/modify  |
| Google Sheets    | `https://www.googleapis.com/auth/spreadsheets`              |
| Google Calendar  | `https://www.googleapis.com/auth/calendar`                  |
| GitHub           | `repo`, `read:user`                                         |
| Notion           | (chosen at install time on the Notion side)                 |
| HubSpot          | `contacts`, `crm.objects.contacts.read/write`               |
| Zoom             | `meeting:write`, `user:read`                                |
| Shopify          | `read_products`, `write_orders`                             |

If you change scopes in the catalog, users who already connected will need to reconnect.

---

## Provider-by-provider setup

### Slack

1. https://api.slack.com/apps → **Create New App** → **From scratch**
2. OAuth & Permissions → **Redirect URLs** → add `{FRONTEND_URL}/connections`
3. OAuth & Permissions → **Scopes → Bot Token Scopes** → add `chat:write`, `channels:read`, `users:read`
4. Basic Information → copy **Client ID** → `SLACK_CLIENT_ID`
5. Basic Information → **Show** Client Secret → `SLACK_CLIENT_SECRET`

### Gmail / Google Sheets / Google Calendar / Google Drive / Google Docs / YouTube / Google Ads / Google Analytics

All Google products share one OAuth app per Google Cloud project.

1. https://console.cloud.google.com → create/select a project
2. **APIs & Services → Library** → enable each API you need (Gmail API, Google Sheets API, etc.)
3. **APIs & Services → OAuth consent screen** → configure (External user type for most cases)
4. **APIs & Services → Credentials** → **Create Credentials → OAuth client ID** → Web application
5. Authorized redirect URIs → add `{FRONTEND_URL}/connections`
6. Copy Client ID/Secret into the matching env var pair (`GMAIL_CLIENT_ID`, `GOOGLE_SHEETS_CLIENT_ID`, etc.)

You can reuse one OAuth Client across multiple Google product env vars — set the same
values for `GMAIL_CLIENT_ID`, `GOOGLE_SHEETS_CLIENT_ID`, etc. if you want a single consent
screen. The scopes differ per product so the user still authorizes each app separately.

### GitHub

1. https://github.com/settings/developers → **New OAuth App**
2. Authorization callback URL → `{FRONTEND_URL}/connections`
3. Copy Client ID / **Generate a new client secret** → `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`

### Discord (webhook, not OAuth)

Discord uses incoming webhooks in this app — each user pastes their own webhook URL, so
there is no server-side OAuth app to register.

How a user connects:
1. Open the target Discord server → right-click the channel → **Edit Channel → Integrations → Webhooks → New Webhook**
2. Click **Copy Webhook URL**
3. In Stryda, Connections page → **Discord → Connect** → paste the URL

The webhook URL is stored encrypted in `Integration.provider_metadata.webhook_url` and is
read by `_execute_discord` at runtime.

### Notion

1. https://www.notion.so/my-integrations → **New integration** → **Public integration** (OAuth)
2. Redirect URI → `{FRONTEND_URL}/connections`
3. Copy **OAuth client ID** and **OAuth client secret** → `NOTION_CLIENT_ID` / `NOTION_CLIENT_SECRET`

### HubSpot

1. https://developers.hubspot.com → **Create app**
2. Auth tab → Redirect URL → `{FRONTEND_URL}/connections`
3. Scopes → select `crm.objects.contacts.read`, `crm.objects.contacts.write`, etc.
4. Copy Client ID / Secret → `HUBSPOT_CLIENT_ID` / `HUBSPOT_CLIENT_SECRET`

### Salesforce

1. Setup → **App Manager → New Connected App**
2. Enable OAuth Settings → Callback URL → `{FRONTEND_URL}/connections`
3. Selected OAuth Scopes → `api`, `refresh_token`
4. After saving, wait ~10 minutes for propagation, then view Consumer Key/Secret →
   `SALESFORCE_CLIENT_ID` / `SALESFORCE_CLIENT_SECRET`

### Jira / Confluence (Atlassian)

1. https://developer.atlassian.com/console/myapps → **Create → OAuth 2.0 integration**
2. Permissions → add Jira / Confluence scopes
3. Authorization → Callback URL → `{FRONTEND_URL}/connections`
4. Settings → Client ID / Secret → `JIRA_CLIENT_ID` / `JIRA_CLIENT_SECRET`

### Airtable

1. https://airtable.com/create/oauth → **Register new integration**
2. Redirect URLs → `{FRONTEND_URL}/connections`
3. Scopes → `data.records:read`, `data.records:write`, `schema.bases:read`
4. Client ID → `AIRTABLE_CLIENT_ID`; generate secret → `AIRTABLE_CLIENT_SECRET`

### X / Twitter

1. https://developer.twitter.com/en/portal/dashboard → **Create Project → Create App**
2. User authentication settings → OAuth 2.0 → Type **Confidential client**
3. Callback URI → `{FRONTEND_URL}/connections`
4. Keys and tokens → OAuth 2.0 Client ID / Secret → `TWITTER_CLIENT_ID` / `TWITTER_CLIENT_SECRET`

### Zoom

1. https://marketplace.zoom.us/develop/create → **OAuth → Create**
2. App type: User-managed
3. Redirect URL → `{FRONTEND_URL}/connections`
4. Scopes → `meeting:write`, `user:read`
5. Credentials → Client ID / Secret → `ZOOM_CLIENT_ID` / `ZOOM_CLIENT_SECRET`

### Shopify

1. https://partners.shopify.com → **Apps → Create app**
2. App setup → Allowed redirection URLs → `{FRONTEND_URL}/connections`
3. API credentials → API key / API secret → `SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET`

### Microsoft (Teams / Outlook / Planner)

1. https://portal.azure.com → **Azure Active Directory → App registrations → New registration**
2. Redirect URI → Web → `{FRONTEND_URL}/connections`
3. Certificates & secrets → **New client secret** → copy the **Value** (this is your secret)
4. API permissions → add Graph scopes for the product (`Chat.ReadWrite`, `Mail.Send`, `Tasks.ReadWrite`, etc.)
5. Overview → **Application (client) ID** → `MICROSOFT_TEAMS_CLIENT_ID` / `OUTLOOK_CLIENT_ID` / `MICROSOFT_PLANNER_CLIENT_ID`
6. Secret value → matching `_CLIENT_SECRET`

One Azure app registration can back all three Microsoft integrations if you set the same
values in each env var pair.

### Other OAuth apps

Every OAuth2 entry in `backend/integrations_catalog.py` works the same way:

1. Register an OAuth app on the provider's developer portal.
2. Set redirect URI to `{FRONTEND_URL}/connections`.
3. Set scopes to match the `oauth_scopes` list in the catalog entry.
4. Set `{APP_ID}_CLIENT_ID` and `{APP_ID}_CLIENT_SECRET` in `backend/.env` (or your
   hosting provider's secret manager).

---

## API-key providers

Some apps use API keys instead of OAuth (OpenAI, Anthropic, Stripe, SendGrid, Twilio).
These require **no server-side config** — each user pastes their own key into the
Connections page modal. The key is encrypted with Fernet and stored in
`Integration.access_token_encrypted`.

---

## Verifying

After setting env vars + restarting the backend:

```bash
# Should report oauth_configured=true for providers you set up
curl -s http://localhost:8000/api/integrations/catalog \
  -H "Authorization: Bearer $TOKEN" \
  | jq '.[] | select(.auth_type=="oauth2") | {id, oauth_configured, is_available}'
```

Then in the UI: Connections → click **Sign in with Slack**. You should be redirected to
`slack.com/oauth/v2/authorize?...` with your `client_id` in the URL. After authorizing,
you'll be sent back to `/connections?code=...` and the Connections page exchanges the code
for tokens (`POST /api/integrations/connect/oauth/callback`).

## Troubleshooting

- **503 "… integration is not yet available"** — client ID env var is missing or empty. Check the name matches `{APP_ID}_CLIENT_ID` exactly (uppercased `id` from the catalog).
- **"redirect_uri_mismatch"** on the provider page — the redirect URI on the provider's portal doesn't match `{FRONTEND_URL}/connections`. They must be identical, including trailing slash, scheme, and host.
- **"Authorization failed: invalid_client"** on the callback — the client secret is wrong. Double-check you copied the **Value**, not the **Secret ID** (common Azure pitfall).
- **Tokens expire and refresh fails** — the provider didn't issue a refresh token. Most providers only return one on first consent; revoke and reconnect with the user selecting "stay signed in" / access type `offline`.
