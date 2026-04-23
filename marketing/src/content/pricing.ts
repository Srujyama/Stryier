/**
 * Structured copy for the /pricing page. Ported from the React
 * PricingPage (src/pages/landing/PricingPage.tsx) during A2 migration.
 * Keeping the plan data, compare rows, and FAQ in one module so the
 * Astro page template stays declarative.
 */

export const meta = {
  title: 'Pricing — Stryda',
  description:
    'MCP-native runtime governance. Three tiers — Starter, Governance, Compliance. Metered on tool calls per month and MCP server connections. Annual billing saves 20%.',
} as const;

export const hero = {
  tag: 'Pricing',
  headline: 'Priced',
  headlineAccent: 'for the stage you\'re at.',
  sub: 'Metered on tool calls/month and MCP server connections — the units that actually track value for MCP-native teams. Start on Starter while your first agents ship. Move to Governance when the first enterprise deal asks for an audit trail. Reach Compliance when a regulator is in the room.',
} as const;

export type Plan = {
  name: 'Starter' | 'Governance' | 'Compliance';
  slug: 'starter' | 'governance' | 'compliance';
  monthlyPrice: number;
  annualPrice: number;
  desc: string;
  cta: string;
  ctaNote?: string;
  highlight?: boolean;
  features: string[];
};

export const plans: Plan[] = [
  {
    name: 'Starter',
    slug: 'starter',
    monthlyPrice: 49,
    annualPrice: 39,
    desc: 'For founders shipping their first MCP-native agents.',
    cta: 'Start free trial',
    ctaNote: '14-day free trial. No credit card required.',
    highlight: false,
    features: [
      '10,000 tool calls / month',
      '2 MCP server connections',
      'Authorization scopes — allow / require_approval / deny per tool',
      '30-day hash-chained audit log',
      'Public ledger verify endpoint + Ed25519 attestations',
      'Email escalations — pause, notify, resume on decision',
      'Per-call and daily cost caps',
      'CSV export of action log',
      '1 team member',
    ],
  },
  {
    name: 'Governance',
    slug: 'governance',
    monthlyPrice: 199,
    annualPrice: 159,
    desc: 'For MCP-native teams closing enterprise deals and running agents in production.',
    cta: 'Get started',
    highlight: true,
    features: [
      '250,000 tool calls / month (overage billed per 10k)',
      'Unlimited MCP server connections',
      'Authorization scopes with full version history',
      '1-year hash-chained audit log retention',
      'PDF compliance report — one-click export, integrity hash included',
      'Slack + email escalations with severity routing',
      'Three-layer cost caps — per call, per day, per month',
      'Bring your own API key — Anthropic, OpenAI, any host',
      'Authorization scope certificates',
      'Up to 10 team members with role-based access',
      'Run Explorer — visualize every step of a single tool call',
    ],
  },
  {
    name: 'Compliance',
    slug: 'compliance',
    monthlyPrice: 499,
    annualPrice: 399,
    desc: 'For regulated industries and teams with legal deadlines. Healthcare, financial services, legal, insurance.',
    cta: 'Get started',
    highlight: false,
    features: [
      'Everything in Governance',
      '1M+ tool calls / month (volume pricing)',
      'Unlimited MCP server connections',
      // backend/compliance_export.py — tarball with ledger + signed JWTs
      // + JWKS snapshot + chain proof + SOC 2 control map.
      'Offline-verifiable audit export — SOC 2 evidence bundle',
      'Agent identity registry — permanent governance record per MCP client',
      '3-year hash-chained audit log retention',
      'Multi-approver escalations — sign-off from multiple reviewers before agent proceeds',
      'Unlimited team members',
      'Priority support — 4-hour response SLA',
      'Early access to insurance infrastructure tier',
      'Custom scope templates per industry',
      'Destructive actions can be enabled with mandatory approval',
    ],
  },
];

export type CompareRow = {
  feature: string;
  starter: string;
  governance: string;
  compliance: string;
};

export const compareRows: CompareRow[] = [
  { feature: 'Tool calls / month', starter: '10,000', governance: '250,000', compliance: '1M+' },
  { feature: 'MCP server connections', starter: '2', governance: 'Unlimited', compliance: 'Unlimited' },
  { feature: 'Authorization scopes', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'Hash-chained audit log retention', starter: '30 days', governance: '1 year', compliance: '3 years' },
  { feature: 'Public ledger verify endpoint', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'Ed25519 attestations', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'PDF compliance export', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Slack escalations', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Email escalations', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'Cost caps', starter: 'Basic', governance: 'Full', compliance: 'Full' },
  { feature: 'Bring your own API key', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Scope certificates', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Team members', starter: '1', governance: '10', compliance: 'Unlimited' },
  { feature: 'Offline-verifiable audit export (SOC 2 evidence)', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Agent identity registry', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Multi-approver escalations', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Priority support', starter: '—', governance: '—', compliance: '✓' },
];

export const faq: { q: string; a: string }[] = [
  {
    q: 'What counts as a tool call?',
    a: 'One stryda.check_action decision counts as one tool call. A matched stryda.record_outcome for the same attestation is free (it\'s the write-back of the outcome your host already executed). Replayed idempotent calls (same key, same args) are free. Denied calls still count — you paid to know.',
  },
  {
    q: 'What is an MCP server connection?',
    a: 'An MCP client you register in Stryda — typically one per agent host. Claude Desktop on your laptop is one connection. A production Python agent is another. Each MCP server connection gets its own bearer token and can be rotated or revoked independently.',
  },
  {
    q: 'I\'m not using MCP yet — can I still use Stryda?',
    a: 'Yes, via the webhook compatibility layer. Non-MCP orchestrators POST to /api/governance/webhook/ingest and the request is routed through the same pipeline. Our pricing and positioning assume MCP-native — the webhook path exists for retrofits, not as the primary flow.',
  },
  {
    q: 'What happens when an agent hits its cost cap?',
    a: 'The pipeline reserves the estimated cost before the adapter runs (reserve-then-settle under BEGIN IMMEDIATE). If the reservation would exceed the cap, stryda.check_action returns decision=deny with reason=budget_exceeded. Your host never executes. Approvers can raise the cap or approve a specific escalation from Slack or email.',
  },
  {
    q: 'What is an authorization scope?',
    a: 'A scope is the rulebook for a specific MCP client. You define which tools it can call automatically, which require a human to approve, and which are permanently denied. If an agent tries to call a tool outside its scope, Stryda records the decision and returns deny before the host executes.',
  },
  {
    q: 'Can I export my audit log for a compliance review?',
    a: 'Yes. Starter ships CSV. Governance adds PDF compliance reports with integrity hash. Compliance adds the offline-verifiable audit export — a tarball bundling the hash-chained ledger, every matching Ed25519 JWT attestation, a JWKS snapshot scoped to the keys that signed the range, a chain-proof document, and (optionally) a SOC 2 evidence map against CC3.2/CC6.1/CC6.3/CC7.2/CC7.4. Your auditor can re-walk the chain and re-verify every signature offline with openssl + any JWT library. See backend/compliance_export.py.',
  },
  {
    q: 'Can I change plans later?',
    a: 'Yes. You can upgrade or downgrade at any time. Upgrades take effect immediately. Downgrades take effect at the next billing cycle.',
  },
];

export const cta = {
  headline: 'Register one MCP client. Govern every tool call that follows.',
  primaryLabel: 'Start free trial',
  primaryHref: '/onboarding',
} as const;
