/**
 * Structured copy for the homepage. Everything user-facing lives here so
 * components stay small and copy changes don't churn JSX.
 *
 * Each claim in this file is cross-checked against the shipped backend
 * code (see `.claude/STRYDA_HARDENING.md` and the pointers below) before
 * shipping. If you add a claim, cite the code path in the comment next to
 * it. If a claim is aspirational, put it under `NOT_CLAIMED` at the bottom
 * so this file doubles as the "what we don't say" contract.
 */

export const hero = {
  tag: 'Governance + execution control plane for AI agents',
  headline: 'Every AI action,',
  headlineAccent: 'authorized and auditable.',
  sub:
    'Stryda is the control plane that sits between your AI agents and the tools they call — enforcing policy, reserving budget, redacting secrets, and writing a tamper-evident record of every decision.',
  primaryCta: { label: 'Sign Up Free', href: '/login' },
  secondaryCta: { label: 'Sign In', href: '/login' },
  // Stats reflect guarantees that are actually implemented, not marketing
  // numbers. The backing code is cited per stat.
  stats: [
    // ledger_verify.py — per-user previous_hash chain, SHA-256, genesis = "0"*64.
    { n: 'Hash-chained', l: 'tamper-evident ledger' },
    // idempotency.py + mcp/pipeline.py — idempotency key required on write tools.
    { n: 'Single-execution', l: 'guarantees under race' },
    // callback_client.py — HTTPS-only, DNS re-resolved at send time, HMAC v1 signatures.
    { n: 'HMAC-signed', l: 'SSRF-defended callbacks' },
  ],
} as const;

export const trustBar = {
  label: 'Works with the agents you already run',
  logos: ['Zapier', 'n8n', 'Make', 'Gumloop', 'Claude Desktop', 'Cursor'],
} as const;

/**
 * The five governance guarantees. Each one maps to a concrete, shipped
 * backend subsystem — don't add a sixth without adding the code that
 * backs it.
 */
export const guarantees = [
  {
    // backend/mcp_auth.py + mcp_server.py:_resolve_bearer
    title: 'Hardened MCP control plane',
    summary:
      'Every tool call lands on one pipeline: validate → policy → approval → budget → adapter → audit. No adapter is reachable except through it.',
    bullets: [
      'Argon2id token hashing — plaintext never stored. A leaked DB dump yields no usable bearer.',
      'Prefix-indexed lookup with rotation and overlap, per-token revocation, server-scoped grants per user.',
      'Tools namespaced (comms.*, payments.*, crm.*, workflow.*) and dispatched through one registry.',
    ],
    code: 'backend/mcp_auth.py · backend/mcp_server.py · backend/mcp/pipeline.py',
  },
  {
    // backend/ledger_verify.py — per-user chain, GET /api/ledger/verify
    title: 'Tamper-evident governance ledger',
    summary:
      'Every authorization decision is written to a per-user SHA-256 hash chain. Deletion, reordering, or in-place mutation is detectable from outside the database.',
    bullets: [
      'previous_hash links each row to the prior row in the same user chain. Genesis is "0" × 64.',
      'Canonical hashing over a fixed field set — adding unrelated columns doesn\'t invalidate history.',
      'GET /api/ledger/verify walks the chain and returns the first bad row id. Admin variant covers any user.',
      'Audit writes open their own AsyncSession and fall back to an on-disk retry queue — a request rollback never loses the audit row.',
    ],
    code: 'backend/ledger_verify.py · backend/mcp/audit.py · backend/routes_ledger.py',
  },
  {
    // backend/idempotency.py + mcp/pipeline.py idempotency gate
    title: 'Safe execution under concurrency',
    summary:
      'Write-side tools require an idempotency key. Duplicate calls replay the stored outcome instead of re-executing. Approvals re-enter the same pipeline so an approved refund runs exactly once.',
    bullets: [
      'IdempotentExecution row claimed before the adapter runs; state machine is running → succeeded / failed / pending_approval.',
      'Same key + same args + succeeded → stored result replayed with replayed: true.',
      'Same key + different args → 409 with reason idempotency_key_conflict. Caller can\'t accidentally reuse a key.',
      'Approval resume uses a server-only marker (scrubbed from client params) and transitions pending_approval → running atomically.',
    ],
    code: 'backend/idempotency.py · backend/mcp/pipeline.py · backend/routes_approvals.py',
  },
  {
    // backend/budget_service.py — BudgetReservation table, reserve/settle/release
    title: 'Budget + rate enforcement, concurrency-safe',
    summary:
      'Reserve-then-settle accounting: a tool call holds its estimated cost before the adapter runs and settles the actual cost afterwards. Concurrent calls cannot over-spend a cap.',
    bullets: [
      'BudgetReservation rows with held → settled / released / expired states. Holds expire automatically so crashes don\'t permanently block budget.',
      'SELECT → INSERT serialized inside BEGIN IMMEDIATE at the SQLite layer and behind a per-user asyncio.Lock. Ten concurrent $1.20 refunds against a $10 cap yield exactly 8 successes.',
      'Per-tenant rate buckets on (client_id, user_id). Redis-backed when available, in-process fallback documented as single-process.',
      'Replays of an already-settled idempotent execution skip reservation — no double-counting on retry.',
    ],
    code: 'backend/budget_service.py · backend/rate_limit.py',
  },
  {
    // backend/callback_client.py + redaction.py + mcp/pipeline.py schema lockdown
    title: 'Secure boundaries in and out',
    summary:
      'What comes in is schema-validated and depth-capped. What goes out is HMAC-signed to a registered allowlist, re-resolved against private-IP ranges at send time.',
    bullets: [
      'JSON Schema Draft 2020-12 validator on every tool. additionalProperties: false enforced at boot across the registry — a missing lockdown fails the process.',
      'Request body capped at 256 KB and JSON depth at 16 before parsing.',
      'Outbound callbacks: HTTPS-only, registered-URL allowlist, private/loopback/link-local blocklist, DNS re-resolved at send time as a rebind defense.',
      'Schema-driven redaction at the audit/ledger boundary. x-sensitive fields and a regex pack for PAN/SSN/email/phone/JWT/api-keys — adapters still receive raw values.',
    ],
    code:
      'backend/callback_client.py · backend/redaction.py · backend/mcp/pipeline.py',
  },
] as const;

/**
 * What a tool call actually looks like when it flows through Stryda. This
 * is the pitch for "control plane" — each step has a file pointer so a
 * technical reader can audit the claim.
 */
export const lifecycle = [
  { n: '1', t: 'Authenticate', d: 'Argon2id bearer lookup, prefix-indexed. Plaintext tokens are never stored.', ref: 'mcp_auth.py' },
  { n: '2', t: 'Validate', d: 'Draft 2020-12 JSON Schema, additionalProperties: false, body + depth caps.', ref: 'mcp/pipeline.py' },
  { n: '3', t: 'Idempotency', d: 'Write-side tools claim a slot keyed on (user, idempotency_key). Duplicates replay.', ref: 'idempotency.py' },
  { n: '4', t: 'Policy', d: 'Risk + approval rules evaluated. Denials and escalations are recorded, not raised.', ref: 'mcp/policy.py' },
  { n: '5', t: 'Budget', d: 'Reserve the estimated cost under BEGIN IMMEDIATE. Over-cap rejects before the adapter runs.', ref: 'budget_service.py' },
  { n: '6', t: 'Execute', d: 'Adapter receives raw args. Adapter failures release the hold; exceptions are captured, not silent.', ref: 'mcp/pipeline.py' },
  { n: '7', t: 'Audit', d: 'Redacted input + outcome written to a per-user hash chain. Callback fires HMAC-signed if registered.', ref: 'mcp/audit.py · callback_client.py' },
] as const;

/**
 * Animated ledger rows. Pulled into the homepage via a React island so
 * the rest of the page stays zero-JS.
 */
export const ledgerRows = [
  { s: 'authorized', agent: 'Sales Outreach', action: 'Sent follow-up email to 3 contacts', cost: '$0.04', t: '2m ago' },
  { s: 'blocked', agent: 'Data Pipeline', action: 'PII detected in CRM sync payload', cost: '$0.00', t: '4m ago' },
  { s: 'escalated', agent: 'Support Bot', action: 'Refund $847 — needs VP approval', cost: '$0.12', t: '11m ago' },
  { s: 'authorized', agent: 'Report Gen', action: 'Generated Q1 compliance report', cost: '$0.31', t: '18m ago' },
  { s: 'authorized', agent: 'Onboarding AI', action: 'Created workspace for new hire', cost: '$0.02', t: '24m ago' },
  { s: 'escalated', agent: 'Contract Review', action: 'Non-standard clause flagged', cost: '$0.08', t: '31m ago' },
  { s: 'authorized', agent: 'Billing Bot', action: 'Invoice #4821 sent to client', cost: '$0.01', t: '38m ago' },
  { s: 'blocked', agent: 'HR Assistant', action: 'SSN detected in onboarding form', cost: '$0.00', t: '45m ago' },
] as const;

/**
 * Claims the homepage DOES NOT make. Kept next to the claims it does make
 * so the contract is explicit. If any of these ships, move it up to
 * `guarantees` with a code pointer.
 */
export const NOT_CLAIMED = [
  // AgentTrace / ReasoningSpan tables exist (S6) but capture points are not
  // wired into pipeline.run. Sessions/observability is a Phase 3 follow-up.
  'Reasoning traces or live agent introspection',
  // No kill-switch endpoint or UI. Policy denial + escalation exist; an
  // emergency "halt all running tools for user X" button does not.
  'One-click emergency agent shutdown',
  // No SOC 2 report generator. Audit export is JSON/CSV today.
  'SOC 2-aligned audit export format',
  // Shadow AI discovery requires network-layer monitoring Stryda does not do.
  'Shadow AI discovery',
  // Bias/fairness auditing is outside the current product scope.
  'Bias or fairness auditing',
] as const;

export const whatWeDontClaim = {
  heading: 'What we don\'t claim',
  sub:
    'If a capability isn\'t in the codebase, it isn\'t on this page. These are on the roadmap, not in production:',
  items: [
    { t: 'Live reasoning traces', d: 'Data model is in place (AgentTrace / ReasoningSpan) but capture points aren\'t wired into the pipeline yet. Coming in Phase 3.' },
    { t: 'Kill switches', d: 'Policy denial and human escalation exist. A universal "halt everything for user X" does not, and we won\'t pretend it does.' },
    { t: 'SOC 2-ready exports', d: 'Ledger verification is there today. Formal SOC 2 attestation templates are not.' },
  ],
} as const;

/**
 * The honest-comparison table. "We do X" claims are cited. "We don't do Y"
 * claims are honest — see the ❌ rows.
 */
export const comparison = {
  caption: 'Honest comparison',
  sub:
    'Built for teams running agents on no-code automation stacks and MCP clients — a tier the enterprise platforms don\'t serve.',
  columns: ['Capability', 'Zenity', 'Credo AI', 'WitnessAI', 'MS Toolkit', 'Stryda'],
  rows: [
    // Runtime enforcement — backed by pipeline.run being the only path.
    { label: 'Runtime policy enforcement', values: [true, false, false, true, true] },
    { label: 'No-code platform support (Zapier/n8n/Make)', values: [false, false, false, false, true] },
    // Mid-run approvals — escalation replay in idempotency.py + routes_approvals.py.
    { label: 'Mid-execution approvals with faithful resume', values: [false, false, false, false, true] },
    // Budget reservations — budget_service.py.
    { label: 'Concurrency-safe per-run cost caps', values: [false, false, false, false, true] },
    // Ledger — ledger_verify.py.
    { label: 'Per-user hash-chained audit ledger', values: [false, false, false, false, true] },
    // Callbacks — callback_client.py.
    { label: 'HMAC-signed callbacks + SSRF defense', values: [false, false, false, false, true] },
    // Idempotency — idempotency.py.
    { label: 'Idempotency + safe replay on retry', values: [false, false, false, false, true] },
    // Compliance frameworks — Credo AI is the honest leader here.
    { label: 'Compliance framework mapping', values: [false, true, false, false, true] },
    // Bias/fairness — we don't claim this.
    { label: 'Bias / fairness auditing', values: [false, true, false, false, false] },
    // Shadow AI — we don't claim this.
    { label: 'Shadow AI discovery', values: [true, false, true, false, false] },
  ],
} as const;

export const finalCta = {
  headline: 'Sit between your agents and the tools they call.',
  sub: 'Point your MCP client at Stryda in under ten minutes. Every call from that moment on is authorized, budgeted, and recorded.',
  primaryCta: { label: 'Get Started', href: '/login' },
} as const;
