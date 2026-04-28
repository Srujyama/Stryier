# Stryda × Raw MCP

> **Looking for the step-by-step walkthrough?** Read the [MCP setup guide](../mcp-setup-guide.md) — it's the recommended path for first-time users and covers every common failure mode. This page is the terse reference.

If your agent already speaks the Model Context Protocol, you don't need any SDK. Point your client at our endpoint with a bearer token; the existing tool surface (`stryda.check_action`, `stryda.record_outcome`) is exposed as standard MCP tools.

This is the **hero motion** for Stryda. MCP-native is the cleanest integration: same protocol your agent speaks for everything else, no extra dependency.

## Get a token

Go to `/register-agent` in the dashboard, name your client, copy the token once. The token is shown immediately and never again.

## Wire it into a client

### Claude Desktop

```json
// claude_desktop_config.json
{
  "mcpServers": {
    "stryda": {
      "url": "https://mcp.stryda.ai/api/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
```

### Cursor

```json
// .cursor/mcp.json
{
  "mcpServers": {
    "stryda": {
      "url": "https://mcp.stryda.ai/api/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
```

### Custom MCP client

Any MCP client that supports HTTP transport with custom headers works. The endpoint is JSON-RPC 2.0:

```bash
curl -sS -X POST https://mcp.stryda.ai/api/mcp \
  -H "Authorization: Bearer <your-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/list"
  }'
```

## What you get

- `stryda.check_action` and `stryda.record_outcome` exposed as MCP tools your agent can call directly.
- The agent's existing tool-call lifecycle (LLM proposes → MCP server runs → returns result) is unchanged. We sit in the call as just another tool.
- Same ledger, same attestations, same dashboard rows as the SDK path.

## See also

- [Architecture](https://stryda.ai/architecture)
- [SDK Quickstart](../sdk-quickstart.md) (for non-MCP fallback)
