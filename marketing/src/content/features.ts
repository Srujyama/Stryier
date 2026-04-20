/**
 * Structured copy for the /features page. Same contract as
 * `content/landing.ts`: every claim below is either cited with the
 * backend file path it comes from, or lives in the `NOT_CLAIMED`
 * constant at the bottom. If you add a claim here, cite its code.
 *
 * This page's honest framing: Stryda is a runtime control plane, not a
 * full compliance-evidence suite. Policy templates exist; automated
 * framework-control mapping / audit-ready report generators do not.
 * Anything of that kind lives in NOT_CLAIMED.
 */

export const meta = {
  title: 'Features — Stryda',
  description:
    'Runtime governance primitives — approvals, budgets, policy, audit — each backed by a shipped code path, not a roadmap slide.',
} as const;

export const hero = {
  tag: 'Features',
  headline: 'Governance that runs',
  headlineAccent: 'at tool-call time.',
  sub:
    'Runtime enforcement for AI agents on MCP. Every feature on this page names the file that backs it — if it is not in the codebase, it is not on this page.',
} as const;

/**
 * Feature rows. IA matches the old React page (hero → rows → caps → CTA)
 * but the copy is re-grounded on what is shipped. Each row `id` is the
 * kebab-case of its title so existing /features#<fragment> links still
 * resolve. Intentionally dropped fragments: #kill-switches.
 */
export const features = [
  {
    // Pipeline escalates → routes_approvals.py resumes the same pipeline
    // with a server-only marker. Execution state is stored on the
    // Escalation row and replayed exactly once on approve.
    id: 'mid-execution-approval-gates',
    title: 'Mid-execution approval gates',
    desc:
      'Pause any tool call mid-pipeline for human review. The engine snapshots the call spec (tool, args, idempotency key) onto the escalation row, notifies reviewers, and resumes the same pipeline run on approve — no re-execution drift.',
    bullets: [
      'Escalation writes full execution state (tool_name, args, ctx, idempotency_key) before the pause.',
      'Approve re-enters pipeline.run with a trusted server-only marker; policy recognises it and auto-approves once per escalation.',
      'Best-effort fan-out to Slack webhook and email when configured in notification settings.',
      'Approving the same escalation twice resolves to a single execution — guarded by BEGIN IMMEDIATE around the pending_approval → running transition.',
    ],
    code:
      'backend/mcp/pipeline.py · backend/routes_approvals.py · backend/idempotency.py · backend/notification_service.py',
  },
  {
    // Budget has three scopes: run, workflow, account (budget_service.py).
    // Reserve-then-settle lives on BudgetReservation rows.
    // Per-tenant rate limits in rate_limit.py.
    id: 'cost-governance',
    title: 'Cost governance',
    desc:
      'Reserve-then-settle accounting on every adapter call. Three budget scopes — per-run, per-workflow, per-account — evaluated most-specific-first. Concurrent calls cannot over-spend a cap.',
    bullets: [
      'BudgetReservation rows hold estimated cost before the adapter runs and settle the actual cost after. Holds expire so crashed requests do not permanently block budget.',
      'SELECT + INSERT serialised under BEGIN IMMEDIATE and a per-user asyncio.Lock — ten concurrent $1.20 refunds against a $10 cap yield exactly 8 successes.',
      'Per-tenant rate buckets on (client_id, user_id); Redis-backed when available, in-process fallback documented as single-process.',
      'Replays of an already-settled idempotent call skip reservation — no double-counting on retry.',
    ],
    code: 'backend/budget_service.py · backend/rate_limit.py',
  },
  {
    // routes_policies.py + mcp/policy.py. Enforcement actions are drawn
    // from policy-pack configs (pause / block / log) — see policy_packs.
    // No visual policy builder ships; policies are configured via API.
    id: 'policy-engine',
    title: 'Policy engine',
    desc:
      'Rules evaluated on every tool call inside one pipeline. Denials and escalations are recorded, not raised — so the ledger always shows the authorisation decision that was made.',
    bullets: [
      'Policy evaluated between schema validation and budget reservation — never in front of or behind the pipeline.',
      'Enforcement actions: allow, log, pause (escalate for approval), block — set per policy.',
      'Versioned per policy row; denial decisions and escalations are written to the per-user hash-chained ledger.',
      'Server-side tool grants (allow / require_approval / deny) provide a second, per-user gate in front of policy.',
    ],
    code:
      'backend/mcp/policy.py · backend/routes_policies.py · backend/tool_grants.py · backend/mcp/pipeline.py',
  },
  {
    // routes_policy_packs.py — EU AI Act, NIST AI RMF, ISO 42001, SOC 2,
    // GDPR templates. Deploying a pack auto-creates GovernancePolicy
    // rows that plug into the runtime policy engine. We do NOT ship
    // control-mapping evidence collection, gap analysis, or an
    // audit-ready report generator — those are in NOT_CLAIMED.
    id: 'compliance-frameworks',
    title: 'Runtime-enforcement policy packs',
    desc:
      'Pre-built policy templates aligned to the language of EU AI Act, NIST AI RMF, ISO 42001, SOC 2, and GDPR. Deploying a pack creates policies the runtime engine actually enforces — it does not file attestations for you.',
    bullets: [
      'Each pack ships a curated set of policy templates (name, type, severity, enforcement action, config) grounded in a specific article or clause.',
      'POST /api/governance/policy-packs/{key}/deploy materialises the templates into GovernancePolicy rows; undeploy removes them.',
      'Runtime-only, Stryda-specific packs (cost governance, agent safety) use the same mechanism.',
      'What these packs are NOT: a control-mapping evidence engine, a gap-analysis tool, or an audit-ready report generator. See the "What we do not claim" list below.',
    ],
    code: 'backend/routes_policy_packs.py · backend/mcp/policy.py',
  },
] as const;

/**
 * Platform capabilities grid. Every tile has a code pointer. Tiles from
 * the old React page that could not be cited were cut and moved to
 * NOT_CLAIMED (sandbox mode; bulk policy apply; toxicity / output
 * validation guardrails; role-based approval flows).
 */
export const capabilities = [
  {
    // routes_registry.py — AI System Registry CRUD + risk_level field.
    id: 'ai-system-registry',
    t: 'AI system registry',
    d: 'Catalog every AI system — workflow, agent, chatbot, model, api, external — with owner, department, and risk level.',
    ref: 'routes_registry.py',
  },
  {
    // routes_risk.py — RiskAssessment rows, risk_level bucketed from score.
    id: 'risk-assessment',
    t: 'Risk assessment',
    d: 'Score AI systems on bias, privacy, operational, and regulatory risk. Scores bucket into low / medium / high / critical.',
    ref: 'routes_risk.py',
  },
  {
    // mcp/audit.py + ledger_verify.py — per-user SHA-256 hash chain,
    // audit writes isolated in their own AsyncSession with a retry queue.
    id: 'audit-trail',
    t: 'Tamper-evident audit trail',
    d: 'Per-user SHA-256 hash chain over every authorisation decision. GET /api/ledger/verify walks the chain and returns the first bad row.',
    ref: 'mcp/audit.py · ledger_verify.py',
  },
  {
    // routes_ledger.py — JSON / CSV export with integrity hash.
    // We do NOT ship framework-branded audit-ready reports.
    id: 'compliance-reports',
    t: 'Ledger export with integrity hash',
    d: 'Export the ledger as JSON or CSV with its integrity hash. Bring your own attestation template — Stryda does not file SOC 2 for you.',
    ref: 'routes_ledger.py · ledger_verify.py',
  },
  {
    // redaction.py — schema-driven; x-sensitive fields + regex pack
    // (PAN / SSN / email / phone / JWT / api-keys). Applied at the
    // audit/ledger boundary, not in the adapter call.
    id: 'runtime-redaction',
    t: 'Audit-boundary redaction',
    d: 'Schema-driven redaction at the audit boundary. Fields marked x-sensitive and matches of a regex pack (PAN, SSN, email, phone, JWT, API keys) are replaced before the ledger write. Adapters still receive raw values.',
    ref: 'redaction.py',
  },
  {
    // tool_grants.py — UserToolGrant with modes allow / require_approval / deny.
    id: 'per-user-tool-grants',
    t: 'Per-user tool grants',
    d: 'Each user has allow / require_approval / deny grants per tool. tools/list hides denied tools and flags approval-gated ones; tools/call re-checks server-side.',
    ref: 'tool_grants.py',
  },
  {
    // routes_byok.py + encryption.py — Fernet-encrypted at rest.
    // UserProviderKey stores provider keys; decrypt at call time.
    id: 'byok-security',
    t: 'BYOK with encrypted storage',
    d: 'Bring your own provider API key. Keys are Fernet-encrypted at rest in UserProviderKey and decrypted only at proxy-call time.',
    ref: 'routes_byok.py · encryption.py',
  },
  {
    // callback_client.py — HTTPS-only, private-IP blocklist, DNS re-resolved
    // at send time, HMAC-SHA256 with timestamp header.
    id: 'signed-callbacks',
    t: 'HMAC-signed callbacks',
    d: 'Outbound callbacks are HTTPS-only against a registered allowlist, with DNS re-resolved against a private-IP blocklist at send time and every body HMAC-SHA256 signed.',
    ref: 'callback_client.py',
  },
  {
    // idempotency.py — IdempotentExecution table, same key replay semantics.
    id: 'idempotent-execution',
    t: 'Idempotent execution',
    d: 'Write tools require an idempotency key. Same key + same args + succeeded replays the stored result; different args → 409.',
    ref: 'idempotency.py',
  },
] as const;

export const cta = {
  headline: 'Put Stryda between your agents and the tools they call.',
  sub:
    'Point your MCP client at Stryda, pick a policy pack, and every call from that moment on is authorised, budgeted, and recorded.',
  primaryCta: { label: 'Get started', href: '/login' },
} as const;

/**
 * Claims the old React /features page made that we cannot cite to
 * shipped code. Kept next to what we do claim so the contract is
 * explicit. Promote up to `features` / `capabilities` only when a code
 * pointer lands.
 */
export const NOT_CLAIMED = [
  // No universal halt endpoint or UI. Policy denial + escalation exist;
  // an emergency "halt all running tools for user X" does not.
  'Kill switches / one-click emergency agent shutdown',
  // Notifier is best-effort; there is no timeout→auto-approve / auto-reject
  // state machine on escalations today. The approver decides; the timeout
  // escalation behaviour on individual policies is the closest real thing.
  'Configurable approval timeouts with auto-approve or auto-reject',
  // Budget caps are run / workflow / account scope. No per-agent or
  // per-team scope ships.
  'Per-agent and per-team budget scopes',
  // No ui.cost-alerts endpoint; alerting is wired through the generic
  // notification service for breaches, not for predictive headroom.
  'Cost alerts before budgets are exceeded',
  // Policy configuration is API-driven. A no-code visual policy builder
  // UI is not shipped.
  'Visual (no-code) policy builder',
  // Cross-system bulk policy apply is not a shipped operation.
  'Bulk apply policies across AI systems',
  // Policy packs are templates. A mapping engine that binds individual
  // controls to your systems and collects evidence against them is not
  // shipped. (User note: no backend code for this.)
  'Automated control mapping with evidence collection (EU AI Act / NIST AI RMF / ISO 42001)',
  // No gap-analysis report against a framework.
  'Framework gap analysis and remediation tracking',
  // No regulatory-deadline tracker.
  'Regulatory deadline tracking',
  // No one-click audit-ready report per framework. Ledger export is JSON/CSV.
  'One-click audit-ready compliance reports per framework',
  // SOC 2-aligned export format is already on the homepage NOT_CLAIMED.
  'SOC 2-aligned audit export format',
  // No sandbox / dry-run mode for policies.
  'Sandbox mode for testing policies before enforcement',
  // Guardrails beyond redaction (toxicity filtering, output validation)
  // are not shipped.
  'Toxicity filtering and output-validation guardrails',
  // Role-based access control is not modelled; per-user tool grants
  // (tool_grants.py) are the real primitive.
  'Role-based approval flows by team or risk level',
  // Live agent introspection / reasoning traces — capture points are
  // Phase 3. Same entry as on the homepage.
  'Live reasoning traces or real-time agent introspection',
] as const;
