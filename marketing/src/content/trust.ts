/**
 * Structured copy for /trust — what we store, what we don't, and what
 * the verify endpoint actually proves. Designed to be the link a
 * prospect's security team is sent to.
 */

export const meta = {
  title: 'Trust — Stryda',
  description:
    'What Stryda stores, what it never stores, what it redacts at the audit boundary, and what the public ledger verify endpoint actually proves.',
} as const;

export const hero = {
  tag: 'Trust',
  headline: 'A short, honest map.',
  headlineAccent: 'Of every byte we touch.',
  sub:
    'This page exists so a security team has a single URL to read instead of an email thread. Each section says what data exists, where it lives, when it disappears, and which file enforces the rule.',
} as const;

export const dataLifecycle = [
  {
    n: '01',
    t: 'Caller payload arrives',
    d: 'JSON-RPC body up to 256 KB, depth ≤ 16. Validated against the tool schema. Rejected payloads never enter the pipeline beyond a 400.',
    ref: 'backend/validation_helpers.py',
  },
  {
    n: '02',
    t: 'Adapter receives raw values',
    d: 'Redaction has not happened yet. The integration needs the real card number / email / API key to do its job. The raw payload exists only for the duration of the adapter call.',
    ref: 'backend/mcp/adapters/*',
  },
  {
    n: '03',
    t: 'Audit boundary redacts',
    d: 'Schema-driven redaction walks the payload. x-sensitive fields are replaced with [REDACTED:<kind>] before the ledger row is built. A regex pack catches anything outside the schema.',
    ref: 'backend/redaction.py',
  },
  {
    n: '04',
    t: 'Ledger row is hashed',
    d: 'previous_hash + current canonical payload → SHA-256 → integrity_hash. Mutation of any prior row breaks the chain at the affected row.',
    ref: 'backend/ledger_verify.py',
  },
  {
    n: '05',
    t: 'Outbound callback (if registered)',
    d: 'HMAC-signed copy of the redacted ledger entry POSTed to your registered URL. DNS re-resolved, signature regenerated per call.',
    ref: 'backend/callback_client.py',
  },
] as const;

export const stored = [
  {
    t: 'Bearer-token hashes',
    d: 'Argon2id digests of MCP bearer tokens, plus a 12-char prefix used as an index. We store no plaintext bearer.',
    retention: 'Until rotated or revoked',
    ref: 'backend/mcp_auth.py',
  },
  {
    t: 'Audit ledger rows',
    d: 'Per-user hash-chained record of every authorization decision. Default retention: indefinite (audit), exportable.',
    retention: 'Configurable',
    ref: 'backend/mcp/audit.py',
  },
  {
    t: 'Idempotency claims',
    d: 'Slot rows keyed on (user, idempotency_key) with status + result_json. Replays read from here.',
    retention: 'Default 90 days; configurable',
    ref: 'backend/idempotency.py',
  },
  {
    t: 'Budget reservations',
    d: 'held / settled / released / expired rows used to make concurrent caps safe.',
    retention: 'Same as ledger',
    ref: 'backend/budget_service.py',
  },
  {
    t: 'BYOK provider keys',
    d: 'Anthropic / OpenAI keys, Fernet-encrypted at rest, decrypted only at proxy-call time.',
    retention: 'Until rotated or revoked',
    ref: 'backend/encryption.py',
  },
  {
    t: 'Registered callback secrets',
    d: 'Hashed callback secrets (we never store plaintext past create-time). 10-minute rotation overlap.',
    retention: 'Until rotated or revoked',
    ref: 'backend/routes_platform_connectors.py',
  },
] as const;

export const neverStored = [
  {
    t: 'Plaintext MCP tokens',
    d: 'Shown once in the UI at create time. Server stores the Argon2id hash + prefix only.',
  },
  {
    t: 'Plaintext callback secrets',
    d: 'Shown once at create / rotate. Hashed at rest.',
  },
  {
    t: 'Plaintext provider API keys (in logs)',
    d: 'Decrypted only inside the proxy-call code path. Loggers are configured to drop the field by name.',
  },
  {
    t: 'Raw card numbers, SSNs, JWTs in audit history',
    d: 'Schema-driven redaction at the audit boundary, plus a regex fallback pack. Adapters still receive the raw values.',
  },
  {
    t: 'Reasoning traces (yet)',
    d: 'AgentTrace + ReasoningSpan tables exist; capture points inside pipeline.run are stubs. Phase 3.',
  },
] as const;

export const verifyProof = {
  title: 'What GET /api/ledger/verify actually proves.',
  body:
    'It walks every row in your user chain in created_at order, recomputes the canonical hash for each row, and confirms it matches the stored integrity_hash and that the previous_hash links to the prior row\'s integrity_hash. The first row that fails is returned with its id and reason.',
  proves: [
    'No row in your chain has been modified since it was written.',
    'No row has been deleted from the middle of your chain.',
    'No row has been re-ordered relative to its created_at neighbor.',
  ],
  doesNotProve: [
    'That every action in your business was recorded — only the actions that flowed through the pipeline are on the chain.',
    'That a third party can\'t cryptographically attest to the chain — that would require an external timestamp authority, which is on the roadmap.',
    'That the underlying database is read-only — the database is mutable; the chain detects mutation.',
  ],
} as const;

export const operatorRights = [
  { t: 'Export the ledger', d: 'GET /api/ledger/export returns the full chain as JSON for the authenticated user.', ref: 'backend/routes_ledger.py' },
  { t: 'Export idempotency state', d: 'GET /api/idempotency/export returns claims and stored results.', ref: 'backend/routes_idempotency.py' },
  { t: 'Delete BYOK keys', d: 'DELETE /api/byok/{provider} removes the encrypted row and re-keys the proxy.', ref: 'backend/routes_byok.py' },
  { t: 'Pause spend', d: 'POST /api/budget/pause halts all spend immediately. Resume at will.', ref: 'backend/routes_budget.py' },
  { t: 'Revoke an MCP token', d: 'DELETE /api/mcp-clients/{id}/tokens/{token_id} sets revoked_at.', ref: 'backend/routes_mcp_clients.py' },
] as const;

export const cta = {
  headline: 'If your security team needs a URL, this is it.',
  sub: 'Send /trust + /security + /architecture and they have everything they need to close the review without a 14-email thread.',
  primaryCta: { label: 'Read the security posture', href: '/security' },
  secondaryCta: { label: 'See the architecture', href: '/architecture' },
} as const;
