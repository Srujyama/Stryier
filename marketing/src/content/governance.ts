/**
 * Structured copy for /governance — how Stryda makes the audit trail
 * provable. The technical substance of compliance, without the
 * regulatory-deadline hype the old React pages leaned on.
 */

export const meta = {
  title: 'Governance — Stryda',
  description:
    'A per-user SHA-256 hash-chained audit ledger, a dedicated audit write session, a durable retry queue, and a public verify endpoint. Mutate one row and an outsider can tell.',
} as const;

export const hero = {
  tag: 'Governance',
  headline: 'A ledger that proves itself.',
  headlineAccent: 'Not a dashboard that asks you to trust it.',
  sub:
    'Every authorization decision, every tool call, every denial lands on a per-user hash chain. Verification walks the chain from genesis and reports the first row where it breaks — nothing to audit around.',
} as const;

/**
 * Ledger row anatomy — the fields the chain is computed over. Matches
 * backend/ledger_verify.py::canonical_payload.
 */
export const ledgerAnatomy = [
  { f: 'id', note: 'Row primary key. Part of the hash, so renumbering is detectable.' },
  { f: 'user_id', note: 'Chain scope — one chain per user avoids a global write hot spot.' },
  { f: 'agent_id', note: 'Widened in the cohesion pass to accept MCP-client identifiers too.' },
  { f: 'run_id', note: 'Correlates an audit row back to the originating run/escalation.' },
  { f: 'action_type', note: 'e.g. email_send, refund_create — the ontology the policy engine sees.' },
  { f: 'action_detail (canonical)', note: 'JSON-sorted, UTF-8 — order or whitespace changes do not invalidate history.' },
  { f: 'authorization_result', note: 'authorized / denied / escalated — the decision that was actually made.' },
  { f: 'created_at (ISO)', note: 'Normalized to ISO 8601 so SQLite / Postgres export parity holds.' },
  { f: 'previous_hash', note: 'The integrity_hash of the row before this one in the same user chain.' },
] as const;

/**
 * What verification looks like in practice — wired to GET /api/ledger/verify.
 */
export const verifySample = {
  caption: 'Verify the chain in one GET',
  request: `GET /api/ledger/verify HTTP/1.1
Authorization: Bearer <your session>`,
  responseOk: `200 OK
{
  "ok": true,
  "rows_scanned": 4812,
  "first_bad_row_id": null
}`,
  responseBad: `200 OK
{
  "ok": false,
  "rows_scanned": 4812,
  "first_bad_row_id": "led_01J4X...",
  "reason": "previous_hash mismatch at row 1204"
}`,
  admin: {
    caption: 'Admin variant',
    d:
      'GET /api/admin/ledger/verify?user_id=<uid> runs the same walk for any user — useful for incident response, customer support, and periodic reconciliation jobs.',
  },
} as const;

/**
 * Durability story — why an audit row is never silently lost. Points at
 * the actual isolation pattern in backend/mcp/audit.py.
 */
export const durability = [
  {
    t: 'Isolated write session',
    d:
      'mcp.audit.write opens its own AsyncSession. The caller path can rollback, crash, or raise — the audit commit is independent.',
  },
  {
    t: 'On-disk retry queue',
    d:
      'If the audit commit itself fails (DB lock, disk blip), the row is enqueued to backend/data/audit_retry.jsonl. The caller never blocks on audit.',
  },
  {
    t: 'Reconciliation script',
    d:
      'backend/scripts/reconcile_audit.py replays the JSONL queue into the DB. Safe to run repeatedly; idempotent on row id.',
  },
  {
    t: 'Never surface audit failure to the caller',
    d:
      'A 5xx from the pipeline is never "we could not write to audit." Audit is a background guarantee; execution is the primary contract.',
  },
] as const;

/**
 * Governance scope — what the ledger records vs. what lives elsewhere.
 * This pre-empts the "where are my reasoning traces" question honestly.
 */
export const scope = {
  ledgerRecords: [
    'Every tool call outcome (authorized / denied / escalated).',
    'The redacted arguments the adapter was invoked with.',
    'The policy decision and the reason string, when escalation or denial fires.',
    'Provider reference and observed cost on success, so spend is reconcilable.',
    'Latency in ms for every decision, success or failure.',
  ],
  ledgerDoesNot: [
    'Capture reasoning traces or per-step spans (Phase 3 — tables exist, capture points are not wired yet).',
    'Replay the exact model output that led to the call (out of scope for an audit record).',
    'Substitute for a SOC 2 report. It is an evidence source, not an attestation.',
  ],
} as const;

/**
 * Operator-facing governance actions. These are things a real incident
 * responder can actually do, wired to endpoints that exist today.
 */
export const operatorActions = [
  {
    t: 'Pause all spend for a user',
    d: 'POST /api/budget/pause halts budget-consuming tool calls without editing caps.',
    ref: 'backend/routes_budget.py',
  },
  {
    t: 'Resume spend',
    d: 'POST /api/budget/resume restores the previous state — no config drift.',
    ref: 'backend/routes_budget.py',
  },
  {
    t: 'Deny a tool for a user',
    d: 'Flip the UserToolGrant to deny. tools/list hides it; tools/call refuses server-side.',
    ref: 'backend/tool_grants.py',
  },
  {
    t: 'Revoke an MCP token',
    d: 'DELETE /api/mcp-clients/{id}/tokens/{token_id} sets revoked_at. The next call fails auth.',
    ref: 'backend/routes_mcp_clients.py',
  },
  {
    t: 'Verify the chain',
    d: 'GET /api/ledger/verify (self) or admin variant (any user). Returns the first bad row id.',
    ref: 'backend/routes_ledger.py',
  },
  {
    t: 'Replay a failed audit write',
    d: 'python -m backend.scripts.reconcile_audit reads the JSONL queue and commits stranded rows.',
    ref: 'backend/scripts/reconcile_audit.py',
  },
] as const;

export const cta = {
  headline: 'If an auditor asks "how do you know," you hand them a URL.',
  sub:
    'Not a PDF, not a spreadsheet. A ledger they can verify themselves from outside your database.',
  primaryCta: { label: 'Start onboarding', href: '/onboarding' },
  secondaryCta: { label: 'Read the security posture', href: '/security' },
} as const;

export const NOT_CLAIMED = [
  // SOC 2 report generator — Ledger export with integrity hash is real, the
  // report template is not.
  'One-click SOC 2 attestation reports',
  // Automated control mapping engine against EU AI Act / NIST AI RMF / ISO 42001.
  'Automated control-mapping evidence collection',
  // A dashboard of "how many controls passed this quarter" — the data model
  // is not there yet.
  'Framework compliance dashboards',
  // Legal deadline tracker.
  'Regulatory deadline tracking',
] as const;
