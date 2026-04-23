# CLAUDE.md — Project Guardrails

These rules apply to every session in this repo. Read them before touching code.

---

## 🎯 MISSION (read this first, every session, no exceptions)

**Stryda is an MCP-native runtime control plane for AI agent tool calls.** We sit at **Layer 3** of the agent stack — between the agent's reasoning (L2) and the adapter that executes the action (L4). One pipeline, five enforcement layers: validate → policy → idempotency → budget → audit + signed attestation. A bad tool call is a recorded 403, not a postmortem.

**We are NOT:**
- An AI firewall (L1 — that's WitnessAI, Lakera, Prompt Security)
- An observability/trace tool (L2 — that's LangSmith, Arize, Galileo)
- An offline compliance dashboard (L5 — that's Credo AI, Holistic AI, IBM watsonx.governance)
- A Zapier/n8n/Make marketplace app (we expose a webhook layer for compatibility but it is not the hero motion)
- A SaaS-credential broker (we never hold provider keys — the host executes)

**Our ICP (in priority order):**
1. **AI-native startups running MCP-compatible agents in production** — Claude Desktop/Cursor shops, Anthropic API + MCP, custom Python/TS agents.
2. **Regulated Series A–B with agents in product** — fintech, healthtech, legal AI.
3. **NOT an ICP anymore:** Zapier/n8n/Make/Gumloop automation agencies. The webhook-layer code still ships for compatibility, but it is not a sales motion. Do not frame messaging around it.

**Our wedge (the four-way intersection nobody else occupies):**
- MCP-native transport
- Runtime action-layer pipeline (not prompt-layer, not offline)
- Hash-chained verifiable ledger + Ed25519 attestations (published JWKS)
- Cross-model, cross-host (Anthropic + OpenAI + self-hosted, any host)

**Every change — code or copy — must hold this line.** If a proposed change implies a different layer, a different ICP, or a different moat, flag it before implementing.

## 📍 Source of truth — where product/direction/stack position lives

These are the **only** authoritative files for product direction. If any of these disagree with the marketing site, the site is wrong.

| What | Where |
|---|---|
| **Mission + positioning (one-pager)** | `MISSION.md` at repo root |
| **Architecture contract (Session 1)** | `docs/session1-contract.md` |
| **Full system architecture** | `docs/system-architecture.md` (names Layers 1/2/3 explicitly) |
| **MCP control-plane design** | `docs/mcp-architecture.md` |
| **Tool surface (the only two tools)** | `backend/mcp/tools/governance.py` — `stryda.check_action`, `stryda.record_outcome` |
| **The pipeline (the chokepoint)** | `backend/mcp/pipeline.py` |
| **Enforcement layer entry points** | `backend/mcp_server.py` (L1 MCP), `backend/routes_webhook_governance.py` (L2 webhook — compatibility only), `backend/routes_sdk.py` (L3 SDK wrapper) |
| **Public verifiability** | `backend/ledger_verify.py`, `backend/routes_ledger.py`, `backend/mcp/attestations.py`, JWKS at `/api/.well-known/jwks.json` |
| **Marketing copy (structured)** | `marketing/src/content/landing.ts`, `marketing/src/content/pricing.ts` — every claim must cite a backend file in a comment |

**If you are about to write copy, a feature, or a pitch, open `MISSION.md` first.** If `MISSION.md` is missing, stop and ask — do not guess.

## 🧭 Where we sit in the stack

```
L0  Human / UI
L1  Model API call            ← WitnessAI, Lakera (prompt firewalls)
L2  Agent reasoning            ← LangSmith, Arize, Anthropic Skills, OpenAI AgentKit
L3  Tool call     ★ STRYDA ★   ← Microsoft AGT (OSS), Cloudflare MCP (infra)
L4  Adapter / provider         ← Stripe, Gmail, Salesforce, internal APIs
L5  Offline compliance         ← Credo AI, Holistic AI, IBM watsonx.gov, Zenity (post-hoc)
```

We are the only **hosted SaaS** at L3 with verifiable ledger + attestations + idempotency + budget reservations as one product.

## ⛔ Do-not-do list (things that steer us off-course)

- Do **not** add messaging or features framed around Zapier/n8n/Make as primary integrations. They are L2-orchestrator compatibility, not the pitch.
- Do **not** add a second MCP server per platform. One server, namespaced tools.
- Do **not** bypass `mcp.pipeline.run`. Every enforcement layer (MCP / webhook / SDK) funnels into it.
- Do **not** hold provider credentials (Stripe key, OpenAI key, etc.). BYO-key is a non-negotiable product principle.
- Do **not** claim capabilities that aren't in `backend/` — if it's not shipped, it belongs in `NOT_CLAIMED` in `landing.ts`.
- Do **not** meter on "connected agents." Meter on tool calls / MCP client connections. Agents is not a clean unit for MCP-native buyers.
- Do **not** position as "AI safety" or "responsible AI." Position as **runtime reliability for agent fleets** — it's an engineering line item, not an ethics line item.
- Do **not** populate the marketing site, onboarding flow, or any product dashboard with invented/"example" data. A fresh account must render as fresh. When a feature isn't wired yet, render an empty state that says so honestly ("X isn't wired up yet — coming with the Y API") — do not seed fake rows/sessions/metrics as filler. The only exception is a clearly-framed demo sandbox ("Try a scenario") where a reasonable visitor cannot mistake the content for real customer activity.

---

## Mandatory checks before declaring a task "done"

These exist because TypeScript compiling and tests passing do **not** mean the feature works. Runtime 404s and 500s slip through every other check. Follow these in order.

### 1. Frontend ↔ backend route sync

After any backend route change (add/rename/move/delete), grep the frontend for every caller and verify path + HTTP method match **exactly** — including trailing slashes and query params.

- Backend routes live in `backend/routes_*.py` and are registered in `backend/main.py`.
- Frontend callers live mainly in `src/api/*.ts` and individual page files under `src/pages/`.
- A rename on one side without the other = guaranteed 404.

### 2. Empty-state curl check

After any backend change, actually run the server and hit each changed endpoint with `curl` — including the empty-state case (no rows in DB, no workflows, no runs, new user with nothing yet). Paste the response.

- Empty-state crashes (`KeyError`, `AttributeError: NoneType`, `IndexError` on `result[0]`, `sum()` on `None`) are the #1 source of 500s on a fresh dashboard.
- If the endpoint queries a DB, test: (a) empty table, (b) one row, (c) many rows. The empty case is the one that breaks.

### 3. Never report UI-visible work done based on type checks or tests alone

For any change that renders in the browser:

- Load the page in a real browser (or at minimum curl the endpoint the page calls).
- Check the Network tab for any non-2xx responses — a red status on even one subresource means the task is not done.
- Check the server log for any `ERROR` or `Internal Server Error` lines during the request.

"TypeScript compiles" ≠ "the feature works." Say so explicitly if you cannot run the UI in this environment, rather than claiming success.

### 4. Read server logs before guessing on a 500

When the user reports an `Internal Server Error`, the first action is to read the server logs (stdout of the running backend, or the in-memory buffer at `/api/logs`) for the stack trace. Do not start patching suspected call sites from intuition.

- The real exception + line number is in the log.
- Patch the root cause, not the symptom. Wrapping everything in `try/except: pass` masks bugs and makes the next 500 even harder to find.

## Project layout (quick reference)

- Backend: FastAPI under `backend/`, entry `backend/main.py`. Routes mounted via `include_router`.
- Frontend: Vite + React under `src/`. API calls in `src/api/client.ts` and `src/api/firestoreApi.ts`.
- Static build output: `dist/` (served by FastAPI in production via SPA fallback in `main.py`).
- Auth: `backend/auth.py`, `get_current_user` dependency.
- MCP control plane: `backend/mcp/` (registry, pipeline, policy, audit, adapters, tools). Transport
  lives in `backend/mcp_server.py`. Architecture doc at `docs/mcp-architecture.md`.

## MCP guardrails

- **One server, not one per platform.** All tools hang off `/api/mcp` via the namespaced registry
  (`comms.*`, `payments.*`, `crm.*`, `workflow.*`). Do not spin up a second MCP server for a
  specific SaaS.
- **Never bypass the pipeline.** Tool handlers must go through `mcp.pipeline.run` — that is what
  enforces validation → policy → approval → adapter → audit. If you need something the pipeline
  does not expose, extend the pipeline, don't sidestep it.
- **Onboarding is `/onboarding`, not `/connections/setup`.** The legacy pasted-API-key page stays
  around for workflow retrofits but is not the primary flow.
