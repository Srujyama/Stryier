/**
 * Homepage copy.
 *
 * Voice rules:
 *  - No internal subsystem names (no "MCP", "JWT", "JSON-RPC", "Ed25519",
 *    "ledger", "pipeline", "attestation", "JWKS", "Argon2id").
 *  - No file paths. Anywhere. Ever. Not in tooltips, not in monospace.
 *  - Verbs come from the buyer's world: "stop", "approve", "prove",
 *    "trace", "ship". Not from ours: "validate", "audit", "attest".
 *  - Headlines are sentences, with a period.
 *  - Every section has one job. If it has two, it's two sections.
 *
 * The technical detail buyers occasionally want lives at /platform. The
 * homepage does not earn its right to that detail; it earns the right
 * to the click.
 */

export const hero = {
  // The category claim. Read it once and you know what aisle we're in.
  headline: 'The accountability layer for AI agents.',
  // One sentence. Three beats: before, during, after.
  sub:
    'Stryda governs every action your AI agents take — before they happen, while they happen, and forever after.',
  primaryCta: { label: 'Request access', href: '/onboarding' },
  // One CTA per page is the rule. Secondary exists only to give the
  // engineering reader an honest shortcut to detail.
  secondaryCta: { label: 'See the platform', href: '/platform' },
} as const;

export const trustBar = {
  // No fabricated company logos — see the no-fake-data rule. The strip
  // names the AI tools we work with; that is true, public, and verifiable.
  label: 'Built for the agents already in production',
  partners: ['Claude', 'Cursor', 'OpenAI', 'Anthropic'],
} as const;

/**
 * Three Pillars — the entire product, told three ways.
 *
 * Each pillar is a verb the buyer already uses. Each body is one sentence.
 * Each "snippet" is a stylised, sanitised line that hints at the shape
 * without naming any protocol or path. The snippet's job is mood, not
 * documentation; documentation is at /platform.
 */
export const pillars = [
  {
    id: 'govern',
    eyebrow: 'Govern',
    title: 'Stop bad actions before they happen.',
    body:
      'Every agent action runs through the policies you set. High-value moves wait for a human. Anything outside the lines never reaches the system on the other side.',
    snippet: 'action: refund   amount: $4,200\n→ review_required · waiting on @finance',
    href: '/platform#govern',
    cta: 'How approvals work',
  },
  {
    id: 'verify',
    eyebrow: 'Verify',
    title: 'Prove what your agents did.',
    body:
      'Every decision becomes a permanent receipt — signed, timestamped, and impossible to quietly edit. Your auditors verify the receipts themselves; you do not have to be trusted.',
    snippet: 'receipt #0a4f… · signed · chain-verified ✓\nissued 14:02:17 — exported to your auditor',
    href: '/platform#verify',
    cta: 'How proof works',
  },
  {
    id: 'connect',
    eyebrow: 'Connect',
    title: 'Works with the agents you already run.',
    body:
      'Drop Stryda in front of Claude, Cursor, or any agent that speaks the open standard. Bring your own keys; we never hold them. No rewrites, no proprietary SDK to adopt.',
    snippet: 'connected · 3 agents · 2 hosts\nno code change · keys stay yours',
    href: '/platform#connect',
    cta: 'How it connects',
  },
] as const;

/**
 * Why this exists. One narrative beat, one number, no testimonial we
 * cannot back up. When a real customer story lands, replace the body
 * verbatim — the section shape stays the same.
 */
export const story = {
  eyebrow: 'Why we built it',
  // A real failure pattern, written as a story not a feature list.
  // Source pattern: dollarImpact.rows in the previous landing copy.
  quote:
    '“An agent issued a $12,400 refund nobody on the team could explain. The logs said it was authorized. The logs were the only authority.”',
  attribution: '— what kept us up at night',
  // A truthful claim about the system. The footnote keeps it honest.
  metric: {
    n: '0',
    label: 'unaudited agent actions, by design',
    footnote: 'When Stryda sits in the path. Every decision lands on the chain or it does not happen.',
  },
  cta: { label: 'Read the platform brief', href: '/platform' },
} as const;

/**
 * Final CTA. One sentence. One button. Black field.
 */
export const finalCta = {
  // One sentence the buyer can read aloud without flinching.
  line: 'Bring your agents. Bring your policies. Stryda handles the receipts.',
  primary: { label: 'Request access', href: '/onboarding' },
  // Quiet escape hatch for the engineering reader.
  secondary: { label: 'Read the platform brief', href: '/platform' },
} as const;
