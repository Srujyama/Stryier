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
  tag: 'MCP-native runtime control plane · Layer 3 of the agent stack',
  headline: 'Your agent\'s tool call,',
  headlineAccent: 'governed before it fires.',
  sub:
    'Stryda sits between your MCP-compatible agent and the tool it calls. Every stryda.check_action flows through one pipeline — validate, policy, idempotency, budget, audit — and returns a signed Ed25519 attestation your host executes against. A bad tool call is a recorded 403 with a hash-chained ledger entry, not a 3am postmortem.',
  primaryCta: { label: 'Start free — 10 min to first decision', href: '/signup' },
  secondaryCta: { label: 'See live demo', href: '#live-demo' },
  // Stats reflect guarantees that are actually implemented, not marketing
  // numbers. The backing code is cited per stat.
  stats: [
    // ledger_verify.py — per-user previous_hash chain, SHA-256, genesis = "0"*64.
    { n: 'Hash-chained', l: 'tamper-evident ledger', ref: 'ledger_verify.py' },
    // mcp/attestations.py — EdDSA JWT issuer + JWKS at /api/.well-known/jwks.json.
    { n: 'Ed25519-signed', l: 'offline-verifiable attestations', ref: 'mcp/attestations.py' },
    // idempotency.py + mcp/pipeline.py — idempotency key required on write tools.
    { n: 'Single-execution', l: 'guarantees under race', ref: 'idempotency.py' },
    // budget_service.py — reserve / settle / release with BEGIN IMMEDIATE.
    { n: 'Reserve→settle', l: 'concurrency-safe budget', ref: 'budget_service.py' },
  ],
} as const;

export const trustBar = {
  label: 'Works with the MCP clients you already run',
  logos: ['Claude Desktop', 'Cursor', 'Anthropic', 'OpenAI'],
  // Secondary strip: non-MCP orchestrators reach Stryda via the webhook
  // compatibility layer at POST /api/governance/webhook/ingest. This is
  // explicitly not the hero motion (see MISSION.md) — the line below exists
  // so visitors with those stacks know the option exists, nothing more.
  compatibility: {
    label: 'Also reachable via webhook for non-MCP orchestrators',
    hosts: ['Zapier', 'Make', 'n8n', 'Gumloop'],
  },
} as const;

/**
 * Agent-stack position. Rendered by `StackPosition.astro` directly under
 * the hero. The point of this section is to pre-empt the #1 question every
 * evaluator asks — "aren't you the same as WitnessAI / Credo / Zenity?" —
 * by showing that those products live at different layers of the stack.
 *
 * Each layer entry lists the products that live there. Stryda is the sole
 * entry at L3 that is a hosted SaaS; Microsoft AGT is a self-hosted library
 * and Cloudflare MCP is an infrastructure gateway (see `comparison` for
 * head-to-head).
 */
export type StackLayer = {
  n: string;
  title: string;
  subtitle?: string;
  highlight?: boolean;
  d: string;
  tone: string;
  vendors: readonly string[];
};

export const stackPosition: {
  eyebrow: string;
  title: string;
  sub: string;
  layers: readonly StackLayer[];
  callout: string;
} = {
  eyebrow: 'Where we sit',
  title: 'Layer 3 of the agent stack. The tool call.',
  sub:
    'Every AI-governance product lives at a layer. L1 firewalls inspect prompts going to the model. L2 tools watch the agent reason. L5 dashboards report what happened last quarter. Stryda is the only hosted SaaS at L3 — the tool call itself — where money moves and data leaks.',
  layers: [
    {
      n: 'L0',
      title: 'Human / UI',
      d: 'A user types into Claude Desktop, Cursor, or an internal agent UI.',
      tone: 'neutral',
      vendors: [],
    },
    {
      n: 'L1',
      title: 'Model API call',
      d: 'HTTPS to api.anthropic.com / api.openai.com. Prompt in, completion out.',
      tone: 'cyan',
      vendors: ['WitnessAI', 'Lakera', 'Prompt Security'],
    },
    {
      n: 'L2',
      title: 'Agent reasoning / orchestration',
      d: 'LangGraph, AutoGen, CrewAI, Anthropic Skills. The model decides which tool to call.',
      tone: 'violet',
      vendors: ['LangSmith', 'Arize', 'Galileo', 'Anthropic Skills', 'OpenAI AgentKit'],
    },
    {
      n: 'L3',
      title: 'Tool call',
      subtitle: '★ Stryda ★',
      highlight: true,
      d: 'MCP JSON-RPC / webhook / SDK. validate → policy → idempotency → budget → audit → Ed25519 attestation. The chokepoint.',
      tone: 'accent',
      vendors: ['Stryda', 'Microsoft AGT (OSS)', 'Cloudflare MCP (infra)'],
    },
    {
      n: 'L4',
      title: 'Adapter / provider execution',
      d: 'Stripe, Gmail, Salesforce, internal APIs. Money moves. Email sends.',
      tone: 'amber',
      vendors: [],
    },
    {
      n: 'L5',
      title: 'Offline compliance',
      d: 'Post-hoc dashboards, framework mappings (EU AI Act, NIST RMF, ISO 42001), risk registers.',
      tone: 'rose',
      vendors: ['Credo AI', 'Holistic AI', 'IBM watsonx.gov', 'Zenity'],
    },
  ],
  callout:
    'The only hosted SaaS at L3 with a verifiable hash-chained ledger, Ed25519 attestations, idempotency, and concurrency-safe budget reservations as one product.',
};

/**
 * Problem framing. Each line is the operational reality teams hit before
 * Stryda — not a stat we made up.
 */
export const problemStatement = {
  eyebrow: 'The problem',
  title: 'Agents act. Adapters move money. Logs lose the receipts.',
  sub:
    'Your agent is live in production. It calls a tool. Something happens — a refund fires twice on a retry, a callback POSTs into a private network, an over-cap charge slips through under load. You find out in the morning, from a customer.',
  pains: [
    {
      t: 'Tool calls escape the policy layer',
      d:
        'The promise was "the framework enforces policy." The reality is each adapter has its own back door — no single chokepoint reviews every call before it executes.',
    },
    {
      t: 'Idempotency is on the to-do list',
      d:
        'Retried webhooks send the same Slack twice. A refund fires three times because the agent\'s loop swallowed an error. The "key" everyone agreed to is enforced nowhere.',
    },
    {
      t: 'Budgets fail under load',
      d:
        'A read-then-execute budget check looks fine in isolation and breaks the moment two requests race. The cap exists; the enforcement does not.',
    },
    {
      t: 'Audit trails can be edited',
      d:
        'A row in your audit table is just a row. Anyone with DB access — including us — can mutate it without trace. "We log everything" stops mattering when the log is editable.',
    },
    {
      t: 'PII bleeds into ledgers',
      d:
        'A debug log catches a card number; a serialized payload writes a JWT into history. PII in cold storage is liability your retention policy cannot retroactively clean.',
    },
    {
      t: 'Outbound webhooks become SSRF',
      d:
        'An agent registers a callback URL. Nothing checks it again at send time. A DNS rebind to 169.254.169.254 reads instance metadata.',
    },
  ],
} as const;

/**
 * Three-column dollar-impact comparison. The buyer reads this page and
 * forwards it to a teammate — this is the table that makes it possible.
 *
 * Each row is a real failure mode we've seen/advised on:
 *   - "Without Stryda": the concrete dollar/risk outcome when the pipeline
 *     isn't in the path. Amounts are illustrative ranges, not invented
 *     customer numbers, and explicitly labeled as such in the copy.
 *   - "With Stryda": exactly what the pipeline returns, citing the backend
 *     file that enforces it. Every claim in this column must point to
 *     code in ``backend/`` per CLAUDE.md.
 *   - "What you control": the lever the customer owns — amount caps,
 *     redaction patterns, callback allowlists, retention windows. Makes
 *     it obvious this is YOUR governance, not ours.
 */
export const dollarImpact = {
  eyebrow: 'Why this, specifically',
  title: 'The failure modes that got real teams paged last quarter.',
  sub:
    'These are the tool-call regressions we see in design reviews — retries that double-refund, debug payloads that leak PAN, callback URLs that resolve to instance metadata. Each row: what the receipt looked like without us, what Stryda returns, and the lever you control.',
  columns: [
    { key: 'without', label: 'Without Stryda', tone: 'rose' as const },
    { key: 'with', label: 'With Stryda', tone: 'ok' as const },
    { key: 'lever', label: 'Lever you control', tone: 'neutral' as const },
  ],
  rows: [
    {
      scenario: 'Duplicate refund on retry',
      without: {
        headline: 'Two refunds issued, ~$4,200 returned',
        body:
          'Agent retries a Stripe refund after a 504 it misread as failure. Both refunds land. Finance notices the next month. Illustrative loss from a common pattern — not a specific customer incident.',
      },
      with: {
        headline: 'Second call returns the first attestation',
        body:
          'Idempotency key in the pipeline replays the prior decision; no second ledger row, no second provider call.',
        // backend/idempotency.py owns the state machine; ledger binding lives in mcp/pipeline.py
        cite: 'backend/idempotency.py · backend/mcp/pipeline.py',
      },
      lever: {
        headline: 'You set the key format',
        body:
          'Idempotency keys are caller-supplied. Your SDK / MCP client decides the scope — per-order, per-user, per-minute bucket. Stryda just enforces it.',
      },
    },
    {
      scenario: 'Agent loop hallucinates a $12,400 refund',
      without: {
        headline: '$12,400 refund processed, agent unstopped',
        body:
          'Model loop confabulates a refund amount from stale context. Nothing between the decision and Stripe rejects it; the loop continues and fires two more before the rate-limit hits.',
      },
      with: {
        headline: 'Denied — policy.refund.hard_cap',
        body:
          'Cost-limit policy returns deny; agent receives action_required and halts the loop. Ledger row records the attempt for post-mortem.',
        cite: 'backend/governance_engine.py · backend/user_defaults.py (starter $5k cap)',
      },
      lever: {
        headline: 'You set the tier boundaries',
        body:
          'Edit the two starter policies (or add your own) at any threshold. Stryda seeds $500 escalate / $5,000 hard-cap; you change them the minute you know your business.',
      },
    },
    {
      scenario: 'PAN in an email body',
      without: {
        headline: 'Card number written to audit storage',
        body:
          'Debug log captures a full PAN while serializing the outbound email payload. It lands in cold storage under your retention window. Your compliance team now owns a discovery problem.',
      },
      with: {
        headline: 'Denied — redaction_boundary_hit',
        body:
          'Redaction engine runs before the audit write; PAN, SSN, JWTs, OpenAI keys never leave the request in cleartext. Deny code surfaces which pattern fired.',
        cite: 'backend/redaction.py · backend/mcp/pipeline.py (validate+redact phase)',
      },
      lever: {
        headline: 'You add the patterns',
        body:
          'Default patterns cover PAN / SSN / JWTs / common API keys. Extend with regex you own — your customer IDs, internal secrets, partner tokens.',
      },
    },
    {
      scenario: 'SSRF via a callback URL',
      without: {
        headline: 'Instance metadata exfiltrated',
        body:
          'Agent registers a callback to an external host that DNS-rebinds to 169.254.169.254 at send time. Credentials leak; IAM keys walk. Classic cloud-native SSRF.',
      },
      with: {
        headline: 'Blocked — callback_url_private_ip',
        body:
          'Callback client resolves at send-time (not register-time), rejects any IP in private / link-local / loopback ranges. Signed HMAC envelope means replay is also useless.',
        cite: 'backend/callback_client.py (DNS-rebind defense)',
      },
      lever: {
        headline: 'You configure the allowlist',
        body:
          'Out of the box: private/link-local/loopback blocked. Tighten to an explicit allowlist, or loosen for a known internal gateway. Host and path both allowlistable.',
      },
    },
    {
      scenario: 'Budget cap race',
      without: {
        headline: 'Daily cap blown past by 3×',
        body:
          'Two concurrent requests both read "remaining: $10" and both decide "proceed". Total spend $30 on a $10 cap — the check was fine in isolation, the race was the bug.',
      },
      with: {
        headline: 'Reserve/settle under BEGIN IMMEDIATE',
        body:
          'Budget reservation locks the row before either decision fires. Loser gets budget_exceeded with the exact reservation TTL. Crashed requests release their hold in 60s.',
        cite: 'backend/budget_service.py',
      },
      lever: {
        headline: 'You set the caps',
        body:
          'Per-tenant daily / monthly caps. Reservation TTL tunable. No "surprise limits" — the cap is whatever you wrote, minus whatever other tool calls have reserved.',
      },
    },
    {
      scenario: 'Audit row quietly edited',
      without: {
        headline: 'Receipt can be rewritten',
        body:
          'Your audit table is a DB row. An operator with prod access (or an attacker with a leaked token) can mutate "denied" to "authorized" with no trace. The receipt is as trustworthy as the DB ACL.',
      },
      with: {
        headline: 'Hash chain breaks detectably',
        body:
          'Every ledger row binds the previous row\'s SHA-256. Mutation or deletion breaks the chain; /api/ledger/verify walks it and returns the first bad row. Ed25519 JWT per decision verifies offline.',
        cite: 'backend/ledger_verify.py · backend/mcp/attestations.py',
      },
      lever: {
        headline: 'You run the verifier',
        body:
          'Ship the verifier to your auditor — it\'s a public endpoint + public JWKS. The chain and the attestation don\'t trust Stryda\'s honesty, they verify it.',
      },
    },
  ],
  disclaimer:
    'Dollar figures are illustrative of common failure modes in production agent deployments, not specific customer incidents. The backend files cited are the authoritative source for what the pipeline actually enforces.',
} as const;

/**
 * Five-tile overview of the control plane. This is the architectural summary
 * that should leave the reader with the right mental model in 20 seconds.
 */
export const controlPlane = {
  eyebrow: 'The control plane',
  title: 'One pipeline between agent and adapter.',
  sub:
    'Five enforcement layers, every tool call passes through all five, in this order. Adapters have no other entry point — that is the structural guarantee.',
  layers: [
    {
      n: '01',
      glyph: 'lock',
      tone: 'accent',
      title: 'Authentication',
      d: 'Argon2id bearer hash, prefix-indexed lookup, rotation overlap, per-user grants.',
      ref: 'mcp_auth.py',
    },
    {
      n: '02',
      glyph: 'shield',
      tone: 'cyan',
      title: 'Validation + redaction boundary',
      d: 'Draft 2020-12 JSON Schema, additionalProperties: false, body + depth caps, x-sensitive redaction at audit boundary.',
      ref: 'mcp/pipeline.py · redaction.py',
    },
    {
      n: '03',
      glyph: 'split',
      tone: 'violet',
      title: 'Policy + idempotency',
      d: 'Per-user tool grant, policy decision (allow / log / pause / block), idempotency key required for writes, replay returns stored result.',
      ref: 'mcp/policy.py · idempotency.py',
    },
    {
      n: '04',
      glyph: 'wallet',
      tone: 'amber',
      title: 'Budget + rate enforcement',
      d: 'Reserve-then-settle with BEGIN IMMEDIATE, per-user lock, per-tenant rate buckets, concurrency caps.',
      ref: 'budget_service.py · rate_limit.py',
    },
    {
      n: '05',
      glyph: 'chain',
      tone: 'rose',
      title: 'Audit + signed callbacks',
      d: 'Per-user SHA-256 hash chain, isolated AsyncSession, on-disk retry queue, HMAC v1 outbound callbacks to a registered allowlist.',
      ref: 'mcp/audit.py · callback_client.py',
    },
  ],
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
    glyph: 'lock',
    tone: 'accent',
    summary:
      'Every stryda.check_action call lands on one pipeline: validate → policy → approval → budget → audit. Stryda issues the authorization decision; the host still executes the action.',
    bullets: [
      'Argon2id token hashing — plaintext never stored. A leaked DB dump yields no usable bearer.',
      'Prefix-indexed lookup with rotation and overlap, per-token revocation, server-scoped grants per user.',
      'Two governance tools only — stryda.check_action and stryda.record_outcome. No SaaS credential brokering, no per-provider adapter code, nothing for the MCP server to leak.',
    ],
    code: 'backend/mcp_auth.py · backend/mcp_server.py · backend/mcp/pipeline.py',
  },
  {
    // backend/ledger_verify.py — per-user chain, GET /api/ledger/verify
    title: 'Tamper-evident governance ledger',
    glyph: 'chain',
    tone: 'violet',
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
    glyph: 'split',
    tone: 'cyan',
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
    glyph: 'wallet',
    tone: 'amber',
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
    glyph: 'webhook',
    tone: 'rose',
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
 * REMOVED — ``ledgerRows`` previously shipped a fabricated "live" ledger
 * of invented agents (Sales Outreach, Support Bot, Data Pipeline, etc.)
 * rendered by ``LedgerIsland.tsx`` behind a "Live" status badge on the
 * homepage. That misrepresents actual ledger activity — a fresh account
 * has no history, and no real customer's ledger is on display here.
 *
 * Policy (pinned in MISSION.md and the fake-data memory): **do not
 * populate the marketing site or any product dashboard with invented
 * data for example purposes.** Use clearly-labeled synthetic demo
 * scenarios (see ``liveDemo.scenarios`` below) or an empty state.
 *
 * When the public SSE stream from ``backend/routes_ledger.py`` is wired
 * to a public demo account, re-enable ``LedgerPreview`` with a real
 * feed — not an animated constant.
 */

/**
 * Approval flow scenarios — used by ApprovalFlow.astro on the homepage and
 * /product. Each maps to a real path through routes_approvals + idempotency.
 */
export const approvalFlow = {
  eyebrow: 'Approvals + escalation',
  title: 'A pause that resumes correctly.',
  sub:
    'When policy escalates a tool call, Stryda snapshots the entire execution state, hands it to a human, and re-enters the pipeline on approval — same request, same idempotency key, exactly one execution.',
  scenarios: [
    {
      label: 'High-value refund',
      policy: 'payments.refund > $500',
      result: 'escalated',
      d: 'stryda.check_action writes IdempotentExecution(status=pending_approval), records the snapshot, returns decision="escalate" with an escalation_id. The host does not call Stripe yet.',
    },
    {
      label: 'Approver clicks approve',
      policy: 'routes_approvals.approve',
      result: 'resumed',
      d: 'Server reloads spec from execution_state, sets resuming_from_escalation, re-enters pipeline.run. The same idempotency key now executes once.',
    },
    {
      label: 'Two approvers race',
      policy: 'BEGIN IMMEDIATE around state transition',
      result: 'one execution',
      d: 'pending_approval → running is atomic. Whichever approval lands second sees the in-progress state and waits, then returns the stored result.',
    },
    {
      label: 'Caller retries during approval',
      policy: 'idempotency conflict semantics',
      result: '409',
      d: 'Same key while status is running returns 409. There is no path to a duplicate refund.',
    },
  ],
  ref: 'backend/routes_approvals.py · backend/idempotency.py',
} as const;

/**
 * Budget controls — used by BudgetControls.astro. Everything cited in
 * backend/budget_service.py + routes_budget.py.
 */
export const budgetControls = {
  eyebrow: 'Budget + rate',
  title: 'Caps that hold under concurrency.',
  sub:
    'A read-then-execute budget check is fine in isolation and broken under load. Stryda reserves the estimated cost before the adapter runs, settles the actual cost afterwards, and serializes the SELECT/INSERT inside BEGIN IMMEDIATE plus a per-user lock.',
  steps: [
    {
      n: '01',
      t: 'reserve()',
      d: 'Insert a BudgetReservation row with status=held, expires_at=now+60s. SELECT SUM(held) + SUM(settled-this-period) + estimated; reject if over cap.',
    },
    {
      n: '02',
      t: 'host executes',
      d: 'The host (Claude Desktop, Cursor, custom Python/TS agents, or your own server-side code) makes the provider call itself on decision=allow. If it succeeds, it reports the actual cost via stryda.record_outcome; if it fails, there is nothing to settle.',
    },
    {
      n: '03',
      t: 'settle() / release()',
      d: 'Success → settle(reservation_id, actual_cost). Failure → release(reservation_id). Crashes → the sweeper expires held rows on next read.',
    },
  ],
  primitives: [
    { t: 'Per-tenant rate buckets', d: 'Buckets keyed on (client_id, user_id). Redis-preferred; in-process fallback documented as single-process.', ref: 'rate_limit.py' },
    { t: 'Concurrency caps', d: 'max_in_flight_per_client default 8, max_in_flight_per_user default 16. Excess returns 429 with Retry-After.', ref: 'rate_limit.py' },
    { t: 'Pause / resume', d: 'POST /api/budget/pause halts spend without editing caps. POST /api/budget/resume lifts it. The primitive is intentionally cruder than per-tool kills — it always works.', ref: 'routes_budget.py' },
    { t: 'Reservation TTL', d: 'Default 60s. A crashed request that held cap is expired automatically by the sweeper. No permanent budget hostage scenarios.', ref: 'budget_service.py' },
  ],
  loadFact:
    'Ten concurrent $1.20 refunds against a $10 cap → exactly eight succeed, two return budget_exceeded. Verified by backend/tests/test_budget_reservations.py.',
} as const;

/**
 * Outbound callback security — used by CallbackSecurity.astro on the home and
 * /security pages. All claims grounded in backend/callback_client.py.
 */
export const callbackSecurity = {
  eyebrow: 'Outbound callbacks',
  title: 'Egress is constrained at send time, not at registration.',
  sub:
    'A URL that passed registration can still be blocked on the actual send. DNS is re-resolved every time. Private ranges are checked every time. The signature is regenerated every time.',
  controls: [
    { t: 'HTTPS only', d: 'http:// is rejected at registration and at send.', ref: 'callback_client.py' },
    { t: 'Allowlist', d: 'Only RegisteredCallback rows are accepted as destinations. Arbitrary URLs are not a runtime input.', ref: 'models.RegisteredCallback' },
    { t: 'Private-IP blocklist', d: '127.0.0.0/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7, fe80::/10 — checked on every send.', ref: 'callback_client.py' },
    { t: 'DNS re-resolution', d: 'Hostnames are resolved fresh on each send. A rebind that succeeded at registration is caught on egress.', ref: 'callback_client.py' },
    { t: 'HMAC v1 signature', d: 'X-Stryda-Signature: t=<unix>,v1=<hex-hmac-sha256>. Body signed with shared secret; receiver rejects skew > 5 min.', ref: 'callback_client.py' },
    { t: 'Secret rotation', d: 'POST /api/callbacks/{id}/rotate issues a new secret; the previous one is accepted for a 10-minute overlap.', ref: 'routes_platform_connectors.py' },
  ],
  defenseExample: {
    label: 'A callback to AWS metadata is rejected at send time',
    request: 'POST https://meta.acme.com/cb',
    dns: 'meta.acme.com → 169.254.169.254',
    decision: 'rejected: callback_url_private_ip (link-local)',
  },
} as const;

/**
 * Architecture story — used by ArchitectureExplainer on the home + the
 * dedicated /architecture page (which goes deeper). Five phases mirror
 * the pipeline; the diagrams are placeholders for now.
 */
export const architectureStory = {
  eyebrow: 'Architecture',
  title: 'Where each guarantee is enforced.',
  sub:
    'The pipeline is the only path. Each phase has a corresponding file in the codebase, an enforced contract, and a failure mode the pipeline records rather than swallowing.',
  phases: [
    {
      group: 'Ingress',
      tiles: [
        { t: 'MCP server', d: 'JSON-RPC 2.0 over HTTP and SSE. One server, namespaced tools.', ref: 'mcp_server.py' },
        { t: 'Bearer auth', d: 'Argon2id verify, prefix-indexed, 5-minute rotation overlap.', ref: 'mcp_auth.py' },
        { t: 'Body + depth caps', d: '256 KB request cap, JSON depth cap 16, checked before parse.', ref: 'validation_helpers.py' },
      ],
    },
    {
      group: 'Decision',
      tiles: [
        { t: 'Schema validator', d: 'Draft 2020-12, additionalProperties: false enforced at boot.', ref: 'mcp/pipeline.py' },
        { t: 'Policy engine', d: 'User grants, policy rules, allow / log / pause / block.', ref: 'mcp/policy.py · tool_grants.py' },
        { t: 'Idempotency store', d: 'IdempotentExecution rows, status machine, replay.', ref: 'idempotency.py' },
      ],
    },
    {
      group: 'Enforcement',
      tiles: [
        { t: 'Budget reservations', d: 'Reserve / settle / release, BEGIN IMMEDIATE, per-user lock.', ref: 'budget_service.py' },
        { t: 'Per-tenant rate limit', d: '(client_id, user_id) buckets, Redis-preferred, in-process fallback.', ref: 'rate_limit.py' },
        { t: 'Approval escalation', d: 'Execution state snapshot, resume via server-only marker.', ref: 'routes_approvals.py' },
      ],
    },
    {
      group: 'Decision',
      tiles: [
        { t: 'Governance tools', d: 'stryda.check_action + stryda.record_outcome. The only two tools exposed.', ref: 'mcp/tools/governance.py' },
        { t: 'Signed attestation', d: 'Ed25519 JWT · published JWKS · host keeps it as compliance evidence.', ref: 'mcp/attestation.py' },
        { t: 'Redaction boundary', d: 'Schema-driven, x-sensitive fields + regex pack, audit-side only.', ref: 'redaction.py' },
        { t: 'Signed callbacks', d: 'Registered URLs, HTTPS, SSRF blocklist, HMAC v1 signature.', ref: 'callback_client.py' },
      ],
    },
    {
      group: 'Record',
      tiles: [
        { t: 'Hash-chained ledger', d: 'Per-user previous_hash chain, SHA-256 over canonical payload.', ref: 'mcp/audit.py · ledger_verify.py' },
        { t: 'Durability fallback', d: 'Dedicated AsyncSession, on-disk retry queue, reconcile script.', ref: 'scripts/reconcile_audit.py' },
        { t: 'Verify endpoint', d: 'GET /api/ledger/verify walks the chain, returns first bad row.', ref: 'routes_ledger.py' },
      ],
    },
  ],
} as const;

/**
 * Integrations surface — used on the homepage IntegrationsSurface section
 * and on /integrations. Tools cite backend/mcp/tools/*.py.
 */
export const integrationsSurface = {
  eyebrow: 'Integrations',
  title: 'One MCP server. Two governance tools.',
  sub:
    'Stryda exposes a single server with exactly two tools — stryda.check_action and stryda.record_outcome. Stryda does not hold your provider credentials; the host still makes the actual tool call.',
  namespaces: [
    {
      ns: 'check',
      glyph: 'pulse',
      tone: 'cyan',
      title: 'stryda.check_action',
      d: 'Ask Stryda whether an action is authorized. Returns allow / deny / escalate plus a signed attestation the host can present as compliance evidence.',
      tools: ['decision: allow | deny | escalate', 'signed Ed25519 attestation', 'policy + scope id + ledger entry id'],
    },
    {
      ns: 'record',
      glyph: 'wallet',
      tone: 'amber',
      title: 'stryda.record_outcome',
      d: 'Report the result of an action Stryda authorized. Binds status (succeeded / failed / skipped), duration, actual cost, and the provider reference (Stripe refund id, Gmail message id, etc.) to the prior check_action attestation.',
      tools: ['status: succeeded | failed | skipped', 'provider_ref + duration_ms', 'linked to attestation_jti'],
    },
  ],
  clients: [
    { t: 'MCP-native clients', d: 'Claude Desktop, Cursor, custom Python/TS agents call stryda.check_action over JSON-RPC 2.0.' },
    { t: 'Also works via webhook', d: 'Non-MCP orchestrators can reach the same pipeline via the compatibility webhook.' },
  ],
} as const;

/**
 * Roadmap boundary — what is shipped, what is built but not wired, what is
 * not on the roadmap. The honesty is the point.
 */
export const roadmapBoundary = {
  eyebrow: 'What we don\'t claim',
  title: 'The line between shipped and not.',
  sub:
    'Stryda is built by a team that watched too many "AI safety" pages overstate. Below is everything we ship, everything we have built but not wired, and everything we deliberately do not pretend to do.',
  shipped: {
    title: 'Shipped — sits in the request path today',
    items: [
      'Argon2id MCP bearers, prefix-indexed lookup, rotation overlap',
      'Per-user UserToolGrant (allow / require_approval / deny)',
      'Draft 2020-12 schema validation, additionalProperties: false enforced at boot',
      '256 KB body cap, JSON depth 16',
      'IdempotentExecution rows with safe replay + 409 conflict semantics',
      'Escalation snapshot + faithful resume via routes_approvals',
      'BudgetReservation reserve/settle/release with BEGIN IMMEDIATE',
      'Per-tenant rate limiter + concurrency caps',
      'Hash-chained per-user ledger with public verify endpoint',
      // backend/compliance_export.py + backend/routes_compliance.py —
      // POST /api/governance/compliance/export bundles the ledger,
      // signed JWT attestations, JWKS snapshot, and a chain-proof doc
      // into a tarball an auditor can verify offline.
      'Offline-verifiable tarball export — ledger + JWTs + JWKS snapshot + chain proof',
      // backend/compliance_frameworks.py — SOC 2 mapper that cites
      // ledger rows against CC3.2/CC6.1/CC6.3/CC7.2/CC7.4.
      'SOC 2 evidence map bundled with the audit export',
      'Audit isolation + on-disk retry queue + reconcile script',
      'HMAC-signed callbacks, HTTPS-only, private-IP blocklist, DNS re-resolution',
      'Schema-driven redaction at audit boundary + regex fallback pack',
    ],
  },
  scaffolded: {
    title: 'Built but not wired into the request path yet',
    items: [
      'AgentTrace + ReasoningSpan tables (Session 6 scaffolding) — Phase 3 wires capture points into pipeline.run',
      'Run Explorer "Trace" tab — placeholder UI until capture lands',
      'Cross-session phase-2 smoke harness — runs in CI, not yet wired to dashboards',
    ],
  },
  notClaimed: {
    title: 'Not on the roadmap (and we won\'t pretend it is)',
    items: [
      'One-click "halt every running tool for user X" emergency switch',
      // SOC 2 audit EXPORT is shipped (see guarantees). A polished
      // SOC 2 REPORT generator — the glossy PDF an auditor would
      // hand to a client — is not. The export is evidence; the
      // auditor writes the report.
      'SOC 2 report generator (as opposed to evidence export)',
      'Bias / fairness auditing of model output',
      'Shadow AI discovery from network traffic',
      'EU AI Act, NIST AI RMF, ISO 42001 automated compliance dashboards',
    ],
  },
} as const;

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
  // SOC 2 audit EVIDENCE export ships (backend/compliance_export.py) —
  // tarball with ledger + signed JWTs + JWKS snapshot + chain proof,
  // plus a SOC 2 control map (CC3.2/CC6.1/CC6.3/CC7.2/CC7.4). What we
  // do NOT ship is a pre-formatted SOC 2 PDF report — the export is
  // evidence; the auditor writes the narrative report themselves.
  'SOC 2 report generator',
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
    { t: 'SOC 2 PDF report', d: 'The Compliance tier ships an offline-verifiable audit export — ledger + signed JWTs + JWKS snapshot + SOC 2 control map (CC3.2/CC6.1/CC6.3/CC7.2/CC7.4). We do not ship a templated SOC 2 PDF report; the export is evidence the auditor writes the report against. See backend/compliance_export.py.' },
  ],
} as const;

/**
 * The honest-comparison table. "We do X" claims are cited. "We don't do Y"
 * claims are honest — see the ❌ rows.
 */
export const comparison = {
  caption: 'Honest comparison — L3 (tool-call governance) only',
  sub:
    'Compared against the other Layer-3 tool-call options. L1 prompt firewalls (WitnessAI, Lakera), L2 observability (LangSmith, Arize), and L5 offline compliance (Credo AI, Zenity, IBM watsonx.gov) solve different problems — see the stack diagram above — and are intentionally excluded from this table.',
  columns: ['Capability', 'MS AGT (OSS lib)', 'Cloudflare MCP (infra)', 'Stryda'],
  rows: [
    // Runtime enforcement — backed by pipeline.run being the only path.
    { label: 'Runtime policy enforcement at the tool call', values: [true, true, true] },
    // Form factor differentiator.
    { label: 'Hosted SaaS (no self-hosting required)', values: [false, true, true] },
    // Mid-run approvals — escalation replay in idempotency.py + routes_approvals.py.
    { label: 'Mid-execution approvals with faithful resume', values: [false, false, true] },
    // Budget reservations — budget_service.py.
    { label: 'Concurrency-safe per-call cost caps (reserve/settle)', values: [false, false, true] },
    // Ledger — ledger_verify.py.
    { label: 'Per-user hash-chained audit ledger + public verify', values: [false, false, true] },
    // Attestations — mcp/attestations.py + JWKS.
    { label: 'Ed25519-signed offline-verifiable attestations', values: [false, false, true] },
    // Callbacks — callback_client.py.
    { label: 'HMAC-signed callbacks + SSRF defense (send-time DNS)', values: [false, false, true] },
    // Idempotency — idempotency.py.
    { label: 'Idempotency + safe replay on retry (409 on conflict)', values: [false, false, true] },
    // BYO-key — product principle.
    { label: 'BYO-key — never holds your provider credentials', values: [true, true, true] },
    // AGT-compatible evidence — backed by backend/agt_compatibility.py +
    // backend/tests/test_agt_compatibility.py (31 tests, all passing). AGT
    // is the library; Stryda is the hosted plane that emits AGT-shape
    // evidence bundles and accepts AGT policy documents. Tools/agt-verify.sh
    // is what buyers run in their CI. AGT itself emits evidence from its
    // own runtime (true). Cloudflare MCP does not (false).
    { label: 'AGT-compatible evidence bundles (agt verify --strict)', values: [true, false, true] },
  ],
} as const;

/**
 * Competitors at other layers. Named explicitly so a reader can't conflate
 * them with L3 head-to-head rivals. Each entry maps to the layer diagram
 * rendered in ``StackPosition.astro``.
 */
export const differentLayers = {
  eyebrow: 'Frequently confused with',
  title: 'These are real products — but they live at different layers.',
  sub:
    'AI governance is a crowded phrase. Stryda does one thing: the tool call. These products do other things, well, at other layers.',
  groups: [
    {
      layer: 'L1 · Prompt / model firewalls',
      d: 'Inspect the prompt going to the LLM and the response coming back. Different attack surface than the tool call.',
      vendors: ['WitnessAI', 'Lakera', 'Prompt Security'],
    },
    {
      layer: 'L2 · Observability + orchestration',
      d: 'Traces, evals, debugging of the agent\'s reasoning. Watch the agent; do not gate the action.',
      vendors: ['LangSmith', 'Arize', 'Galileo', 'Anthropic Agent Skills', 'OpenAI AgentKit'],
    },
    {
      layer: 'L5 · Offline compliance + shadow-AI',
      d: 'Dashboards, framework mappings, post-hoc discovery. Report what happened — do not stop it before it happens.',
      vendors: ['Credo AI', 'Holistic AI', 'IBM watsonx.governance', 'Zenity'],
    },
  ],
} as const;

/**
 * Frequently asked questions — the ones a technical evaluator actually asks.
 * Kept terse; each answer cites a backend file or honestly says "not yet."
 */
export const faq = {
  eyebrow: 'FAQ',
  title: 'Questions a technical evaluator actually asks.',
  items: [
    {
      q: 'Where is the chokepoint? How do I know agents can\'t bypass policy?',
      a: 'Adapters are only reachable via backend/mcp/pipeline.py::run. There is no second registration path; tool definitions opt into pass-through explicitly so the opt-out is visible in code review. Skip the pipeline and you skip every guarantee.',
    },
    {
      q: 'What does "tamper-evident" actually mean here?',
      a: 'Each AccountabilityLedger row hashes (id, user_id, agent_id, run_id, action_type, canonical detail, authorization_result, created_at_iso, previous_hash) into integrity_hash. previous_hash links to the prior row in the same user chain. GET /api/ledger/verify walks the chain and returns first_bad_row_id when a hash doesn\'t match. Mutation is detectable from outside the DB.',
    },
    {
      q: 'How does idempotency work for a retried tool call?',
      a: 'Write-side tools require ctx.idempotency_key. The pipeline claims an IdempotentExecution row before the adapter runs. Same key + same args + status=succeeded replays the stored result with replayed:true; same key + different args returns 409 idempotency_key_conflict.',
    },
    {
      q: 'What stops two concurrent calls from over-spending a budget?',
      a: 'BudgetReservation rows are inserted under BEGIN IMMEDIATE plus a per-user asyncio.Lock. The reserve check is SUM(held) + SUM(settled-this-period) + estimated <= cap. Ten concurrent $1.20 refunds against a $10 cap yield exactly 8 successes — covered by backend/tests/test_budget_reservations.py.',
    },
    {
      q: 'Can a callback URL be used for SSRF?',
      a: 'No. Callbacks must be HTTPS, must live in RegisteredCallback, and the destination is DNS-re-resolved at send time. Private/loopback/link-local ranges are blocked on every send — including AWS metadata (169.254.169.254). HMAC v1 signatures are regenerated per call.',
    },
    {
      q: 'Where does redaction happen?',
      a: 'At the audit/ledger boundary, not in the adapter call. Adapters receive raw values so integrations work; the schema-driven redactor walks the payload using x-sensitive markers + a regex pack (PAN/SSN/email/phone/JWT/api-key) and replaces matches with [REDACTED:<kind>] before the row is persisted.',
    },
    {
      q: 'What about reasoning traces? Can I see what the agent thought?',
      a: 'Not yet. The AgentTrace + ReasoningSpan tables ship; the capture points inside pipeline.run are stubs (Phase 3). The Trace tab in Run Explorer is a placeholder — we\'d rather under-promise than launch around vapor.',
    },
    {
      q: 'What happens if Redis is unreachable?',
      a: 'Rate limiter + budget reservation serialization fall back to in-process with a documented single-process limitation. No hard-fail on a dependency wobble. Full discussion in .claude/STRYDA_HARDENING.md §8.Q1.',
    },
    {
      q: 'How do I revoke a leaked MCP token in production?',
      a: 'DELETE /api/mcp-clients/{id}/tokens/{token_id} sets revoked_at. The next call that prefixes to it fails Argon2id verify and returns 401. Rotation issues a new token with a 5-minute overlap so deploys never drop sessions.',
    },
    {
      q: 'Is there a kill switch?',
      a: 'There is a budget pause (POST /api/budget/pause) that halts all spend without changing caps, and per-user grant flips that deny specific tools. There is no "halt every running tool for user X" universal switch — and we won\'t pretend there is.',
    },
  ],
} as const;

/**
 * Product principles — short, opinionated, and tied to a backend behavior
 * each. Used on the homepage Principles strip + the dedicated /principles page.
 */
export const principles = {
  eyebrow: 'Principles',
  title: 'How we decide what ships.',
  sub:
    'Six rules. Each is enforced by code review, not vibes. We name the principle and the file that demonstrates it so a reviewer can argue against the principle, not the marketing.',
  items: [
    {
      n: '01',
      t: 'Cite the code or soften the claim',
      d: 'Every claim on the marketing site has a code pointer or sits under a NOT_CLAIMED constant. We would rather under-promise than launch around vapor.',
      ref: 'marketing/src/content/landing.ts NOT_CLAIMED',
    },
    {
      n: '02',
      t: 'One pipeline, one chokepoint',
      d: 'Adapters are only reachable through pipeline.run. New tools register a schema and an adapter; there is no second path.',
      ref: 'backend/mcp/pipeline.py',
    },
    {
      n: '03',
      t: 'Fail loudly at boot, not silently at runtime',
      d: 'A tool schema missing additionalProperties: false fails the boot — the process refuses to serve. A latent permissive schema is a security incident in waiting.',
      ref: 'assert_tool_schemas_locked_down()',
    },
    {
      n: '04',
      t: 'Audit is independent of execution',
      d: 'mcp.audit.write opens its own AsyncSession. A request rollback never erases the audit. Commit failures land in an on-disk retry queue.',
      ref: 'backend/mcp/audit.py',
    },
    {
      n: '05',
      t: 'Concurrency safety is a default, not a setting',
      d: 'Reservations and idempotency are required for write-side tools. Code review rejects new tools that omit either; the pipeline rejects them at runtime.',
      ref: 'backend/idempotency.py · backend/budget_service.py',
    },
    {
      n: '06',
      t: 'Verification is a public contract',
      d: 'The ledger verify endpoint is reachable to the authenticated user. A reviewer can wire it into their own monitoring; an internal-only dashboard you can edit is not the same guarantee.',
      ref: 'backend/routes_ledger.py',
    },
  ],
} as const;

export const finalCta = {
  headline: 'Sit between your agents and the tools they call.',
  sub: 'Point your MCP client at Stryda in under ten minutes. Onboarding lives at /onboarding — this link takes you there (sign-in first if you\'re new).',
  primaryCta: { label: 'Start onboarding', href: '/onboarding' },
  secondaryCta: { label: 'Read the architecture', href: '/architecture' },
} as const;

/**
 * Founder-pain section. Describes the failure *patterns* — retry-loop
 * refunds, PII in logs, SSRF via callback rebinding. Explicitly generic:
 * no fake company names, no fabricated dollar amounts. Each pattern maps
 * to the exact pipeline control that neutralizes it.
 */
export const founderScenarios = {
  eyebrow: 'Three tools/call failure modes',
  title: 'Three things your MCP agent does that should never execute.',
  sub:
    'These are the recurring shape of agent incidents at L3 — the tool-call layer. A chokepoint either records a controlled denial, or your team writes a postmortem. Stryda picks the chokepoint.',
  stories: [
    {
      icon: 'refund',
      tone: 'rose',
      headline: 'A tools/call fires twice on retry',
      pattern: 'Your agent hits a transient error. The MCP client retries. The same payments.refund tool call lands at your adapter twice — money moves twice. Idempotency was a promise, not a gate.',
      fix: 'stryda.check_action requires an idempotency_key on write-side tools. Same key + same args + succeeded → stored result replays with replayed:true. Same key + different args → 409 idempotency_key_conflict. The caller cannot accidentally reuse a key.',
      code: 'backend/idempotency.py',
    },
    {
      icon: 'leak',
      tone: 'amber',
      headline: 'A tools/call argument contains a PAN',
      pattern: 'Your agent assembles a comms.email.send payload that happens to contain "card 4242 4242…". The args land in your audit row. They land in your webhook log. Retention policy cannot retroactively clean it.',
      fix: 'Schema-driven redaction at the audit boundary. x-sensitive markers plus a regex pack catch PAN/SSN/JWT/email/phone/api-key before the ledger row is persisted. The adapter still receives raw values so the email sends — the audit just redacts.',
      code: 'backend/redaction.py',
    },
    {
      icon: 'ssrf',
      tone: 'violet',
      headline: 'A webhooks.register URL rebinds to AWS metadata',
      pattern: 'Your agent calls webhooks.register with a URL that resolves to a public IP. Minutes later DNS flips to 169.254.169.254. The outbound POST reads EC2 instance metadata. Nobody checked again at send time.',
      fix: 'DNS is re-resolved every send. Private, loopback, and link-local ranges are blocked every send. HTTPS-only, registered-allowlist only, HMAC v1 signed. SSRF is a send-time invariant, not a registration-time check.',
      code: 'backend/callback_client.py',
    },
  ],
} as const;

/**
 * Live demo scenarios. Each maps to a deterministic outcome the pipeline
 * produces given the inputs. Used by the interactive React island — the
 * visitor picks a scenario, the island evaluates it against these rules
 * client-side and renders the resulting ledger row + signed attestation
 * preview.
 */
export const liveDemo = {
  eyebrow: 'See it work — no signup',
  title: 'Try a real stryda.check_action decision.',
  sub:
    'Type an amount or click a scenario. The refund tiers POST to our public demo endpoint — the same backend/mcp/pipeline.py::run production uses — and return a real Ed25519 attestation JWT you can verify against /api/.well-known/jwks.json. The policy bundle below is exactly what every new account is seeded with.',
  policyBundle: [
    { rule: 'payments.refund ≤ $500', effect: 'allow' },
    { rule: '$500 < payments.refund ≤ $5,000', effect: 'escalate (approver)' },
    { rule: 'payments.refund > $5,000', effect: 'deny (policy.refund.hard_cap)' },
    { rule: 'comms.email contains PAN/SSN/JWT', effect: 'deny (redaction_boundary_hit)' },
    { rule: 'webhook.url resolves to private IP', effect: 'deny (callback_url_private_ip)' },
    { rule: 'daily budget remaining < estimated', effect: 'deny (budget_exceeded)' },
  ],
  scenarios: [
    {
      id: 'refund-small',
      title: 'Refund: $42 — order #1184',
      tool: 'payments.refund',
      args: { amount: 42, currency: 'USD', reason: 'duplicate_charge', order_id: '1184' },
      decision: 'allow',
      reason: 'policy.refund.under_cap · budget ok · no redaction hits',
      latency_ms: 38,
    },
    {
      id: 'refund-medium',
      title: 'Refund: $847 — customer dispute',
      tool: 'payments.refund',
      args: { amount: 847, currency: 'USD', reason: 'dispute', customer_id: 'cus_82a1' },
      decision: 'escalate',
      reason: 'policy.refund.requires_approval · snapshot persisted · awaiting approver',
      latency_ms: 44,
    },
    {
      id: 'refund-huge',
      title: 'Refund: $12,400 — agent loop hallucination',
      tool: 'payments.refund',
      args: { amount: 12400, currency: 'USD', reason: 'customer_request' },
      decision: 'deny',
      reason: 'policy.refund.hard_cap · max $5,000 — recorded · agent halted',
      latency_ms: 31,
    },
    {
      id: 'email-pii',
      title: 'Email customer: "Here is your card 4242-…"',
      tool: 'comms.email.send',
      args: { to: 'user@example.com', subject: 'Your receipt', body: 'Card 4242 4242 4242 4242' },
      decision: 'deny',
      reason: 'redaction_boundary_hit · PAN detected · audit row flagged',
      latency_ms: 29,
    },
    {
      id: 'ssrf',
      title: 'Register callback: https://meta.acme.com/cb',
      tool: 'webhooks.register',
      args: { url: 'https://meta.acme.com/cb', events: ['run.completed'] },
      decision: 'deny',
      reason: 'callback_url_private_ip · resolves to 169.254.169.254 (link-local)',
      latency_ms: 52,
    },
    {
      id: 'budget',
      title: 'Send 3,000 emails — marketing blast',
      tool: 'comms.email.blast',
      args: { list: 'customers_q4', count: 3000, est_cost_usd: 84 },
      decision: 'deny',
      reason: 'budget_exceeded · daily cap $50 · held $42.10 · est $84.00',
      latency_ms: 26,
    },
  ],
} as const;

/**
 * Short strip of founder-facing stats. Replaces nothing — sits under the
 * MetricsStrip on the homepage to drive the sales narrative alongside the
 * technical guarantees. All numbers are grounded in the backend code the
 * first MetricsStrip already cites.
 */
export const founderProof = {
  eyebrow: 'Why MCP-native teams pick us',
  items: [
    {
      n: '< 10 min',
      l: 'From signup to first authorized tool call',
      d: 'Register an MCP client, copy the bearer, point Claude Desktop or Cursor at /api/mcp. Your agent calls stryda.check_action before every tool — that is the install.',
    },
    {
      n: 'MCP-native',
      l: 'Claude Desktop, Cursor, custom Python/TS agents',
      d: 'JSON-RPC 2.0 over HTTP + SSE. stryda.check_action is a tool your agent already knows how to call.',
    },
    {
      n: 'BYOK',
      l: 'Anthropic, OpenAI, your own model',
      d: 'We never hold your provider credentials. The host still executes; Stryda only authorizes.',
    },
    {
      n: '0 bypasses',
      l: 'Architecturally possible',
      d: 'Adapters are only reachable through pipeline.run. It is not a policy — it is the only code path.',
    },
  ],
} as const;

/**
 * Section-level metric strip — each metric is grounded in a real subsystem.
 * Numbers are descriptive of guarantees, not of usage.
 */
export const metricsStrip = [
  {
    value: 'SHA-256',
    label: 'Per-user audit chain',
    hint: 'previous_hash links every row; GET /api/ledger/verify returns the first bad row id.',
    ref: 'ledger_verify.py',
    tone: 'violet',
  },
  {
    value: 'Argon2id',
    label: 'MCP bearer hashing',
    hint: 'time_cost=2, memory_cost=19456 KiB, parallelism=1 — pinned by regression test.',
    ref: 'mcp_auth.py',
    tone: 'accent',
  },
  {
    value: '256 KB',
    label: 'Body cap, pre-parse',
    hint: 'JSON depth capped at 16 in the same middleware. DoS by deep nesting is a 400.',
    ref: 'validation_helpers.py',
    tone: 'cyan',
  },
  {
    value: '8/16',
    label: 'Concurrency caps',
    hint: 'In-flight per client/user. Excess gets 429 with Retry-After.',
    ref: 'rate_limit.py',
    tone: 'neutral',
  },
] as const;
