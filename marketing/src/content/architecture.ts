/**
 * Structured copy for /architecture — the reviewer page.
 *
 * Audience: senior engineer, security reviewer, auditor. Not marketing.
 * Every box here corresponds to a real file. Don't add a tile without a
 * file pointer, and don't name a file that doesn't exist.
 */

export const meta = {
  title: 'Architecture — Stryda',
  description:
    'An engineer-grade diagram of how Stryda is wired end-to-end. Five phases, ten-odd subsystems, one chokepoint. Every claim links to the file enforcing it.',
} as const;

export const hero = {
  tag: 'Architecture',
  headline: 'One chokepoint,',
  headlineAccent: 'five phases, zero back doors.',
  sub:
    'pipeline.run is the only path to an adapter. Authentication, validation, policy, idempotency, budget, execution, redaction, audit, callback — in that order, for every tools/call.',
} as const;

/**
 * The five-phase rail. Same data as architectureStory on the homepage, but
 * the page surfaces it at greater depth.
 */
export const phases = [
  {
    n: '01',
    id: 'ingress',
    group: 'Ingress',
    summary:
      'JSON-RPC 2.0 over HTTP/SSE lands on a single server. Bearer tokens are Argon2id-hashed with a prefix index; the auth path is one indexed scan + one verify. Request size and JSON depth are bounded before parsing.',
    tiles: [
      { t: 'MCP server', d: 'One registered server exposes namespaced tools. There is no second registration path.', ref: 'backend/mcp_server.py' },
      { t: 'Bearer auth', d: 'Argon2id verify against a prefix-indexed row. Rotation keeps a 5-minute overlap.', ref: 'backend/mcp_auth.py' },
      { t: 'Body + depth caps', d: '256 KB body, JSON depth 16, pre-parse. DoS by deep nesting is a 400.', ref: 'backend/validation_helpers.py' },
      { t: 'Per-user tool grant', d: 'tools/list hides deny; tools/call re-checks server-side.', ref: 'backend/tool_grants.py' },
    ],
  },
  {
    n: '02',
    id: 'decision',
    group: 'Decision',
    summary:
      'Schema, policy, and idempotency are evaluated before any adapter touches state. Schema errors return -32602 with a field path. Policy fires allow / log / pause / block. Idempotency slots are claimed under BEGIN IMMEDIATE.',
    tiles: [
      { t: 'Schema validator', d: 'Draft 2020-12. additionalProperties: false enforced at boot across the registry.', ref: 'backend/mcp/pipeline.py' },
      { t: 'Policy engine', d: 'Risk + approval rules. Denials and escalations are recorded, not raised.', ref: 'backend/mcp/policy.py' },
      { t: 'Idempotency store', d: 'IdempotentExecution row keyed on (user, idempotency_key). Replay returns stored result.', ref: 'backend/idempotency.py' },
      { t: 'Escalation snapshot', d: 'Full spec saved in execution_state so approval can resume in-place.', ref: 'backend/routes_approvals.py' },
    ],
  },
  {
    n: '03',
    id: 'enforcement',
    group: 'Enforcement',
    summary:
      'Budget is reserved before the adapter runs. Concurrent calls cannot over-spend a cap because the check is inside BEGIN IMMEDIATE and behind a per-user asyncio lock. Rate buckets are per (client, user).',
    tiles: [
      { t: 'Budget reservation', d: 'reserve → settle / release. Held reservations expire after 60s via a sweeper.', ref: 'backend/budget_service.py' },
      { t: 'Per-tenant rate', d: 'Redis-preferred (client_id, user_id) buckets. In-process fallback documented.', ref: 'backend/rate_limit.py' },
      { t: 'Concurrency caps', d: 'max_in_flight_per_client=8, max_in_flight_per_user=16 by default.', ref: 'backend/rate_limit.py' },
      { t: 'Pause / resume', d: 'POST /api/budget/pause halts spend without editing caps — always works.', ref: 'backend/routes_budget.py' },
    ],
  },
  {
    n: '04',
    id: 'execution',
    group: 'Execution',
    summary:
      'Typed adapters receive raw arguments — integrations still work. The redaction boundary sits between the adapter and the audit writer; outbound callbacks go through a client that re-resolves DNS and re-signs on every send.',
    tiles: [
      { t: 'Adapter dispatch', d: 'Typed adapters per integration. AdapterError releases the reservation.', ref: 'backend/mcp/adapters/*' },
      { t: 'Redaction module', d: 'Schema-driven x-sensitive fields + regex pack. Walks nested objects recursively.', ref: 'backend/redaction.py' },
      { t: 'Callback client', d: 'HTTPS-only, registered URLs, private-IP blocklist, DNS re-resolved at send time.', ref: 'backend/callback_client.py' },
      { t: 'HMAC v1 signature', d: 't=<unix>,v1=<hex-hmac-sha256> over timestamp.body. Receivers reject skew > 5 min.', ref: 'backend/callback_client.py' },
    ],
  },
  {
    n: '05',
    id: 'record',
    group: 'Record',
    summary:
      'The audit row is persisted independently of the request. Commit failure enqueues to an on-disk retry queue. Per-user hash chain is recomputed canonically over a fixed field set so adding unrelated columns never invalidates history.',
    tiles: [
      { t: 'Hash-chained ledger', d: 'previous_hash links each row to the prior in the same user chain. SHA-256 over a canonical payload.', ref: 'backend/mcp/audit.py · backend/ledger_verify.py' },
      { t: 'Audit isolation', d: 'Dedicated AsyncSession. Request rollback cannot erase the audit.', ref: 'backend/mcp/audit.py' },
      { t: 'On-disk retry queue', d: 'backend/data/audit_retry.jsonl. Never propagate audit failure to the caller.', ref: 'backend/mcp/audit.py' },
      { t: 'Verify endpoint', d: 'GET /api/ledger/verify walks the chain; returns first_bad_row_id.', ref: 'backend/routes_ledger.py' },
    ],
  },
] as const;

/**
 * Cross-cutting concerns that don't sit on one phase but touch several.
 */
export const crossCutting = [
  {
    t: 'Observability scaffolding',
    d: 'AgentTrace and ReasoningSpan tables exist (Session 6). Capture points inside pipeline.run are stubs. Wired in Phase 3.',
    status: 'scaffolded',
    ref: 'backend/observability/*',
  },
  {
    t: 'BYOK provider keys',
    d: 'Anthropic and OpenAI keys are Fernet-encrypted in UserProviderKey; decrypted only at proxy-call time. Not in logs.',
    status: 'shipped',
    ref: 'backend/routes_byok.py · backend/encryption.py',
  },
  {
    t: 'Admin variants',
    d: 'Every verify / revoke / rotate endpoint has an admin variant scoped to a user_id query parameter. Not reachable without admin auth.',
    status: 'shipped',
    ref: 'backend/routes_admin.py',
  },
  {
    t: 'Test harness',
    d: 'SSRF URL lists, oversized-payload generator, race-condition helper, load driver. Green on phase-2 smoke.',
    status: 'shipped',
    ref: 'backend/tests/harness/*',
  },
] as const;

/**
 * Data stores the pipeline writes. Not the whole schema — just the rows
 * that matter for audit completeness.
 */
export const stores = [
  {
    name: 'AccountabilityLedger',
    use: 'Per-user SHA-256 hash chain of every authorization decision.',
    columns: ['id', 'user_id', 'agent_id', 'run_id', 'action_type', 'action_detail', 'authorization_result', 'created_at', 'previous_hash', 'integrity_hash'],
    ref: 'backend/models.py · backend/mcp/audit.py',
  },
  {
    name: 'IdempotentExecution',
    use: 'Claim slots for write-side tools. Deduplicates retries, carries state through escalation.',
    columns: ['id', 'user_id', 'client_id', 'idempotency_key', 'tool_name', 'args_hash', 'status', 'result_json', 'escalation_id'],
    ref: 'backend/idempotency.py',
  },
  {
    name: 'BudgetReservation',
    use: 'Reserve-then-settle spending. Expire held rows on crash.',
    columns: ['id', 'user_id', 'budget_id', 'amount_usd', 'status', 'idempotency_key', 'expires_at', 'settled_amount_usd', 'settled_at'],
    ref: 'backend/budget_service.py',
  },
  {
    name: 'MCPClientToken',
    use: 'Argon2id bearer tokens with prefix index + rotation.',
    columns: ['id', 'user_id', 'client_id', 'token_hash', 'token_prefix', 'created_at', 'last_used_at', 'revoked_at', 'expires_at', 'rotated_from'],
    ref: 'backend/mcp_auth.py',
  },
  {
    name: 'RegisteredCallback',
    use: 'Outbound callback allowlist with rotated secret.',
    columns: ['id', 'user_id', 'url', 'secret_hash', 'secret_prefix', 'created_at', 'revoked_at', 'last_rotated_at'],
    ref: 'backend/callback_client.py',
  },
  {
    name: 'Escalation',
    use: 'Snapshots of pending approvals with full execution state.',
    columns: ['id', 'user_id', 'tool_name', 'execution_state', 'status', 'created_at', 'resolved_at'],
    ref: 'backend/routes_approvals.py',
  },
  {
    name: 'UserToolGrant',
    use: 'Per-user tool-level allow / require_approval / deny.',
    columns: ['id', 'user_id', 'tool_name', 'mode', 'granted_at', 'granted_by'],
    ref: 'backend/tool_grants.py',
  },
  {
    name: 'AgentTrace / ReasoningSpan',
    use: 'Phase 3 observability. Tables ship; capture stubs.',
    columns: ['trace_id', 'parent_trace_id', 'intent_summary', 'workflow_step', 'retention_until', 'redaction_status'],
    ref: 'backend/observability/models.py',
  },
] as const;

/**
 * Failure modes the pipeline handles gracefully. Used on the
 * /architecture page + /security threat map.
 */
export const failureModes = [
  { t: 'Idempotency race', d: 'Same key from two callers. pending_approval → running is atomic.', ref: 'BEGIN IMMEDIATE in idempotency.py' },
  { t: 'Budget race', d: 'Concurrent reserves. BEGIN IMMEDIATE + per-user asyncio lock.', ref: 'budget_service.py' },
  { t: 'Adapter crash', d: 'Reservation released; audit row marked error; ledger continues.', ref: 'pipeline.py' },
  { t: 'Audit commit fails', d: 'Row enqueued to audit_retry.jsonl; caller still succeeds.', ref: 'mcp/audit.py' },
  { t: 'DNS rebind after registration', d: 'DNS is re-resolved at send. Bad address is rejected there.', ref: 'callback_client.py' },
  { t: 'Approval race', d: 'Two approvers click within the same tick. State transition is atomic.', ref: 'routes_approvals.py' },
  { t: 'Redis unavailable', d: 'Rate + reservation fall back to in-process, documented single-process.', ref: 'redis_service.py' },
  { t: 'Client reuses key with different args', d: 'Returns 409 idempotency_key_conflict.', ref: 'idempotency.py' },
] as const;

export const cta = {
  headline: 'Want the full tour inside the product?',
  sub: 'Each tile above maps to a file. Open the architecture in the repo or jump into the onboarding flow inside the app.',
  primaryCta: { label: 'Start onboarding', href: '/onboarding' },
  secondaryCta: { label: 'Read the security posture', href: '/security' },
} as const;
