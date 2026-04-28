/**
 * /integrations page copy.
 *
 * Voice rules (per marketing/CLAUDE.md):
 *  - This is a SEO + reference page. The buyer landing here is asking
 *    "does this work with my framework?" and wants a one-line yes/no
 *    plus an install command. Don't oversell.
 *  - The hero of the WEBSITE stays MCP-native. This page is the per-
 *    framework reference; the homepage doesn't change.
 *  - Honest labeling: "official" packages are ones we maintain and CI;
 *    "example" entries are copy-paste-grade reference code, clearly
 *    labeled. Do not call examples "integrations" — that implies CI.
 *  - Every entry must cite the backend or package path it's backed by
 *    in a code comment, per CLAUDE.md claim discipline.
 */

export const meta = {
  title: 'Integrations — Stryda',
  description:
    'Drop-in adapters and reference examples for the agent frameworks you already run — LangChain, LangGraph, CrewAI, OpenAI Agents, Vercel AI, and more. All Layer-3 SDK adapters; the MCP path remains the hero.',
} as const;

export const hero = {
  eyebrow: 'Integrations',
  headline: 'Works with the agent runtime you already use.',
  sub:
    'For agents that speak MCP, point your client at our endpoint and you are done. For everything else, drop in the framework adapter and your tool calls flow through the same pipeline — same decision, same ledger, same receipt.',
} as const;

/**
 * Tier 1 — Official adapters with CI coverage.
 *
 * Each row points at a real package in this repo:
 *  - langchain      → packages/stryda-langchain/
 *  - langgraph      → packages/stryda-langgraph/
 *  - crewai         → packages/stryda-crewai/
 *  - openai-agents  → packages/stryda-openai-agents/
 *
 * Add a row here ONLY when the corresponding package has tests in
 * this repo. Examples-only frameworks go under ``examples`` below.
 */
export const officialAdapters = {
  eyebrow: 'Official adapters',
  headline: 'Drop-in packages we maintain.',
  intro:
    'Each adapter wraps your framework\'s native tool primitive so the agent sees an identical tool. Behind it: the same check_action → execute → record_outcome handshake the SDK uses everywhere.',
  rows: [
    {
      name: 'LangChain',
      pkg: 'stryda-langchain',
      install: 'pip install stryda-langchain',
      blurb:
        'Wrap any BaseTool, or attach a single callback to your AgentExecutor. Both async and sync paths covered.',
      docs: 'https://docs.stryda.ai/integrations/langchain',
    },
    {
      name: 'LangGraph',
      pkg: 'stryda-langgraph',
      install: 'pip install stryda-langgraph',
      blurb:
        'Drop a policy node into your state graph. Aggregates parallel tool decisions into a single allow/deny step.',
      docs: 'https://docs.stryda.ai/integrations/langgraph',
    },
    {
      name: 'CrewAI',
      pkg: 'stryda-crewai',
      install: 'pip install stryda-crewai',
      blurb:
        'Wrap a CrewAI BaseTool. The crew sees an identical tool; we gate the call. BYO-key — the host still runs the action.',
      docs: 'https://docs.stryda.ai/integrations/crewai',
    },
    {
      name: 'OpenAI Agents SDK',
      pkg: 'stryda-openai-agents',
      install: 'pip install stryda-openai-agents',
      blurb:
        'Wrap a FunctionTool. Returns a new FunctionTool with the same name, description, and schema; the call flows through us.',
      docs: 'https://docs.stryda.ai/integrations/openai-agents',
    },
  ],
} as const;

/**
 * Tier 2 — Reference examples shipped in the SDK packages.
 *
 * Backed by:
 *  - packages/stryda-sdk-python/examples/{autogen,pydantic_ai,llamaindex}_governed_tool.py
 *  - packages/stryda-sdk-js/examples/{vercel_ai,openai_function_calling,mastra}.ts
 *
 * These are clearly labeled "example, not yet covered by CI" both on
 * the page and in the source files. If a buyer asks for a TIer-1
 * adapter, that's the migration path: the example becomes the
 * starting point.
 */
export const examples = {
  eyebrow: 'Reference examples',
  headline: 'Working snippets you can copy in.',
  intro:
    'For frameworks where we ship example code rather than a maintained adapter. Each example is a single file with the full check_action → execute → record_outcome shape — copy it, adapt it, ship it.',
  rows: [
    {
      name: 'Vercel AI SDK',
      kind: 'TypeScript example',
      blurb: 'tool({ ... }) wrapped in our governed() helper. Stripe-flavored refund tool included.',
      docs: 'https://docs.stryda.ai/integrations/vercel-ai',
    },
    {
      name: 'Raw OpenAI function-calling',
      kind: 'TypeScript example',
      blurb: 'A hand-rolled tool-calling loop against the OpenAI Chat Completions API — no agent framework required.',
      docs: 'https://docs.stryda.ai/integrations/openai-function-calling',
    },
    {
      name: 'Mastra',
      kind: 'TypeScript example',
      blurb: 'createTool() with the execute body funnelled through governed(). Wires into Mastra Agents unchanged.',
      docs: 'https://docs.stryda.ai/integrations/mastra',
    },
    {
      name: 'AutoGen',
      kind: 'Python example',
      blurb: 'Wrap any function before register_for_execution. Works on both sides of a ConversableAgent pair.',
      docs: 'https://docs.stryda.ai/integrations/autogen',
    },
    {
      name: 'Pydantic AI',
      kind: 'Python example',
      blurb: '@agent.tool_plain decorator with the body in our context manager. Returns the deny reason as a string the LLM can read.',
      docs: 'https://docs.stryda.ai/integrations/pydantic-ai',
    },
    {
      name: 'LlamaIndex',
      kind: 'Python example',
      blurb: 'FunctionTool.from_defaults pointed at a governed function. Drop into ReActAgent.from_tools as usual.',
      docs: 'https://docs.stryda.ai/integrations/llamaindex',
    },
  ],
} as const;

/**
 * Tier 3 — Native protocols.
 *
 * These point at /architecture and the SDK quickstart rather than a
 * specific framework. The MCP entry is here so we don't bury the lede:
 * MCP-native agents need no adapter at all.
 */
export const native = {
  eyebrow: 'Native protocols',
  headline: 'No framework, no adapter.',
  intro:
    'If your agent already speaks MCP, point it at our endpoint and skip every adapter on this page. If it speaks plain HTTP, two endpoints are all you need.',
  rows: [
    {
      name: 'MCP-native (Claude Desktop, Cursor, custom)',
      kind: 'Native protocol',
      blurb: 'Your existing MCP client connects to our endpoint with a bearer token. No SDK install, no code changes.',
      docs: 'https://docs.stryda.ai/integrations/raw-mcp',
    },
    {
      name: 'Raw HTTP',
      kind: 'curl-friendly',
      blurb: 'Two POST endpoints, x-api-key auth. Anything that can POST JSON can integrate in five minutes.',
      docs: 'https://docs.stryda.ai/integrations/raw-http',
    },
  ],
} as const;

export const finalCta = {
  eyebrow: 'Get a key',
  headline: 'Same key works everywhere.',
  body:
    'One stryda_live_* key authenticates every adapter on this page. Get yours in the developer console, then pick whichever adapter matches the framework you already run.',
  primaryCta: { label: 'Sign up', href: '/signup' },
  secondaryCta: { label: 'Read the architecture', href: '/architecture' },
} as const;
