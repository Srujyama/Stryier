/**
 * Shared pricing constants for the authenticated app.
 *
 * Duplicated from marketing/src/content/pricing.ts because the Astro
 * marketing site and the Vite SPA are separate packages; importing
 * across them requires a monorepo setup we don't have yet. Keep in
 * sync with that file — every change to the ladder ships here too.
 *
 * 2026-04-23 ladder: $79 / $399 / $899 annual (per month billed yearly);
 * $99 / $499 / $1,129 monthly. Metered on tool calls per month and
 * MCP server connections.
 */

export type PlanKey = 'starter' | 'governance' | 'compliance';

export interface SpaPlan {
  key: PlanKey;
  name: 'Starter' | 'Governance' | 'Compliance';
  monthlyPrice: number;
  annualPrice: number;
  includedToolCalls: number;
  overageCentsPer10k: number;
  mcpConnections: number | 'unlimited';
  seats: number | 'unlimited';
  auditRetentionDays: 30 | 365 | 1095;
  desc: string;
  highlight: boolean;
  features: string[];
  ctaNote?: string;
}

export const SPA_PLANS: SpaPlan[] = [
  {
    key: 'starter',
    name: 'Starter',
    monthlyPrice: 99,
    annualPrice: 79,
    includedToolCalls: 50_000,
    overageCentsPer10k: 200,
    mcpConnections: 1,
    seats: 1,
    auditRetentionDays: 30,
    desc: 'For developers and early-stage teams shipping their first MCP-based agents in production.',
    highlight: false,
    ctaNote: '14-day free trial. No credit card required.',
    features: [
      '1 MCP server connection',
      '50,000 tool calls / month included',
      '$2 per additional 10,000 tool calls',
      '1 seat',
      'Authorization scopes',
      '30-day audit log retention',
      'Per-run and daily cost caps',
      'Email escalations',
      'CSV export of action log',
      'Community support',
    ],
  },
  {
    key: 'governance',
    name: 'Governance',
    monthlyPrice: 499,
    annualPrice: 399,
    includedToolCalls: 500_000,
    overageCentsPer10k: 150,
    mcpConnections: 5,
    seats: 10,
    auditRetentionDays: 365,
    desc: 'For AI-native teams running production agents and preparing for enterprise or compliance conversations.',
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
      'PDF compliance report',
      'Slack + email escalations with severity routing',
      'Three-layer cost caps — per run, per day, per month',
      'Bring your own API key — Anthropic and OpenAI',
      'Authorization scope certificates',
      'Run Explorer',
      'Standard support (business hours)',
    ],
  },
  {
    key: 'compliance',
    name: 'Compliance',
    monthlyPrice: 1129,
    annualPrice: 899,
    includedToolCalls: 5_000_000,
    overageCentsPer10k: 100,
    mcpConnections: 'unlimited',
    seats: 'unlimited',
    auditRetentionDays: 1095,
    desc: 'For regulated industries and teams with legal deadlines. Healthcare, financial services, legal, insurance.',
    highlight: false,
    features: [
      'Everything in Governance, plus:',
      'Unlimited MCP server connections',
      '5,000,000 tool calls / month included',
      '$1 per additional 10,000 tool calls',
      'Unlimited seats',
      'SOC 2-aligned audit export format',
      'Agent identity registry',
      '3-year audit log retention',
      'Multi-approver escalations',
      'Custom scope templates per industry',
      'Destructive actions with mandatory approval',
      'Early access to insurance infrastructure tier',
      'Priority support — 4-hour response SLA',
    ],
  },
];

/** Maximum notification channels each plan can configure. */
export const CHANNEL_LIMITS: Record<PlanKey | 'free', { max: number | 'unlimited'; kinds: 'email_only' | 'any' }> = {
  free: { max: 0, kinds: 'email_only' },
  starter: { max: 1, kinds: 'email_only' },
  governance: { max: 5, kinds: 'any' },
  compliance: { max: 'unlimited', kinds: 'any' },
};
