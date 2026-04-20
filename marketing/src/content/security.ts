/**
 * Structured copy for /security — the security posture page.
 *
 * Focus: what a security reviewer wants to see in an RFP. Argon2id
 * parameters, SSRF defense specifics, redaction scope, HMAC details,
 * DoS primitives. Every claim cites the code.
 */

export const meta = {
  title: 'Security — Stryda',
  description:
    'Stryda\'s security posture: argon2id bearer hashing, SSRF-defended registered callbacks, schema-driven redaction, HMAC v1 signatures, body + depth caps, kill-switch primitives.',
} as const;

export const hero = {
  tag: 'Security',
  headline: 'Secure by construction.',
  headlineAccent: 'Not by configuration.',
  sub:
    'Validation, redaction, and signing are not knobs you turn on — they are load-bearing invariants of the pipeline. The boot process fails if any tool schema forgets to lock additionalProperties.',
} as const;

/**
 * Security primitives — each grouped by threat. `ref` points at the
 * specific module that enforces the control.
 */
export const primitives = [
  {
    group: 'Credentials',
    heading: 'Bearer tokens that survive a DB dump',
    items: [
      {
        t: 'Argon2id hashing',
        d:
          'time_cost=2, memory_cost=19456 KiB, parallelism=1 (OWASP 2024 interactive-auth defaults). Parameters pinned by a regression test so a tuning change is an explicit code review.',
        ref: 'backend/mcp_auth.py · backend/tests/test_mcp_token_security.py',
      },
      {
        t: 'Prefix-indexed lookup',
        d:
          'Tokens carry a 12-char prefix indexed on the row. The auth path does one indexed scan + one argon2 verify — the cost of a forged token probe is constant and bounded.',
        ref: 'backend/mcp_auth.py',
      },
      {
        t: 'Rotation with overlap',
        d:
          'POST /api/mcp-clients/{id}/rotate issues a new token; the old one keeps working for a 5-minute overlap, then revoked_at is set. Deploys never drop live MCP sessions.',
        ref: 'backend/routes_mcp_clients.py',
      },
      {
        t: 'Per-user tool grants',
        d:
          'UserToolGrant with modes allow / require_approval / deny. tools/list hides denied tools; tools/call re-checks server-side as defense in depth.',
        ref: 'backend/tool_grants.py',
      },
    ],
  },
  {
    group: 'Inputs',
    heading: 'Hostile payloads die at the door',
    items: [
      {
        t: 'Draft 2020-12 schema validation',
        d:
          'Every registered tool carries a JSON Schema Draft 2020-12 input. First error becomes a -32602 invalid-params response with the field path (foo.bar[0].baz).',
        ref: 'backend/mcp/pipeline.py',
      },
      {
        t: 'additionalProperties: false (enforced at boot)',
        d:
          'assert_tool_schemas_locked_down() walks every registered schema at startup and fails the process if any nested object forgot the lockdown. A permissive tool cannot reach prod.',
        ref: 'backend/mcp/pipeline.py',
      },
      {
        t: 'Body + depth caps',
        d:
          'Request bodies are rejected above 256 KB before parse. JSON depth is capped at 16. DoS by deeply-nested arrays costs the attacker a 400, not a parser.',
        ref: 'backend/validation_helpers.py',
      },
      {
        t: 'Opt-in pass-through only',
        d:
          'Workflow forwarders carry a user-defined downstream shape. Their wrappers opt into x-pass-through explicitly so the opt-out is visible in code review — it is not a default.',
        ref: 'backend/mcp/pipeline.py::_is_locked_down',
      },
    ],
  },
  {
    group: 'Egress',
    heading: 'Outbound traffic is constrained at send time',
    items: [
      {
        t: 'Registered callbacks only',
        d:
          'Arbitrary URLs are not acceptable. Every outbound callback destination lives in the RegisteredCallback table, created via an explicit POST /api/callbacks with a server-held secret.',
        ref: 'backend/routes_platform_connectors.py · models.RegisteredCallback',
      },
      {
        t: 'HTTPS-only + private-IP blocklist',
        d:
          'Scheme must be https. Hostnames resolving to 127.0.0.0/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7, fe80::/10 are rejected. AWS metadata (169.254.169.254) is blocked.',
        ref: 'backend/callback_client.py',
      },
      {
        t: 'DNS re-resolution at send time',
        d:
          'DNS is re-resolved for every outbound call, not just at registration — mitigates DNS rebinding. A hostname that passes registration can still be blocked on the actual send.',
        ref: 'backend/callback_client.py',
      },
      {
        t: 'HMAC v1 signatures',
        d:
          'X-Stryda-Signature: t=<unix>,v1=<hex-hmac-sha256> over f"{timestamp}.{body}". Receivers reject stale deliveries with skew > 5 min. Secret rotation keeps a 10-minute acceptance overlap.',
        ref: 'backend/callback_client.py',
      },
    ],
  },
  {
    group: 'Data at rest + in flight',
    heading: 'PII never lands in storage',
    items: [
      {
        t: 'Schema-driven redaction',
        d:
          'Fields marked x-sensitive: true on the tool schema are replaced with "[REDACTED:<kind>]" before the ledger write. Adapters still receive raw values — redaction lives at the audit boundary, not in execution.',
        ref: 'backend/redaction.py',
      },
      {
        t: 'Fallback regex pack',
        d:
          'Matches outside the schema are caught by a regex pack for PAN / SSN / email / phone / JWT / API-key-looking strings. Nested structures are walked recursively.',
        ref: 'backend/redaction.py',
      },
      {
        t: 'BYOK at rest',
        d:
          'Provider API keys (Anthropic, OpenAI) are Fernet-encrypted in UserProviderKey and decrypted only at proxy-call time. Keys do not appear in server logs.',
        ref: 'backend/routes_byok.py · backend/encryption.py',
      },
      {
        t: 'Audit isolation',
        d:
          'audit.record opens its own AsyncSession. A request rollback cannot erase the audit row. Commit failures enqueue to an on-disk JSONL retry queue reconciled by a dedicated script.',
        ref: 'backend/mcp/audit.py · backend/scripts/reconcile_audit.py',
      },
    ],
  },
  {
    group: 'Availability + kill controls',
    heading: 'When things go wrong you stay in control',
    items: [
      {
        t: 'Budget pause / resume',
        d:
          'POST /api/budget/pause halts all spend for a user without changing caps. POST /api/budget/resume lifts it. The primitive is intentionally cruder than a per-tool kill — it always works.',
        ref: 'backend/routes_budget.py',
      },
      {
        t: 'Per-tenant rate limit + concurrency caps',
        d:
          'Buckets keyed on (client_id, user_id). max_in_flight_per_client default 8, max_in_flight_per_user default 16. Noisy clients cannot starve others on the same account.',
        ref: 'backend/rate_limit.py',
      },
      {
        t: 'Reservation TTL sweeper',
        d:
          'Budget reservations default to a 60-second TTL. A crashed request that held cap is expired automatically by the sweeper on next read — no permanent budget hostage scenarios.',
        ref: 'backend/budget_service.py',
      },
      {
        t: 'Graceful degradation on Redis loss',
        d:
          'Rate limiter + reservation serialization fall back to in-process with a documented single-process limitation if Redis is unreachable. No hard-fail on a dependency wobble.',
        ref: 'backend/redis_service.py',
      },
    ],
  },
] as const;

/**
 * Response shape when an outbound callback is attempted to a private IP —
 * used in a code block on the page so the reader sees what the defense
 * actually does.
 */
export const callbackSample = {
  caption: 'What SSRF defense looks like in practice',
  bad: `POST /api/callbacks
{ "url": "https://169.254.169.254/latest/meta-data" }
→ 400 Bad Request
{ "error": "callback_url_private_ip",
  "reason": "Resolved to 169.254.169.254 (link-local)." }`,
  good: `POST /api/callbacks
{ "url": "https://hooks.acme.com/stryda" }
→ 201 Created
{ "id": "cb_01J...", "secret": "csk_live_…",
  "secret_prefix": "csk_live_0f4e", "rotatable_until": "2026-04-19T23:59Z" }`,
} as const;

/**
 * Threat → control table. Reads like an abbreviated threat model so a
 * security reviewer can skim it in under a minute.
 */
export const threatMap = {
  caption: 'Threat → control',
  rows: [
    ['Stolen DB dump', 'Argon2id-hashed bearers; no plaintext recoverable.', 'backend/mcp_auth.py'],
    ['Replayed tool call', 'Idempotency rows keyed on (user, key); duplicates replay instead of re-execute.', 'backend/idempotency.py'],
    ['SSRF via callback', 'HTTPS-only, private-IP blocklist, DNS re-resolved at send time.', 'backend/callback_client.py'],
    ['Oversized payload', '256 KB body cap + JSON depth 16, pre-parse.', 'backend/validation_helpers.py'],
    ['Concurrent overspend', 'Reserve-then-settle under BEGIN IMMEDIATE + per-user lock.', 'backend/budget_service.py'],
    ['PII in ledger', 'Schema-driven redaction at audit boundary; regex fallback pack.', 'backend/redaction.py'],
    ['Ledger tampering', 'Per-user SHA-256 hash chain; GET /api/ledger/verify returns first bad row.', 'backend/ledger_verify.py'],
    ['Approval bypass', 'resuming_from_escalation is server-only; client params are scrubbed.', 'backend/mcp_server.py::_scrub_client_supplied_marker'],
    ['Runaway spend', 'POST /api/budget/pause halts all spend without changing caps.', 'backend/routes_budget.py'],
  ] as const,
} as const;

export const cta = {
  headline: 'Bring your agents. Keep your controls.',
  sub:
    'If your security review is stuck on "what happens when the agent does X," show them the code pointers — every defense on this page is one file open away.',
  primaryCta: { label: 'Start onboarding', href: '/onboarding' },
  secondaryCta: { label: 'See the governance ledger', href: '/governance' },
} as const;
