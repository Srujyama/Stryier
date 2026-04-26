/**
 * Pricing page copy.
 *
 * Voice rules (mirror /landing.ts):
 *  - No internal subsystem names (no "MCP", "JWT", "JSON-RPC", "Ed25519",
 *    "ledger", "pipeline", "attestation", "JWKS", "Argon2id", "SHA-256").
 *    Say "agent", "action check", "policy check", "signed receipt" instead.
 *  - No file paths. Anywhere.
 *  - No buzzwords ("best-in-class", "next-generation", "AI-first",
 *    "industry-leading", "robust", "powerful", "seamless").
 *  - Tier descriptions: one sentence. Features: short noun phrases.
 *  - Metering unit is "tool calls per month" / "actions per month".
 *    Never "connected agents".
 *  - Spare, confident. Linear / Vercel / Stripe — not Zapier.
 *  - Numeric facts (prices, included quantities, seat counts, retention)
 *    are LIVE billing facts. Do not change them.
 */

export const meta = {
  title: 'Pricing — Stryda',
  description:
    'Three plans, plus Enterprise. Metered on tool calls per month. Annual pricing shown.',
} as const;

export const hero = {
  tag: 'Pricing',
  headline: 'Priced',
  headlineAccent: 'for the stage you\'re at.',
  sub:
    'Pay for the actions your agents take. Annual pricing shown. Move up when production catches up to you.',
} as const;

export type Plan = {
  name: 'Starter' | 'Governance' | 'Compliance';
  slug: 'starter' | 'governance' | 'compliance';
  monthlyPrice: number;  // billed monthly
  annualPrice: number;   // per-month, billed annually
  desc: string;          // one sentence
  bestFor: string;       // one-line tag
  cta: string;
  ctaNote?: string;
  highlight?: boolean;
  features: string[];    // short noun phrases
};

export const plans: Plan[] = [
  {
    name: 'Starter',
    slug: 'starter',
    monthlyPrice: 99,
    annualPrice: 79,
    desc:
      'For the first agents you put in front of real users.',
    bestFor: 'Best for solo builders and small teams.',
    cta: 'Start free trial',
    ctaNote: '14-day trial. No card required.',
    highlight: false,
    features: [
      '1 agent connection',
      '50,000 actions per month',
      '$2 per additional 10,000 actions',
      '1 seat',
      'Policies and approval rules',
      'Per-run and daily cost caps',
      '30-day history',
      'CSV export',
    ],
  },
  {
    name: 'Governance',
    slug: 'governance',
    monthlyPrice: 499,
    annualPrice: 399,
    desc:
      'For teams running agents in production every day.',
    bestFor: 'Best for AI-native startups past their first deploy.',
    cta: 'Get started',
    highlight: true,
    features: [
      'Everything in Starter',
      'Up to 5 agent connections',
      '500,000 actions per month',
      '$1.50 per additional 10,000 actions',
      'Up to 10 seats with roles',
      'Dev, staging, and production environments',
      'Slack and email approvals with severity routing',
      'Per-run, daily, and monthly cost caps',
      'Bring your own model keys',
      '1-year history',
      'Signed compliance report',
      'Business-hours support',
    ],
  },
  {
    name: 'Compliance',
    slug: 'compliance',
    monthlyPrice: 1129,
    annualPrice: 899,
    desc:
      'For teams with auditors, regulators, or legal deadlines on the calendar.',
    bestFor: 'Best for healthcare, financial services, legal, and insurance.',
    cta: 'Get started',
    highlight: false,
    features: [
      'Everything in Governance',
      'Unlimited agent connections',
      '5,000,000 actions per month',
      '$1 per additional 10,000 actions',
      'Unlimited seats',
      'Multi-approver sign-off for high-risk actions',
      'Per-agent governance record',
      'Industry policy templates',
      '3-year history',
      'Audit-ready export bundle',
      'Priority support, 4-hour response',
    ],
  },
];

/**
 * Enterprise — custom shape, custom price. Quiet strip below the grid.
 */
export const enterprise = {
  name: 'Enterprise',
  price: 'Talk to us',
  desc:
    'For organizations with custom volume, dedicated deployment, or procurement on the other side of the table.',
  bullets: [
    'Custom action volume and pricing',
    'Single-tenant or in your own cloud',
    'Named customer success contact',
    'Negotiated SLAs and uptime',
    'Security review and procurement support',
    'Multi-year terms',
  ],
  cta: 'Talk to us',
  ctaHref: 'mailto:sales@stryda.ai?subject=Enterprise%20inquiry',
} as const;

export type CompareRow = {
  feature: string;
  starter: string;
  governance: string;
  compliance: string;
};

export const compareRows: CompareRow[] = [
  { feature: 'Price (annual)',                 starter: '$79/mo',          governance: '$399/mo',                   compliance: '$899/mo' },
  { feature: 'Agent connections',              starter: '1',               governance: '5',                         compliance: 'Unlimited' },
  { feature: 'Actions per month',              starter: '50K',             governance: '500K',                      compliance: '5M' },
  { feature: 'Overage',                        starter: '$2 / 10K',        governance: '$1.50 / 10K',               compliance: '$1 / 10K' },
  { feature: 'Seats',                          starter: '1',               governance: '10',                        compliance: 'Unlimited' },
  { feature: 'History',                        starter: '30 days',         governance: '1 year',                    compliance: '3 years' },
  { feature: 'Environments',                   starter: 'Production',      governance: 'Dev, staging, prod',        compliance: 'Dev, staging, prod' },
  { feature: 'Policies',                       starter: '✓',               governance: '✓ with version history',    compliance: '✓ with version history' },
  { feature: 'Cost caps',                      starter: 'Per-run, daily',  governance: 'Per-run, daily, monthly',   compliance: 'Per-run, daily, monthly' },
  { feature: 'Approvals',                      starter: 'Email',           governance: 'Slack and email, routed',   compliance: 'Multi-approver sign-off' },
  { feature: 'Signed compliance report',       starter: '—',               governance: '✓',                         compliance: '✓' },
  { feature: 'Audit-ready export bundle',      starter: '—',               governance: '—',                         compliance: '✓' },
  { feature: 'Per-agent governance record',    starter: '—',               governance: '—',                         compliance: '✓' },
  { feature: 'Industry policy templates',      starter: '—',               governance: '—',                         compliance: '✓' },
  { feature: 'Bring your own model keys',      starter: '—',               governance: '✓',                         compliance: '✓' },
  { feature: 'Run explorer',                   starter: '—',               governance: '✓',                         compliance: '✓' },
  { feature: 'Support',                        starter: 'Community',       governance: 'Business hours',            compliance: 'Priority, 4-hour SLA' },
];

/**
 * FAQ — questions a real buyer asks before they pick a plan. One or two
 * sentences each. No marketing voice; just answer.
 */
export const faq: { q: string; a: string }[] = [
  {
    q: 'What counts as an action?',
    a: 'One action is one decision Stryda is asked to make about one tool call your agent wants to run. Only successful action checks are metered — denied calls, replays, and read-only checks do not count.',
  },
  {
    q: 'Annual or monthly?',
    a: 'Both. Annual pricing is shown by default and lands at the prices above. Monthly billing is available at $99 / $499 / $1,129.',
  },
  {
    q: 'Can we self-host?',
    a: 'Single-tenant and bring-your-own-cloud deployments are available on Enterprise. The standard plans are hosted by us.',
  },
  {
    q: 'Do you take our model keys?',
    a: 'No. You bring your own keys for Anthropic, OpenAI, and any other model provider. We never hold or proxy them.',
  },
  {
    q: 'What happens at the cap?',
    a: 'You stay running. Overages bill at your plan\'s per-unit rate. You can set a hard cap to stop at the included quota, or alerts at 80% and 100%. We do not auto-upgrade your plan.',
  },
  {
    q: 'How is this different from a logging tool?',
    a: 'A logging tool tells you what happened. Stryda decides what is allowed to happen — every action is checked against your policies before it runs, and only the ones that pass reach the system on the other side.',
  },
  {
    q: 'Can I switch plans?',
    a: 'Yes. Upgrades take effect immediately and are prorated. Downgrades take effect at the start of the next billing cycle.',
  },
];

/**
 * Final CTA. One sentence. One button. Matches the homepage shape.
 */
export const cta = {
  headline: 'Bring your agents. Bring your policies. Stryda handles the receipts.',
  primaryLabel: 'Request access',
  primaryHref: '/request-access',
  secondaryLabel: 'Talk to us',
  secondaryHref: 'mailto:sales@stryda.ai?subject=Pricing%20inquiry',
} as const;

/**
 * Footnote shown beneath the plan grid. Honesty about what is metered.
 */
export const meteringNote =
  'Only successful action checks are metered. Denied calls, replays, and read-only checks are free.';
