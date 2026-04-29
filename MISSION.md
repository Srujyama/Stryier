# MISSION.md — Stryda, the one-pager

**If this document disagrees with anything else in the repo, this document wins.** Update this file when direction changes; propagate from here outward.

---

## What Stryda is (60 seconds)

Stryda is an **MCP-native runtime control plane for AI agent tool calls.** When an agent decides to refund a customer, send an email, register a webhook, or write to a CRM, that tool call passes through one pipeline with five enforcement layers before it executes:

1. **Auth** — Argon2id MCP bearer, prefix-indexed, rotation overlap
2. **Validation + redaction** — Draft 2020-12 JSON Schema, additionalProperties:false, 256 KB body cap, depth cap 16, x-sensitive redaction at the audit boundary
3. **Policy + idempotency** — per-user tool grants, allow/deny/escalate, mandatory idempotency key on writes, state-machine replay
4. **Budget + rate** — reserve/settle under BEGIN IMMEDIATE, per-tenant rate buckets, concurrency caps
5. **Audit + attestation** — per-user SHA-256 hash chain with public verify endpoint, Ed25519 JWT attestation (JWKS-published), HMAC-signed callbacks with SSRF defense

The host (Claude Desktop, Cursor, a custom agent) executes the action itself. Stryda authorizes and records — we never hold provider credentials.

## Where we sit in the stack

```
L0  Human / UI
L1  Model API call            ← WitnessAI, Lakera, Prompt Security
L2  Agent reasoning / orchestration   ← LangSmith, Arize, Anthropic Skills, OpenAI AgentKit
L3  TOOL CALL ★ STRYDA ★      ← Microsoft AGT (OSS lib), Cloudflare MCP (infra gateway)
L4  Adapter execution         ← Stripe / Gmail / Salesforce / internal APIs
L5  Offline compliance        ← Credo AI, Holistic AI, IBM watsonx.gov, Zenity
```

**We are the only hosted SaaS at L3** with verifiable ledger + Ed25519 attestations + idempotency + budget reservations as one integrated product.

## ICP

**Primary (where we win now):**
- AI-native startups running MCP-compatible agents in production (Claude Desktop, Cursor, Anthropic API + MCP, custom Python/TS)
- Seed → Series A B2B SaaS with agents in the product (support bots, outbound SDR, ops copilots)

**Secondary (longer sales cycle, higher ACV):**
- Regulated Series A–B: fintech, healthtech, legal AI

**Explicitly not our ICP:**
- No-code automation agencies. We govern MCP-native and SDK-wrapped agent runtimes, not webhook automations.

## The wedge (our moat, stated plainly)

Four-way intersection nobody else occupies:

1. **MCP-native transport** (Anthropic's emerging enterprise standard)
2. **Runtime action-layer pipeline** (not prompt-layer, not offline)
3. **Hash-chained verifiable ledger + Ed25519 attestations** (published JWKS, public verify endpoint)
4. **Cross-model, cross-host** (Anthropic/OpenAI/Gemini/self-hosted, any agent runtime)

Any single leg exists elsewhere. All four together — empty.

## Internal compass: "Palantir for AI agents"

Use this framing **only inside the team — never in marketing copy, landing pages, decks, or sales calls.**

Structurally, Stryda occupies the same position for agent tool calls that Palantir occupies for regulated enterprise decisions: the runtime substrate that mediates every consequential action and produces a verifiable record an auditor will accept. Both are vertically integrated runtime + system-of-record (not a BI layer reading someone else's logs); both monetize on being the chokepoint for regulated actions, not on seats. The shape of the moat is the same — own the substrate, own the record.

**Why we don't say it externally:**
- Palantir's posture is forward-deployed services + bespoke ontology per customer. We are the opposite: MCP-native, BYO-key, self-serve, one pipeline for everyone. The label drags FDE/services baggage that scares off the AI-native startup ICP.
- Palantir owns the data model. We deliberately don't — the host executes, we never hold provider creds. Same shape, opposite posture.
- "Palantir for X" pattern-matches to defense/intel buyers. Wrong segment.

**How to use it internally:** when a proposed feature pulls us toward dashboard-only, observability-only, or post-hoc compliance, ask "does Palantir-for-agents do this?" If the answer is no — if it's not substrate, not record, not chokepoint — the feature is off-mission regardless of how good it looks. This is the same gut-check `CLAUDE.md` already encodes ("are we still L3?"), but with a sharper image.

## Competitors by layer

| Layer | Product | Overlap |
|---|---|---|
| L1 prompt firewall | WitnessAI ($100M val), Lakera, Prompt Security | None on enforcement path |
| L2 observability | LangSmith, Arize, Galileo | None on gating |
| L2 vendor-native | Anthropic Skills + admin, OpenAI AgentKit/Frontier | Single-vendor only; can't govern multi-model |
| **L3 (our zone)** | **Microsoft AGT** (OSS, free, self-host) | Real threat on features |
| **L3 (our zone)** | **Cloudflare MCP** (infra gateway) | Real threat on distribution |
| L5 offline compliance | Credo AI ($105M val), Holistic AI, IBM watsonx.gov | Potential partner — we feed evidence into their dashboards |
| L5 shadow-AI | Zenity | Tangential — they find agents, we govern actions |

## Product surface (what actually ships)

**The tool surface is two tools**, registered in `backend/mcp/tools/governance.py`:
- `stryda_check_action` — agent asks for authorization; returns allow/deny/escalate + signed Ed25519 attestation
- `stryda_record_outcome` — agent reports the result; binds provider_ref + cost to the attestation

(Names use underscores to satisfy Anthropic's MCP tool-name pattern `^[a-zA-Z0-9_-]{1,64}$`. Dotted aliases `stryda.check_action` / `stryda.record_outcome` are preserved at the registry layer for back-compat.)

**Two enforcement-layer entry points, one pipeline:**
- MCP-native — `backend/mcp_server.py` — JSON-RPC 2.0 over HTTP + SSE (the hero motion)
- SDK wrapper — `backend/routes_sdk.py` — for server-side code that isn't MCP-aware

Both synthesize a `check_action` call and run it through `backend/mcp/pipeline.py::run`. There is no second code path.

(The webhook layer that previously fronted Zapier/n8n/Make/Gumloop/ElevenLabs was retired
2026-04-29. The 228-entry integration catalog and credential-broker code went with it.)

**Public verifiability:**
- `GET /api/ledger/verify` — walks the hash chain, returns first_bad_row_id
- `GET /api/.well-known/jwks.json` — Ed25519 public keys for attestation verification
- Anyone with an attestation JWT can verify it offline

**Scope authoring (shipped 2026-04-29):**
- Manual via `/scopes/new` (the original CRUD flow)
- LLM-assisted via `/scopes/import` — customer uploads a PDF / .txt / .md / .json describing
  the agent's capabilities; Claude proposes scope rules with rationale; customer reviews
  per-rule and applies. Stryda-pays for the LLM call (Haiku-4-5, ~$0.05/upload), rate-limited
  5/hour and 20/day per user. Backed by `backend/scope_import.py`.

## Pricing (current, under review)

Three tiers — Starter $49, Governance $199, Compliance $499. **Metering dimension is being changed** from "connected agents" to **tool calls/month + MCP server connections**. Agent-count is the wrong unit for MCP-native buyers.

## What we won't do

- Hold provider credentials. Ever. BYO-key is a product-level guarantee.
- Build a per-platform adapter library. The host executes.
- Ship features that aren't backed by code — anything aspirational lives in `NOT_CLAIMED` in `marketing/src/content/landing.ts`.
- Position as "AI safety" or "responsible AI." We are engineering runtime reliability for agent fleets.
- Govern the prompt layer or the model API. That's L1, not us.

## 3-year bet

2029 target: $8–15M ARR, Series A done, ~25 people, default governance layer for MCP-native agents on the SMB → mid-market tier. Vertical SKUs (fintech, healthtech) on the Compliance tier. Not the F500 winner — Zenity or a model vendor takes that — but a profitable, acquired-or-IPO-path business.

## Why now (legal ground)

The 2026-03-10 ruling in *Amazon v. Perplexity* (N.D. Cal., Judge Chesney) — granting Amazon a preliminary injunction against Comet's agentic shopping access, on the theory that user authorization does not override platform authorization under the CFAA — moves the legal ground in our direction. The complaint isn't "AI agents are bad"; it's "this AI agent logged in *as the user without identifying as AI*, with no record platforms could verify." The structural fix the court is sketching out — agents must be identifiable, authorized, and recorded at the action layer — is exactly the L3 substrate we ship: signed Ed25519 attestations per call, BYO-key (we never log in *as* the user), verifiable ledger with hash-chained matched-rule evidence, an offline replay tool a regulator can run themselves. **Internal use only — do not turn this into marketing copy or a "compliance" campaign.** This is positioning ground for sales conversations with regulated buyers (fintech, healthtech) and a tailwind for the runtime-reliability framing, not a pivot. We stay L3.

## Existential risks (ranked)

1. **Microsoft AGT goes hosted** (Azure AI Governance). Counter: our verifiable ledger + BYO-key story Microsoft can't ship cleanly.
2. **Cloudflare moves up-stack** from MCP gateway to policy gateway. Counter: idempotency / budget / approvals are app logic, not infra; they won't ship them.
3. **Anthropic/OpenAI ship native multi-tenant governance.** Counter: structurally single-vendor. Enterprises run multi-model.
4. **A well-funded pure-play L3 startup.** Not yet visible. Watch H2 2026.

---

## Changelog

- 2026-04-22 — Initial mission pin. MCP-native positioning locked. Metering unit flagged for change.
- 2026-04-25 — Added "Palantir for AI agents" as internal compass (substrate + system-of-record framing). Explicitly forbidden as external copy. Hardening plan tracked in `PLAN.md` at repo root.
- 2026-04-25 — Added "Why now (legal ground)" capturing the *Amazon v. Perplexity* ruling. Internal positioning ground; not a pivot, not a marketing campaign.
