/**
 * Structured copy for the /pricing page. Ported from the React
 * PricingPage (src/pages/landing/PricingPage.tsx) during A2 migration.
 * Keeping the plan data, compare rows, and FAQ in one module so the
 * Astro page template stays declarative.
 */

export const meta = {
  title: 'Pricing — Stryda',
  description:
    'Three tiers — Starter, Governance, Compliance. Start free, scale as your agents do. Annual billing saves 20%.',
} as const;

export const hero = {
  tag: 'Pricing',
  headline: 'Priced',
  headlineAccent: 'for the stage you\'re at.',
  sub: 'Start on Starter while your first agents ship. Move to Governance when the first enterprise deal asks for an audit trail. Reach Compliance when a regulator is in the room.',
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
    desc: 'For founders shipping their first agents and agencies onboarding their first governed workflows.',
    cta: 'Start free trial',
    ctaNote: '14-day free trial. No credit card required.',
    highlight: false,
    features: [
      '5 connected agents',
      'Authorization scopes — define what each agent can and cannot do',
      '30-day audit log',
      'Email escalations — pause agent, notify reviewer, resume on decision',
      'Per-run and daily cost caps',
      'CSV export of action log',
      '1 team member',
    ],
  },
  {
    name: 'Governance',
    slug: 'governance',
    monthlyPrice: 199,
    annualPrice: 159,
    desc: 'For teams closing enterprise deals and managing active client deployments.',
    cta: 'Get started',
    highlight: true,
    features: [
      'Unlimited connected agents',
      'Authorization scopes with full version history',
      '1-year audit log retention',
      'PDF compliance report — one-click export, integrity hash included',
      'Slack + email escalations with severity routing',
      'Three-layer cost caps — per run, per day, per month',
      'Bring your own API key — Anthropic and OpenAI',
      'Authorization scope certificates',
      'Up to 10 team members with role-based access',
      'Run Explorer — visualize every step of a single agent run',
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
      'SOC 2-aligned audit export format',
      'Agent identity registry — permanent governance record per agent',
      '3-year audit log retention',
      'Multi-approver escalations — require sign-off from multiple reviewers before agent proceeds',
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
  { feature: 'Connected agents', starter: '5', governance: 'Unlimited', compliance: 'Unlimited' },
  { feature: 'Authorization scopes', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'Audit log retention', starter: '30 days', governance: '1 year', compliance: '3 years' },
  { feature: 'PDF compliance export', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Slack escalations', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Email escalations', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'Cost caps', starter: 'Basic', governance: 'Full', compliance: 'Full' },
  { feature: 'Bring your own API key', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Scope certificates', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Team members', starter: '1', governance: '10', compliance: 'Unlimited' },
  { feature: 'SOC 2-aligned export', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Agent identity registry', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Multi-approver escalations', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Priority support', starter: '—', governance: '—', compliance: '✓' },
];

export const faq: { q: string; a: string }[] = [
  {
    q: 'What counts as a connected agent?',
    a: 'A connected agent is any AI workflow you have registered in Stryda — a Zapier Zap, an n8n workflow, a Make scenario, or a custom webhook integration. Each unique workflow counts as one agent regardless of how many times it runs.',
  },
  {
    q: 'Do I need to rebuild my existing workflows?',
    a: 'No. You add a single webhook step to your existing Zapier, n8n, or Make workflow that calls Stryda before executing any action. Setup takes under 10 minutes per workflow and nothing else changes.',
  },
  {
    q: 'What happens when an agent hits its cost cap?',
    a: 'The agent pauses automatically and your designated reviewer gets notified via email or Slack. They can approve the run to continue or reject it to terminate. Nothing executes without a decision.',
  },
  {
    q: 'What is an authorization scope?',
    a: 'A scope is the rulebook for a specific agent. You define which actions it can take automatically, which require a human to approve first, and which are permanently blocked. If an agent tries to take an action outside its scope, Stryda blocks it before it executes and logs the attempt.',
  },
  {
    q: 'Can I export my audit log for a compliance review?',
    a: 'Yes. On Governance and Compliance plans you can generate a PDF compliance report for any date range and any set of agents with one click. The report includes an integrity hash so recipients can verify it has not been tampered with.',
  },
  {
    q: 'What is the difference between Governance and Compliance?',
    a: 'Governance is designed for agencies and startups who need audit trails and escalation workflows. Compliance is designed for regulated industries — healthcare, financial services, legal — that have specific retention requirements, need SOC 2-aligned documentation, and require multi-approver workflows for high-stakes actions.',
  },
  {
    q: 'Can I change plans later?',
    a: 'Yes. You can upgrade or downgrade at any time. Upgrades take effect immediately. Downgrades take effect at the next billing cycle.',
  },
];

export const cta = {
  headline: 'Ship one more agent this week. Don\'t ship one more incident.',
  primaryLabel: 'Start free trial',
  primaryHref: '/onboarding',
} as const;
