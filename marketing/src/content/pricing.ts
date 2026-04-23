/**
 * Structured copy for the /pricing page.
 *
 * Tier ladder (2026-04-23): $79 → $399 → $899 annual / $99 → $499 → $1,129
 * monthly. Three plans + Enterprise contact strip. Compare table + FAQ
 * track the new surface. Numbers sourced from the founder — every claim
 * must still cite a backend file (ledger, attestations, export).
 */

export const meta = {
  title: 'Pricing — Stryda',
  description:
    'MCP-native runtime governance. Three tiers — Starter, Governance, Compliance — plus Enterprise. Metered on tool calls per month and MCP server connections. Annual billing shown.',
} as const;

export const hero = {
  tag: 'Pricing',
  headline: 'Priced',
  headlineAccent: 'for the stage you\'re at.',
  sub:
    'Annual pricing shown. Metered on tool calls per month and MCP server connections — the units that track value for MCP-native teams. Start with Starter while your first agents ship. Move to Governance once you\'re running production. Reach Compliance when a regulator is in the room.',
} as const;

export type Plan = {
  name: 'Starter' | 'Governance' | 'Compliance';
  slug: 'starter' | 'governance' | 'compliance';
  monthlyPrice: number;  // advertised if billed monthly
  annualPrice: number;   // advertised per-month when billed annually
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
    monthlyPrice: 99,
    annualPrice: 79,
    desc:
      'For developers and early-stage teams shipping their first MCP-based agents in production.',
    cta: 'Start free trial',
    ctaNote: '14-day free trial. No credit card required.',
    highlight: false,
    features: [
      '1 MCP server connection',
      '50,000 tool calls / month included',
      '$2 per additional 10,000 tool calls',
      '1 seat',
      'Authorization scopes — define what each agent can and cannot do',
      '30-day audit log retention',
      'Per-run and daily cost caps',
      'Email escalations — pause agent, notify reviewer, resume on decision',
      'CSV export of action log',
      'Community support',
    ],
  },
  {
    name: 'Governance',
    slug: 'governance',
    monthlyPrice: 499,
    annualPrice: 399,
    desc:
      'For AI-native teams running production agents and preparing for enterprise or compliance conversations.',
    cta: 'Get started',
    highlight: true,
    features: [
      'Everything in Starter, plus:',
      'Up to 5 MCP server connections',
      '500,000 tool calls / month included',
      '$1.50 per additional 10,000 tool calls',
      'Up to 10 seats with role-based access',
      'Multi-environment support — dev, staging, production',
      'Authorization scopes with full version history',
      '1-year audit log retention',
      'PDF compliance report — one-click export, integrity hash included',
      'Slack + email escalations with severity routing',
      'Three-layer cost caps — per run, per day, per month',
      'Bring your own API key — Anthropic and OpenAI',
      'Authorization scope certificates',
      'Run Explorer — visualize every step of a single agent run',
      'Standard support (business hours)',
    ],
  },
  {
    name: 'Compliance',
    slug: 'compliance',
    monthlyPrice: 1129,
    annualPrice: 899,
    desc:
      'For regulated industries and teams with legal deadlines. Healthcare, financial services, legal, insurance.',
    cta: 'Get started',
    highlight: false,
    features: [
      'Everything in Governance, plus:',
      'Unlimited MCP server connections',
      '5,000,000 tool calls / month included',
      '$1 per additional 10,000 tool calls',
      'Unlimited seats',
      // backend/compliance_export.py — tarball with ledger + signed JWTs
      // + JWKS snapshot + chain proof + SOC 2 control map.
      'SOC 2-aligned audit export format',
      'Agent identity registry — permanent governance record per agent',
      '3-year audit log retention',
      'Multi-approver escalations — require sign-off from multiple reviewers before agent proceeds',
      'Custom scope templates per industry',
      'Destructive actions can be enabled with mandatory approval',
      'Early access to insurance infrastructure tier',
      'Priority support — 4-hour response SLA',
    ],
  },
];

/**
 * Enterprise — not a Plan, doesn't fit the same shape (custom pricing).
 * Rendered as its own strip below the three-plan grid.
 */
export const enterprise = {
  name: 'Enterprise',
  price: 'Custom pricing',
  desc:
    'For organizations with custom volume, on-prem or VPC deployment, or dedicated support requirements.',
  bullets: [
    'Custom tool call volume and pricing',
    'On-premise and VPC deployment options',
    'Dedicated support and named customer success manager',
    'Custom SLAs and uptime guarantees',
    'Security review and procurement support',
    'Volume discounts and multi-year agreements',
  ],
  cta: 'Contact sales',
  ctaHref: 'mailto:sales@stryda.ai?subject=Enterprise%20inquiry',
} as const;

export type CompareRow = {
  feature: string;
  starter: string;
  governance: string;
  compliance: string;
};

export const compareRows: CompareRow[] = [
  { feature: 'Price (annual)',                starter: '$79/mo',         governance: '$399/mo',               compliance: '$899/mo' },
  { feature: 'MCP server connections',        starter: '1',              governance: '5',                     compliance: 'Unlimited' },
  { feature: 'Tool calls included',           starter: '50K/mo',         governance: '500K/mo',               compliance: '5M/mo' },
  { feature: 'Overage rate',                  starter: '$2 / 10K',       governance: '$1.50 / 10K',           compliance: '$1 / 10K' },
  { feature: 'Seats',                         starter: '1',              governance: '10',                    compliance: 'Unlimited' },
  { feature: 'Audit log retention',           starter: '30 days',        governance: '1 year',                compliance: '3 years' },
  { feature: 'Environments',                  starter: 'Production only', governance: 'Dev, staging, prod',   compliance: 'Dev, staging, prod' },
  { feature: 'Authorization scopes',          starter: '✓',              governance: '✓ with version history', compliance: '✓ with version history' },
  { feature: 'Cost caps',                     starter: 'Per-run, daily', governance: 'Per-run, daily, monthly', compliance: 'Per-run, daily, monthly' },
  { feature: 'Escalations',                   starter: 'Email',          governance: 'Slack + email with severity routing', compliance: 'Multi-approver workflows' },
  { feature: 'PDF compliance report',         starter: '—',              governance: '✓',                     compliance: '✓' },
  { feature: 'SOC 2-aligned export',          starter: '—',              governance: '—',                     compliance: '✓' },
  { feature: 'Agent identity registry',       starter: '—',              governance: '—',                     compliance: '✓' },
  { feature: 'Custom scope templates',        starter: '—',              governance: '—',                     compliance: '✓' },
  { feature: 'Bring your own API key',        starter: '—',              governance: '✓',                     compliance: '✓' },
  { feature: 'Run Explorer',                  starter: '—',              governance: '✓',                     compliance: '✓' },
  { feature: 'Destructive actions with approval', starter: '—',          governance: '—',                     compliance: '✓' },
  { feature: 'Support',                       starter: 'Community',      governance: 'Business hours',        compliance: 'Priority, 4-hour SLA' },
];

export const faq: { q: string; a: string }[] = [
  {
    q: 'What counts as a tool call?',
    a: 'A tool call is any individual action an MCP server performs on behalf of an agent — a function invocation, a resource read, or a tool execution. Every tool call is logged, authorized against your scope, and counted toward your monthly quota. Concretely: one stryda.check_action decision = one tool call. A matched stryda.record_outcome is free. Replayed idempotent calls are free. Denied calls count — you paid to know.',
  },
  {
    q: 'What happens if I exceed my included tool calls?',
    a: "Overages are billed automatically at your plan's per-unit rate. You can set hard caps to prevent overage billing entirely, or get alerts at 80% and 100% of your monthly quota. You won't be auto-upgraded to a higher plan without your consent.",
  },
  {
    q: 'Can I bring my own Anthropic or OpenAI API key?',
    a: "Yes, on Governance and Compliance plans. Stryda routes your agent's LLM calls through your own keys, so costs hit your provider account directly while Stryda handles metering, caps, and audit logging.",
  },
  {
    q: "What's an MCP server connection?",
    a: 'An MCP server connection is a registered Model Context Protocol server that Stryda governs. Each distinct server with its own authorization scope counts as one connection. One server can expose many tools — all of them are covered under a single connection.',
  },
  {
    q: 'Do you offer a free tier?',
    a: 'Starter includes a 14-day free trial with no credit card required. For open-source projects and research use, contact us about free access.',
  },
  {
    q: 'How is this different from workflow automation platforms like Zapier or n8n?',
    a: 'Stryda is purpose-built for the Model Context Protocol (MCP), the emerging standard for AI agent tool use. Unlike workflow platforms, we sit in the authorization path — every tool call is checked against your governance scope before it executes, not after. This is the difference between observability and hard enforcement.',
  },
  {
    q: 'Can I switch plans anytime?',
    a: 'Yes. Upgrades take effect immediately and are prorated. Downgrades take effect at the start of your next billing cycle.',
  },
  {
    q: "What's included in Enterprise?",
    a: 'Everything in Compliance, plus custom deployment options (on-premise or dedicated VPC), custom tool call volume, named customer success management, negotiated SLAs, and procurement/security review support. Pricing depends on scale and deployment needs.',
  },
  {
    q: 'Is my data sold to AI labs or used to train models?',
    a: 'No. Your audit logs, agent actions, and scope definitions are never sold or used for training. See our privacy policy for full details.',
  },
  {
    q: 'Do you support SOC 2 audits?',
    a: 'Yes, on Compliance plans. We provide SOC 2-aligned audit export format, 3-year log retention, and can supply documentation your auditors need to evaluate your agent governance controls. The export bundles the hash-chained ledger, every Ed25519 JWT attestation that covers the range, a JWKS snapshot, a chain-proof document, and the SOC 2 control map (CC3.2/CC6.1/CC6.3/CC7.2/CC7.4). Auditors can re-walk the chain and re-verify every signature offline with openssl + any JWT library.',
  },
];

export const cta = {
  headline: 'Register one MCP client. Govern every tool call that follows.',
  primaryLabel: 'Start free trial',
  primaryHref: '/onboarding',
} as const;
