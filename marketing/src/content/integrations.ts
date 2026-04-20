/**
 * Structured copy for /integrations — what Stryda actually plugs into.
 *
 * Source of truth: backend/mcp/tools/*.py (registered tools), backend/
 * routes_platform_connectors.py (callbacks), backend/routes_byok.py (BYOK).
 * Don't add anything here that doesn't exist in the registry.
 */

export const meta = {
  title: 'Integrations — Stryda',
  description:
    'One MCP server with namespaced tools. Stryda plugs into MCP-native clients (Claude Desktop, Cursor), no-code orchestrators (Zapier, n8n, Make), and any HTTPS JSON-RPC caller — without bypassing the pipeline.',
} as const;

export const hero = {
  tag: 'Integrations',
  headline: 'One server.',
  headlineAccent: 'Namespaced tools.',
  sub:
    'Stryda speaks JSON-RPC 2.0 over HTTP/SSE. Every caller — MCP client, no-code orchestrator, custom HTTPS service — uses the same auth, the same schema, the same idempotency contract.',
} as const;

export const namespaces = [
  {
    ns: 'comms.*',
    glyph: 'pulse',
    tone: 'cyan',
    title: 'Communications',
    summary:
      'Outbound messaging on the user\'s connected workspace. Slack and Gmail today.',
    tools: [
      {
        name: 'comms.send_slack_message',
        side: 'write',
        risk: 'low',
        approval: 'policy-gated',
        d: 'Posts to a channel in the user\'s connected Slack. Requires the channel id and a body.',
      },
      {
        name: 'comms.send_email',
        side: 'write',
        risk: 'medium',
        approval: 'policy-gated',
        d: 'Sends through the user\'s connected Gmail. To/subject/body; attachments not yet wired.',
      },
    ],
    ref: 'backend/mcp/tools/comms.py',
  },
  {
    ns: 'payments.*',
    glyph: 'wallet',
    tone: 'amber',
    title: 'Payments',
    summary:
      'Money-moving actions. Every tool here is registered requires_approval=True so the pipeline always escalates before the adapter runs.',
    tools: [
      {
        name: 'payments.create_refund',
        side: 'write',
        risk: 'high',
        approval: 'always',
        d: 'Creates a refund on a previously captured charge. Requires charge_id and amount_cents.',
      },
    ],
    ref: 'backend/mcp/tools/payments.py',
  },
  {
    ns: 'crm.*',
    glyph: 'agent',
    tone: 'accent',
    title: 'CRM',
    summary:
      'Writes on the user\'s connected CRM. HubSpot is wired today; Salesforce is on the roadmap, not the registry.',
    tools: [
      {
        name: 'crm.create_contact',
        side: 'write',
        risk: 'low',
        approval: 'policy-gated',
        d: 'Creates a HubSpot contact with email + name. Idempotency keyed on email.',
      },
    ],
    ref: 'backend/mcp/tools/crm.py',
  },
  {
    ns: 'workflow.*',
    glyph: 'flow',
    tone: 'violet',
    title: 'Workflow forwarders',
    summary:
      'Forward into the user\'s no-code orchestrator. Downstream shape is user-defined under a locked-down wrapper that opts into x-pass-through explicitly.',
    tools: [
      {
        name: 'workflow.zapier_action',
        side: 'write',
        risk: 'medium',
        approval: 'policy-gated',
        d: 'Triggers a registered Zap. Wrapper carries name + payload; downstream is your Zap definition.',
      },
      {
        name: 'workflow.n8n_trigger',
        side: 'write',
        risk: 'medium',
        approval: 'policy-gated',
        d: 'Calls an n8n webhook trigger. Same wrapper, your downstream.',
      },
      {
        name: 'workflow.make_scenario',
        side: 'write',
        risk: 'medium',
        approval: 'policy-gated',
        d: 'Runs a Make scenario. Same wrapper, your downstream.',
      },
    ],
    ref: 'backend/mcp/tools/workflow.py',
  },
] as const;

export const callerSurfaces = [
  {
    t: 'MCP-native clients',
    glyph: 'agent',
    tone: 'accent',
    d: 'Claude Desktop, Cursor, custom MCP clients. Register Stryda as one server at /api/mcp; everything else is the protocol.',
    examples: ['Claude Desktop', 'Cursor', 'Zed (via MCP)', 'Custom Python / TS clients'],
  },
  {
    t: 'No-code orchestrators',
    glyph: 'flow',
    tone: 'violet',
    d: 'Zapier, n8n, Make. The agent step in your workflow calls workflow.zapier_action / workflow.n8n_trigger / workflow.make_scenario — Stryda governs the call, your Zap/n8n/Make handles the downstream shape.',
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
    t: 'Connector sync events',
    d: 'When a connected platform (Slack, HubSpot, Stripe) emits an event Stryda forwards an HMAC-signed copy to your registered URL.',
    ref: 'backend/routes_webhooks.py',
  },
] as const;

export const onRoadmap = [
  'Salesforce CRM adapter (registry stub exists)',
  'Workspace-wide Slack DM (currently channel-only)',
  'Stripe Connect support for partner platforms',
  'Native Microsoft Teams adapter',
  'Postgres event-sink for ledger fan-out',
];

export const cta = {
  headline: 'Plug in once. Govern every call.',
  sub: 'Onboarding wires your MCP client, your callback URL, and your budget cap in under ten minutes — and every call from that point on is on the ledger.',
  primaryCta: { label: 'Start onboarding', href: '/onboarding' },
  secondaryCta: { label: 'Read the architecture', href: '/architecture' },
} as const;
