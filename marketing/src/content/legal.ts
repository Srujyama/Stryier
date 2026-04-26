/**
 * /terms and /privacy — pre-launch placeholder copy.
 *
 * IMPORTANT FOR FUTURE EDITORS:
 *  This file is intentionally NOT a finished terms-of-service or
 *  privacy policy. It is honest scaffolding so the marketing site can
 *  link `/terms` and `/privacy` from the footer (which the Stripe
 *  checkout flow and most browser heuristics expect to exist) without
 *  shipping made-up legal text.
 *
 *  Before we accept a paying customer, both documents MUST be reviewed
 *  by counsel. Until then, every page renders a banner that says so.
 *
 * Voice rules (mirrored from landing.ts):
 *  - No internal subsystem names. No file paths.
 *  - Plain language. Short paragraphs.
 *  - Honest about what is not yet final.
 *
 * Entity facts (load-bearing — change in lockstep with the C-corp record):
 *  - Stryda Inc., Delaware C-corp.
 *  - Operating address withheld until counsel review.
 *  - Notices to legal@stryda.ai.
 */

export const entity = {
  name: 'Stryda Inc.',
  jurisdiction: 'Delaware',
  legalEmail: 'legal@stryda.ai',
  privacyEmail: 'privacy@stryda.ai',
  // Effective date is set the day each document is ratified by counsel.
  // Until then, both pages render "Draft — pending counsel review".
  effectiveDate: null as string | null,
} as const;

export const draftBanner = {
  title: 'Draft — pending counsel review.',
  body:
    'This page is published as a placeholder so the rest of the site can link to it. It is not the final agreement. The final, counsel-reviewed version will be posted here before we accept the first paying customer.',
} as const;

/* ───────────────────────────────────────────────────────────────────────
 * /terms
 * ─────────────────────────────────────────────────────────────────────── */

export const termsMeta = {
  title: 'Terms — Stryda',
  description:
    'Pre-launch terms of service for Stryda Inc., a Delaware corporation. Counsel review pending.',
} as const;

export const termsHero = {
  eyebrow: 'Legal',
  headline: 'Terms of service.',
  sub:
    'Plain-English scaffolding for the agreement between Stryda Inc. and the people who use the service. The final version will replace this page; the structure below is a faithful preview of the sections it will cover.',
} as const;

export const termsSections: { id: string; title: string; body: string[] }[] = [
  {
    id: 'who-we-are',
    title: 'Who we are.',
    body: [
      'Stryda is operated by Stryda Inc., a Delaware corporation. When this page says "we," "us," or "Stryda," it means Stryda Inc.',
      'When this page says "you," it means the person or company that signs up for, accesses, or uses the service.',
    ],
  },
  {
    id: 'the-service',
    title: 'What the service does.',
    body: [
      'Stryda sits between an AI agent and the tools that agent calls. Before each tool call, the agent asks Stryda whether the call is allowed. Stryda answers allow, deny, or escalate, and returns a signed receipt for the decision.',
      'Stryda does not execute the tool itself. Your code, or the platform you are using, runs the actual call. Stryda only governs the decision and records the receipt.',
    ],
  },
  {
    id: 'your-account',
    title: 'Your account.',
    body: [
      'You are responsible for the credentials used to sign in to your account, including any keys that authorize an agent to call Stryda on your behalf.',
      'You agree to give us accurate sign-up information and to keep it current.',
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable use.',
    body: [
      'Do not use Stryda to do things that are illegal where you are or where the affected systems are. Do not use it to attack, defraud, or harass anyone. Do not try to break, probe, or evade the service in ways that affect other customers.',
    ],
  },
  {
    id: 'fees',
    title: 'Fees and billing.',
    body: [
      'Paid plans are billed monthly or annually as listed on the pricing page. You can switch plans at any time; upgrades take effect immediately and are prorated, downgrades take effect at the start of the next billing cycle.',
      'Overage charges, where applicable, are billed at your plan\'s per-unit rate. We will not auto-upgrade your plan without your action.',
    ],
  },
  {
    id: 'data',
    title: 'Your data.',
    body: [
      'You own the data you send to Stryda. We use it to provide the service, to improve the service, and to comply with the law.',
      'See the privacy policy for what we collect, how long we keep it, and how to ask for a copy or deletion.',
    ],
  },
  {
    id: 'availability',
    title: 'Service availability.',
    body: [
      'We work hard to keep Stryda online. We do not promise zero downtime. The service is provided "as is" without warranties beyond what the law requires us to give. The final agreement will set out the specific limits.',
    ],
  },
  {
    id: 'termination',
    title: 'Ending the agreement.',
    body: [
      'You can close your account at any time. We can suspend or close an account that is being used in a way that violates these terms or that puts other customers at risk. Where the situation allows, we will tell you first.',
    ],
  },
  {
    id: 'changes',
    title: 'Changes to these terms.',
    body: [
      'We will post material changes to this page and update the effective date. If a change affects how we charge you, we will let you know in advance.',
    ],
  },
  {
    id: 'contact',
    title: 'How to reach us.',
    body: [
      'Legal notices and questions about these terms: legal@stryda.ai.',
    ],
  },
];

/* ───────────────────────────────────────────────────────────────────────
 * /privacy
 * ─────────────────────────────────────────────────────────────────────── */

export const privacyMeta = {
  title: 'Privacy — Stryda',
  description:
    'Pre-launch privacy policy for Stryda Inc., a Delaware corporation. Counsel review pending.',
} as const;

export const privacyHero = {
  eyebrow: 'Privacy',
  headline: 'What we collect, why, and what we do with it.',
  sub:
    'Plain-English scaffolding for the privacy practices that govern Stryda. The final version will replace this page; the categories below are a faithful preview of what it will cover.',
} as const;

export const privacySections: { id: string; title: string; body: string[] }[] = [
  {
    id: 'who-this-applies-to',
    title: 'Who this applies to.',
    body: [
      'This policy explains how Stryda Inc. handles personal information for people who visit the marketing site, sign up for an account, or use the service.',
      'If your company uses Stryda to govern its agents, your company decides what data those agents send to Stryda. We act on that data on your company\'s behalf.',
    ],
  },
  {
    id: 'what-we-collect',
    title: 'What we collect.',
    body: [
      'Account information you give us when you sign up: name, email, the company you work for. Billing information, when you start a paid plan, is handled by Stripe — we never see your full card number.',
      'Service data: the actions your agents ask us to govern, the policies you write, the decisions we return, and the receipts we sign. We keep this for the retention window listed on the pricing page.',
      'Operational telemetry: errors, performance counters, and the kind of routine logs needed to keep the service running. We try to minimize what is collected.',
    ],
  },
  {
    id: 'what-we-do-with-it',
    title: 'What we do with it.',
    body: [
      'Run the service. Bill you for it. Keep it secure. Let you export your own data when you ask. Comply with the law when we have to.',
    ],
  },
  {
    id: 'what-we-do-not-do',
    title: 'What we do not do.',
    body: [
      'We do not sell your data.',
      'We do not hold your model provider keys (Anthropic, OpenAI, Google, or any other). Your platform executes the actual provider call; we only see the governance decision.',
      'We do not use your service data to train models for other customers.',
    ],
  },
  {
    id: 'who-we-share-with',
    title: 'Who we share data with.',
    body: [
      'Vendors that help us run the service — cloud hosting, payment processing, error monitoring. We use vendors with appropriate data agreements and only share what they need to do their job.',
      'Authorities, when we are legally required to. Where the law allows, we will let you know first.',
    ],
  },
  {
    id: 'your-rights',
    title: 'Your rights.',
    body: [
      'You can ask for a copy of the personal information we hold about you, ask us to correct it, or ask us to delete it. Some service data has a minimum retention period (for example, audit receipts) — we will tell you when that applies.',
      'Email privacy@stryda.ai to make a request. We respond within thirty days.',
    ],
  },
  {
    id: 'security',
    title: 'How we protect data.',
    body: [
      'Encryption in transit and at rest, role-based access for our team, multi-factor authentication for staff who can reach customer data. The security page has more detail.',
    ],
  },
  {
    id: 'children',
    title: 'Children.',
    body: [
      'Stryda is not for anyone under sixteen. We do not knowingly collect personal information from children.',
    ],
  },
  {
    id: 'changes',
    title: 'Changes to this policy.',
    body: [
      'We will post material changes to this page and update the effective date. Where the change is significant, we will tell you in the product or by email.',
    ],
  },
  {
    id: 'contact',
    title: 'How to reach us.',
    body: [
      'Privacy questions and rights requests: privacy@stryda.ai.',
    ],
  },
];
