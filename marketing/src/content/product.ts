/**
 * Structured copy for /product — the deep platform page.
 *
 * Same contract as content/landing.ts: every factual claim cites the
 * backend file it is grounded in. Anything aspirational goes under
 * NOT_CLAIMED. This page exists so a technical buyer can understand
 * the architecture in one read without poking around the product.
 */

export const meta = {
  title: 'Product — Stryda MCP control plane',
  description:
    'The control plane between your AI agents and the tools they call. Schema-validated tool calls, policy evaluation, idempotent execution, budget reservations, HMAC-signed callbacks, and a hash-chained audit ledger.',
} as const;

export const hero = {
  tag: 'Product / Platform',
  headline: 'One pipeline',
  headlineAccent: 'between the agent and the API.',
  sub:
    'Stryda runs a single MCP server with namespaced tools. Every tools/call goes through validate → idempotency → policy → budget → adapter → audit. There is no second path — that is the guarantee.',
} as const;

/**
 * Anatomy of a tool call — the core architecture narrative. Each phase
 * points at the file that actually implements it. Keep this in sync with
 * backend/mcp/pipeline.py::run.
 */
export const phases = [
  {
    n: '01',
    t: 'Authenticate',
    d:
      'MCP bearer token resolved by argon2id verify against a prefix-indexed hash. Plaintext tokens are never persisted; a DB dump yields no usable credential.',
    ref: 'backend/mcp_auth.py · backend/mcp_server.py',
  },
  {
    n: '02',
    t: 'Validate',
    d:
      'Body capped at 256 KB; JSON depth capped at 16 before parsing. Arguments are checked against a Draft 2020-12 schema; additionalProperties: false is enforced at boot across the whole registry.',
    ref: 'backend/mcp/pipeline.py · backend/validation_helpers.py',
  },
  {
    n: '03',
    t: 'Claim idempotency',
    d:
      'Write-side tools require an idempotency_key. A running slot is claimed under BEGIN IMMEDIATE — duplicates replay the stored result; different args on the same key return 409 idempotency_key_conflict.',
    ref: 'backend/idempotency.py',
  },
  {
    n: '04',
    t: 'Evaluate policy',
    d:
      'User tool grant (allow / require_approval / deny) checked first, then policy rules. Decisions are recorded, not raised — allow, log, pause (escalate), block are the four enforcement actions.',
    ref: 'backend/mcp/policy.py · backend/tool_grants.py',
  },
  {
    n: '05',
    t: 'Reserve budget',
    d:
      'Estimated cost reserved before the adapter runs. SELECT + INSERT under BEGIN IMMEDIATE plus a per-user asyncio.Lock means 10 concurrent $1.20 refunds against a $10 cap yield exactly 8 successes — no over-spend.',
    ref: 'backend/budget_service.py · backend/rate_limit.py',
  },
  {
    n: '06',
    t: 'Execute adapter',
    d:
      'Only pipeline.run reaches the adapter — tools never bypass it. Raw args go to the adapter; sensitive fields are redacted only at the audit/ledger boundary so integrations still receive real values.',
    ref: 'backend/mcp/adapters/* · backend/mcp/pipeline.py',
  },
  {
    n: '07',
    t: 'Settle + audit',
    d:
      'Actual cost settled on the reservation. Redacted input + outcome written to a per-user SHA-256 hash chain using a dedicated AsyncSession; on commit failure the row lands in an on-disk retry queue instead of being lost.',
    ref: 'backend/mcp/audit.py · backend/ledger_verify.py · backend/data/audit_retry.jsonl',
  },
] as const;

/**
 * Tool namespaces — what the MCP registry actually exposes today. Keep
 * this aligned with backend/mcp/tools/*.py. The `side` field maps to
 * ToolDef.side_effects; `risk` maps to ToolDef.risk.
 */
export const namespaces = [
  {
    ns: 'comms.*',
    summary: 'Outbound messaging on the user\'s connected Slack + Gmail.',
    tools: [
      { name: 'comms.send_slack_message', side: 'write', risk: 'low', approval: 'policy-gated' },
      { name: 'comms.send_email', side: 'write', risk: 'medium', approval: 'policy-gated' },
    ],
    ref: 'backend/mcp/tools/comms.py',
  },
  {
    ns: 'payments.*',
    summary:
      'Money-moving actions. Every tool in this namespace is registered requires_approval=True, so the pipeline always escalates before the adapter runs.',
    tools: [
      { name: 'payments.create_refund', side: 'write', risk: 'high', approval: 'always' },
    ],
    ref: 'backend/mcp/tools/payments.py',
  },
  {
    ns: 'crm.*',
    summary: 'CRM writes on the user\'s connected HubSpot account.',
    tools: [
      { name: 'crm.create_contact', side: 'write', risk: 'low', approval: 'policy-gated' },
    ],
    ref: 'backend/mcp/tools/crm.py',
  },
  {
    ns: 'workflow.*',
    summary:
      'Forwarders into no-code orchestrators. The downstream shape is user-defined, so these schemas opt into x-pass-through under a locked-down wrapper.',
    tools: [
      { name: 'workflow.zapier_action', side: 'write', risk: 'medium', approval: 'policy-gated' },
      { name: 'workflow.n8n_trigger', side: 'write', risk: 'medium', approval: 'policy-gated' },
      { name: 'workflow.make_scenario', side: 'write', risk: 'medium', approval: 'policy-gated' },
    ],
    ref: 'backend/mcp/tools/workflow.py',
  },
] as const;

/**
 * A code sample that shows how a caller actually uses the pipeline's
 * idempotency contract. Realistic enough that a technical reader can
 * picture their own adapter. The response shape matches what
 * `mcp/pipeline.py::run` actually returns.
 */
export const codeSample = {
  caption: 'An idempotent refund, with safe replay',
  language: 'json',
  request: `POST /api/mcp HTTP/1.1
Authorization: Bearer stryda_live_0f4e8a…
Content-Type: application/json

{
  "jsonrpc": "2.0",
  "id": "1",
  "method": "tools/call",
  "params": {
    "name": "payments.create_refund",
    "arguments": {
      "charge_id": "ch_3PzQk…",
      "amount_cents": 84700,
      "reason": "customer_request"
    },
    "_meta": {
      "idempotency_key": "refund-support-ticket-7881"
    }
  }
}`,
  responseOk: `{
  "jsonrpc": "2.0", "id": "1",
  "result": {
    "ok": false,
    "status": "action_required",
    "reason": "payments.create_refund requires approval over $500.",
    "escalation_id": "esc_01J...",
    "tool": "payments.create_refund"
  }
}`,
  responseReplay: `{
  "jsonrpc": "2.0", "id": "1",
  "result": {
    "ok": true, "status": "success",
    "tool": "payments.create_refund",
    "result": { "refund_id": "re_3PzQl…" },
    "latency_ms": 284,
    "replayed": true
  }
}`,
} as const;

/**
 * Architecture map — the tiles that make up the control plane. Intended
 * as the mental model diagram for a technical buyer. Each tile has a code
 * pointer.
 */
export const architecture = [
  {
    group: 'Ingress',
    tiles: [
      { t: 'MCP server', d: 'JSON-RPC 2.0 over HTTP and SSE. One server, namespaced tools.', ref: 'backend/mcp_server.py' },
      { t: 'Bearer auth', d: 'Argon2id verify · prefix-indexed · 5-minute rotation overlap.', ref: 'backend/mcp_auth.py' },
      { t: 'Body + depth caps', d: '256 KB request cap · JSON depth cap 16 · checked before parse.', ref: 'backend/validation_helpers.py' },
    ],
  },
  {
    group: 'Decision',
    tiles: [
      { t: 'Schema validator', d: 'Draft 2020-12 · additionalProperties: false enforced at boot.', ref: 'backend/mcp/pipeline.py' },
      { t: 'Policy engine', d: 'User grants · policy rules · allow / log / pause / block.', ref: 'backend/mcp/policy.py · backend/tool_grants.py' },
      { t: 'Idempotency store', d: 'IdempotentExecution rows · status machine · replay.', ref: 'backend/idempotency.py' },
    ],
  },
  {
    group: 'Enforcement',
    tiles: [
      { t: 'Budget reservations', d: 'Reserve / settle / release · BEGIN IMMEDIATE · per-user lock.', ref: 'backend/budget_service.py' },
      { t: 'Per-tenant rate limit', d: '(client_id, user_id) buckets · Redis-preferred · in-process fallback.', ref: 'backend/rate_limit.py' },
      { t: 'Approval escalation', d: 'Execution state snapshot · resume via server-only marker.', ref: 'backend/routes_approvals.py' },
    ],
  },
  {
    group: 'Execution',
    tiles: [
      { t: 'Adapter dispatch', d: 'Typed adapters per integration · raw args · AdapterError-aware.', ref: 'backend/mcp/adapters/*' },
      { t: 'Redaction boundary', d: 'Schema-driven · x-sensitive fields + regex pack · audit-side only.', ref: 'backend/redaction.py' },
      { t: 'Signed callbacks', d: 'Registered URLs · HTTPS · SSRF blocklist · HMAC v1 signature.', ref: 'backend/callback_client.py' },
    ],
  },
  {
    group: 'Record',
    tiles: [
      { t: 'Hash-chained ledger', d: 'Per-user previous_hash chain · SHA-256 over a canonical payload.', ref: 'backend/mcp/audit.py · backend/ledger_verify.py' },
      { t: 'Durability fallback', d: 'Dedicated AsyncSession · on-disk retry queue · reconcile script.', ref: 'backend/scripts/reconcile_audit.py' },
      { t: 'Verify endpoint', d: 'GET /api/ledger/verify walks the chain · returns first bad row.', ref: 'backend/routes_ledger.py' },
    ],
  },
] as const;

export const cta = {
  headline: 'Drop Stryda in front of your tools in under ten minutes.',
  sub:
    'Point your MCP client at /api/mcp. Every call from that moment on is schema-validated, policy-checked, budget-reserved, and recorded on a tamper-evident ledger.',
  primaryCta: { label: 'Start onboarding', href: '/onboarding' },
  secondaryCta: { label: 'Read the security posture', href: '/security' },
} as const;

export const NOT_CLAIMED = [
  // Reasoning traces — capture points are Phase 3. The tables exist.
  'Live reasoning traces or per-step span exploration UI',
  // Time-travel debugging would require span capture + replay tooling.
  'Time-travel debugging of a past tool call',
  // Auto-discovery of agents on your network.
  'Shadow AI / agent discovery from network traffic',
  // Provider telemetry dashboards beyond what the app already ships.
  'Broad runtime monitoring dashboards beyond the audit ledger',
] as const;
