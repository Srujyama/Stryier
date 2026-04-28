# MCP setup guide — from sign-up to your first governed call

This is the hand-holding walkthrough for putting Stryda in front of an MCP-native agent (Claude Desktop, Cursor, or any custom MCP client). It assumes nothing.

If you'd rather use the SDK from a custom Python/TypeScript script, [start here instead](./sdk-quickstart.md).

---

## What you're about to do

1. Make a Stryda account.
2. Register an MCP client and copy the bearer token (shown once).
3. Paste a 6-line config into Claude Desktop (or Cursor).
4. Restart the client.
5. Watch tool calls show up in your Stryda dashboard.

End-to-end: ~5 minutes.

---

## 1. Make an account

Go to [stryda.ai/signup](https://stryda.ai/signup) and create a free account. The free plan covers 1 MCP client and is enough for this guide.

After verification you land on the dashboard. The left sidebar's **MCP clients** entry (also reachable at `/register-agent`) is where you'll register the agent.

---

## 2. Register your MCP client

On `/register-agent`:

1. Click **+ New client**.
2. Give it a name you'll recognize: `Claude Desktop`, `Cursor`, `Laptop dev`, etc. The name appears in the dashboard so you can see which agent made which tool call.
3. Pick a kind. For Claude Desktop or Cursor, leave it as the default `claude_desktop` / `cursor` (they're identical on the wire — both speak MCP over HTTP+SSE).
4. Click **Generate token**.

A panel opens showing:

```json
{
  "mcpServers": {
    "stryda": {
      "url": "https://mcp.stryda.ai/api/mcp",
      "headers": {
        "Authorization": "Bearer stryda_<the-token>"
      }
    }
  }
}
```

**Copy this whole JSON block now.** The bearer token is shown ONCE; we store only an Argon2id hash. If you lose it, click **Rotate** in the registered-clients table and generate a fresh one (the old one stops working immediately).

---

## 3. Paste it into your client

### Claude Desktop

The config file lives at:

| OS      | Path |
|---------|------|
| macOS   | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |
| Linux   | `~/.config/Claude/claude_desktop_config.json` |

If the file doesn't exist, create it. If it does, merge the `mcpServers` block from §2 into your existing config — you can have multiple MCP servers side by side. A merged file looks like:

```json
{
  "mcpServers": {
    "filesystem": { "...your other server...": "..." },
    "stryda": {
      "url": "https://mcp.stryda.ai/api/mcp",
      "headers": {
        "Authorization": "Bearer stryda_<the-token>"
      }
    }
  }
}
```

Save the file.

### Cursor

Cursor reads from `~/.cursor/mcp.json` (per-user, recommended) or `<project>/.cursor/mcp.json` (per-project, scoped). Same JSON shape as Claude Desktop. The Cursor docs at <https://docs.cursor.com/context/model-context-protocol> have the canonical paths.

### Custom MCP client

Any MCP client that supports HTTP transport with custom headers works. The endpoint is:

- **URL:** `https://mcp.stryda.ai/api/mcp`
- **Header:** `Authorization: Bearer stryda_<the-token>`
- **Transport:** HTTP + SSE (JSON-RPC 2.0)

The `/register-agent` page also includes a `curl` example you can use to test from a terminal — see §5 below.

---

## 4. Restart the client

Claude Desktop and Cursor both load `mcpServers` at startup. Quit fully (not just close the window) and re-open.

After restart, in Claude or Cursor, you should see the Stryda MCP server show up in the available tools list. The two tools we expose are:

- `stryda.check_action` — pre-flight policy decision before your agent runs a tool.
- `stryda.record_outcome` — terminal outcome + signed attestation receipt after.

Your agent doesn't need to learn anything new — it calls these the same way it calls `filesystem`, `gmail`, or any other MCP tool. Stryda does its work via those two calls.

---

## 5. Verify it's wired up

The fastest sanity check: ask your agent something it would normally try to use a tool for. In the dashboard, navigate to **Decisions** (`/audit`). You should see the action appear within a few seconds.

To verify from a terminal without involving the agent:

```bash
curl -sS -X POST https://mcp.stryda.ai/api/mcp \
  -H "Authorization: Bearer stryda_<the-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/list"
  }'
```

You should get back a JSON-RPC response listing `stryda.check_action` and `stryda.record_outcome`. If that round-trips, the MCP transport is working.

For an actual governed call:

```bash
curl -sS -X POST https://mcp.stryda.ai/api/mcp \
  -H "Authorization: Bearer stryda_<the-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": {
      "name": "stryda.check_action",
      "arguments": {
        "tool": "example.demo",
        "action_type": "example.demo",
        "args": {"hello": "world"}
      }
    }
  }'
```

The response carries `decision` (one of `authorized`, `denied`, `escalated`) and a `check_id`. A row appears on the **Decisions** page.

---

## 6. Set up policies (optional but recommended)

By default, every action is `authorized` — Stryda is recording, not blocking. To start enforcing, head to **Policies** (`/policies`) and add rules. Each rule is one of:

- **Allow** — explicit allow for the matching action_types.
- **Deny** — explicit block.
- **Escalate** — require a human approval before the action proceeds. Approvals show up at `/approvals`.

The matching predicate runs against the `action_type` your agent passes to `stryda.check_action`. Use a stable taxonomy — `payments.refund`, `comms.send_email`, `crm.update_contact` — so policies survive UI label changes.

A typical first policy: **Escalate any `payments.*` over $100.**

---

## Troubleshooting

**Claude Desktop doesn't show the Stryda tools after restart.**
- Verify the JSON is valid (`cat <path> | python -m json.tool`). Trailing commas in particular will silently fail.
- Verify the file is at the right path for your OS (see §3).
- Check Claude Desktop's logs (`Help → Logs` on macOS) for any "MCP server failed to start" line.

**Tool calls return `decision: denied` unexpectedly.**
- Look at the **Decisions** page (`/audit`) — every denial logs the rule that matched. Often the cause is a too-aggressive policy added during testing.
- Empty-state Stryda accounts default to allow-everything; if you're getting denials and you haven't written a policy, recheck the taxonomy your agent is sending (a typo'd `action_type` may match a default-deny rule that exists for `*` patterns).

**`401 Unauthorized` on `tools/list`.**
- The bearer token is wrong (you can sanity-check the prefix shown on `/register-agent` against what's in your config).
- The token was rotated. Re-mint and replace.
- The token is missing. Check that `Authorization: Bearer <token>` (capital A on `Authorization`) is exactly the header your client is sending.

**`429 Too Many Requests`.**
- You've hit the per-tenant rate limit. Free plan allows 60 calls/minute; paid plans scale up. Upgrade or batch.

**Tool calls succeed but nothing shows on the Decisions page.**
- The dashboard auto-refreshes every ~10 seconds; refresh the page to be sure.
- The MCP client might be calling a different URL than the one you configured. `tcpdump` or the client's own logs are the fastest way to confirm what's actually being sent.

---

## What's next

- [Write your first policy](./guides/first-policy.md) — the practical "deny refunds over $1000" walkthrough.
- [Verify an attestation offline](./guides/verify-attestation-offline.md) — what to hand an auditor.
- [SDK quickstart](./sdk-quickstart.md) — for non-MCP agents (custom Python / Node / framework code).
- [Architecture](https://stryda.ai/architecture) — how the pipeline works underneath.
