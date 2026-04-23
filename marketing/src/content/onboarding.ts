/**
 * Structured copy for /onboarding — the marketing-side explainer for how
 * a new customer connects their agents to Stryda. The authenticated
 * counterpart lives at /onboarding inside the React SPA (OnboardingPage).
 * This page sells the shape of the flow; the app runs it.
 */

export const meta = {
  title: 'Onboarding — Stryda',
  description:
    'Point your MCP client at Stryda, pick a policy pack, and every call from that moment on is authorized, budgeted, and recorded. Under ten minutes.',
} as const;

export const hero = {
  tag: 'Onboarding',
  headline: 'From zero to governed.',
  headlineAccent: 'in under ten minutes.',
  sub:
    'One endpoint, one bearer token, one policy pack. Onboarding happens at /onboarding inside the app — this page is the tour before you sign up.',
} as const;

/**
 * Five actual steps, aligned to the authenticated OnboardingPage flow.
 * Each step cites the backend endpoint or service that powers it.
 */
export const steps = [
  {
    n: '01',
    t: 'Create a workspace',
    d:
      'Sign in with email or Google. Stryda provisions your account row, default AccountBudget, and the empty per-user ledger genesis block.',
    ref: 'backend/auth.py · backend/budget_service.py',
  },
  {
    n: '02',
    t: 'Issue an MCP bearer',
    d:
      'POST /api/mcp-clients creates a token. The plaintext is shown exactly once in the UI; the server stores only the argon2id hash and a 12-char prefix. Rotation and revocation are endpoints away.',
    ref: 'backend/routes_mcp_clients.py · backend/mcp_auth.py',
  },
  {
    n: '03',
    t: 'Point your client at /api/mcp',
    d:
      'Your host (Claude Desktop, Cursor, a custom agent, a Zapier / n8n / Make / Gumloop step, or a server-side SDK wrapper) authenticates with Bearer <token> and calls stryda.check_action before every consequential action. Stryda does not hold your provider credentials; your host still executes the actual tool call after receiving decision=allow.',
    ref: 'backend/mcp_server.py',
  },
  {
    n: '04',
    t: 'Pick a policy pack',
    d:
      'POST /api/governance/policy-packs/{key}/deploy materializes a curated set of GovernancePolicy rows that the runtime engine enforces on every tool call. Undeploy to remove.',
    ref: 'backend/routes_policy_packs.py · backend/mcp/policy.py',
  },
  {
    n: '05',
    t: 'Set a budget and register a callback',
    d:
      'Set account and per-call budget caps. Register an outbound callback URL (HTTPS-only, allowlisted, HMAC-signed) for approval notifications or downstream webhooks.',
    ref: 'backend/routes_budget.py · backend/routes_platform_connectors.py',
  },
] as const;

/**
 * "What your client sees" code sample — useful for engineers evaluating
 * whether their own MCP client can talk to Stryda.
 */
export const clientSample = {
  caption: 'Your MCP client after onboarding',
  request: `# List tools available to this user on this client
curl https://stryda.ai/api/mcp \\
  -H 'Authorization: Bearer stryda_live_0f4e8a…' \\
  -H 'Content-Type: application/json' \\
  -d '{ "jsonrpc":"2.0","id":"1","method":"tools/list" }'`,
  response: `{
  "jsonrpc":"2.0", "id":"1",
  "result": {
    "tools": [
      { "name":"stryda.check_action",   "category":"governance", "side_effects":"readonly", "risk":"low",
        "description":"Ask Stryda whether an action is authorized. Returns allow / deny / escalate plus a signed attestation. Does NOT execute the action." },
      { "name":"stryda.record_outcome", "category":"governance", "side_effects":"write",    "risk":"low",
        "description":"Report the result of an action Stryda previously authorized, binding status + provider_ref to the prior attestation." }
    ]
  }
}`,
} as const;

/**
 * Integration surfaces — where Stryda actually plugs in today.
 */
export const surfaces = [
  {
    t: 'MCP-native clients',
    d: 'Claude Desktop, Cursor, any MCP client. The agent calls stryda.check_action on the one registered server at /api/mcp; it then makes the provider call itself on decision=allow and reports back via stryda.record_outcome.',
  },
  {
    t: 'Non-MCP webhook',
    d:
      'Zapier, n8n, Make, Gumloop, ElevenLabs. Add a Stryda check step (HTTPS POST) before any consequential action step. The action step only fires when decision=allow; your workflow still makes the downstream call itself.',
  },
  {
    t: 'SDK wrapper',
    d:
      'Server-side code that is not MCP-aware. The Stryda SDKs (packages/stryda-sdk-js, packages/stryda-sdk-python) expose a single governed() call that wraps your provider-call code with the check → execute → record loop.',
  },
] as const;

/**
 * What a successful 10-minute onboarding yields. Every claim maps to a
 * real capability shipped by S1–S5.
 */
export const youGet = [
  'A hardened MCP bearer you can rotate and revoke.',
  'A per-user ledger chain seeded with the genesis row — your audit evidence starts accumulating on the first call.',
  'An AccountBudget row with a default cap, reservable + settleable.',
  'A policy pack that turns into real GovernancePolicy rows the runtime engine enforces.',
  'An HTTPS allowlist for outbound callbacks with an HMAC secret you control.',
  'A ledger verify endpoint you can wire into your own monitoring.',
] as const;

export const cta = {
  headline: 'Ten minutes from "what is this" to "every action is governed."',
  sub:
    'Onboarding runs inside the app at /onboarding. You can see it before you commit — the page on the other side is exactly the flow this page describes.',
  primaryCta: { label: 'Open /onboarding', href: '/onboarding' },
  secondaryCta: { label: 'See the product architecture', href: '/product' },
} as const;
