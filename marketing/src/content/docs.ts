/**
 * /docs — single-page developer reference. The product surface is small
 * (two governance tools + a signed receipt), so the docs page is small.
 *
 * Voice rules (mirrored from landing.ts):
 *  - No internal subsystem names (no "MCP", "JWT", "JSON-RPC", "Ed25519",
 *    "ledger", "pipeline", "JWKS", "Argon2id"). Say "agent", "action check",
 *    "policy check", "signed receipt", "verifier".
 *  - No file paths anywhere.
 *  - No buzzwords. Spare, confident.
 *  - Sentences end with periods. One CTA verb per CTA.
 */

export const meta = {
  title: 'Docs — Stryda',
  description:
    'How to put an agent under Stryda in five minutes. The two calls, the signed receipt, and the verifier.',
} as const;

export const hero = {
  eyebrow: 'Docs',
  headline: 'Govern your first agent in five minutes.',
  sub:
    'Two calls in front of every tool your agent runs. Allow, deny, or escalate. A signed receipt for every decision.',
  primaryCta: { label: 'Sign up', href: '/signup' },
  secondaryCta: { label: 'See pricing', href: '/pricing' },
} as const;

/**
 * The five steps. Lifted from the live onboarding flow so this stays in
 * sync with what a brand-new account actually walks through.
 */
export const steps: { n: number; title: string; body: string }[] = [
  {
    n: 1,
    title: 'Sign up.',
    body:
      'Create an account. You land on a dashboard that is honestly empty — no fake history, no seeded runs.',
  },
  {
    n: 2,
    title: 'Connect an agent.',
    body:
      'Generate a token for the agent you want to govern. Drop it into your agent\'s config. Stryda now sits in front of every tool the agent calls.',
  },
  {
    n: 3,
    title: 'Write a policy.',
    body:
      'Pick the actions the agent is allowed to take and the limits it has to stay inside. Start permissive; tighten after a day of watching real decisions.',
  },
  {
    n: 4,
    title: 'Ask before you act.',
    body:
      'Before the agent runs a tool, it asks Stryda. The answer is allow, deny, or escalate. The answer comes back with a signed receipt your auditor can verify offline.',
  },
  {
    n: 5,
    title: 'Record the outcome.',
    body:
      'After the tool runs, the agent reports back what happened. Costs settle, the receipt is sealed into the chain, and the next decision picks up exactly where this one left off.',
  },
];

/**
 * The two calls. We are deliberate about not showing transport-level
 * jargon here — the SDK page on GitHub has wire format. This page
 * explains what each call is for.
 */
export const calls: { name: string; one_liner: string; body: string }[] = [
  {
    name: 'check_action',
    one_liner: 'The agent asks Stryda whether a tool call is allowed.',
    body:
      'Send the action your agent wants to take, the arguments, and the cost it expects to spend. Stryda checks it against your policies and budget, then returns allow, deny, or escalate. Allowed calls come back with a signed receipt; denied calls come back with the policy that blocked them.',
  },
  {
    name: 'record_outcome',
    one_liner: 'The agent reports back what actually happened.',
    body:
      'After the tool runs, send the outcome — success, failure, real cost spent, anything the receipt should remember. Stryda settles the budget, seals the entry, and moves on. Skipping this step is fine for read-only calls; for anything that spends money or changes state, do not skip it.',
  },
];

/**
 * Concept glossary — short, accurate, no jargon. Used to ground the
 * vocabulary so the rest of the page can use these words without
 * defining them inline.
 */
export const concepts: { term: string; def: string }[] = [
  {
    term: 'Action',
    def:
      'One thing your agent wants to do — refund a charge, send an email, write a row. Each action is checked once and recorded once.',
  },
  {
    term: 'Policy',
    def:
      'A rule about what an agent is allowed to do, when, and within what limit. Policies layer on top of each other; the strictest one wins.',
  },
  {
    term: 'Scope',
    def:
      'The set of action types an agent is allowed to attempt at all. A scope is the floor; policies are the ceiling.',
  },
  {
    term: 'Escalation',
    def:
      'A pause. The action does not run until a human approves it. The agent gets the answer back through the same call it asked with.',
  },
  {
    term: 'Receipt',
    def:
      'A short, signed record of one decision. Verifiable offline by anyone who has the public key. Linked to the receipt before it.',
  },
  {
    term: 'Verifier',
    def:
      'A tiny program that reads a stack of receipts and confirms the chain is intact. Runs in your CI; takes seconds.',
  },
];

/**
 * SDKs / integrations. Real packages that exist in this repo today.
 * If a package goes away, this list goes away — do not list intentions.
 */
export const sdks: { name: string; lang: string; href: string; body: string }[] = [
  {
    name: 'Python SDK',
    lang: 'Python',
    href: 'https://github.com/stryda-ai/stryda',
    body:
      'A thin client. Two methods: check the action, record the outcome. No background threads, no surprise dependencies.',
  },
  {
    name: 'TypeScript SDK',
    lang: 'TypeScript',
    href: 'https://github.com/stryda-ai/stryda',
    body:
      'Same shape as the Python SDK. Works in Node, Bun, and Deno. The verifier is pure-JS — no native modules.',
  },
  {
    name: 'LangChain adapter',
    lang: 'Python',
    href: 'https://github.com/stryda-ai/stryda',
    body:
      'Wrap any tool you already pass to an agent. The wrapper handles the check before and the record after. About three lines of wiring.',
  },
  {
    name: 'LangGraph adapter',
    lang: 'Python',
    href: 'https://github.com/stryda-ai/stryda',
    body:
      'A node you drop between the model and the tool executor. Allow goes through; deny routes back to the model with the policy reason; escalate halts the graph.',
  },
];

export const cta = {
  headline: 'You have everything you need.',
  primaryLabel: 'Sign up',
  primaryHref: '/signup',
  secondaryLabel: 'See pricing',
  secondaryHref: '/pricing',
} as const;
