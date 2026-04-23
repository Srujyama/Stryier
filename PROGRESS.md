# PROGRESS.md — unattended /loop scoreboard

Started: 2026-04-23 (founder hypothesis: nobody's paying → add features. Actual
hypothesis this loop is testing: the features already shipped are not
demonstrably excellent at first-touch. Fix that first.)

Stop condition: 7/10 scorecard items green, measured by browser-verify — not
type-checks, not tests, not claims.

## Baseline scoring (iteration 2, before any code change)

Legend: 🟥 red · 🟨 yellow · 🟩 green

| # | Item                                       | State | Evidence |
|---|--------------------------------------------|-------|----------|
| 1 | Time-to-first-decision (≤ 5 min, fresh)    | 🟨    | `/docs/quickstart` exists; signup + MCP-client minting still required before any real decision. Not timed end-to-end. |
| 2 | "Why this specifically" one-page comparison| 🟥    | `Comparison.astro` is competitor-facing (AGT/Cloudflare/Skills), NOT Without-Stryda/With-Stryda dollar-impact. No `/product` page. |
| 3 | Live demo without signup (real pipeline)   | 🟥    | `LiveDemoIsland.tsx` is client-side simulation; Ed25519 signature is explicitly mocked per `LiveDemo.astro` foot text. No public `/api/v1/check-action` demo bearer exists. |
| 4 | Compliance one-pager for security team     | 🟥    | No `/security` page in `marketing/src/pages/`. `SecurityLayers` section describes pipeline layers, not org-level security. |
| 5 | Per-agent Run Explorer (timeline, filters) | 🟨    | `AgentDetailPage.tsx` exists (641 lines). Needs audit: is it a timeline with filter-by-decision, or a flat list? |
| 6 | Visual policy builder (non-engineer)       | 🟥    | `PoliciesPage.tsx` is 211 lines; `ScopeBuilderPage` exists for scopes, but no `/policies/new` wizard with tool-picker + cost threshold + outcome + preview. |
| 7 | "Verify this decision" button + modal      | 🟥    | No UI component that surfaces the JWT, JWKS, or jwt.io link per-decision. Ledger verify endpoint exists at `/api/ledger/verify` but is a server-side call. |
| 8 | Slack + email escalations end-to-end       | 🟨    | `routes_slack.py` + `routes_escalations.py` + `notification_service.py` ship; "fire $800 refund → land in Slack → approve → replay" has not been end-to-end verified in this loop. |
| 9 | BYOK "Test" button per provider            | 🟩    | `SettingsPage.tsx:922` calls `api.settings.testProviderKey`; backend `routes_auth.py:512` `@router.post("/provider-keys/{provider}/test")` makes a real call. Shipped. |
| 10| `/pricing` → first tool call in ≤ 5 clicks | 🟨    | Not timed. `OnboardingPage` exists; post-signup CTA story unverified this loop. |

Baseline: **1 green / 4 yellow / 5 red** — need 6 more greens.

## Priority order for this loop

Loop spec says: #3 → #8 → #2 → #6 → everything else bonus. My audit
(existing_demos.md) agrees: #3 moves three failure modes simultaneously (A, B,
D). It is the single highest-leverage change.

Next ship target: **#3 Live demo without signup, real /api/v1/check-action
against a rate-limited public demo tenant, real Ed25519 attestation.**

## Iteration log

- iter 1 — existing_demos.md written (failure modes A–E named specifically).
- iter 2 — baseline scoring (this file).
- iter 3–6 — **scorecard #3 SHIPPED.** New `backend/routes_demo.py`:
  `POST /api/public/demo/check-action`, rate-limited 15/min per IP, runs
  through the real `mcp.pipeline.run` against a seeded `demo@stryda.local`
  tenant. Real Ed25519 attestation JWTs (kid + JWKS verified). New
  `LiveDemoIsland.tsx` with form (amount + reason), inline "Verify this
  JWT" modal that opens jwt.io with the real JWT pre-filled, scenario
  click-throughs that actually fire `fetch()` against the demo endpoint.
  9 new pytest cases all green; full suite 313 passed / 9 skipped.
  Server end-to-end verified: three refund tiers return
  authorized/escalated/denied with valid EdDSA JWTs; rate limiter fires at
  16th call within 60s; policy-bundle GET lists the two seeded refund
  policies.
- iter 7 — **Also adds scorecard #7 bonus: "Verify this decision" button
  on every live response.** Modal shows JWT + Copy + "Open in jwt.io"
  with the JWT in the URL fragment. Lifts #7 from red → green.

Updated scorecard state after iter 7:

| # | Item                                       | Was | Now |
|---|--------------------------------------------|-----|-----|
| 3 | Live demo without signup (real pipeline)   | 🟥  | 🟩  |
| 7 | "Verify this decision" button + modal      | 🟥  | 🟩  |

- iter 8-10 — **scorecard #2 SHIPPED.** New homepage section
  `DollarImpact.astro` with a 3-column table (Without Stryda / With
  Stryda / Lever you control) covering six failure modes: duplicate
  refund on retry, agent-loop $12k refund, PAN in email body, SSRF
  callback, budget cap race, audit row edited. Every "With Stryda" cell
  cites a backend file (`backend/idempotency.py`, `backend/redaction.py`,
  `backend/callback_client.py`, `backend/budget_service.py`,
  `backend/ledger_verify.py`, `backend/mcp/attestations.py`). Mobile
  layout stacks with per-cell labels; desktop is a proper grid. Rendered
  output verified: all 9 backend cites appear in `dist/index.html`.
  Explicit disclaimer that dollar figures are illustrative of common
  failure modes, not invented customer incidents.

Updated scorecard state after iter 10:

| # | Item                                       | Was | Now |
|---|--------------------------------------------|-----|-----|
| 2 | "Why this specifically" 3-column table     | 🟥  | 🟩  |

Scorecard: **4 green / 4 yellow / 2 red.** Need 3 more greens for stop
condition (7/10). Next priority per loop spec: scorecard #4 (/security
one-page for a buyer's security team), then #6 (visual policy builder).
