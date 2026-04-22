# Stryda MCP Architecture

> **STALE (2026-04-20).** This doc predates the governance-plane pivot and
> still describes the native/workflow adapters (Slack, Gmail, Stripe,
> Zapier, n8n, Make) that were deleted when the registry shrank to
> `stryda.check_action` + `stryda.record_outcome`. Treat
> **`docs/system-architecture.md`** as the current source of truth for
> the request lifecycle, the three enforcement layers (MCP / webhook /
> SDK), attestation, and the ledger. The MCP-transport mechanics below
> (JSON-RPC framing, bearer auth, SSE fallback) are still accurate.

Single hosted MCP server. One URL for every agent, adapters behind it for
everything the agent can do, and a centralized pipeline that enforces
policy + audit before any adapter runs.

## Goals

1. **One server, all tools.** A user with Claude Desktop + Cursor + a custom
   agent connects once. They do not set up a separate MCP per SaaS.
2. **Policy before execution.** Every `tools/call` goes through the same
   validation → policy → approval → adapter → audit path. No bypasses.
3. **Pluggable adapters.** Native SaaS (Slack, Gmail, Stripe, HubSpot) and
   workflow platforms (Zapier, n8n, Make) share one interface so tools are
   easy to add.
4. **No pasted platform API keys.** The onboarding flow is Agent → Tools
   → Rules. Users retrofitting an existing Zap / n8n workflow / Make
   scenario connect that platform as an OAuth tool in step 2 and drive it
   from their MCP client via `workflow.zapier_action` (etc.).

## Request lifecycle

```
MCP client (Claude Desktop / Cursor / custom)
   │
   │  POST /api/mcp  — Streamable HTTP, Bearer: stryda_...
   ▼
mcp_server.py       — JSON-RPC 2.0 transport (also /api/mcp/sse for legacy)
   │  _resolve_bearer → resolves user + client_id from PlatformConnection
   ▼
mcp/registry.py     — look up ToolDef by name
   │
   ▼
mcp/pipeline.run()
   ├─ 1. _basic_validate(input_schema, args)   — reject bad params fast
   ├─ 2. policy.evaluate(...)                   — governance_engine.evaluate_action
   │       → "authorized" | "escalated" | "denied"
   ├─ 3. If escalated/denied → audit.record, return structured result, STOP
   ├─ 4. tool.handler(user, args, db, adapter)  — calls adapter.execute()
   │       adapter : NativeAdapter | WorkflowAdapter
   └─ 5. audit.record(...)                      — success/error, latency, cost
```

The pipeline is the only caller of `adapter.execute()`. Tools do not get a
reference to the DB or the user that is not scoped through the pipeline.
That is what makes "every MCP call is governed" a real property rather than
an aspiration.

## File map

```
backend/
  mcp_server.py                # transport: Streamable HTTP + SSE, bearer auth, RPC dispatch
  mcp_auth.py                  # Argon2id bearer tokens, prefix-indexed lookup
  mcp/
    __init__.py                # triggers tool registration
    registry.py                # ToolDef dataclass, register(), all_tools()
    pipeline.py                # run(name, args, CallContext) — THE enforcement core
    policy.py                  # thin wrapper over governance_engine.evaluate_action
    audit.py                   # ToolCallRecord + durable audit (dedicated session
                               #   + file-backed retry queue)
    attestations.py            # Ed25519 JWT issuer + verifier
    attestation_keys.py        # key management + rotation (active + previous)
    adapters/
      base.py                  # Adapter protocol (currently: _NoopAdapter only —
                               #   governance tools don't delegate to adapters)
    tools/
      governance.py            # stryda.check_action + stryda.record_outcome —
                               #   the entire tool surface. Stryda decides and
                               #   records; agents execute on their own hosts.

  routes_mcp_clients.py        # /api/mcp/clients — register / rotate / revoke / config
                                 # /api/mcp/tools  — public catalog preview for onboarding UI
```

## Data model

No new tables. An MCP client row is a `PlatformConnection` with
`platform="claude"` and `config.mcp_client_kind ∈ {claude_desktop, cursor, custom, other}`.
Token lives in `webhook_secret`. Revocation sets `status="disconnected"`
and nulls the secret.

Integration tokens for native adapters reuse the existing `Integration`
table + `engine._get_integration_credentials()` — same provider rows used by
the workflow engine.

## Audit trail

Every call produces **two** rows:

* `AccountabilityLedger` (written by `governance_engine.evaluate_action`) —
  integrity-hashed policy decision, cost, scope snapshot. This is the same
  row the compliance export pipeline already consumes.
* `AuditLog` (written by `mcp/audit.record`) — operational per-call record:
  `action = "mcp_tool_call:authorized|escalated|denied"`, input, outcome,
  latency, cost, provider ref, client_id.

Duplication is intentional. The ledger is the legal/compliance artifact;
the audit log is what the product UI queries for "what just happened".

## Adding a new tool

1. Pick a namespace (`comms`, `payments`, `crm`, `workflow`) or create one.
2. If you need a new adapter, add it under `backend/mcp/adapters/native.py`
   (SaaS via existing `Integration`) or `workflow.py` (platform trigger).
3. Create a handler in `backend/mcp/tools/<ns>.py`:

   ```python
   async def _my_tool(user, args, db, adapter) -> dict:
       res = await adapter.execute(user, "some_action", args, db)
       return {**res.data, "_provider_ref": res.provider_ref, "_cost_usd": res.cost_usd}

   register(ToolDef(
       name="crm.update_deal",
       description="Update a HubSpot deal by ID.",
       input_schema={"type": "object", "properties": {...}, "required": [...]},
       handler=_my_tool,
       adapter=hubspot_adapter,
       category="native",
       risk="medium",
       action_type="crm_write",
   ))
   ```

4. Import the module from `backend/mcp/tools/__init__.py` so registration
   runs at import time.
5. That's it — the tool appears in `tools/list` and goes through the same
   validation / policy / audit pipeline automatically.

## Client config blocks

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "stryda": {
      "url": "https://mcp.stryda.ai/api/mcp",
      "headers": { "Authorization": "Bearer stryda_YOUR_TOKEN" }
    }
  }
}
```

### Cursor

Same JSON shape; add under `.cursor/mcp.json` or the Cursor settings UI.

```json
{
  "mcpServers": {
    "stryda": {
      "url": "https://mcp.stryda.ai/api/mcp",
      "headers": { "Authorization": "Bearer stryda_YOUR_TOKEN" }
    }
  }
}
```

### Custom client (JSON-RPC over HTTP)

```bash
curl -sS -X POST https://mcp.stryda.ai/api/mcp \
  -H "Authorization: Bearer stryda_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"comms.send_slack_message","arguments":{"channel":"#general","text":"hello from my agent"}}}'
```

## Example: Stripe refund flow

1. Agent calls `payments.create_refund` with `{charge_id, amount_cents}`.
2. Pipeline validates the schema.
3. `policy.evaluate` runs `governance_engine.evaluate_action` with
   `action_type="payment_refund"`. The tool is flagged
   `requires_approval=True`, so even if the scope allows `payment_*`, the
   pipeline forces `result="escalated"`.
4. The governance engine creates an `Escalation` row + writes the ledger
   entry. The MCP response is:

   ```json
   {
     "ok": false,
     "status": "action_required",
     "reason": "Tool requires explicit approval.",
     "escalation_id": "esc_abc123",
     "tool": "payments.create_refund"
   }
   ```

5. The agent surfaces the escalation ID to the user. An approver visits
   `/approvals`, clicks Approve. On approval, a follow-up tool call
   re-runs the same payload; the pipeline sees the approval on file and
   authorizes; the adapter issues the refund via Stripe.
6. Both the policy decision (`AccountabilityLedger`) and the tool call
   outcome (`AuditLog`) are persisted.

## Migration / deprecation

* `/onboarding` is the default post-signup destination. Landing pages and
  sidebar nav point here.
* `/connections/setup` has been removed. The route now renders a permanent
  redirect to `/onboarding` so existing bookmarks still land somewhere
  useful; the old page component has been deleted.
* Legacy `stryda_*` tools have been removed from the registry. Only the
  namespaced catalog (`comms.*`, `payments.*`, `crm.*`, `workflow.*`) is
  served from `tools/list`. Any client that hardcoded the old names will
  receive a `-32601 Tool not found` error until it migrates.
* `PlatformConnection.webhook_secret` still holds the bearer token (same
  column the webhook path uses). Keeping the column avoids a schema
  migration; the column name is a cosmetic artifact and is scheduled for
  renaming in v2.
