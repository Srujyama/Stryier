/**
 * /security page copy.
 *
 * Voice rules (non-negotiable — this audience punishes vendor jargon):
 *  - The reader is a CISO or security engineer. Technical, allergic to fluff.
 *  - ALLOWED vocabulary: encryption at rest, key rotation, private network,
 *    audit log, token, policy, tenant isolation, retention, DSR.
 *  - FORBIDDEN: protocol names and library names of any kind. No "Argon2id",
 *    "Fernet", "Ed25519", "JWT", "JWKS", "SHA-256", "AES-128", "MCP",
 *    "JSON-RPC", "BEGIN IMMEDIATE", "AsyncSession", "SQLAlchemy".
 *  - FORBIDDEN: file paths. Anywhere. Not in cites, not in tooltips.
 *  - FORBIDDEN: marketing buzzwords ("enterprise-grade", "best-in-class",
 *    "world-class", "robust", "seamless", "we take security seriously").
 *  - Lead with what we DO NOT do. Trust comes from naming refusals.
 *  - Be specific. Vague reassurance is poison; concrete commitments are gold.
 *
 * Substance is preserved from the prior version of this file. Only the
 * voice has been rewritten. If a fact disagrees with the system, the
 * system wins — file an issue and we fix the copy.
 */

export const securityMeta = {
  title: 'Security — Stryda',
  description:
    'What Stryda does not store, how tenants are isolated, how auditors verify what your agents did, where data lives, and how access works. Written for security teams.',
} as const;

export const securityHero = {
  tag: 'Security',
  headline: 'A small trust boundary, named in plain language.',
  sub:
    'We sit in front of your AI agents and decide whether each action is allowed. The data we hold is small on purpose, and the things we refuse to hold are listed below before anything else.',
} as const;

// ─────────────────────────────────────────────────────────────────────
// What we do not store — leads the page on purpose.
// ─────────────────────────────────────────────────────────────────────

export const doNotStore = {
  eyebrow: 'What we do not store',
  title: 'The refusals come first.',
  sub:
    'Most of our security posture is the list of things we have decided not to hold. It is short, and it is the same for every customer.',
  items: [
    {
      t: 'Your tool-side credentials.',
      d: 'Stripe, Twilio, your CRM, your internal services — those credentials live with your agent host, which executes the actual call. We authorize the decision and step out of the way; we are not on the wire when your agent talks to those services.',
    },
    {
      t: 'Your model-provider keys, unless you opt in.',
      d: 'By default, your Anthropic or OpenAI key stays in your environment and the agent calls the model directly. The optional BYOK proxy is the one exception: if you turn it on, you hand us a model-provider key (encrypted at rest) so we can proxy chat completions and meter the calls on the same chain as everything else. Off by default. You control whether it is enabled per workspace, and you can rotate or revoke the key at any time.',
    },
    {
      t: 'Tool-call payloads in the clear.',
      d: 'Arguments are validated against a strict schema, then redacted for card numbers, social-security numbers, bearer tokens, and common API-key prefixes before a single byte enters the audit log. What survives is enough for an auditor to prove "this exact input ran" and not enough to exfiltrate one.',
    },
    {
      t: 'Plaintext tokens of any kind.',
      d: 'Bearers your agents present to us are stored only as a modern password-grade hash. The plaintext never touches our database. If you lose a token, you rotate it; we cannot read it back to you.',
    },
    {
      t: 'Third-party trackers on the product.',
      d: 'No Segment, no Intercom, no Facebook pixel, no session-replay vendor on any authenticated page. The only embedded third-party is Stripe Checkout, and only when you explicitly start a checkout.',
    },
    {
      t: 'Your prompts, your model outputs, your conversation history.',
      d: 'We see the tool call your agent wants to make. We do not see the reasoning that led to it, and we do not store model context. That data stays inside your agent host.',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// What we DO store — kept honest and concrete.
// ─────────────────────────────────────────────────────────────────────

export const doStore = {
  eyebrow: 'What we do store',
  title: 'The short list.',
  sub:
    'For completeness, here is everything we keep. Each row is editable or deletable from your account, except the billing record, which we retain for tax purposes.',
  items: [
    {
      t: 'One audit row per decision.',
      d: 'Tool name, action type, allow/deny/escalate outcome, the redacted arguments, and a link to the previous row in the chain. This is the receipt your auditor reads.',
    },
    {
      t: 'The policies you write.',
      d: 'Cost caps, approval thresholds, allow/deny rules. Stored as ordinary rows, editable from the UI, exportable as a file.',
    },
    {
      t: 'Account and billing.',
      d: 'Email, account identifier, Stripe customer reference, monthly usage counts. The standard SaaS record.',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Tenant isolation — short, concrete, no library names.
// ─────────────────────────────────────────────────────────────────────

export const isolation = {
  eyebrow: 'Tenant isolation',
  title: 'How your data stays yours.',
  sub: 'Three boundaries enforced in three different places, on purpose.',
  items: [
    {
      t: 'Every row carries an account identifier.',
      d: 'Every read and every write is filtered by the calling account at the query layer. There is no admin path that lifts the filter — internal staff queries hit the same boundary you do.',
    },
    {
      t: 'Tokens are scoped to one account at issue time.',
      d: 'A token issued to your account cannot read or write another account, even if it leaks. Scope is checked on every request, not just at login.',
    },
    {
      t: 'Background jobs inherit the same boundary.',
      d: 'Retention pruning, export generation, and webhook delivery all run under the originating account context. Cross-tenant data has no path through the worker layer either.',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// How auditors verify — receipt-chain story, plain language.
// ─────────────────────────────────────────────────────────────────────

export const verification = {
  eyebrow: 'How auditors verify',
  title: 'You do not have to be trusted.',
  sub:
    'Every governed decision becomes a permanent receipt. The receipts form a tamper-evident chain, and your auditor verifies the chain themselves — without our cooperation and without our servers.',
  items: [
    {
      t: 'Every receipt is cryptographically signed.',
      d: 'Each decision is signed at the moment it is made. Anyone with the public verification key can confirm the receipt was issued by us, on the date it claims, with the contents it claims.',
    },
    {
      t: 'The chain breaks visibly if any row is altered.',
      d: 'Each receipt links to the one before it. Edit a row in the middle and every later receipt fails verification. There is no quiet edit path, including for us.',
    },
    {
      t: 'Exports verify offline, forever.',
      d: 'Download a compliance bundle and the receipts inside continue to verify against our published verification keys long after you close the account. You do not need to call us to prove what happened.',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Where data lives — region, residency, retention.
// ─────────────────────────────────────────────────────────────────────

export const dataResidency = {
  eyebrow: 'Where data lives',
  title: 'Region, residency, retention.',
  sub:
    'We run in one region today. EU residency is on the roadmap; we will not pretend otherwise.',
  items: [
    {
      t: 'Region',
      d: 'United States (us-east). All production data — receipts, policies, account records — is stored and processed in this region. EU residency is planned and not yet shipped.',
    },
    {
      t: 'Encryption at rest',
      d: 'All persistent storage is encrypted at rest with provider-managed keys. Anything you ask us to encrypt at the application layer (optional secrets, callback signing material) uses an authenticated symmetric scheme with a customer-isolated key.',
    },
    {
      t: 'Encryption in transit',
      d: 'TLS 1.2 or higher on every public endpoint. Internal service-to-service traffic stays inside a private network and never traverses the public internet.',
    },
    {
      t: 'Retention by tier',
      d: 'Audit receipts are retained for 30 days on Starter, 365 days on Governance, and 3 years on Compliance. Billing records are retained for 7 years on every tier (tax obligation). Deleted accounts are purged within 30 days, including from backups.',
    },
    {
      t: 'Account deletion is total.',
      d: 'Closing an account cascades through every owned row — policies, scopes, secrets, integrations, team memberships, identity records — in one transaction. Backups age out within 30 days. Receipts you exported before closing remain verifiable on your side.',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// How keys rotate, how access works.
// ─────────────────────────────────────────────────────────────────────

export const accessAndRotation = {
  eyebrow: 'Access and rotation',
  title: 'How keys rotate. Who can reach the database.',
  paragraphs: [
    'The keys that sign your receipts rotate on a published schedule and the rotation is overlap-safe: receipts signed under the previous key continue to verify against the published key set. Customers do nothing during a rotation. You can fetch the current and prior verification keys at any time and pin them in your own auditor tooling.',
    'Production database access is gated to on-call engineers through short-lived credentials issued by our identity provider. There are no long-lived database passwords on any laptop. Multi-factor authentication is mandatory on every account that can touch production. Access is logged, scoped to a single shift, and reviewed monthly. We do not have a back door into your tenant — staff queries hit the same per-account boundary your tokens do.',
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// What we are NOT — the Palantir confidence move.
// ─────────────────────────────────────────────────────────────────────

export const whatWeAreNot = {
  eyebrow: 'What we are not',
  title: 'Things our category usually claims. We do not.',
  sub:
    'Reading vendor security pages is exhausting because everyone claims everything. Here is what we explicitly do not claim, so you can stop looking for the asterisk.',
  items: [
    {
      t: 'We are not SOC 2 certified yet.',
      d: 'A third-party Type II audit has not been completed. What we ship today is the evidence an auditor needs to certify your agent-governance controls — receipts, policy history, retention records — in the format SOC 2 examiners expect. The certification on our wall is honest about its absence.',
    },
    {
      t: 'We are not an AI firewall.',
      d: 'We do not inspect prompts, classify jailbreaks, or score model output for harm. Other vendors do that, and they are good at it. Our job starts when the model has decided to call a tool.',
    },
    {
      t: 'We are not a credential broker for tool-side keys.',
      d: 'We do not store, proxy, or rotate Stripe, Twilio, CRM, or any other tool-side keys. If a vendor offers to "manage your Stripe key for you," that is a different product. We deliberately are not that product. The optional BYOK proxy holds one model-provider key per workspace if you turn it on; it does not hold keys for the systems your agent acts on.',
    },
    {
      t: 'We are not a data lake or an observability platform.',
      d: 'We do not ingest your model traffic, your customer data, or your application logs. The data we hold is the audit chain and the policies you wrote. Nothing else.',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Contact.
// ─────────────────────────────────────────────────────────────────────

export const securityContact = {
  eyebrow: 'Contact',
  title: 'Reach the security team.',
  sub:
    'One inbox, triaged internally. A human acknowledges security reports within one business hour. We coordinate disclosure on a 90-day window.',
  email: 'security@stryda.ai',
  fallback: 'support@stryda.ai',
  note:
    'Use the security address for vulnerability reports. For audit evidence requests, the same inbox returns an export bundle within three business days.',
} as const;
