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
    'Stryda runs a single MCP server with two governance tools — stryda.check_action and stryda.record_outcome. Every check goes through validate → idempotency → policy → budget → audit. The host (Claude Desktop, Cursor, Gumloop, Zapier, n8n, Make, or your own code) still makes the actual provider call on decision=allow. There is no second path — that is the guarantee.',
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
    t: 'Issue decision + attestation',
    d:
      'stryda.check_action returns decision (allow / deny / escalate), policy_id, scope_id, ledger_entry_id, and a signed Ed25519 attestation (jwt + jti + signed_at + expires_at + kid). The host executes the provider call itself on allow — Stryda never holds your provider credentials.',
    ref: 'backend/mcp/tools/governance.py · backend/mcp/pipeline.py',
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
 * Governance tools — what the MCP registry actually exposes. Keep aligned
 * with backend/mcp/tools/governance.py. The `side` field maps to
 * ToolDef.side_effects; `risk` maps to ToolDef.risk.
 */
export const namespaces = [
  {
    ns: 'stryda.check_action',
    summary:
      'Authorize an action. Returns allow / deny / escalate plus a signed Ed25519 attestation the host can present as compliance evidence. Does NOT execute the action — the host (Claude Desktop, Cursor, Gumloop, Zapier, n8n, Make, or your own code) runs the tool call itself.',
    tools: [
      { name: 'stryda.check_action', side: 'readonly', risk: 'low', approval: 'policy-gated' },
    ],
    ref: 'backend/mcp/tools/governance.py',
  },
  {
    ns: 'stryda.record_outcome',
    summary:
      'Record the result of an action Stryda previously authorized. Ties an execution outcome (succeeded / failed / skipped) back to the prior check_action attestation so the ledger reflects what actually happened downstream.',
    tools: [
      { name: 'stryda.record_outcome', side: 'write', risk: 'low', approval: 'always' },
    ],
    ref: 'backend/mcp/tools/governance.py',
  },
  {
    ns: 'Three enforcement layers',
    summary:
      'Pick the one that matches your host. All three land on the same pipeline and produce the same ledger entry.',
    tools: [
      { name: 'MCP-native', side: 'readonly', risk: 'low', approval: 'policy-gated' },
      { name: 'Non-MCP webhook', side: 'readonly', risk: 'low', approval: 'policy-gated' },
      { name: 'SDK wrapper', side: 'readonly', risk: 'low', approval: 'policy-gated' },
    ],
    ref: 'docs/mcp-architecture.md',
  },
] as const;

/**
 * A code sample that shows how a caller actually uses the pipeline's
 * idempotency contract. Realistic enough that a technical reader can
 * picture their own adapter. The response shape matches what
 * `mcp/pipeline.py::run` actually returns.
 */
export const codeSample = {
  caption: 'Authorizing an idempotent refund, with safe replay',
  language: 'json',
  request: `POST /api/mcp HTTP/1.1
Authorization: Bearer stryda_live_0f4e8a…
Content-Type: application/json

{
  "jsonrpc": "2.0",
  "id": "1",
  "method": "tools/call",
  "params": {
    "name": "stryda.check_action",
    "arguments": {
      "tool": "stripe.refunds.create",
      "action_type": "payments.refund",
      "args": {
        "charge_id": "ch_3PzQk…",
        "amount_cents": 84700,
        "reason": "customer_request"
      },
      "cost_estimate_usd": 847.00,
      "idempotency_key": "refund-support-ticket-7881"
    }
  }
}`,
  responseOk: `{
  "jsonrpc": "2.0", "id": "1",
  "result": {
    "structuredContent": {
      "ok": true,
      "decision": "escalate",
      "reason": "payments.refund requires approval over $500.",
      "escalation_id": "esc_01J...",
      "ledger_entry_id": "led_124",
      "attestation": {
        "jwt": "eyJhbGciOiJFZERTQSIsImtpZCI6...",
        "jti": "6f8f7c3e-...",
        "signed_at": "2026-04-19T12:00:00Z",
        "expires_at": "2026-04-19T13:00:00Z",
        "algorithm": "EdDSA",
        "kid": "stryda-2026-04"
      },
      "next": {
        "action": "wait_for_approval",
        "approval_poll_url": "https://stryda.ai/api/v1/approvals/esc_01J..."
      }
    }
  }
}`,
  responseReplay: `{
  "jsonrpc": "2.0", "id": "1",
  "result": {
    "structuredContent": {
      "ok": true,
      "decision": "allow",
      "reason": "Approval on file from approver_42.",
      "ledger_entry_id": "led_125",
      "attestation": { "jti": "7a2f9b01-...", "algorithm": "EdDSA" },
      "next": { "action": "execute", "approval_poll_url": null },
      "replayed": true
    }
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
    group: 'Decision',
    tiles: [
      { t: 'Governance tools', d: 'stryda.check_action + stryda.record_outcome · the only two tools exposed.', ref: 'backend/mcp/tools/governance.py' },
      { t: 'Signed attestation', d: 'Ed25519 JWT · published JWKS · host keeps it as compliance evidence.', ref: 'backend/mcp/attestation.py' },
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
