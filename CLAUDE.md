# CLAUDE.md — Project Guardrails

These rules apply to every session in this repo. Read them before touching code.

---

## 🎯 MISSION (read this first, every session, no exceptions)

**Stryda is an MCP-native runtime control plane for AI agent tool calls.** We sit at **Layer 3** of the agent stack — between the agent's reasoning (L2) and the adapter that executes the action (L4). One pipeline, five enforcement layers: validate → policy → idempotency → budget → audit + signed attestation. A bad tool call is a recorded 403, not a postmortem.

**We are NOT:**
- An AI firewall (L1 — that's WitnessAI, Lakera, Prompt Security)
- An observability/trace tool (L2 — that's LangSmith, Arize, Galileo)
- An offline compliance dashboard (L5 — that's Credo AI, Holistic AI, IBM watsonx.governance)
- A no-code automation marketplace app
- A SaaS-credential broker (we never hold provider keys — the host executes)

**Our ICP (in priority order):**
1. **AI-native startups running MCP-compatible agents in production** — Claude Desktop/Cursor shops, Anthropic API + MCP, custom Python/TS agents.
2. **Regulated Series A–B with agents in product** — fintech, healthtech, legal AI.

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
| **Full system architecture** | `docs/system-architecture.md` |
| **MCP control-plane design** | `docs/mcp-architecture.md` |
| **Tool surface (the only two tools)** | `backend/mcp/tools/governance.py` — `stryda.check_action`, `stryda.record_outcome` |
| **The pipeline (the chokepoint)** | `backend/mcp/pipeline.py` |
| **Enforcement layer entry points** | `backend/mcp_server.py` (L1 MCP), `backend/routes_sdk.py` (L3 SDK wrapper) |
| **Public verifiability** | `backend/ledger_verify.py`, `backend/routes_ledger.py`, `backend/mcp/attestations.py`, JWKS at `/api/.well-known/jwks.json` |
| **Marketing copy (structured)** | `marketing/src/content/landing.ts`, `marketing/src/content/pricing.ts` — every claim must cite a backend file in a comment |
| **Unlisted share-by-link pages** | `marketing/src/pages/manifesto.astro` (the share artifact — product manifesto voice) and `marketing/src/pages/pitch.astro` (long-form pitch book — investor-grade deep-dive). Rules in `marketing/CLAUDE.md` → "Unlisted pages". **Never link, never sitemap, never index.** |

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

- Do **not** add a second MCP server per platform. One server, namespaced tools.
- Do **not** bypass `mcp.pipeline.run`. Every enforcement layer (MCP / SDK) funnels into it.
- Do **not** hold *customer tool-execution* credentials (Stripe key, Gmail OAuth, customer's own OpenAI key for their agent's reasoning, etc.). BYO-key for tool execution is a non-negotiable product principle. **Carve-out:** Stryda's own server-side reasoning keys — currently `SCOPE_IMPORT_API_KEY` (Anthropic, scope authoring) and `LLM_ADVISOR_OPENAI_API_KEY` (OpenAI gpt-4o-mini, advisory-only governance signal, see `backend/llm_advisor.py`) — are held by Stryda because they power Stryda's own reasoning *about* the customer's actions, not the customer's actions themselves. They are loaded from AWS Secrets Manager in production, rate-limited per-user, and never proxied to customer-controlled endpoints. If you add a third Stryda-owned LLM key, follow the same pattern: separate config var, separate rate limiter, separate audit attribution.
- Do **not** claim capabilities that aren't in `backend/` — if it's not shipped, it belongs in `NOT_CLAIMED` in `landing.ts`.
- Do **not** meter on "connected agents." Meter on tool calls / MCP client connections. Agents is not a clean unit for MCP-native buyers.
- Do **not** position as "AI safety" or "responsible AI." Position as **runtime reliability for agent fleets** — it's an engineering line item, not an ethics line item.
- Do **not** put an LLM call on the binding decision path (`_check_action_handler` / `policy.evaluate` / `governance_engine.evaluate_action`). The LLM advisor in `backend/llm_advisor.py` is **advisory only**: it runs as a fire-and-forget `asyncio.create_task` *after* the deterministic decision has been built and returned. The reviewer note / risk score is recorded onto the escalation row / ledger row but never mutates `decision`, `result`, `policy_id`, or `escalation_id`. An LLM in the binding path would (a) break determinism, (b) make signed attestations unreproducible, (c) add seconds of latency, and (d) put us in WitnessAI/Lakera territory we explicitly don't compete in. If you find yourself wanting to make an "exception" for a one-off case, stop — the next session will copy your pattern and the moat is gone.
- Do **not** populate the marketing site, onboarding flow, or any product dashboard with invented/"example" data. A fresh account must render as fresh. When a feature isn't wired yet, render an empty state that says so honestly ("X isn't wired up yet — coming with the Y API") — do not seed fake rows/sessions/metrics as filler. The only exception is a clearly-framed demo sandbox ("Try a scenario") where a reasonable visitor cannot mistake the content for real customer activity.
- Do **not** link, sitemap, or otherwise surface unlisted pages (currently `/manifesto` and `/pitch` — see `marketing/src/pages/manifesto.astro` and `marketing/src/pages/pitch.astro`). They are share-by-link only. Adding them to Nav, Footer, the homepage, or `sitemap-index.xml` defeats the entire point. The Astro sitemap filter `^/(pitch|manifesto)(/|$)` and `Disallow: /pitch` + `Disallow: /manifesto` in `robots.txt` cover both. Full rules: `marketing/CLAUDE.md` → "Unlisted pages".

### Seed-honesty rules (derived from the 2026-04-22 post-deploy regression)

The deploy that shipped the starter-policy seed drifted from spec — 3 policies promised, 5 seeded; 0 scopes promised, 2 seeded. The UI rendered 5 paused policies and 2 scopes on every fresh account. These rules prevent that class of error:

1. **Every seeded row must cite the marketing claim it backs.** If you add an entry to `backend/user_defaults.py` (or any seed path), the commit message must name the exact `marketing/src/content/*.ts` export it backs. A seeded row with no matching marketing claim is fake data — delete it. Marketing promises three refund tiers → seed exactly two policies (the tiers that require a rule; the low tier is scope-default). Don't seed "helpful" PII / approval / cost-cap drafts.

2. **Empty states must render honestly.** For any metric on a dashboard (governance score, policy counts, risk bars, etc.), the zero-data case must render as `—`, `null`, or `"not yet"` — never as a plausible-looking synthetic value. Explicit audit check: "if the user has 0 of X, can this metric display a non-zero value?" If yes, it's a fake-data bug. Concrete offenders caught and fixed: `_compute_governance_score` returned 80 on empty accounts (fabricated 50-base + bonuses); the audit summary returned `governance_score=100` when `total_actions==0` (fabricated compliance).

3. **Empty-state contract in `backend/routes_*.py`:** for any field derived from aggregations over user data, either (a) return the raw zero and let the UI render `"—"` or `"0"` truthfully, or (b) return `null` so the UI explicitly shows `"awaiting data"`. Do NOT return a synthetic non-zero value to make dashboards "look good."

4. **Browser-verify every new seeded row before declaring done.** CLAUDE.md rule 3 (below) already says never report UI-visible work complete based on type checks alone. For seeds specifically: open the SPA page the seeded data renders on, count the rows, confirm they match the commit message's stated count and the marketing claim. Screenshot it if you can't get the user to eyeball it.

5. **API response shape must match frontend expectations.** When adding a field like `status` to a serialized model, grep the frontend for what it actually reads (`is_active` vs `status`) before shipping. A backend that returns `status: "active"` while the SPA checks `p.is_active` is a silent rendering bug — every policy will render as "paused" regardless of actual state. This was the root cause of the `ACTIVE POLICIES 2 / 5 paused` mismatch.

6. **Idempotence by row-count is BROKEN. Gate seeds on an explicit `defaults_seeded_at` timestamp, not "user has zero rows."** (Derived from the 2026-04-23 resurrection bug.) Row-count idempotence equates "never seeded" with "currently empty" — deletion also produces empty, so the seed re-fires the moment a user deletes the seeded rows. They come back on the next GET, forever. **Only use a persisted `*_seeded_at` column on the owning entity** (e.g. `User.defaults_seeded_at`) that is set once on first successful seed and never cleared.

7. **NEVER call seed functions from GET endpoints.** (Same bug, same date.) `routes_policies.py::list_policies` and `routes_scopes.py::list_scopes` previously called `ensure_user_defaults` "just in case" — that was the trigger for #6. Seed functions must be called EXACTLY ONCE from the user-creation path (`backend/auth.py::get_or_create_user`) and nowhere else. If you think legacy users need backfilling, write an Alembic migration, not request-time seed-on-read.

8. **Mirror rows into aggregation tables at creation time, not lazily on GET.** (Derived from the 2026-04-23 "Registered agent not reflected in dashboard" bug.) When a user registers an MCP client, the `AISystemRegistry` mirror row must be inserted **in the same transaction** as the `PlatformConnection`. Lazy backfill on `GET /api/governance/registry` meant the Dashboard + sidebar badge counts + billing-usage tiles read 0 until the user happened to visit the Agents page. Dashboard correctness should not depend on visit order.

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
- SDK wrapper (Layer 3): `packages/stryda-sdk-js/`, `packages/stryda-sdk-python/`. Backing routes in
  `backend/routes_sdk.py`.
- Whole-system doc: `docs/system-architecture.md`. Read this first if you are touching governance,
  attestation, or any path labelled "Layer 1" (MCP) or "Layer 3" (SDK).
  (The L2 webhook layer was retired 2026-04-29 — the integration framework went with it. There
  is no Layer 2 in the live system.)

## MCP guardrails

- **One server, two governance tools.** The entire customer-facing tool surface is
  `stryda_check_action` + `stryda_record_outcome` (registered in
  `backend/mcp/tools/governance.py`). We do not ship per-SaaS adapters at the MCP layer
  — the host runs the action; we authorize and record.
- **Never bypass the pipeline.** Tool handlers must go through `mcp.pipeline.run` — that is what
  enforces auth → validation → policy → idempotency → budget → audit. If you need something the
  pipeline does not expose, extend the pipeline, don't sidestep it.
- **Onboarding is `/onboarding`.** Until the user has at least one scope assigned, the page
  shows a hard reminder — every `check_action` lands in secure-by-default deny without a
  scope, which looks broken to first-run users.
- **Scopes can be imported from a document.** `/scopes/import` accepts PDF / .txt / .md /
  .json describing an agent's capabilities; Claude proposes scope rules with rationale; user
  reviews per-rule and applies. See `backend/scope_import.py`. Stryda-pays for the LLM call,
  rate-limited 5/hour 20/day per user.

## Enforcement-layer invariants (two layers, no third)

Stryda governs calls at exactly two layers. Every new governance surface
must fit into one of them; there is no third. See
`docs/system-architecture.md` for the full mental model.

- **Layer 1 — MCP-native.** `POST /api/mcp`. Full pipeline, adapter runs
  inside Stryda. Preferred layer whenever the agent speaks MCP.
- **Layer 3 — SDK wrapper.** `POST /api/v1/check-action` +
  `POST /api/v1/record-outcome`, `x-api-key` auth. Caller runs the tool
  locally; Stryda sits in front of the decision and behind the receipt.
  (Numbered "3" historically; the L2 webhook layer was retired.)

Invariants:

- **Adapter execution happens only in Layer 1.** Layer 3 must never
  gain a "Stryda-runs-the-tool" path — that is Layer 1 by another name,
  and duplicating it guarantees drift.
- **Both layers share the same ledger.** Every call goes through
  `governance_engine.evaluate_action` and writes an `AccountabilityLedger`
  row on the per-user hash chain. Do not add a governance surface that
  writes somewhere else.
- **Both layers produce the same attestation format.** EdDSA JWT,
  signed by the active key in `backend/mcp/attestation_keys.py`,
  verifiable via the JWKS at `/api/.well-known/jwks.json`. Do not invent
  a second attestation format — `mcp.attestations.issue_attestation` is
  the single entry point.

## SDK guardrails

- **Keep the SDK thin.** `packages/stryda-sdk-js` is a single `src/index.ts`;
  `packages/stryda-sdk-python` is `client.py` + `exceptions.py` + `__init__.py`
  and nothing else. Adding runtime dependencies, splitting into more
  modules, or introducing config files is a design regression.
- **Do not add an `execute()` endpoint to `routes_sdk.py`.** Layer 3 is
  deliberately split into `check-action` and `record-outcome`. A
  combined "govern this" endpoint that also runs the tool collapses
  Layer 3 into Layer 1.
- **Attestation verifiers must work offline.** The SDK README examples
  must stay reproducible with just the JWKS and an off-the-shelf JWT
  library — no required callback to Stryda. If a future change makes
  offline verification impossible, stop and reconsider; it defeats the
  compliance-sale argument.

## AGT compatibility

**Stryda is an AGT-compatible hosted SaaS, not a fork.** Microsoft's
Agent Governance Toolkit (AGT) is an MIT-licensed open-source library
enterprises run **inside their agents**. Stryda is the managed
governance **data plane** that consumes AGT-shape inputs and emits
AGT-shape outputs — we never take AGT as a runtime dependency.

Rules every future session must hold:

- **Do not fork AGT.** Do not copy AGT source files into this repo.
  Do not add `agent-governance-toolkit` to `backend/requirements.txt`.
- **Do not re-implement AGT's library surface.** We only reimplement
  the narrow verifier slice that buyers run in CI. If a new AGT
  surface becomes relevant, add a translator — not a reimplementation.
- **Single entry point.** All AGT-shaped translation and verification
  lives in `backend/agt_compatibility.py`. Do not scatter
  AGT-format handling across routes or services. Schema version
  constants (`AGT_EVIDENCE_SCHEMA`, `AGT_ATTESTATION_SCHEMA`) are
  mirrored from AGT by value; if AGT bumps them, edit this file and
  only this file.
- **Test suite is the contract.** `backend/tests/test_agt_compatibility.py`
  covers round-trip policy translation, evidence-bundle translation,
  strict-mode verification, and all ten OWASP Agentic Top 10 vectors
  (ASI-01..ASI-10). If you change `agt_compatibility.py`, every test
  in that file must continue to pass before the change lands.
- **CI verifier is `tools/agt-verify.sh`.** Customers run this on
  their own compliance exports. Keep it pure-shell + Python — no
  npm/node/jvm prereqs.
- **Third-party attributions live in the repo-root `NOTICES` file.**
  Update NOTICES whenever AGT (or any MIT/CC-BY upstream) is
  referenced.

If you are about to claim "AGT-compatible" anywhere in marketing
copy, route it through the test suite first. Only tick the
comparison-table checkbox once `pytest tests/test_agt_compatibility.py`
passes end-to-end.
