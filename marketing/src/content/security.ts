/**
 * /security page content. Every claim on this page must trace to a file
 * in ``backend/``. No aspirational statements — if it isn't shipped, it
 * goes under ``pendingCertifications`` with an honest status.
 *
 * This is the page a security engineer forwards to their team. Keep
 * it printable (one scroll, PDF-friendly), scannable (short sentences,
 * code cites under every claim), and honest about what we don't yet
 * have (e.g. SOC 2 Type II is NOT shipped — our audit EXPORT is SOC 2
 * aligned, which is different).
 */

export const securityMeta = {
  title: 'Security & compliance — Stryda',
  description:
    'What Stryda stores, how we encrypt it, how we don\'t hold provider keys, what retention and deletion look like, our audit export format, and where we are (and aren\'t) on SOC 2 / ISO / EU AI Act.',
};

export const securityHero = {
  tag: 'Security',
  headline: 'Security posture, plain',
  headlineAccent: 'cited to the code.',
  sub:
    'We run the action-layer pipeline for agents that touch money, customer data, and infrastructure. The trust boundary is small, the data we hold is small, and every claim here points to a file in backend/. If anything on this page drifts from the code, the code wins — tell us and we fix the copy.',
};

// ─────────────────────────────────────────────────────────────────────
// Data we store
// ─────────────────────────────────────────────────────────────────────

export const dataWeStore = {
  eyebrow: 'Data model',
  title: 'What we store — and what we don\'t.',
  sub:
    'The short version: we store ledger rows and governance metadata. We do not store provider credentials. We do not store tool-call payloads in the clear.',
  stored: [
    {
      t: 'Ledger rows',
      d: 'One per governed decision. Tool name, action_type, decision, redacted args, hash-chain link, Ed25519 JWT reference.',
      cite: 'backend/mcp/audit.py · backend/ledger_verify.py',
    },
    {
      t: 'Redacted argument hashes',
      d: 'Raw tool arguments never enter the ledger unredacted. The redaction pass strips PAN, SSN, JWTs, and common API-key prefixes before the row is written.',
      cite: 'backend/redaction.py',
    },
    {
      t: 'Governance policies',
      d: 'Cost caps, approval thresholds, action-type rules you write. Stored as rows, editable from the UI, seed-gated on first signup so deletion stays deleted.',
      cite: 'backend/models.py (GovernancePolicy) · backend/user_defaults.py',
    },
    {
      t: 'MCP client bearers',
      d: 'Argon2id hash with prefix index for constant-time lookup. The plaintext bearer never hits our database.',
      cite: 'backend/mcp_auth.py · backend/models.py (MCPClient)',
    },
    {
      t: 'User account + billing',
      d: 'Email, Firebase UID, Stripe customer/subscription id, usage snapshots for metered billing. Standard SaaS record.',
      cite: 'backend/models.py (User) · backend/routes_billing.py',
    },
  ],
  notStored: [
    {
      t: 'Provider API keys from the agent\'s host',
      d: 'Claude Desktop, Cursor, your custom agent — the host executes tool calls with its own credentials. Stryda authorizes the decision; we never see Stripe / Twilio / OpenAI keys from the host\'s config.',
      cite: 'docs/mcp-architecture.md · no backend module holds host credentials',
    },
    {
      t: 'BYO provider keys in the clear',
      d: 'If you use our BYOK proxy (optional), your Anthropic / OpenAI / Google key is encrypted at rest with Fernet/AES-128-CBC+HMAC and decrypted only inside the request that needs it.',
      cite: 'backend/encryption.py · backend/routes_byok.py',
    },
    {
      t: 'Tool-call payload bodies in cleartext',
      d: 'Payloads are validated against a strict JSON schema, redacted, and hashed. What survives into audit is the redacted args + a canonical SHA-256 of the full payload — enough to prove "this exact input" to an auditor, not enough to exfiltrate one.',
      cite: 'backend/mcp/pipeline.py (validate+redact phase)',
    },
    {
      t: 'Third-party cookies / tracking pixels',
      d: 'No Segment, no Intercom, no Facebook pixel on the authenticated product surface. Stripe Checkout is the only embedded third-party, reached only when you explicitly start a checkout.',
      cite: 'src/index.html · marketing/src/layouts/Base.astro',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Encryption + key management
// ─────────────────────────────────────────────────────────────────────

export const encryption = {
  eyebrow: 'Encryption',
  title: 'Keys, crypto, and signatures.',
  sub:
    'Three categories, three different key stories: data at rest, the Ed25519 attestation key, and the HMAC used on outbound callbacks.',
  items: [
    {
      t: 'Data at rest — Fernet (AES-128-CBC + HMAC-SHA256)',
      d: 'Anything you let us encrypt (BYO provider keys, secrets you store, callback HMAC secrets) uses Fernet — authenticated AES-128-CBC + HMAC-SHA256. ENCRYPTION_KEY is 32 bytes of high-entropy material supplied to the process; we accept hex, base64, or a ≥32-char passphrase.',
      cite: 'backend/encryption.py',
    },
    {
      t: 'Attestation signing — Ed25519',
      d: 'Every governance decision is signed with an Ed25519 JWT (alg=EdDSA). Public keys are published at /api/.well-known/jwks.json with stable kids; rotation is overlap-safe so old JWTs keep verifying.',
      cite: 'backend/mcp/attestations.py · backend/mcp/attestation_keys.py',
    },
    {
      t: 'Callback HMAC — SHA-256',
      d: 'Outbound webhooks carry an HMAC-SHA256 signature over the canonical body. Receivers verify with the shared secret; replay is bounded by a timestamp + window. Private-IP / link-local / loopback targets are blocked at send-time.',
      cite: 'backend/callback_client.py',
    },
    {
      t: 'MCP bearer hashing — Argon2id',
      d: 'Bearers are stored as Argon2id hashes with a prefix index so verification is constant-time against the right row without side-channels.',
      cite: 'backend/mcp_auth.py',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Compliance posture
// ─────────────────────────────────────────────────────────────────────

export const posture = {
  eyebrow: 'Posture — honest',
  title: 'Where we are on each framework.',
  sub:
    'We distinguish between "we generate evidence your auditor needs" (shipping now) and "we hold the certification" (roadmap). The distinction matters because one of them lets you ship next week.',
  items: [
    {
      framework: 'SOC 2 Type II',
      status: 'Evidence-shipping · audit pending',
      shipped:
        'Compliance tier produces a deterministic audit tarball with SOC 2 control map (CC3.2/CC6.1/CC6.3/CC7.2/CC7.4), 3-year retention, chain-proof, JWKS snapshot, Ed25519-signed ledger.',
      inFlight:
        'Third-party SOC 2 Type II audit has not yet been completed. We do not claim the certification — we claim the artifacts an auditor needs to certify your agent-governance controls.',
      cite: 'backend/compliance_export.py · backend/compliance_frameworks.py',
    },
    {
      framework: 'EU AI Act',
      status: 'Framework mapping shipped',
      shipped:
        'Governance policies / scopes / ledger rows map to Art. 9 (risk management), Art. 12 (record-keeping), Art. 15 (accuracy / robustness), Art. 30 (records of processing). The export bundle includes a framework map.',
      inFlight:
        'Conformity assessment for high-risk systems is a deployer obligation — we generate the evidence, you conduct the assessment.',
      cite: 'backend/compliance_frameworks.py',
    },
    {
      framework: 'ISO/IEC 42001',
      status: 'Framework mapping shipped',
      shipped:
        'AIMS clauses 6 (planning), 7 (support), 8 (operation), 9 (performance evaluation) map onto scopes / policies / ledger / export flows. Framework map in the audit bundle.',
      inFlight: 'Third-party ISO 42001 certification not yet obtained.',
      cite: 'backend/compliance_frameworks.py',
    },
    {
      framework: 'NIST AI RMF',
      status: 'Framework mapping shipped',
      shipped:
        'GOVERN / MAP / MEASURE / MANAGE functions are instrumented — policies = MAP + MANAGE, ledger + export = MEASURE evidence.',
      inFlight: 'No third-party self-attestation equivalent; this is a framework, not a certification.',
      cite: 'backend/compliance_frameworks.py',
    },
    {
      framework: 'GDPR / DPA',
      status: 'DSR flow shipped',
      shipped:
        'Account export returns a JSON dump of every row we hold about you. Account deletion cascades to every table via SQLAlchemy foreign-key ondelete=CASCADE.',
      inFlight:
        'Cross-border transfer disclosures (SCCs) and DPAs are handled commercially; email support@stryda.ai to open a legal-review ticket.',
      cite: 'src/pages/SettingsPage.tsx (data export + delete) · backend/routes_auth.py',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Retention + deletion
// ─────────────────────────────────────────────────────────────────────

export const retention = {
  eyebrow: 'Retention',
  title: 'How long we keep what.',
  sub:
    'Retention is a plan decision, not a default. The table below is the commitment; anything not listed is retained for the active lifetime of your account and deleted on account close.',
  rows: [
    {
      what: 'Ledger rows (authorized / escalated / denied decisions)',
      starter: '30 days',
      governance: '365 days',
      compliance: '3 years',
      note: 'Retention decisions applied at read time — we do not delete ledger rows silently; older rows return "archived" with a pointer to the export bundle where available.',
    },
    {
      what: 'Attestations (Ed25519 JWTs)',
      starter: '30 days',
      governance: '365 days',
      compliance: '3 years',
      note: 'JWTs are verifiable offline from the exported JWKS snapshot even after we prune our copy.',
    },
    {
      what: 'Escalation approval history',
      starter: '30 days',
      governance: '365 days',
      compliance: '3 years',
      note: 'Tied to the ledger row that requested the approval.',
    },
    {
      what: 'Usage / billing snapshots',
      starter: '7 years',
      governance: '7 years',
      compliance: '7 years',
      note: 'Tax obligation. Non-negotiable on all tiers.',
    },
    {
      what: 'Deleted account',
      starter: '≤30 days',
      governance: '≤30 days',
      compliance: '≤30 days',
      note: 'Cascade delete via SQLAlchemy ondelete=CASCADE at account close; backup purge lags ≤30 days per the backup-retention window.',
    },
  ],
  notes: [
    {
      t: 'Exports are yours forever',
      d: 'Once you download an export tarball, the attestations inside verify offline against the published JWKS. You don\'t need our servers to prove what happened.',
      cite: 'backend/compliance_export.py',
    },
    {
      t: 'Account deletion is complete',
      d: 'User row + every owned row (workflows, policies, scopes, secrets, notifications, team memberships, integrations) is deleted via cascade relationships. Firebase auth record is deleted via Admin SDK in the same transaction.',
      cite: 'backend/models.py (User relationships) · backend/routes_auth.py (account-delete handler)',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Operational security
// ─────────────────────────────────────────────────────────────────────

export const opSec = {
  eyebrow: 'Operational security',
  title: 'How we run it.',
  sub: 'The boring, important stuff: who has access, what we log, how we respond.',
  items: [
    {
      t: 'Least-privilege access',
      d: 'Production database access is gated to on-call engineers via short-lived SSO-issued credentials. No long-lived DB passwords. MFA mandatory on every identity provider.',
      cite: 'Operational — no single code path; audit on request.',
    },
    {
      t: 'Infra logging',
      d: 'Every API request logs method + path + status + duration + correlation id via RequestLoggingMiddleware. Structured JSON; no request bodies, no Authorization headers, no Stripe webhook secrets.',
      cite: 'backend/main.py (RequestLoggingMiddleware) · backend/logging_config.py',
    },
    {
      t: 'Error tracking',
      d: 'Sentry with PII scrubbing (send_default_pii=False). Traces sampled at 10%; profiles at 10%.',
      cite: 'backend/main.py (sentry_sdk.init)',
    },
    {
      t: 'Rate limits',
      d: 'Per-IP and per-user global middleware (GlobalRateLimitMiddleware) plus narrower per-route caps. Public demo endpoint is 15 calls / 60s / IP.',
      cite: 'backend/rate_limit.py',
    },
    {
      t: 'Callback SSRF defense',
      d: 'Outbound webhooks resolve DNS at send-time, not register-time, and reject any IP in private / link-local / loopback ranges (DNS-rebind defense).',
      cite: 'backend/callback_client.py',
    },
    {
      t: 'Pen test',
      d: 'Internal adversarial-testing suite covers SSRF, header spoofing, bearer replay, and ledger-mutation attacks — run on every CI pass. External third-party pen test scheduled for 2026-Q3; summary available under NDA once the engagement completes.',
      cite: 'backend/tests/test_callback_ssrf.py · backend/tests/test_ledger_hashchain.py · backend/tests/test_auth.py',
    },
    {
      t: 'Incident response',
      d: 'Sev-1: acknowledgement within 1 business hour of a reported vulnerability. Post-mortem within 7 calendar days for any customer-impacting event. Coordinated 90-day disclosure window for external reports. Contact support@stryda.ai for now; specialist aliases (security@, legal@, audit@) are available on request and routed through the same on-call rotation.',
      cite: 'Operational — no automated status page yet; we will email affected customers directly.',
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────
// Contact + disclosures
// ─────────────────────────────────────────────────────────────────────

export const contacts = {
  eyebrow: 'Contact',
  title: 'Reach the right person.',
  sub:
    'We route through one inbox today and triage internally. Specialist aliases (security@, legal@, audit@) are on the near-term roadmap — email support@stryda.ai and we\'ll route. Response times below are commitments, not averages.',
  rows: [
    { label: 'Security disclosures', value: 'support@stryda.ai', note: 'Subject "[security]". Acknowledgement within 1 business hour. 90-day coordinated disclosure.' },
    { label: 'Legal / DPA / GDPR DSR', value: 'support@stryda.ai', note: 'Subject "[legal]". Response in ≤ 5 business days.' },
    { label: 'Compliance audit evidence', value: 'support@stryda.ai', note: 'Subject "[audit]". Export artifacts delivered within 3 business days.' },
  ],
} as const;
