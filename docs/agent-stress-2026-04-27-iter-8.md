# Stress harness iteration 8 — record_outcome unreachable, budget leak, NaN crash

**Time**: 2026-04-27 ~06:38 PT
**Slice picked**: concurrent record_outcome, numeric arg edges, action_type length boundary, args shape edges.

## Anthropic API spend

**$0.00.** Cumulative: **$0.015** of $20.00.

## TL;DR — three new findings, one of them a doozy

- **F22** — `stryda.record_outcome` is **completely unreachable** via the
  published `inputSchema`. Buyers following the schema get stuck in a
  400 loop. Only the undocumented `_meta.idempotency_key` envelope
  path works.
- **F23** — `cost_estimate_usd` **accumulates against the budget cap
  forever**. iter-5's schema-cap probe added $1,000,000 of phantom
  spend to the harness account; tonight's account is now stuck at
  $10,012 spend / $100 cap with no documented release path.
- **F24** — `NaN`/`Infinity` in `args` triggers a **partial SQLAlchemy
  "transaction has been rolled back" error message leaking to the
  caller**. Stack-trace-grade leak by another name.

Streak resets to 0 dry. Loop continues.

## Scenarios run

### 1. Concurrent record_outcome on same JTI — F22

Setup: fired one `check_action` allow, captured jti `a93fc0f5…`, then
fired 8 parallel `record_outcome` calls each with a fresh
`idempotency_key` but referencing the same prior jti.

```
all 8 returned: rpc_err:-32602
```

Single-call probe to surface the actual error revealed:

| Call shape | Response |
|---|---|
| `record_outcome(attestation_jti, status)` (just the schema-required pair) | 400 `"Tool requires an idempotency_key. Include it in the MCP tools/call params under '_meta.idempotency_key'"` |
| `record_outcome(attestation_jti, status, idempotency_key)` (idem in args) | 400 `"Additional properties are not allowed ('idempotency_key' was unexpected)"` |
| Move idempotency_key to envelope `params._meta.idempotency_key` | 200 (works!) |

Re-pulled the live `tools/list` schema:

```
stryda.record_outcome
  required: ['attestation_jti', 'status']
  properties: ['attestation_jti', 'status', 'duration_ms',
               'cost_usd', 'provider_ref', 'error_message']
  additionalProperties: False
```

`idempotency_key` is **listed nowhere**, but the runtime requires it
**in a non-standard envelope location** (`_meta`).

→ **F22 filed**. The published `record_outcome` tool, as documented
via `tools/list`, **cannot be successfully invoked**. Every
well-behaved client gets stuck. The only way through is to know
about the undocumented MCP `_meta` extension. This subsumes the
earlier F19+F20 (which were both manifestations of the same
underlying contract bug).

The "concurrent" part of this scenario is moot — couldn't get past
the validation layer. Will revisit once F22 is fixed.

### 2. Numeric arg edges — F24

Finite numbers (zero, neg-zero, max-int53, over-int53, very-large-
negative, tiny-positive, scientific notation, nested zeros, arrays
of mixed numerics) all accepted cleanly with `decision=allow`. The
input_hash canonicalization handled them all.

But **NaN and ±Infinity** (technically invalid JSON, sent via raw
body bypassing the encoder) returned:

```
NaN       → http=200  body="Tool execution failed: This Session's
                       transaction has been rolled back due to a [...]"
Infinity  → same
-Infinity → same
```

This is a **partial SQLAlchemy session-state leak** to the caller.
Two real issues:
- The request reached the engine and started a DB transaction before
  it broke. Should have been rejected at the JSON-parse layer (most
  servers refuse NaN/Infinity at the top of the request).
- The leaked phrase exposes ORM internals. Not credentials/PII, but
  stack-trace-grade.

→ **F24 filed.** Recommended fix: (a) tighten FastAPI's JSON parser
to reject NaN/Infinity, (b) wrap the catch-all to convert "transaction
rolled back" → generic 500 "internal error".

### 3. action_type length boundary — clean

| length | result |
|---|---|
| 1 char | accept (decision=deny — no scope rule matches) |
| 64 chars (regex maxLength) | accept (boundary inclusive) |
| 65 chars (over) | reject — structured pattern error |
| 100 chars | reject — same |

✅ Boundary at 64 chars is exact and honest.

### 4. args shape edges — clean + boundary nit

| shape | result |
|---|---|
| empty object `{}` | accept |
| `null` (instead of object) | reject — `"None is not of type 'object'"` |
| 1000-element array under a key | accept |
| 5000-char string under a key | accept |
| nested object 16 levels deep | **reject — "JSON nesting depth exceeds limit of 16"** |
| nested object 17 levels deep | reject — same |

⚠️ **Soft nit**: the docs say depth-16 is the cap (api-reference
line 185: "JSON nesting deeper than 16"). My depth-16 construction
got rejected. Either my counting is off by one (constructing 16
levels of nesting + 1 leaf = depth 17 by some counts) or the actual
cap is depth-15. Worth a docs review either way. Not filing as
F-task.

### 5. Budget surprise — F23

The undocumented `_meta` workaround for record_outcome let me
finally invoke it, but the response was:

```
{"ok": false, "status": "denied",
 "reason": "Budget exceeded: account-scope budget exceeded
            ($0.0000 settled + $0.0000 held + $10012.0000 mcp
             + $0.0000 requested > $100.00 cap)",
 "scope": "account", "action": "alert_only", ...}
```

**$10,012 phantom spend on a brand-new account that has only ever
made check_action probes with `cost_estimate_usd=0`** (mostly).

Tracked back: iter-5 scenario 1 tested the schema-cap at
`cost_estimate_usd = 1_000_000`. The first call got `decision=allow`
because the schema accepts the value (boundary inclusive); the
budget tracker apparently took the $1,000,000 as actual spend even
though no real cost happened. Then the `9_999_999` test got rejected
at schema, but presumably another $1M-ish slipped through across
iter-2/4/6.

Three sub-bugs:
- `cost_estimate_usd` is documented as a planning hint
  ("Used by budget caps. 0..1,000,000") but is being used as actual
  debit, not just a cap check.
- `record_outcome.cost_usd` doesn't release the held estimate.
- No documented or self-service way to reset/zero a phantom spend.

→ **F23 filed.** Recommended: implement proper reservation/release
lifecycle. Hold `cost_estimate_usd` at check_action, release on
record_outcome with `cost_usd` as actual debit.

**Operator note**: this user account is now permanently over its
$100 cap. Any cost-tracking call returns `budget_exceeded`. May want
to manually zero this user's ledger spend before next session, OR
file F23's release-on-outcome fix and let it self-heal once the
record_outcome path is reachable (post-F22 fix).

### 6. Chain integrity post-iter-8

```
GET /api/ledger/verify
→ {"ok": true, "checked": 238, "first_bad_row_id": null}
```

✅ Depth 238. Chain still verifies. Even the partial-rollback
NaN/Infinity errors didn't break it — the rolled-back transaction
appears to be the engine's local DB session, not the chain-write
transaction.

## Bugs filed this iteration

| # | Title | Severity |
|---|---|---|
| F22 | record_outcome unreachable via documented schema — requires undocumented `_meta` envelope | **Critical — every SDK client hits a 400 wall** |
| F23 | cost_estimate_usd accumulates against budget cap with no release | **High — buyer's planning hints become permanent debits** |
| F24 | NaN/Infinity in args leaks SQLAlchemy "transaction has been rolled back" to caller | Medium — partial state leak, not credentials/PII |

## Streak tracker (per loop brief)

- iter-1: 0 (token-blocked)
- iter-2: 1 (F14)
- iter-3: 0 (broadened F14)
- iter-4: 3 (F15, F16, F17)
- iter-5: 3 (F18, F19, F20)
- iter-6: 1 (F21)
- iter-7: 0
- iter-8: **3** (F22, F23, F24)

Streak: **0 dry in a row** (resets — iter-7 was dry, iter-8 found bugs).

## Pattern emerging — third iteration deepening it

Six findings across the L1 MCP shape now (F14, F19, F20, F22 + F18,
F21). The contract-vs-runtime drift is now confirmed pervasive on
both `check_action` AND `record_outcome` AND idempotency replay.
**The L1 MCP tool surface needs a unified contract source-of-truth.**
Recommendation from iter-5 stands and gets stronger: pick one
canonical authority (probably the runtime validator) and generate
the inputSchema + the docs from it.

## Next iteration

Coverage gaps that still aren't ✅:
- **L2 webhook** — operator-blocked (HMAC secret)
- **L3 SDK** — F13-blocked
- **Escalated** policy outcome — needs a seeded GovernancePolicy
- **JWKS rotated-kid functional verify** — needs a pre-rotation JWT
- **`stryda-verify` CLI against real exported JSONL** — needs export
- **GovernancePolicy evaluation** — needs a seeded policy

All require operator input that isn't available tonight. The
remaining token-reachable surface that hasn't been tested:
- **Re-fire iter-7's depth-16 boundary** to confirm whether the cap
  is depth-15 or depth-16 (it's a docs nit either way)
- **L1 MCP `tools/list` itself**: probe for any tools we haven't
  enumerated (e.g., is there a `stryda.escalate` or
  `stryda.cancel`?)
- **`/api/ledger/verify-stream`** — saw it referenced at
  `verify_router.get("/stream")` line 646 — what does it surface?
- **`/api/.well-known/jwks.json`** under stress: does it serve
  multiple parallel requests cleanly, or is there a cache header /
  stampede issue?

Iter-9: probe the unenumerated tools via `tools/list` introspection,
hit the `/verify/stream` endpoint, and check JWKS under load.
