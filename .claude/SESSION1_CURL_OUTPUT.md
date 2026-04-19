JWT_SECRET not set — using random dev-only key (tokens will not survive restarts)
/Users/srujanyamali/.pyenv/versions/3.11.9/lib/python3.11/site-packages/requests/__init__.py:113: RequestsDependencyWarning: urllib3 (2.5.0) or chardet (7.4.1)/charset_normalizer (3.4.4) doesn't match a supported version!
  warnings.warn(
firebase-admin initialized without service account (dev) — check_revoked disabled.
### Empty state — list clients
`GET /api/mcp/clients` → **200**

```json
{
  "clients": []
}
```

### Empty state — list tool-grants
`GET /api/mcp/tool-grants` → **200**

```json
{
  "grants": []
}
```

### Create client (plaintext returned once)
`POST /api/mcp/clients` → **200**

```json
{
  "id": "4fdc905a-3df0-4196-abe4-0c5d1f6d5197",
  "name": "curl-smoke",
  "kind": "custom",
  "status": "connected",
  "created_at": "2026-04-19T08:53:40.110931",
  "last_sync_at": null,
  "tokens": [
    {
      "id": "a5aeada4-8d0a-4446-8562-b59ae6580987",
      "token_prefix": "whsec_jXvT2N",
      "label": "initial \u2014 curl-smoke",
      "created_at": "2026-04-19T08:53:40.109345",
      "last_used_at": null,
      "expires_at": null,
      "revoked_at": null,
      "rotated_from": null
    }
  ],
  "bearer_token": "whsec_jXvT2N1IImQRG3BHIfm4r03gRnc-jB-0DkiDP_ZxtuI",
  "token_prefix": "whsec_jXvT2N"
}
```

### List after create (plaintext hidden)
`GET /api/mcp/clients` → **200**

```json
{
  "clients": [
    {
      "id": "4fdc905a-3df0-4196-abe4-0c5d1f6d5197",
      "name": "curl-smoke",
      "kind": "custom",
      "status": "connected",
      "created_at": "2026-04-19T08:53:40.110931",
      "last_sync_at": null,
      "tokens": [
        {
          "id": "a5aeada4-8d0a-4446-8562-b59ae6580987",
          "token_prefix": "whsec_jXvT2N",
          "label": "initial \u2014 curl-smoke",
          "created_at": "2026-04-19T08:53:40.109345",
          "last_used_at": null,
          "expires_at": null,
          "revoked_at": null,
          "rotated_from": null
        }
      ]
    }
  ]
}
```

### Get /config (prefix only)
`GET /api/mcp/clients/4fdc905a-3df0-4196-abe4-0c5d1f6d5197/config` → **200**

```json
{
  "client": {
    "id": "4fdc905a-3df0-4196-abe4-0c5d1f6d5197",
    "name": "curl-smoke",
    "kind": "custom",
    "status": "connected",
    "created_at": "2026-04-19T08:53:40.110931",
    "last_sync_at": null,
    "tokens": [
      {
        "id": "a5aeada4-8d0a-4446-8562-b59ae6580987",
        "token_prefix": "whsec_jXvT2N",
        "label": "initial \u2014 curl-smoke",
        "created_at": "2026-04-19T08:53:40.109345",
        "last_used_at": null,
        "expires_at": null,
        "revoked_at": null,
        "rotated_from": null
      }
    ]
  },
  "token_prefix": "whsec_jXvT2N",
  "mcp_url": "http://localhost:8080/api/mcp",
  "config_snippets": {
    "claude_desktop": {
      "mcpServers": {
        "stryda": {
          "url": "http://localhost:8080/api/mcp",
          "headers": {
            "Authorization": "Bearer <YOUR_MCP_TOKEN>"
          }
        }
      }
    },
    "cursor": {
      "mcpServers": {
        "stryda": {
          "url": "http://localhost:8080/api/mcp",
          "headers": {
            "Authorization": "Bearer <YOUR_MCP_TOKEN>"
          }
        }
      }
    },
    "custom": {
      "mcpServers": {
        "stryda": {
          "url": "http://localhost:8080/api/mcp",
          "headers": {
            "Authorization": "Bearer <YOUR_MCP_TOKEN>"
          }
        }
      }
    },
    "other": {
      "mcpServers": {
        "stryda": {
          "url": "http://localhost:8080/api/mcp",
          "headers": {
            "Authorizatio
```

### Rotate (new plaintext, old in 5-min overlap)
`POST /api/mcp/clients/4fdc905a-3df0-4196-abe4-0c5d1f6d5197/rotate` → **200**

```json
{
  "id": "4fdc905a-3df0-4196-abe4-0c5d1f6d5197",
  "name": "curl-smoke",
  "kind": "custom",
  "status": "connected",
  "created_at": "2026-04-19T08:53:40.110931",
  "last_sync_at": null,
  "tokens": [
    {
      "id": "ead310fa-d058-47c2-90b0-461e67d0ddf2",
      "token_prefix": "whsec_2-hVCR",
      "label": "rotated \u2014 curl-smoke",
      "created_at": "2026-04-19T08:53:40.185106",
      "last_used_at": null,
      "expires_at": null,
      "revoked_at": null,
      "rotated_from": "a5aeada4-8d0a-4446-8562-b59ae6580987"
    }
  ],
  "bearer_token": "whsec_2-hVCRlDoIQVHAhi3XIiOM0BazGjNrMctYWWRIKrXd4",
  "token_prefix": "whsec_2-hVCR"
}
```

### Revoke specific token
`DELETE /api/mcp/clients/4fdc905a-3df0-4196-abe4-0c5d1f6d5197/tokens/ead310fa-d058-47c2-90b0-461e67d0ddf2` → **200**

```json
{
  "ok": true,
  "id": "ead310fa-d058-47c2-90b0-461e67d0ddf2"
}
```

### Set grant (deny comms.send_slack_message)
`PUT /api/mcp/tool-grants/comms.send_slack_message` → **200**

```json
{
  "id": "c0c15d10-e9c4-408e-9cd6-d3073971b38c",
  "tool_name": "comms.send_slack_message",
  "mode": "deny",
  "granted_at": "2026-04-19T08:53:40.257383+00:00",
  "granted_by": "ad89d8de-b3cb-4e24-a3e2-87fac4b0c9c5"
}
```

### List grants after set
`GET /api/mcp/tool-grants` → **200**

```json
{
  "grants": [
    {
      "id": "c0c15d10-e9c4-408e-9cd6-d3073971b38c",
      "tool_name": "comms.send_slack_message",
      "mode": "deny",
      "granted_at": "2026-04-19T08:53:40.257383",
      "granted_by": "ad89d8de-b3cb-4e24-a3e2-87fac4b0c9c5"
    }
  ]
}
```

### Delete grant (comms.send_slack_message)
`DELETE /api/mcp/tool-grants/comms.send_slack_message` → **200**

```json
{
  "ok": true,
  "removed": true
}
```

### Delete client (revokes all live tokens)
`DELETE /api/mcp/clients/4fdc905a-3df0-4196-abe4-0c5d1f6d5197` → **200**

```json
{
  "ok": true,
  "id": "4fdc905a-3df0-4196-abe4-0c5d1f6d5197",
  "revoked_tokens": [
    "a5aeada4-8d0a-4446-8562-b59ae6580987"
  ]
}
```

