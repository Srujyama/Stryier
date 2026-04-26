# Loop iteration 9 — 2026-04-26 — F9 (architecture + security audit)

## Pick

F9: seed-honesty audit on `architecture.ts` + `security.ts`. AWS
still expired (probed first). Continuing F6's audit on the
un-audited claim-dense pages.

## Findings

### F9.7 — broken `/docs/integrations` link (FIXED)

`architecture.ts` footnote pointed at `/docs/integrations` which
returns 404. The closest real page is `/docs/sdks`. Updated the
link + shipped a regression test that scans every marketing
content file for `/docs/<page>` hrefs and asserts each
`<page>` has a matching `.astro` file on disk.

This catches future drift on any marketing page (architecture,
security, platform, landing) — broken docs links from any of them
will now trip the suite before deploy.

### F9.2 / F9.3 — BYOK feature contradicts marketing copy (CRITICAL)

**`security.ts:46-48`** AND **`architecture.ts:142-143`** both
explicitly promise: "Your provider API keys (Anthropic, OpenAI,
Stripe, etc.) — none of those credentials live with us... we are
never on the wire for that call."

**`backend/models.py:UserProviderKey` + `backend/routes_byok.py`**
both ship today: Stryda stores user-supplied Anthropic/OpenAI keys
Fernet-encrypted, and `POST /api/byok/chat` PROXIES chat
completions using them. We ARE on the wire.

`MISSION.md:104` is even more explicit: "Hold provider credentials.
Ever. BYO-key is a product-level guarantee."

The contradiction is across THREE sources: MISSION + 2 marketing
pages all say one thing, the live BYOK feature does another.

Operator decision needed — captured in
`docs/loop-question-2026-04-26-byok-contradicts-marketing.md`. Three
options: sunset BYOK, re-scope the marketing claim, or move BYOK to
a separate product positioning.

### F9.4 — F8 chain-unbroken claim repeats in architecture/security

Both files make the chain-unbroken claim. F8 just proved this is
FALSE for BYOK + platform-import users (their writes corrupt the
chain). Same redesign decision as F8 unblocks this — once the
ledger writers go through the canonical pipeline, the marketing
claim becomes true again.

### F9.5 — chain-write-on-failure-path claim VERIFIED (✅)

`architecture.ts:92-93`: "If our own write path stalls, the entry
queues locally and retries. The caller is never told an action
succeeded that wasn't recorded." This is the PLAN #5 atomicity
contract — verified shipped earlier in the session. Marketing
claim is correct as written.

## What I shipped

- **`marketing/src/content/architecture.ts`**: dead link fix
  (`/docs/integrations` → `/docs/sdks`)
- **`backend/tests/test_marketing_docs_links_invariant.py`**:
  regression test catching dead docs links across all marketing
  content files
- **`docs/loop-question-2026-04-26-byok-contradicts-marketing.md`**:
  captured the BYOK contradiction with three resolution options

## Test gate

496 → 497 passed (+1). 4 xfailed unchanged. 0 regressions.

## Reflection on the loop's diminishing returns

This iteration found 1 small fix-now bug (dead link) and 1 deep
contradiction that needs operator product decisions (BYOK vs
marketing). The audit-only iterations (F5, F6, F8, F9) are
trending toward catching one specific small bug + one big operator
question per pass.

Next un-audited content files: `platform.ts`, `docs.ts`,
`changelog.ts`, `legal.ts`. The first two are the most
claim-dense. After they're audited, the loop's research surface is
mostly exhausted until operator unblocks AWS + the queued
decisions.

## Operator queue (now 5 items)

1. **AWS credentials refresh** + trigger queued F4 deploy
2. **F8 ledger writer redesign** (option A/B/C)
3. **F9.2/F9.3 BYOK contradiction** (option A/B/C — interacts with F8)
4. **F6.3 metering rule** (denied = free or counted)
5. **F6.2 agent-connection limits** (1/5/∞ vs 5/∞/∞)
