# Stress harness iteration 3 — L1 invariants + F14 expansion

**Time**: 2026-04-27 ~04:35 PT
**Slice picked**: L1 MCP idempotency replay, additionalProperties strictness (deepening F14), action_type pattern rejection, post-iter chain integrity. L2 webhook end-to-end deferred — production requires HMAC and I don't have `STRYDA_WEBHOOK_SECRET` (operator-blocked).

## Anthropic API spend

**$0.00.** Pure shape-stress; no Claude calls fired this iteration. The
allow/deny conversation pattern was already exercised in iter-2 — this
iteration locks down the L1 invariants the SDK and docs claim.

Cumulative: **$0.015** of $20.00 cap.

## Scenarios run

### 1. Idempotency replay — `same key → same ledger_entry_id`

Sent `stryda.check_action` twice with identical args + identical
`idempotency_key`. The pipeline must return the SAME ledger row, not
add a second link to the chain.

```
call 1: idem=iter3-idem-3c63ee83378f
  → ledger_entry_id = 0e0a1ebd-26a5-4dae-a5a7-3276edb928ea
  → attestation.jti = b7588b2c3a964b8987a88ccffe908cfb
  → decision        = allow

call 2: same args, same idem
  → ledger_entry_id = 0e0a1ebd-26a5-4dae-a5a7-3276edb928ea  ← same ✓
  → attestation.jti = d0a8811f7c354783b5fc7ed345ab46d6     ← DIFFERENT
  → decision        = allow

rows added across 2 idempotent calls: 1  (expected: 1 ✓)
```

✅ **The chain invariant holds** — same ledger row, no duplicate.
⚠️ **The attestation is re-signed** — each replay returns a fresh JWT
with a new `jti` and fresh `iat`/`exp`. This isn't broken (the inner
claim still references the same `ledger_entry_id`), but it's worth a
docs note: "replay returns a fresh attestation pointing to the cached
decision, not the cached attestation."

For a buyer using check-action JWTs as authorization tokens with their
own bounded TTL, this means a replay extends the practical TTL — the
new `exp` resets the 10-minute window. Defensible but worth saying out
loud. Not filing as F-task.

### 2. additionalProperties strictness — F14 deepens

api-reference.astro promises 8 fields on `check-action`:
`tool`, `action_type`, `args`, `cost_estimate`, `agent_id`,
`idempotency_key`, `model`, `tokens`.

L1 MCP `tools/list` `inputSchema` only declares 5:
`tool`, `action_type`, `args`, `cost_estimate_usd`, `idempotency_key`.

I sent each of the 4 disputed fields one at a time. Live accepted
**zero**:

```
[REJECT] cost_estimate  → "Additional properties are not allowed ('cost_estimate' was unexpected)"
[REJECT] agent_id       → "Additional properties are not allowed ('agent_id' was unexpected)"
[REJECT] model          → "Additional properties are not allowed ('model' was unexpected)"
[REJECT] tokens         → "Additional properties are not allowed ('tokens' was unexpected)"
```

So **F14 isn't just a `cost_estimate` rename — it's 4 missing fields**
the docs promise. Filed in iter-2's F14 task; this iteration adds the
specific evidence list.

The L3 SDK route (`backend/routes_sdk.py`) DOES accept all 4 — its
`CheckActionRequest` Pydantic model has them all. The drift is
specifically L1 vs L3, with the docs only matching L3.

### 3. action_type pattern rejection

The schema's `pattern: ^[a-z][a-z0-9_.]{0,63}$` actually fires (good —
this is the docs' security promise). 5 malformed inputs all rejected
with the exact same structured shape:

```
CRM_READ_UPPERCASE     → 'CRM_READ_UPPERCASE' does not match '^[a-z][a-z0-9_.]{0,63}$'
1_starts_with_digit    → ditto
has-dashes             → ditto
"has spaces"           → ditto
xxxxx…(70 chars)       → ditto (length cap also enforced)
```

✅ Pattern enforcement is honest. Honesty cross-check passes.

### 4. Chain integrity after iter-3 writes

```
GET /api/ledger/verify
→ {"ok": true, "checked": 5, "first_bad_row_id": null, "reason": null}
```

✅ The 5 most recent rows on the chain still link. iter-3 added 1 net
new row (the idempotent allow), bringing this user's chain to a
verifiable depth of 5.

## Discrepancies with docs (rolled up)

| # | Doc claim | Live behavior | Severity |
|---|---|---|---|
| F14 | api-reference: 4 optional fields (cost_estimate, agent_id, model, tokens) on check-action | L1 MCP rejects all 4 | High — every SDK call would 400 |
| nit | api-reference: `outcome` enum on record-outcome | L1 schema field is `status` | High (same root, F14) |
| nit | api-reference: identifier on record-outcome is `check_id` | L1 schema field is `attestation_jti` | High (same root, F14) |
| soft | iter-2 nit: chain verify lives at `/api/governance/ledger/verify` | Real path is `/api/ledger/verify` | Soft, fix in next docs pass |
| obs | "replay returns prior decision" | Replay also returns a freshly-signed attestation, not the cached one | Soft — describe in docs |

The pattern: **L1 MCP and L3 SDK have meaningfully different shapes**,
and the docs page describes L3, but the SDK README implies the same
shape works on L1. Either:
- (a) align the L1 schema to the L3/docs shape (additive — accept all
  the L3 fields, ignore the surplus), or
- (b) write an "L1 vs L3 shape" comparison block in api-reference.

## Bugs filed this iteration

None new. **F14 evidence broadened** (now 4 fields, not 1).

## Next iteration

Coverage gaps remaining (token-only, L1-reachable):
- L1 MCP escalated path — needs a `GovernancePolicy` row with
  `requires_approval` seeded on this user
- L1 MCP rate-limited path — sustained burst >60 req/min
- LangChain `StrydaToolWrapper` agent shape via L1 MCP
- LangGraph `stryda_policy_node` agent shape via L1 MCP
- JWKS rotation: verify a JWT under the rotated-out kid (`9a9bf94…`)
  using only the published JWKS (proves the overlap is real, not just
  a kid-list claim)

Iteration 4 will pick rate-limit + LangChain wrapper + rotated-kid
verify. (Skipping escalation: needs a seeded policy I can't create
without Firebase auth.)
