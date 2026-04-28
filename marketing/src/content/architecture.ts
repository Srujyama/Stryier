/**
 * Architecture page copy.
 *
 * Audience: a senior engineer or platform architect deciding whether
 * to put us in front of their agents. They will read carefully.
 *
 * Voice rules (non-negotiable):
 *  - Industry-standard protocol nouns are allowed only if the buyer
 *    would already use them in a design review: HTTPS, OAuth, REST,
 *    webhook, API key, audit log. Forbidden even here: the names of
 *    our internal protocols, libraries, hash functions, signature
 *    schemes, or key-distribution endpoints. Name the property the
 *    buyer cares about, not the algorithm.
 *  - No file paths. Anywhere user-visible.
 *  - No marketing buzzwords. No "leverage", no "robust", no "seamless".
 *  - Diagrams are described as labeled flows in plain English, not as
 *    protocol stacks.
 *  - The page tells three stories in order: how an action is checked,
 *    how the receipt is recorded, how a third party can verify it.
 *  - Be confident about boundaries. State what crosses, state what
 *    does not.
 */

export const meta = {
  title: 'Architecture — Stryda',
  description:
    'How Stryda decides, records, and proves every action your AI agents take. Three movements, one boundary, no provider keys held.',
} as const;

export const hero = {
  tag: 'Architecture',
  headline: 'Stryda sits between the agent and the action.',
  sub:
    'Your agent asks whether something is allowed. We answer. The agent acts (or doesn\'t) and tells us what happened. Everything else on this page is detail under that one sentence.',
} as const;

/**
 * Movement one: the decision.
 *
 * A short narrative, then the steps as labeled beats — not a numbered
 * protocol diagram. Each beat is one line.
 */
export const decision = {
  eyebrow: 'How an action is checked',
  headline: 'One question in. One answer out.',
  body:
    'Before an agent does anything that touches the outside world — sending a refund, emailing a customer, updating a record — it asks Stryda whether the action is allowed. We hold that question for the few milliseconds it takes to check it against your policies, then return one of three answers: yes, no, or wait for a human.',
  steps: [
    {
      label: 'The agent asks',
      d: 'The agent describes the action it wants to take: which tool, which arguments, on whose behalf.',
    },
    {
      label: 'We check who is asking',
      d: 'The request carries a credential issued to that agent. We verify it against the account it claims to belong to before reading the question.',
    },
    {
      label: 'We check the shape of the request',
      d: 'The arguments are checked against the schema the tool advertises. Nothing unrecognised gets past this step.',
    },
    {
      label: 'We run your policies',
      d: 'Your rules decide the outcome: allow, require approval, or block. The same rules apply whether the request came from an agent, a webhook, or a script.',
    },
    {
      label: 'We answer',
      d: 'The agent gets one of: go ahead, stop, or this needs a human — with a reason. If a human is required, the action is held intact until they decide.',
    },
    {
      label: 'The agent acts and reports back',
      d: 'On allow, the agent calls the underlying system itself, then tells us what happened. On block or pending, the system on the other side never sees the request at all.',
    },
  ],
} as const;

/**
 * Movement two: the record.
 *
 * Short paragraph + the three properties that make the record honest.
 */
export const record = {
  eyebrow: 'How the receipt is recorded',
  headline: 'Every decision becomes a record. Every record is permanent.',
  body:
    'The moment we answer, we write a receipt: who asked, what they asked for, what we decided, what happened next. That receipt is written on a path independent of the request, so a failure in the action cannot erase the record of the action.',
  properties: [
    {
      t: 'Each record links to the one before it.',
      d: 'A change to any past entry breaks the link to every entry after it. You can detect tampering without trusting us — and so can your auditor.',
    },
    {
      t: 'The record is written separately from the action.',
      d: 'If the underlying system fails, the record still lands. If our own write path stalls, the entry queues locally and retries. The caller is never told an action succeeded that wasn\'t recorded.',
    },
    {
      t: 'The record covers the decision, not the contents.',
      d: 'We record what an agent tried to do and what we allowed. We do not store the body of the email it sent or the file it attached unless you ask us to.',
    },
  ],
} as const;

/**
 * Movement three: third-party verification.
 *
 * The point: a regulator or your security team should be able to prove
 * the record is honest without taking our word for it.
 */
export const verify = {
  eyebrow: 'How a third party verifies it',
  headline: 'Anyone you hand a record to can prove it is real.',
  body:
    'Audit logs are only worth the trust the auditor places in them. We assume that trust is zero. Every receipt we issue is signed with a key whose public half is published, so anyone holding a record can verify it was issued by us, on the date it claims, and has not been altered since.',
  bullets: [
    {
      t: 'Each receipt is public-key signed.',
      d: 'A regulator, customer, or internal security team can verify the signature against our published public key. They never need to call us.',
    },
    {
      t: 'The chain of records can be replayed.',
      d: 'A simple verifier walks the chain end-to-end and reports the first entry, if any, that does not match. We publish the verifier; you can run it offline.',
    },
    {
      t: 'The signing keys rotate, and the old keys stay verifiable.',
      d: 'Rotation does not invalidate history. Records signed under a previous key continue to verify against the published archive of past keys.',
    },
  ],
} as const;

/**
 * The boundary. State plainly what we do not see.
 *
 * Match the existing promises: BYO keys, no provider credentials held,
 * no message bodies stored.
 */
export const neverSee = {
  eyebrow: 'What we never see',
  headline: 'The boundary is sharp on purpose.',
  body:
    'Stryda holds the operating model for your agents — the policies, the decisions, the receipts. It does not hold the things those decisions are about.',
  bullets: [
    {
      t: 'Your tool-side credentials.',
      d: 'Stripe, Twilio, your CRM, your internal services — those credentials live in your environment. The agent calls those services directly using them; we are never on the wire for that call.',
    },
    {
      t: 'Your model-provider keys.',
      d: 'Your Anthropic, OpenAI, or other model-provider keys stay in your environment. The agent calls the model directly. We never hold or proxy them — that is a deliberate boundary, not a feature on the roadmap.',
    },
    {
      t: 'The contents of what your agent sends.',
      d: 'We see that an email was sent and to whom. We do not store the body unless you explicitly opt the field in.',
    },
    {
      t: 'Your customer data at rest.',
      d: 'We do not pull from your database, your data warehouse, or your object store. We only see what an agent passes us in the moment of asking.',
    },
    {
      t: 'Your model traffic.',
      d: 'We govern the action the model decides to take, not the conversation that produced it. Prompts and completions never touch our system.',
    },
  ],
} as const;

/**
 * What runs where. Tight, two-column.
 */
export const runsWhere = {
  eyebrow: 'What runs where',
  headline: 'Our platform decides. Your environment acts.',
  columns: [
    {
      title: 'On Stryda',
      items: [
        'The decision engine that evaluates policies.',
        'The signed, append-only record of every decision.',
        'The approval queue and the humans assigned to it.',
        'The published verification keys.',
      ],
    },
    {
      title: 'In your environment',
      items: [
        'Your agents and the model traffic that drives them.',
        'Your provider credentials and the calls made with them.',
        'Your customer data and the systems that hold it.',
        'A short library that asks us for a decision before each action.',
      ],
    },
  ],
} as const;

/**
 * For the engineering reader — pointer to /docs subpages, no file paths.
 */
export const footnote = {
  body:
    'For the engineering reader: the request and response shapes, the verifier source, and the integration guides for the major agent runtimes are in the docs.',
  // The architecture page footnote links to docs subpages. Each href
  // must resolve — broken docs links from /architecture were a F9.7
  // finding caught by the autonomous loop (2026-04-26). The
  // /docs/integrations page never shipped; the SDKs page covers the
  // same buyer need so the link points there.
  links: [
    { label: 'SDKs and language bindings', href: '/docs/sdks' },
    { label: 'Verification walkthrough', href: '/docs/verify' },
    { label: 'Policy reference', href: '/docs/policies' },
  ],
} as const;

export const cta = {
  headline: 'Put it in front of your agents.',
  sub: 'A working integration takes an afternoon. The decision path is the same in staging and in production.',
  primaryCta: { label: 'Sign up', href: '/signup' },
  secondaryCta: { label: 'Read the security posture', href: '/security' },
} as const;
