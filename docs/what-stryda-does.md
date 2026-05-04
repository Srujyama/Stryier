# What Stryda does

A one-pager you can share. Last updated 2026-04-29.

---

## In one sentence

Stryda is the runtime control plane for AI agent tool calls. When your agent decides to do something that touches the real world — refund a customer, send an email, write to a CRM — Stryda authorizes the action, records a tamper-evident receipt, and gives you something an auditor will accept.

## The problem

AI agents are starting to take real actions inside companies — refunds, outbound messages, calendar writes, internal API calls. Every one of those calls is a potential incident:

- The agent took an action your policy didn't allow
- The agent took the right action but with wrong arguments
- The agent retried after a transient error and now you're refunding the customer twice
- A regulator asks "prove what your agent did and why" and you have a Slack thread for an answer

These aren't model bugs. They're operational failures at the **tool-call layer** — the moment between "the model decides to do X" and "X happens in Stripe." That layer has no native governance in MCP, the Anthropic SDK, OpenAI's tool-use API, or any agent framework.

That's the layer Stryda lives at.

## What Stryda actually is

A **hosted SaaS** that sits between your agent and the tools it calls. Two tools, one pipeline, three integration paths.

### The two tools

Every Stryda integration exposes the same two tools to your agent:

1. **`stryda_check_action`** — Before the agent executes a tool, it asks: "Am I allowed to do this?" Stryda evaluates your policies, validates the inputs, checks the budget, and returns one of `allow`, `escalate` (await human approval), or `deny`. Returns a signed Ed25519 attestation as proof.

2. **`stryda_record_outcome`** — After the agent runs the tool, it reports what happened. Stryda closes the audit row with the actual cost, latency, provider receipt ID, success/failure status — whatever the tool produced.

That's the whole product surface. Your agent calls these two tools; Stryda does the rest.

### The one pipeline

Five enforcement layers run in order on every call:

1. **Auth** — Argon2id-hashed bearer tokens, prefix-indexed lookup, rotation overlap so you can rotate keys without breaking running agents
2. **Validation** — strict JSON Schema (Draft 2020-12), 256 KB body cap, depth cap, sensitive-field redaction at the audit boundary
3. **Policy + idempotency** — your scope rules, your approval requirements, mandatory idempotency key on writes (so a retry never double-bills)
4. **Budget + rate** — per-agent cost caps, reserve/settle accounting under transactional locks, per-tenant rate limits
5. **Audit + attestation** — append a row to the per-user SHA-256 hash chain, mint an Ed25519 JWT receipt verifiable offline against published JWKS

Every call goes through every layer. There is no fast path that skips audit.

### Two integration paths

You connect Stryda the way that fits your stack — same governance behind both:

| Path | What it is | Best for |
|---|---|---|
| **MCP-native** | `POST /api/mcp` — JSON-RPC 2.0 with the standard MCP transport | Claude Desktop, Cursor, Anthropic API + MCP, custom MCP clients |
| **L3 SDK** | `stryda-sdk-python` / `stryda-sdk-js` from PyPI/npm with `x-api-key` auth | Server-side agents that aren't MCP-native (Python scripts calling OpenAI directly, custom tool-use loops) |

Both synthesize the same `check_action` call into the same pipeline. One product, two transports.

## Three things this gives you that nothing else does

### 1. A verifiable ledger of what your agents actually did

Every authorized action and every recorded outcome lands in a per-user hash chain. Each row's `previous_hash` is the prior row's `integrity_hash`. Tamper with one row and every subsequent row's hash diverges from what was signed at the time. The customer (or an auditor working with the customer's API key) can hit `GET /api/ledger/verify` and walk the chain to confirm integrity. Receipts themselves are independently verifiable offline against the JWKS — no API key needed for that path.

This is the "what happened" half of governance.

### 2. Signed attestations regulators can verify offline

Every `check_action` returns an Ed25519-signed JWT receipt. Public keys are at `/api/.well-known/jwks.json`. An auditor can take any historical receipt, fetch the JWKS, and verify the signature **without calling Stryda** — using off-the-shelf JWT libraries. Same model used by AWS IAM, GitHub, OAuth — adapted to "this agent was authorized to do this exact thing at this exact time."

This is the "prove what happened" half of governance.

### 3. Idempotency that actually holds under retry

Agents retry. Networks blip. The same tool call lands twice. Without idempotency, you've now refunded a customer twice and there's no easy way to know. Stryda requires an idempotency key on every write call. Same key + same args = replayed prior decision (no second action). Same key + different args = rejected with a structured error (caller bug, surfaced fast).

This is the "but what if it retries" half of governance — the part most agent stacks just don't have.

## What Stryda is *not*

Honest framing because the AI-governance space is crowded with adjacent products:

| You might think we are | We're not |
|---|---|
| An AI firewall that scans prompts | That's L1 (WitnessAI, Lakera). We don't see prompts. |
| An observability tool for agent traces | That's L2 (LangSmith, Arize). We don't replay reasoning. |
| An offline compliance dashboard | That's L5 (Credo AI, IBM watsonx.gov). We're the runtime substrate they read from. |
| A no-code automation platform | We're not. We don't host adapters or hold provider credentials. |
| A SaaS-credential broker | We never see your Stripe key, your Gmail token, or your internal API tokens. The host runs the action; we authorize and record. |

We sit at exactly one layer (L3, the tool-call layer). Everything else is somebody else's job.

## Who this is for

**Best fit today:**
- AI-native startups running MCP-compatible agents in production
- Seed → Series A B2B SaaS shipping agent features (support bots, outbound SDR, ops copilots)
- Engineering teams that own their agent stack and need governance as an engineering line item, not a compliance department deliverable

**Longer sales cycle, higher value:**
- Series A–B in regulated verticals (fintech, healthtech, legal AI) where the compliance receipt is the business case

**Probably not a fit yet:**
- F500 wall-to-wall procurement with multi-quarter security review (we're shipping fast, not optimizing for that)
- Pure no-code automation customers who don't run any code themselves

## How fast can you integrate

- **MCP client (Claude Desktop, Cursor)**: paste a JSON snippet into the config, restart, done. ~2 minutes.
- **Custom Anthropic SDK agent**: install `stryda-sdk-python`, add a `governed()` context manager around tool calls. ~10 minutes.
- **Existing webhook-based agent**: configure HMAC, point at the ingest endpoint. ~30 minutes.

In all three cases your agent gains: pre-flight policy checks, mandatory idempotency on writes, per-call attestations, and a hash-chained audit ledger. You change zero lines of business logic.

## The product principles we won't compromise on

These exist because they're the only way the product makes sense:

1. **BYO-key, always.** We never hold your Stripe key, Gmail token, or internal API tokens. Your agent runs the action; we authorize and record. This is a security guarantee, not a feature.
2. **Cross-model, cross-host.** Anthropic, OpenAI, Gemini, self-hosted — Stryda governs the call, not the model. Single-vendor governance is your model vendor's job, not ours.
3. **One pipeline.** Both transports (MCP and SDK) land in the same five-layer pipeline. There is no escape hatch. No "fast path." No exception that skips audit.
4. **Verifiable, not just logged.** Hash-chained ledger + Ed25519 attestations + public verify endpoints. "We logged it" isn't governance; "an auditor can verify it themselves without calling us" is.

## What's live today

- MCP transport — production at `https://mcp.stryda.ai/api/mcp`
- SDK — `stryda-sdk` on PyPI 0.1.0, `@stryda/sdk` on npm
- Scope import — upload a PDF/text/JSON agent spec, Claude proposes scope rules with rationale, customer reviews per-rule and applies
- Ledger verify — `GET /api/ledger/verify` (auth-gated; customer or their auditor with the customer's API key)
- Public JWKS — `GET /api/.well-known/jwks.json`
- Both governance tools registered (`stryda_check_action`, `stryda_record_outcome`), named to Anthropic's MCP pattern
- 598 backend tests + 14 Python SDK tests passing on every commit

---

## Want to try it

The fastest path is the MCP route — works with anything that speaks MCP (Claude Desktop, Cursor, your own MCP client). Roughly:

1. Sign up, get a bearer token
2. Drop a 6-line snippet into your client's MCP config
3. Restart
4. Your agent now sees `stryda_check_action` and `stryda_record_outcome` as available tools

Setup guides for every supported client are inside the product at the `/onboarding` page and at `https://mcp.stryda.ai/docs/connect`.

---

*Questions, problems, or "this doesn't actually work the way the doc says" — please reply to whoever shared this with you. We'd rather hear about a gap than have you assume the doc is right.*
