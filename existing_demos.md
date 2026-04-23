# existing_demos.md — failure-mode audit (loop iteration 1)

Per the unattended /loop spec: before picking a feature, name ONE specific weakness
in Stryda today for each failure mode A–E. This is the scaffolding for the Product
Value Scorecard — a feature that does not demonstrably fix a named weakness below
goes to FOLLOWUPS.md, not into this loop.

Failure modes (from loop spec):
  A. Product doesn't demonstrably solve a problem the buyer has TONIGHT.
  B. Can't self-evaluate in under 10 minutes.
  C. Compliance story isn't concrete enough for security.
  D. Can't tell the team what it does in one sentence matching reality.
  E. Switching cost / integration effort > perceived value.

---

## A. "Oh shit, I need this by Friday" moment — weak

**Weakness:** The marketing homepage hero is abstract. The LiveDemo section
(`marketing/src/components/sections/LiveDemo.astro`) is a client-side JS
simulation — `LiveDemoIsland.tsx` computes decisions locally and signs with a
**mocked** Ed25519 hash. The foot text on the section admits this: *"The
Ed25519 signature is mocked here."* A founder-engineer who reads that line has
no concrete moment where they see **their own** input being authorized or
denied by the real pipeline. No panic, no urgency.

**Concrete fix path:** Scorecard item #3 — turn LiveDemo into a real
POST against `/api/v1/check-action` backed by a dedicated rate-limited demo
tenant (`demo@stryda.local`) seeded by the existing `user_defaults.py`. The
attestation JWT becomes real; the ledger row is real (though isolated to the
demo user); the JWT verifies against the production JWKS.

## B. Self-evaluate in under 10 minutes — weak

**Weakness:** To get a real check_action decision today, a prospect must: (1)
sign up via Firebase auth, (2) land on Dashboard, (3) walk through onboarding,
(4) register an MCP client, (5) install an SDK OR make an authenticated
webhook call with a bearer they themselves minted. The /docs/quickstart page
helps, but every step is gated on auth. A skeptical evaluator who wants to
know "does the shape of the response match what my agent will get?" cannot
find out without creating an account.

**Concrete fix path:** Same #3 fix — real public endpoint. No signup. The
result is the exact envelope `backend/routes_sdk.py::check_action` returns
(decision, reason, check_id, attestation{jwt,jti,kid}, duration_ms). One
`curl` command in the `<code>` block next to the demo, identical shape to the
production response.

## C. Compliance story for security — weak

**Weakness:** The marketing site has an `/architecture` page and scattered
claims about "hash-chained ledger + Ed25519 attestations," but there is
**no `/security` page** a buyer can forward to their security team. No
one-pager. No encryption-at-rest statement, no BYO-key stance summary, no
data-retention policy, no SOC 2 / ISO 42001 / EU AI Act posture in one place,
no pen-test disclosure, no incident-response statement.

The `SecurityLayers.astro` section on the homepage describes layers of the
pipeline — not the org-level security story. Different audience entirely.

**Concrete fix path:** Scorecard item #4 — build `/security` (Astro, zero-JS),
every claim cited to a backend file. One page, printable, a security engineer
can read it in 3 minutes.

## D. One-sentence team pitch matching reality — weak-to-medium

**Weakness:** The hero H1 says "MCP-native runtime control plane for AI agent
tool calls." Correct and MISSION-aligned. But the /architecture page buries
the **"Without Stryda / With Stryda"** contrast in three separate sections
(Problem, ControlPlane, SecurityLayers). An evaluator who reads it and tries
to summarize it to their team ends up with a vague "it does… governance?
policies? audit?" pitch. The single three-column comparison on one page
doesn't exist.

**Concrete fix path:** Scorecard item #2 — add a `/product` (or promote
`/architecture`) 3-column comparison: *Without Stryda* (concrete dollar
loss: $4,000 duplicate refund, PII-in-email breach, SSRF-to-internal),
*With Stryda* (the recorded 403, the escalation, the blocked callback), *What
the customer controls* (BYO-key, policies they write, retention window). Each
"With Stryda" cell cites `backend/` code.

## E. Switching / integration effort vs. perceived value — medium

**Weakness:** The BYO-key promise is real (`backend/routes_byok.py` + key
encryption) but Settings → Provider Keys saves a key **blind** — no "Test"
button, no "we made one real call with this key and it worked" confirmation.
A prospect who typed one character wrong never finds out until they later
trigger a real refund and it fails. Every extra minute of "am I set up right?"
uncertainty is switching cost.

Also on integration: the registration flow for an MCP client works, but
there's no "first tool call from Claude Desktop in 60 seconds" scripted demo
video or copy-paste config block on the first post-signup screen. The
`docs/quickstart` exists but isn't the post-signup top action.

**Concrete fix paths:**
- Scorecard item #9 — Provider-key "Test" button on Settings → BYOK.
- Scorecard item #10 — post-signup click-count reduction: land on Dashboard,
  primary CTA is "Paste this into Claude Desktop / Cursor / your agent" with
  the MCP client bearer pre-minted. Under 5 clicks from `/pricing` to first
  real decision.

---

## Priority confirmed after audit

The loop spec tells me to start with #3 (live demo without signup). The audit
confirms it's the highest-leverage single change because it simultaneously
moves A (gives the "oh shit" moment), B (removes signup before evaluate), and
D (makes the pitch concrete — "you typed $4,000, Stryda denied it, here's
the JWT"). One commit can light up three scorecard dimensions.

**Starting order** (deepen, don't sprawl):
  #3 → #2 → #4 → #8 → #6 → #9/#10

Anything not on the scorecard goes to `FOLLOWUPS.md`.
