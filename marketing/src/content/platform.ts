/**
 * /platform page copy.
 *
 * Voice rules (mirrored from landing.ts — same register, denser body):
 *  - No internal subsystem names. The reader of /platform is an engineer
 *    but they are still a buyer; they do not need to know the protocol
 *    nouns. Forbidden on this page: "MCP", "JSON-RPC", "JWT", "Ed25519",
 *    "JWKS", "Argon2id", "SHA-256", "BEGIN IMMEDIATE", "Draft 2020-12",
 *    "additionalProperties", "Fernet". Translate every one of those into
 *    the buyer's vocabulary: "the action check", "signed receipt",
 *    "permanent record", "approval", etc.
 *  - No file paths. Anywhere. Not in tooltips, not in monospace, not in
 *    cite fields. Code-comment file paths inside this .ts file (for the
 *    next editor) are fine — those don't render to the browser.
 *  - No buzzwords. No "AI safety", no "responsible AI", no "ethics", no
 *    "next-generation", no "best-in-class". This is engineering copy.
 *  - Headlines are sentences with periods. Eyebrows can be fragments.
 *  - Three pillars only — Govern, Verify, Connect. Same as the homepage.
 *  - When in doubt: would a senior engineer at a YC company recognise
 *    the word? If yes, use it. If not, rephrase.
 *
 * The homepage earns the click. /platform earns the meeting.
 */

export const meta = {
  // Browser title + open-graph. Keep the same shape as the homepage so a
  // reader who lands here from a forwarded link sees the same product.
  title: 'The platform · Stryda',
  description:
    'How Stryda governs, verifies, and connects to the AI agents you already run in production.',
} as const;

export const hero = {
  eyebrow: 'The platform',
  // One sentence. Plain register. The reader is an engineer; they want
  // to know what the system does, not how brave it is.
  headline:
    'A single path between every AI agent and every action it tries to take.',
  // One paragraph. Three beats: the choke point, the receipt, the fit.
  // No protocol names — the buyer can read this aloud at a standup.
  sub:
    'Stryda sits in front of your agents. Every action your agents try to take is checked against the policies you set, recorded as a permanent receipt, and returned to the agent with an answer it can act on. You bring the agents and the keys. We never hold either.',
  primaryCta: { label: 'Request access', href: '/onboarding' },
  // The engineering reader gets a quiet escape hatch into the docs the
  // moment we have a real public reference. Until then it points at the
  // pricing page so a buyer can self-qualify.
  secondaryCta: { label: 'See pricing', href: '/pricing' },
} as const;

/**
 * GOVERN — policies + approvals.
 *
 * Source material in the prior copy: `controlPlane`, `approvalFlow`,
 * `budgetControls`. We compress all three into one pillar because to
 * the buyer they are one feature: "stop bad actions before they happen."
 *
 * The "in practice" snippet is intentionally not a wire format. It is a
 * stylised before/after that conveys the SHAPE of a check + decision
 * without naming a single protocol.
 */
export const govern = {
  id: 'govern',
  eyebrow: 'Govern',
  headline: 'Stop the action before it happens.',
  intro:
    'Your agents already know what they want to do. Stryda decides whether they are allowed to do it. The same path runs every check — the policies you wrote, the spend caps you set, the approvals you require — so there is no second door an agent can slip through.',
  points: [
    {
      title: 'One path, every check.',
      body:
        'Every action runs through the same gate. Your policies, your spend caps, your approval rules — all evaluated together, in the same order, every time. Skip the gate and you skip the system; there is no other way in.',
    },
    {
      title: 'Approvals that resume correctly.',
      body:
        'When a high-value action waits on a human, Stryda holds the entire request and re-runs it on approval. Same caller, same intent, exactly one execution — even if the approver clicks twice or the agent retries while the approval is open.',
    },
    {
      title: 'Spend caps that hold under load.',
      body:
        'Caps reserve the cost before the agent acts and settle the real cost afterwards. Two requests racing against the same cap cannot both win. A crashed request releases its hold automatically so a stuck process never silently freezes the budget.',
    },
    {
      title: 'Retries that do not double-charge.',
      body:
        'Every write-side action carries a key. The same key replays the prior decision instead of running again. The same key with different details is rejected outright — there is no path to a duplicate refund or a second outbound email.',
    },
    {
      title: 'Bring your own policies.',
      body:
        'Stryda ships with two starter policies you can keep, edit, or replace. Tier boundaries, redaction patterns, callback allowlists — every lever is yours. We enforce; you decide what to enforce.',
    },
  ],
  // Stylised. Reads top-to-bottom like a request log a buyer would
  // recognise from any internal tool. No protocol nouns.
  inPractice: {
    label: 'In practice',
    lines: [
      'agent: support-bot         action: refund',
      'amount: $4,200             customer: acct_91f',
      '',
      '→ policy: refund.over_500_requires_review',
      '→ decision: review_required',
      '→ waiting on: @finance',
      '',
      '(approval lands)',
      '→ same request, replayed, executed once',
    ],
  },
} as const;

/**
 * VERIFY — permanent receipts.
 *
 * Source material: `guarantees[1]` (hash chain), `architectureStory.Record`,
 * `callbackSecurity`. The pillar is the receipt; everything else is how
 * the receipt is kept honest.
 */
export const verify = {
  id: 'verify',
  eyebrow: 'Verify',
  headline: 'Prove what your agents did.',
  intro:
    'Every decision Stryda makes becomes a permanent receipt — signed, timestamped, and linked to the receipt before it. Your auditors check the receipts themselves. Stryda does not have to be trusted; the chain proves itself.',
  points: [
    {
      title: 'Receipts you cannot quietly edit.',
      body:
        'Each receipt is linked to the one before it. Change a row in the middle and the chain breaks in a way anyone can detect from outside the database. There is no version of "the log says it was authorised" that a determined operator can rewrite.',
    },
    {
      title: 'Signed by us, verified by anyone.',
      body:
        'Each receipt is signed with a key the public can read. Your auditor takes the receipt, checks the signature, and confirms it without ever calling Stryda. Offline. No login. No trust required.',
    },
    {
      title: 'Sensitive fields never reach the record.',
      body:
        'Card numbers, tokens, customer IDs — anything you mark sensitive is stripped before the receipt is written. The agent still gets the real value; the permanent record never sees it. The cleanup is upstream, so retention policies cannot accidentally catch what was never stored.',
    },
    {
      title: 'Outbound calls cannot be turned against you.',
      body:
        'When Stryda fires a callback to your system, it signs the body, restricts the destination to URLs you registered, and re-checks the address every single time so a rebind on a stale domain does not reach a private network. You keep the trust boundary you drew.',
    },
    {
      title: 'Export the whole record, on demand.',
      body:
        'Pull the full receipt history as a single bundle — every decision, every signature, every linkage. Hand it to your auditor, your security team, or your customer. They check it themselves. You do not have to be in the loop.',
    },
  ],
  inPractice: {
    label: 'In practice',
    lines: [
      'receipt #0a4f9c2e   signed   timestamp 14:02:17',
      '  decision: allow   policy: refund.standard',
      '  links to: receipt #0a4f9c2d',
      '',
      'verify run by your auditor:',
      '→ signature: valid',
      '→ chain: intact (4,182 receipts)',
      '→ first bad row: none',
    ],
  },
} as const;

/**
 * CONNECT — works with the agents you already run.
 *
 * Source material: `integrationsSurface`, `trustBar`, the BYO-key
 * principle from MISSION.md. The pillar is "no rewrites, no lock-in."
 */
export const connect = {
  id: 'connect',
  eyebrow: 'Connect',
  headline: 'Works with the agents you already run.',
  intro:
    'Stryda speaks the open standard your agents already speak. Drop us in front of Claude, Cursor, an OpenAI agent, or your own Python or TypeScript runtime. There is no proprietary library to adopt and no provider key for us to hold.',
  points: [
    {
      title: 'Cross-host, cross-model.',
      body:
        'One Stryda account fronts every agent in your fleet — the Claude desk you ship to customers, the Cursor agent your engineers run, the custom OpenAI agent in production. The same policies apply across all of them.',
    },
    {
      title: 'No rewrites.',
      body:
        'Point your agent at Stryda the same way it already points at any other tool server. The integration is a configuration change, not a code change.',
    },
    {
      title: 'Bring your own keys.',
      body:
        'Stripe, Gmail, your internal API — the credentials stay with the agent that uses them. Stryda authorises the action and records it; the agent makes the actual call. We could not leak a customer key if we tried, because we never see one.',
    },
    {
      title: 'A path for agents that do not speak the standard yet.',
      body:
        'A small server-side wrapper or a webhook ingress lets non-standard agents reach the same gate. The path is wider; the rules are the same.',
    },
    {
      title: 'Two tools is the entire surface.',
      body:
        'Your agent calls one tool to ask for permission and one tool to report what happened. That is it. No marketplace of integrations to maintain, no per-provider library to chase versions on.',
    },
  ],
  inPractice: {
    label: 'In practice',
    lines: [
      'connected agents: 3      hosts: Claude, Cursor, custom',
      'keys held by Stryda: none',
      '',
      'agent: "may I refund $4,200 for acct_91f?"',
      'stryda: review_required, waiting on @finance',
      '',
      'agent (after approval): "done — provider ref re_18f2…"',
      'stryda: receipt #0a4f9c2e, signed, recorded',
    ],
  },
} as const;

/**
 * Honesty section — name the boundaries. Buyers trust a vendor that
 * draws its own line. Source: `roadmapBoundary.notClaimed` and the
 * BYO-key principle, translated into engineer-plain language.
 */
export const boundaries = {
  eyebrow: 'What it does not do',
  headline: 'The boundary, drawn honestly.',
  intro:
    'A short list of things people sometimes assume Stryda does. We do not, and we will not pretend otherwise.',
  items: [
    {
      title: 'It does not hold your provider keys.',
      body:
        'Stripe, Gmail, your internal services — the keys stay with the agent. Stryda is the gate, not the vault. If a vendor offers to hold those keys for you, that is a different product with a different threat model.',
    },
    {
      title: 'It does not police what the model thinks.',
      body:
        'Stryda checks the action, not the prompt. Tools that inspect what the model wrote or how it reasoned live one layer above us. We govern what the agent does next.',
    },
    {
      title: 'It does not generate the auditor’s report.',
      body:
        'Stryda exports the complete record, signed and verifiable. Your auditor still writes the report against it. We give them evidence; they give you the document.',
    },
    {
      title: 'It does not ship a kill switch we cannot keep.',
      body:
        'You can pause spend, deny a tool, or revoke a key in seconds. There is no "halt every running action across every agent" red button — and we will not ship one we cannot promise will always work.',
    },
  ],
} as const;

/**
 * Final CTA — same shape as the homepage. One sentence, two buttons.
 * The line is short enough to read aloud and confident enough to close
 * the page on.
 */
export const finalCta = {
  line: 'Bring your agents. Bring your keys. Stryda handles the gate and the receipts.',
  primary: { label: 'Request access', href: '/onboarding' },
  secondary: { label: 'See pricing', href: '/pricing' },
} as const;
