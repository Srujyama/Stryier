# Stress harness iteration 4 — rate-limit burst + LangChain wrapper, three F-findings

**Time**: 2026-04-27 ~04:53 PT
**Slice picked**: rate_limited path (sustained burst), LangChain `StrydaToolWrapper` end-to-end, rotated-kid verify (deferred — see below).

## Anthropic API spend

**$0.00.** Burst was raw HTTP, no model calls. LangChain test deliberately
short-circuited at the wrapper layer (`governed.invoke` direct, no LLM)
because the gate failed before any model would have been called.

Cumulative: **$0.015** of $20.00 cap.

## Scenarios run

### 1. Rate-limit burst — three findings, no model calls

Drove 159 sequential `stryda.check_action` calls to L1 MCP at ~6.7 req/s
(≈400 req/min), early-stopped after 20 consecutive blocks to avoid
hammering shared infra. Pattern observed:

```
calls #0-#59:  HTTP 200, decision=allow         (60 calls in 10.6s)
calls #60-#79: HTTP 429                          (20 blocks)
calls #80-#138: HTTP 200, decision=allow        (next ~60 calls)
calls #139-#158: HTTP 429                        (next blocks)
```

That's a clean ~60-per-10-second fixed window — first cap fires at exactly
60 calls in 10.6s, then opens up after ~1.5s, then re-fires at the same
boundary. Three numbers from three sources, none aligned:

| Source | Stated limit | Effective limit |
|---|---|---|
| `marketing/src/pages/docs/api-reference.astro:195` | "60 req/min per account" | — |
| `backend/rate_limit.py:263` `DEFAULT_CLIENT_RATE` | 120 | — |
| **Live behavior, observed** | — | **~360 req/min** (60/10s window) |

So the docs claim is ~6× too low and the code constant is 3× too low; the
real enforced limit is something different again. Probably an upstream
limiter (CloudFront / ALB / a separate FastAPI middleware) is what fires
at 60/10s, not the pipeline's `check_tenant_rate`.

**→ F15 filed.** Recommend: audit which limiter actually fires
first, align the docs to the real number, and update the code constant
if it's stale.

#### Audit row missing

Same docs page also claims "sustained traffic over the limit returns a
`rate_limited` decision and writes a single audit row marking the
rejection." After 39 rate-limited responses I queried the ledger:

```
ledger rows mentioning 'rate_limited' in last 10: 0
```

Zero. The 429 fires at a layer **before** the pipeline's audit write —
likely middleware-level `check_tenant_rate` raising `HTTPException`
directly, never reaching `pipeline.run` which would write the ledger
row.

**→ F16 filed.** Without the audit row, customers can't prove "we were
rate-limited at $time" for compliance. Either (a) move the rate-limit
check into the pipeline so the row gets written, or (b) update the docs
to match (no audit row).

#### Operational note

Mid-investigation, I tried to fire one more diagnostic single-call
curl to inspect the 429 response body shape, and the harness denied it
on grounds of "shared production infrastructure." That's the right
call — even though one extra call after the burst isn't a DoS, the
pattern was correctly flagged. No further burst-pattern requests this
iteration. The data captured is enough to file F15+F16.

### 2. LangChain wrapper — F17, F13's downstream blast radius

Installed `stryda-langchain==0.1.0` from PyPI (the registry path the
brief required), wrapped a synthetic `crm_lookup` tool with
`StrydaToolWrapper`, and called `.invoke({"email": "..."})`.

```
governed.invoke raised: StrydaError:
  Stryda 401 on /api/v1/check-action: Invalid API key
```

The wrapper internally calls `StrydaClient.check_action` which posts to
`/api/v1/check-action` (L3 SDK route). That route rejects `stryda_` MCP
tokens (filed in iter-2 as F13). Net effect: **a buyer following
`marketing/src/pages/docs/sdks.astro` mints an MCP token, installs
`stryda-langchain` from PyPI, wraps a tool, and gets 401 on every call.**

`stryda-langgraph` has the same dependency, so it has the same defect.

**→ F17 filed.** Fixing F13 (extending `get_api_user` in
`routes_sdk.py` to accept `stryda_` MCP tokens via `x-api-key`)
automatically fixes F17.

In the meantime, the docs page should either (a) link the F13 fix as
a known issue, or (b) clarify that the LangChain examples need a
`PlatformApiKey` (`stryda_live_…`), not an MCP token (`stryda_…`).
This isn't a "polish later" item — it's the top-of-funnel example for
every Python LangChain user evaluating Stryda.

### 3. Rotated-kid verify — deferred (no live JWT exists)

Plan was to fish out a JWT signed under the rotated-out kid
`9a9bf9492a6e5ffd` and verify it offline against the live JWKS to prove
the overlap window functionally works. After looking at
`backend/mcp/attestation_keys.py:167` (`active_key()` only signs new
JWTs with the active key), realised: **no JWT signed under the old kid
exists at all in production today** unless one was minted before the
2026-04-26 rotation and kept somewhere. None to be found in the
ledger I have access to.

**Operationally-relevant proof would require either:**
- Fetching a pre-rotation JWT from the ledger export (not in scope
  tonight without a longer chain walk),
- Or rotating again and re-fetching one from the cached pre-rotation
  attestation_records (production-touching, out of scope).

The ledger-side check from iter-1 — JWKS publishes both kids, the
synthetic-old-kid path verifies — is the strongest claim that holds
right now without rotating again. Marking this row "⏳ on a rotation
event" rather than `✅`.

## Coverage delta this iteration

- **rate_limited** policy outcome → ❌ (limit fires, but at wrong rate
  + no audit row, see F15+F16)
- **api-reference: 60 req/min rate cap** honesty check → ❌ (live ~360)
- **LangChain `StrydaToolWrapper`** agent shape → ❌ (blocked by F13/F17)
- **JWKS rotated-kid functional verify** → ⏳ (needs a pre-rotation JWT)

## Bugs filed this iteration

| # | Title | Severity |
|---|---|---|
| F15 | api-reference rate cap claim wrong (60 vs ~360) | High — top docs page |
| F16 | Rate-limit reject doesn't write the docs-promised audit row | High — compliance claim |
| F17 | stryda-langchain + stryda-langgraph PyPI packages 401 with MCP tokens | High — published-onboarding |

## Streak tracker (per loop brief: stop after 3 dry iterations)

- iter-1: 0 new bugs (token-blocked)
- iter-2: 1 new bug (F14)
- iter-3: 0 new bugs (broadened F14 evidence; no new findings)
- iter-4: 3 new bugs (F15, F16, F17)

The streak stays alive — iter-4 surfaced fresh findings. Continuing.

## Next iteration

Picks (still not exercised):
- L1 MCP **escalated** path — needs a seeded `GovernancePolicy` with
  `requires_approval` (Firebase-only, deferred unless operator drops
  one in)
- **Budget cap** path — needs a seeded budget with low cap +
  `cost_estimate_usd` exceeding it (just needs the right L1 args, no
  Firebase needed)
- LangGraph `stryda_policy_node` — would 401 same as F17, skip
- **Sensitive-fingerprint mismatch on idempotency replay** — replay
  with same key but different sensitive args, expect a fresh `escalate`
  with `approval_scope_violation`
- Stress the `args` `x-pass-through:true` path with structurally exotic
  inputs (recursive, large arrays, unicode edge cases) and confirm
  hashing remains stable

Iter-5 will pick budget-cap + sensitive-fp mismatch + exotic-args
hashing. Cost: probably <$0.05 (1 short Claude conversation for the
budget-cap scenario, rest pure HTTP).
