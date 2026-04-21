/**
 * Structured copy for /integrations — what Stryda actually plugs into.
 *
 * Source of truth: backend/mcp/tools/governance.py (registered tools),
 * backend/routes_platform_connectors.py (callbacks), backend/routes_byok.py
 * (BYOK). Don't add anything here that doesn't exist in the registry.
 */

export const meta = {
  title: 'Integrations — Stryda',
  description:
    'One MCP server with two governance tools. Stryda issues authorize / deny / escalate decisions with signed attestations; the host (Claude Desktop, Cursor, Gumloop, Zapier, n8n, Make, or your own code) still makes the actual provider call.',
} as const;

export const hero = {
  tag: 'Integrations',
  headline: 'One server.',
  headlineAccent: 'Two governance tools.',
  sub:
    'Stryda speaks JSON-RPC 2.0 over HTTP/SSE. Every caller — MCP-native client, non-MCP webhook, SDK wrapper — uses the same auth, the same schema, the same idempotency contract, and gets the same signed attestation back.',
} as const;

export const namespaces = [
  {
    ns: 'stryda.check_action',
    glyph: 'pulse',
    tone: 'cyan',
    title: 'Authorize an action',
    summary:
      'Ask Stryda whether the agent may do something. Returns allow / deny / escalate plus a signed Ed25519 attestation the host can present as compliance evidence. Does NOT execute the action.',
    tools: [
      {
        name: 'stryda.check_action',
        side: 'readonly',
        risk: 'low',
        approval: 'policy-gated',
        d: 'Input: tool (the provider-side tool name the host intends to invoke), action_type (canonical policy category, e.g. email.send / slack.send / payments.refund / crm.write), args, optional cost_estimate_usd, optional idempotency_key. Output: decision, policy_id, scope_id, ledger_entry_id, attestation { jwt, jti, signed_at, expires_at, algorithm, kid }, next { action, approval_poll_url }.',
      },
    ],
    ref: 'backend/mcp/tools/governance.py',
  },
  {
    ns: 'stryda.record_outcome',
    glyph: 'wallet',
    tone: 'amber',
    title: 'Record the outcome',
    summary:
      'Report the result of an action Stryda previously authorized. Ties the outcome (succeeded / failed / skipped) back to the prior check_action attestation so the ledger reflects what actually happened downstream on your host.',
    tools: [
      {
        name: 'stryda.record_outcome',
        side: 'write',
        risk: 'low',
        approval: 'always',
        d: 'Input: attestation_jti, status, optional duration_ms, optional cost_usd, optional provider_ref (Stripe refund id, Gmail message id, etc.), optional error_message. Output: ledger_entry_id, linked boolean.',
      },
    ],
    ref: 'backend/mcp/tools/governance.py',
  },
  {
    ns: 'Three enforcement layers',
    glyph: 'agent',
    tone: 'accent',
    title: 'How callers reach Stryda',
    summary:
      'Pick the layer that matches your host. All three drop onto the same pipeline — validate → policy → approval → audit — and produce the same ledger entry.',
    tools: [
      {
        name: 'MCP-native',
        side: 'readonly',
        risk: 'low',
        approval: 'policy-gated',
        d: 'Claude Desktop, Cursor, custom MCP clients. The agent calls stryda.check_action directly over JSON-RPC 2.0 on /api/mcp.',
      },
      {
        name: 'Non-MCP webhook',
        side: 'readonly',
        risk: 'low',
        approval: 'policy-gated',
        d: 'Zapier, n8n, Make, Gumloop, ElevenLabs. Add a Stryda check step (HTTPS POST) before the action step; the action only fires on decision=allow.',
      },
      {
        name: 'SDK wrapper',
        side: 'readonly',
        risk: 'low',
        approval: 'policy-gated',
        d: 'For server-side code that is not MCP-aware. The Stryda SDK (packages/stryda-sdk-js, packages/stryda-sdk-python) wraps your existing provider-call code with a single governed() call.',
      },
    ],
    ref: 'docs/mcp-architecture.md',
  },
] as const;

export const callerSurfaces = [
  {
    t: 'MCP-native clients',
    glyph: 'agent',
    tone: 'accent',
    d: 'Claude Desktop, Cursor, custom MCP clients. Register Stryda as one server at /api/mcp; the agent calls stryda.check_action directly over JSON-RPC.',
    examples: ['Claude Desktop', 'Cursor', 'Zed (via MCP)', 'Custom Python / TS clients'],
  },
  {
    t: 'Non-MCP webhook',
    glyph: 'flow',
    tone: 'violet',
    d: 'Zapier, n8n, Make, Gumloop, ElevenLabs. Add a Stryda check step (HTTPS POST) before the action step — the downstream action step only fires on decision=allow. Stryda does not hold provider credentials; your workflow still makes the Zapier/n8n/Make action call itself.',
    examples: ['Zapier', 'n8n', 'Make', 'Gumloop'],
  },
  {
    t: 'Custom HTTPS clients',
    glyph: 'tool',
    tone: 'cyan',
    d: 'Any service that speaks JSON-RPC 2.0 over HTTPS can call Stryda. The contract is bearer auth + schema + idempotency key. The pipeline doesn\'t care who is calling.',
    examples: ['Internal Python services', 'Edge functions', 'Cron-driven workers'],
  },
  {
    t: 'BYOK model providers',
    glyph: 'cube',
    tone: 'amber',
    d: 'When the agent makes an LLM call through Stryda\'s proxy (optional), the API key is read from UserProviderKey, decrypted on use, and never logged. Anthropic and OpenAI today.',
    examples: ['Anthropic Claude', 'OpenAI'],
  },
] as const;

export const callbackTargets = [
  {
    t: 'Approval notifications',
    d: 'When the pipeline escalates, an HMAC-signed POST hits your registered URL with the escalation_id and the redacted call summary.',
    ref: 'backend/callback_client.py',
  },
  {
    t: 'Audit fan-out',
    d: 'Subscribe a callback to ledger writes for off-platform retention or SIEM ingest. Same signing, same allowlist.',
    ref: 'backend/routes_platform_connectors.py',
  },
  {
    t: 'Record-outcome fan-out',
    d: 'When your host posts stryda.record_outcome after executing an action, Stryda forwards an HMAC-signed copy of the outcome row to your registered URL for SIEM / data-lake ingest.',
    ref: 'backend/routes_webhooks.py',
  },
] as const;

export const onRoadmap = [
  'Native Python SDK verifyAttestation helper (JS ships first)',
  'JWKS key rotation cadence documentation',
  'Non-MCP webhook client library (drop-in for Zapier / Make code steps)',
  'Postgres event-sink for ledger fan-out',
];

export const cta = {
  headline: 'Plug in once. Govern every call.',
  sub: 'Onboarding wires your MCP client, your callback URL, and your budget cap in under ten minutes — and every call from that point on is on the ledger.',
  primaryCta: { label: 'Start onboarding', href: '/onboarding' },
  secondaryCta: { label: 'Read the architecture', href: '/architecture' },
} as const;
