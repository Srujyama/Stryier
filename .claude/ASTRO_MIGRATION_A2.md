# Astro Migration — Path to A2 (four parallel Claude sessions)

**Status as of 2026-04-19:** Phase A1 complete. The Astro project lives at
`/marketing`, the homepage (`/`) is fully rewritten and shipped from
Astro, and FastAPI's `spa_fallback` (`backend/main.py`) resolves
`/marketing/dist/**` **before** falling through to the React SPA. Every
other public path still serves the React landing pages.

**Goal of this doc:** let four sessions work in parallel without stepping
on each other until the authed app is the only React surface left. Once
all four are merged, a short final session does the A2 "Astro embeds
React as an island" flip. That flip is described in §A2-Flip at the
bottom — it is **one** session's work, done last.

This doc follows the same conventions as
`.claude/STRYDA_HARDENING.md`: claim your session before starting, work
on a branch, read your "Files you own" / "Files you must NOT touch"
sections.

---

## 0. Ground rules every session must follow

1. **Read your §S section and the "Files you own / must NOT touch" list
   before editing.**
2. **Claim your session** by flipping its status line in §2 from
   `AVAILABLE` → `IN PROGRESS (session-name, UTC-date)`. If claimed,
   pick another.
3. **Work on a git worktree per session:**
   `git worktree add ../stryda-astro-1 -b astro-migration/<slug>`.
4. **Follow the root `CLAUDE.md` guardrails** — frontend↔backend route
   sync, empty-state curl, real browser check. Type checks are not a
   feature test.
5. **Never touch another session's files.** Shared files (`backend/main.py`,
   `marketing/src/content/*.ts`, `marketing/src/components/ui/Nav.astro`)
   use an append-only or preflight-handshake protocol — see §5.
6. **Copy lives in `marketing/src/content/<page>.ts`**. Every claim must
   cite the backend file it comes from (same rule as `landing.ts`). If a
   claim can't be cited, soften it or move it to a `NOT_CLAIMED`
   constant at the bottom of the file.
7. **Delete the React page only after Astro parity is shipped AND a
   build has been verified locally.** A deleted React page the
   `App.tsx` still routes to = a runtime error.
8. **Do NOT modify the authed app (`/dashboard`, `/audit`, `/approvals`,
   etc.).** Those stay on React through all four of these sessions. The
   A2-Flip session is where the React SPA becomes an island inside
   Astro — nobody else touches that.

---

## 1. Context (read this first; it's short)

The product surface splits into three tiers:

| Tier | Paths | Technology | Who owns it |
|---|---|---|---|
| Public marketing | `/`, `/features`, `/how-it-works`, `/pricing`, `/agencies` | Astro (after A2) | Sessions A2-1 through A2-4 |
| Public docs | `/docs/*` | Astro (after A2) | Session A2-5 |
| Authed app | `/login`, `/dashboard`, `/audit`, `/approvals`, `/settings`, …all routes under `AppLayout` in `src/App.tsx` | React SPA, embedded as an Astro island | A2-Flip session (last) |

**FastAPI resolution order** (already live in `backend/main.py`):
1. `marketing/dist/<path>/index.html` — Astro folder output
2. `marketing/dist/<path>` — raw Astro asset
3. `dist/<path>` — raw React asset
4. SPA fallback — React SPA with SEO injection

So: the moment a session ships `marketing/src/pages/features.astro`,
builds, and deploys, `/features` serves from Astro. Until then it
serves from React. That's the migration gradient — **no big-bang switch
required**.

---

## 2. Session board

Status values: `AVAILABLE` · `IN PROGRESS (session-id, UTC-date)` ·
`READY FOR REVIEW (branch, commit-range)` · `MERGED`

### A2-1 — Features page — status: `IN PROGRESS (session-A2-1, 2026-04-19)`

**Branch:** `astro-migration/features`

**Owns (edit freely):**
- `marketing/src/pages/features.astro` (new)
- `marketing/src/components/sections/FeatureRow.astro` (new — reusable)
- `marketing/src/components/sections/PlatformCapabilities.astro` (new)
- `marketing/src/content/features.ts` (new)
- `src/pages/landing/FeaturesPage.tsx` (delete only; see step 6 below)
- `src/App.tsx` lazy import + route for `/features` (delete only; see
  §5 for the protocol)

**Must NOT touch:**
- Any other `marketing/src/pages/*.astro` (those belong to A2-2/3/4/5)
- Any React page under `src/pages/landing/` other than `FeaturesPage.tsx`
- `marketing/src/components/ui/Nav.astro`, `Footer.astro`, `Logo.astro`,
  `Base.astro` — shared primitives; file a §5 handshake if you need a
  change
- `marketing/src/content/landing.ts` (homepage copy)
- `backend/main.py`

**Deliverables:**
- Port `src/pages/landing/FeaturesPage.tsx` into `features.astro` +
  section components. Information architecture stays: hero, feature
  rows, platform capabilities, CTA.
- **Strip aspirational claims** while porting. The React page currently
  says:
  - "Kill switches — one-click emergency stop for any agent or workflow,
    automatic kill on policy violation" → **soften.** Stryda has
    policy denial and escalation. No universal kill endpoint ships.
  - "Runtime monitoring — PII detection, content filtering, guardrails"
    → **rewrite.** Ledger-side redaction (`backend/redaction.py`) is real;
    a live monitoring UI is not. Reframe as "audit-boundary redaction".
  - "Per-run, per-agent, per-team budget caps that auto-pause
    mid-execution" → **keep the per-run claim**, drop auto-pause
    mid-run (that's escalation, not a budget kill).
  - "Kill switches" as a top-level feature row → **remove**. Merge the
    honest parts into an approvals/escalation row.
- Add citations in `content/features.ts` comments the same way
  `content/landing.ts` does it.
- Keep the existing URL fragments (`#mid-execution-approval-gates`,
  etc.) working — `FeaturesPage.tsx` slugifies titles on the fly; in
  Astro, set `id` explicitly.

**Definition of done:**
- `cd marketing && npm run build` succeeds.
- Root-level build succeeds (`npm run build` at repo root for the React
  SPA).
- `curl http://localhost:8000/features` returns Astro output
  (contains `<!doctype html>` with `og:title = "Features — Stryda"`).
- All Feature-row anchor links (`/features#kill-switches`, etc.) still
  resolve to an existing anchor on the new page or have been
  intentionally removed with matching updates in `src/components/common/Footer.tsx`
  (via §5 handshake).
- React FeaturesPage deleted, `src/App.tsx` route + lazy import removed
  (§5 coordinator merges the App.tsx edit).
- No 404s from any existing inbound link to `/features` or
  `/features#<fragment>`.

---

### A2-2 — How It Works page — status: `READY FOR REVIEW (astro-migration/how-it-works, 9db62d1)`

**Branch:** `astro-migration/how-it-works`

**Owns:**
- `marketing/src/pages/how-it-works.astro`
- `marketing/src/components/sections/StepTimeline.astro`
- `marketing/src/components/sections/UseCases.astro`
- `marketing/src/content/howItWorks.ts`
- `src/pages/landing/HowItWorksPage.tsx` (delete only)
- `src/App.tsx` `/how-it-works` route (delete via §5)

**Must NOT touch:** same shared-files rule as A2-1.

**Deliverables:**
- Port `HowItWorksPage.tsx` → `how-it-works.astro`. Steps 01–04 stay.
- **Step 03 ("Enforce at runtime") is the most important section to
  strengthen**, because it's the one backed by real shipped code. Point
  to `mcp/pipeline.py` lifecycle. Reuse the `Lifecycle.astro` section
  already built for the homepage? Decision: keep them separate — the
  homepage lifecycle is 7 technical boxes; the How It Works step 3 is
  the 30-second pitch version. Both valid.
- The "Use cases" grid (industries) is mostly tone-safe but check:
  - "HR & Recruiting — EU AI Act high-risk compliance tracking" →
    EU AI Act mapping is a **policy frameworks surface area**, not a
    shipped feature. Soften to "policy templates for common high-risk
    decisions; human oversight gates."
  - "Healthcare — Track compliance requirements for AI diagnostic tools"
    → fine; it's policy-side, not a clinical claim.

**Definition of done:** same pattern as A2-1.

---

### A2-3 — Pricing page — status: `READY FOR REVIEW (astro-migration/pricing, a89a5a8)`

**Branch:** `astro-migration/pricing`

**Owns:**
- `marketing/src/pages/pricing.astro`
- `marketing/src/components/sections/PricingCards.astro`
- `marketing/src/components/sections/ComparePricingTable.astro`
- `marketing/src/components/sections/Faq.astro` (generic — reusable)
- `marketing/src/components/sections/PricingToggle.tsx` (island — stateful
  annual/monthly switch)
- `marketing/src/content/pricing.ts`
- `src/pages/landing/PricingPage.tsx` (delete only)
- `src/App.tsx` `/pricing` route (delete via §5)

**Must NOT touch:** shared files; also must NOT touch any billing or
Stripe code. Pricing is a content page only.

**Deliverables:**
- Port the three plans (Starter / Governance / Compliance), the
  comparison table, the FAQ.
- **Plan-level claim audit before porting:**
  - Starter "14-day free trial. No credit card required." — verify this
    is actually wired to a billing system. Search
    `backend/routes_billing.py` and `src/pages/BillingPage.tsx`. If not
    wired, change CTA label to "Get started" and drop the trial line.
    Leave a TODO in `pricing.ts` citing the file you checked.
  - Governance "PDF compliance report — one-click export, integrity hash
    included." — verify a PDF export route exists. If it's only CSV/JSON,
    say so. Don't promise PDF we don't ship.
  - Compliance "SOC 2-aligned audit export format" — this is on the
    homepage's `NOT_CLAIMED` list. Remove from Compliance tier or
    change to "ledger export with integrity hash" (which is real).
  - Compliance "Agent identity registry — permanent governance record
    per agent" — check `backend/routes_agents.py` for what exists. If
    it's just a DB row, say "per-agent governance record"; don't imply
    external attestation.
- Keep the billing-frequency toggle as a small React island
  (`PricingToggle.tsx`) hydrated via `client:load`. Everything else
  stays static.
- Keep the FAQ accordion — it can be done with `<details>`/`<summary>`
  for zero JS. Use that; drop the React `useState` approach.

**Definition of done:** same pattern.

---

### A2-4 — Agencies page — status: `IN PROGRESS (session-A2-4-5, 2026-04-19)`

**Branch:** `astro-migration/agencies`

**Owns:**
- `marketing/src/pages/agencies.astro`
- `marketing/src/components/sections/ValueProps.astro`
- `marketing/src/components/sections/AgencyCta.astro`
- `marketing/src/components/sections/AgencyForm.tsx` (island — the form
  is stateful; keep as a React island with `client:load`)
- `marketing/src/content/agencies.ts`
- `src/pages/AgencyPage.tsx` (delete only)
- `src/App.tsx` `/agencies` route (delete via §5)

**Must NOT touch:** shared files.

**Deliverables:**
- Port the value props, multi-client dashboard claim, white-label
  reports, volume pricing, dedicated support.
- **Claim audit:**
  - "Multi-Client Dashboard — Manage governance for all your clients
    from a single pane of glass" — verify a multi-tenant agency UI
    actually exists. Look for `backend/routes_agency.py` or similar. If
    it's not shipped, reframe: "Coming soon" tag, or soften to "One
    Stryda workspace, unlimited registered agents" (which is true for
    the Governance tier).
  - "White-Label Reports — Generate compliance and audit reports
    branded with your agency logo" — verify branding support in the
    report generator. If it's not there, say "PDF reports you can
    rebrand for clients" (grep first).
  - Contact/lead-capture form: the React version POSTs to
    `${BASE_URL}/…`. Verify the endpoint exists; if not, change to a
    mailto fallback rather than silently posting to nothing.

**Definition of done:** same pattern.

---

### A2-5 — Docs — status: `AVAILABLE`

**Branch:** `astro-migration/docs`

This is the **largest session** of the four. Docs already live under
`src/pages/docs/*` as 14 React pages + a layout. The Astro port
changes their substrate but not their content organization.

**Owns:**
- `marketing/src/pages/docs/**` — all new
- `marketing/src/layouts/DocsLayout.astro`
- `marketing/src/components/docs/**` (sidebar, toc, prev/next)
- `marketing/src/content/docs/*.md` or `.mdx` — copy as
  Markdown/MDX instead of JSX
- `src/pages/docs/**` (delete at end)
- `src/App.tsx` docs routes (delete via §5)

**Must NOT touch:** anything outside `marketing/src/pages/docs/**`,
`marketing/src/content/docs/**`, `marketing/src/layouts/DocsLayout.astro`,
and `marketing/src/components/docs/**`. Especially: do not touch the
shared `Nav.astro` — if docs needs a different nav, file a §5 handshake.

**Deliverables:**
- Set up MDX integration
  (`@astrojs/mdx`) if the docs pages have rich content/components.
- Port each React docs page to an MDX file. The React pages have
  non-trivial components (code blocks, callouts, tabs) — recreate
  these as Astro/MDX components under `marketing/src/components/docs/`.
- Sidebar nav: driven by a content collection, not hardcoded. Adding
  a doc page should not require editing sidebar JSX.
- Ensure every link referenced elsewhere (`src/components/common/Footer.tsx`
  currently points at `/docs/policy-engine`, `/docs/compliance`, etc.)
  still resolves.
- API Reference page (`src/pages/docs/APIReference.tsx`) likely includes
  runtime examples — port carefully; code blocks must render with
  syntax highlighting (`shiki` via `@astrojs/mdx`'s built-in support).

**Definition of done:**
- `curl http://localhost:8000/docs` serves Astro, not React.
- `curl http://localhost:8000/docs/api` serves Astro.
- All internal doc cross-links work.
- React docs directory deleted.
- Sitemap (`@astrojs/sitemap`) emits every `/docs/*` URL.

---

## 3. Shared-file coordination (§5 handshake)

Three files are read-write shared. Protocol:

### `src/App.tsx`
Each session's deletion of its `/features`, `/how-it-works`, `/pricing`,
`/agencies`, `/docs` routes is a tiny edit. The four sessions can't all
edit this file in parallel without merge conflicts. **Protocol:**

- First session to finish its port opens a PR and includes the
  `src/App.tsx` deletion **inside its PR**.
- Second session rebases onto the first merged branch and includes its
  own deletion.
- Continue in order. The coordinator merges sequentially, not in
  parallel, for App.tsx edits only. All other parts of each session can
  merge in any order.

### `marketing/src/components/ui/Nav.astro`
If any session needs a nav change (e.g., A2-5 adds a "Docs" sub-nav),
it opens a §5 issue by:

1. Filing the change request in the PR description.
2. Tagging the other sessions for review.
3. Landing it in a dedicated PR **before** the session's main PR.

Do not sneak a nav change into a page-port PR.

### `marketing/src/styles/tokens.css`
Append-only across sessions. If a new design token is needed, add it at
the bottom with a comment naming the session.

### `backend/main.py`
**Nobody** touches this during A2 sessions. The `MARKETING_DIR`
resolution is already in place. If a session thinks it needs a backend
change, stop and escalate — the likely answer is the routing already
works and the session is fighting it.

### `src/components/common/Footer.tsx`
React-side footer. When the A2-Flip session removes the React landing
pages, this gets deleted. Before then: leave it alone. Nav links in the
Astro `Footer.astro` and React `Footer.tsx` must point at the same
places, but each session keeps its own footer's links in sync with its
own pages.

---

## 4. Definition of Done (per session)

Self-check before flipping status to `READY FOR REVIEW`:

- [ ] `cd marketing && npm run build` green.
- [ ] `cd marketing && npm run typecheck` green.
- [ ] Repo-root `npm run build` still green.
- [ ] `pytest backend/tests -x` green (sanity — you shouldn't have
      touched backend, but empty-state routing is easy to break).
- [ ] Locally: `uvicorn backend.main:app` → `curl` each path you own.
      Paste output in the PR description.
- [ ] Every claim in your `content/*.ts` file is either cited with a
      backend file path OR moved into that file's `NOT_CLAIMED`
      constant. No uncited claims.
- [ ] React page deleted; `App.tsx` route deleted; `App.tsx` lazy
      import deleted.
- [ ] Inbound links (from Footer, from other pages, from deep-link
      fragments) still resolve — verified by grep for your old React
      page path.
- [ ] Real browser check: load each migrated URL, scroll, interact with
      any islands. Check DevTools Network tab for 404s and Console for
      errors.

---

## 5. Merge order

1. A2-2 (How It Works — smallest, lowest coupling) — merge first.
2. A2-1 (Features) — merge second.
3. A2-4 (Agencies) — merge third.
4. A2-3 (Pricing) — merge fourth, because it touches the most sensitive
   claims and the pricing-toggle island; landing it last means more
   eyes on it.
5. A2-5 (Docs) — merge last because it's the biggest diff.

After each merge: full test suite + manual click-through of every
marketing path on a local uvicorn. Revert and fix-in-place on red.

---

## A2-Flip — After all five sessions merge

**Status: blocked on A2-1 through A2-5 being MERGED.**

The React landing pages are gone. The React app now owns only the
authed surface (`/login`, `/dashboard`, `/audit`, `/approvals`,
`/settings`, `/billing`, `/policies`, `/compliance`, `/risk`,
`/ai-registry`, `/onboarding`, `/scopes/**`, `/agents/**`, `/runs`,
`/data-explorer`).

This is **one session** of work. Do NOT attempt in parallel with anything
else — it touches the Vite config, the React entry, and the FastAPI
static-serving contract.

**Owns:**
- `marketing/src/pages/app.astro` (new — the island host)
- `marketing/astro.config.mjs` (add React integration for the island if
  not already; confirm `client:only` works for it)
- Root `vite.config.ts`, `index.html`, `src/main.tsx` (may need to
  become exportable instead of self-executing)
- `backend/main.py` resolution order — invert so Astro is **always**
  first and the React SPA only gets hit if Astro routes to it via the
  island
- Delete `dist/` handling from `backend/main.py` once the React entry
  lives under `marketing/dist/assets/`
- Consolidate to **one** `npm run build` that builds everything

**Deliverable:**
- `marketing/src/pages/app.astro` is a catch-all (`[...slug].astro`)
  that renders the React SPA's root as a `client:only="react"` island.
  All authed routing stays inside React Router.
- FastAPI serves only `marketing/dist`. The root `dist/` directory is
  gone. One static root. One build command.
- Sitemap skips the authed routes (they're noindex).

**Definition of done:**
- `cd marketing && npm run build` produces a `dist/` that serves the
  entire product.
- `uvicorn backend.main:app` boots and every existing path works —
  public marketing AND authed app.
- Empty-state curl for each authed route returns the React SPA entry
  HTML with SEO noindex headers.
- Deploy pipeline updated (this requires coordinator input since CI
  changes live outside the repo).

**Why this is one session:** the Vite/Astro integration, the React
entry rework, and the `backend/main.py` resolution order are all a
single atomic change. Splitting it means a partially-broken main
branch.

---

## Appendix — Canonical session-prompt starter (copy into your session)

When you open a new Claude session to work on one of these, paste this
verbatim so the assistant has the same context you do:

```
You are picking up Session A2-N (Astro migration for Stryda) per
`.claude/ASTRO_MIGRATION_A2.md` in this repo.

Read that whole doc FIRST. Confirm you understand:
- your "Files you own" and "Files you must NOT touch" lists
- the §5 shared-file coordination protocol
- the definition of done checklist
- that claims in content/*.ts must be cited against backend code

Then:
1. Flip your session status in §2 to IN PROGRESS (your-id, <UTC-date>).
2. Set up a worktree branch per §0.
3. Do the work. Follow CLAUDE.md guardrails (route sync, empty-state
   curl, real browser check).
4. Self-check against §4 before claiming done.

Before you write any code, summarize back in 5 bullets what you're
about to do. If any claim in your source React page can't be cited to
a backend file, say which ones and what you plan to do about them —
don't guess, don't bluff.
```

Put that in the opening message. Do not let a session start editing
without it.
