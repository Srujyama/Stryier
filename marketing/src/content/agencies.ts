/**
 * Structured copy for the Agencies page. Every claim is cross-checked
 * against shipped backend code (see `.claude/STRYDA_HARDENING.md` and
 * the pointers in the comments below) before shipping. If a claim
 * can't be cited, it lives under `NOT_CLAIMED` at the bottom or is
 * explicitly tagged `comingSoon: true` so the UI can mark it.
 *
 * Claim audit (2026-04-19):
 * - Multi-client dashboard / single pane of glass:    NOT SHIPPED. No
 *   routes_agency*, no multi-tenant UI in src/App.tsx. AgencyApplication
 *   (models.py:1741) is only a lead-capture row. → tagged comingSoon.
 * - White-label reports with agency logo branding:   NOT SHIPPED. The
 *   `white_label` string is only a Stripe price (stripe_service.py:34)
 *   and a feature-gate name (feature_gates.py:98, models.py:912). No
 *   logo/branding code in export_engine.py. → tagged comingSoon.
 * - Volume pricing / agency discount:                 Referenced by
 *   pricing tiers in models.py but tier is not yet public-marketed
 *   outside /pricing. Kept as honest "talk to us" CTA.
 * - Application form:                                 REAL. POSTs to
 *   /api/governance/agencies/apply at routes_billing.py:1411. Public,
 *   no auth, writes AgencyApplication row.
 */

export const hero = {
  badge: 'Agency Partner Program · Early Access',
  headline: 'White-label AI governance',
  headlineAccent: 'for your clients.',
  sub:
    'We\'re building the partner program for agencies that offer AI automation services. Apply below to help shape what ships and get early access when the multi-client features land.',
  primaryCta: { label: 'Apply for Early Access', href: '#apply' },
  secondaryCta: { label: 'View Pricing', href: '/pricing' },
  // Only claims that are real or deliberately aspirational-but-flagged.
  // The "40% margin" number from the React page was a marketing claim
  // with no backing data — removed.
  stats: [
    { n: '< 1 day', l: 'to onboard a new client on the core platform' },
    { n: '1 business day', l: 'application review turnaround' },
    { n: 'Early access', l: 'to the partner program' },
  ],
} as const;

/**
 * Four value props. Anything not shipped gets `comingSoon: true` — the
 * component renders a visible "Coming soon" tag rather than implying
 * the feature is live today.
 */
interface ValueProp {
  title: string;
  desc: string;
  comingSoon?: boolean;
}

export const valueProps: readonly ValueProp[] = [
  {
    // NOT SHIPPED — no routes_agency*, no multi-tenant UI in App.tsx.
    // AgencyApplication (models.py:1741) is only a lead-capture row.
    title: 'Multi-Client Dashboard',
    desc:
      'Manage governance for every client from one workspace. Planned for the partner program — today each client is a separate Stryda workspace.',
    comingSoon: true,
  },
  {
    // NOT SHIPPED — `white_label` is a Stripe price string only
    // (stripe_service.py:34); no branding code in export_engine.py.
    title: 'White-Label Reports',
    desc:
      'Compliance and audit exports branded with your agency logo. The export pipeline ships today (JSON/CSV with ledger integrity hashes); the white-label add-on is on the roadmap.',
    comingSoon: true,
  },
  {
    // REAL — governance tier exists in pricing. Pricing page owns the
    // actual numbers; this card stays directional.
    title: 'Volume Pricing',
    desc:
      'Agency-friendly pricing scales with your book of business. Talk to us about your client count and we\'ll size a plan.',
  },
  {
    // REAL — partner-channel support is a human commitment, not a
    // feature. Honest to list, as long as we don't overclaim SLAs.
    title: 'Dedicated Partner Support',
    desc:
      'Direct channel to the Stryda team during early access. Real humans, fast answers — no support-ticket queue for partners.',
  },
];

/**
 * What the partner program looks like end-to-end today.
 */
export const steps = [
  {
    step: '01',
    title: 'Apply',
    desc:
      'Fill out the form below. We review every application within one business day.',
  },
  {
    step: '02',
    title: 'Onboard',
    desc:
      'Get access to the core Stryda workspace and a direct channel to the team. Pilot a client, get governance live on their automations.',
  },
  {
    step: '03',
    title: 'Co-build',
    desc:
      'Shape the multi-client dashboard and white-label features as they ship. Early partners set the roadmap.',
  },
] as const;

/**
 * Honest capability list for the partner program *as it exists today*.
 * Anything here must be backed either by shipped code or by a plain
 * commitment (like "direct support channel" — a human thing, not a
 * feature claim).
 *
 * Items dropped from the React page (with reason):
 * - "Multi-tenant client management"       → comingSoon value prop above.
 * - "White-label audit & compliance reports" → comingSoon value prop.
 * - "Client-level scope isolation"         → implies multi-tenant UI.
 * - "Aggregated risk dashboard"            → implies multi-tenant UI.
 * - "Co-marketing opportunities"           → not a committed program.
 * - "Early access to new features"         → true but vague; covered by step 03.
 * - "Revenue sharing on referrals"         → no referral contract today.
 */
export const capabilities = [
  'Governance tier Stryda workspace',
  'Every tool call validated, budgeted, and audited (the core platform)',
  'Per-user hash-chained ledger, verifiable via GET /api/ledger/verify',
  'HMAC-signed webhook callbacks with SSRF defense',
  'Policy templates you can tune per client workflow',
  'Direct partner support channel',
  'Input into the multi-client dashboard roadmap',
  'Input into the white-label report format',
] as const;

/**
 * The contact form. Endpoint is real:
 *   POST /api/governance/agencies/apply  (backend/routes_billing.py:1411)
 * Public, no auth, writes an AgencyApplication row and (if configured)
 * fires a Slack notification.
 */
export const form = {
  heading: 'Apply to the partner program',
  sub:
    'Tell us about your agency. We read every application and respond within one business day.',
  endpoint: '/api/governance/agencies/apply',
  fallbackMailto: 'partners@stryda.ai',
  platforms: ['Zapier', 'Make', 'n8n', 'Gumloop', 'ElevenLabs', 'Other'],
  successHeading: 'Application received',
  successBody:
    'Thank you for applying to the Stryda Agency Partner Program. We will review your application and get back to you within one business day.',
} as const;

export const finalCta = {
  headline: 'Your clients need governance. You want to offer it.',
  sub:
    'Apply to the early-access partner program. We\'ll get back to you within one business day.',
  primaryCta: { label: 'Apply Now', href: '#apply' },
} as const;

/**
 * Claims the Agencies page DOES NOT make. Kept next to the claims it
 * does make so the contract is explicit. If any of these ships, move
 * it up into `valueProps` with `comingSoon` removed.
 */
export const NOT_CLAIMED = [
  // Would require multi-tenant agency UI and routes (not shipped).
  'Single pane of glass for all client workspaces (today)',
  // Would require branding fields in the export pipeline (not shipped).
  'Agency-logo-branded PDF reports (today)',
  // No referral / affiliate contract exists.
  'Revenue share or referral bounty',
  // No scheduled co-marketing program.
  'Co-marketing commitments',
  // No formal SLA — partner support is a direct channel, not a 4hr SLA.
  'Guaranteed response-time SLA',
] as const;
