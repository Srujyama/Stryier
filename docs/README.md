# Stryda Docs

Documentation for using Stryda — putting governance in front of your AI agent's tool calls.

If you're new, start at one of these depending on your stack:

- 🎯 **[MCP setup guide](./mcp-setup-guide.md)** — Claude Desktop, Cursor, or any MCP-native agent. From sign-up to first governed call in 5 minutes.
- 🐍 **[SDK quickstart](./sdk-quickstart.md)** — Python or TypeScript SDK for non-MCP agents (custom scripts, frameworks).

---

## Setup

| Doc | When to read it |
|-----|-----------------|
| [MCP setup guide](./mcp-setup-guide.md) | Your agent already speaks MCP (Claude Desktop, Cursor, custom). Recommended hero path. |
| [SDK quickstart](./sdk-quickstart.md) | You're integrating from a Python or TypeScript codebase that isn't MCP-native. |

## Framework integrations

Each framework has its own one-page reference plus links to the package README and example file.

### Official adapters (CI-tested)

- [LangChain](./integrations/langchain.md) — `stryda-langchain`
- [LangGraph](./integrations/langgraph.md) — `stryda-langgraph`
- [CrewAI](./integrations/crewai.md) — `stryda-crewai`
- [OpenAI Agents SDK](./integrations/openai-agents.md) — `stryda-openai-agents`

### Reference examples (community-grade)

- [Vercel AI SDK](./integrations/vercel-ai.md)
- [Raw OpenAI function-calling](./integrations/openai-function-calling.md)
- [Mastra](./integrations/mastra.md)
- [AutoGen](./integrations/autogen.md)
- [Pydantic AI](./integrations/pydantic-ai.md)
- [LlamaIndex](./integrations/llamaindex.md)

### Native protocols

- [Raw MCP (curl-friendly reference)](./integrations/raw-mcp.md)
- [Raw HTTP](./integrations/raw-http.md)

## Operational guides

- [Your first policy](./guides/first-policy.md) — write the rule that escalates refunds over $1000.
- [Handling denials](./guides/handling-denials.md) — what your code should do when Stryda says no or "ask a human."
- [Verify an attestation offline](./guides/verify-attestation-offline.md) — what to hand an auditor.
- [Testing your governance setup](./guides/testing-governance.md) — make sure the policies you wrote actually work.

## Architecture & deeper reading

- [System architecture](./system-architecture.md) — how the two enforcement layers (MCP-native and SDK) funnel into one pipeline.
- [MCP control-plane design](./mcp-architecture.md) — protocol-level treatment of the MCP transport.
- Public website: [stryda.ai/architecture](https://stryda.ai/architecture), [stryda.ai/security](https://stryda.ai/security).

## Looking for something else

- **Want to evaluate before signing up?** Try the curl example in [raw HTTP](./integrations/raw-http.md) — anonymous accounts can't make calls, but you can see the request/response shape.
- **Pricing?** [stryda.ai/pricing](https://stryda.ai/pricing).
- **Bug or doc issue?** Open one at the GitHub repo (`Srujyama/Stryda`).
