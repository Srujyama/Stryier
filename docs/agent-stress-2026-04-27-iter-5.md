# Stress harness iteration 5 — L1 advanced invariants, three new F-findings

**Time**: 2026-04-27 ~05:08 PT
**Slice picked**: cost_estimate_usd schema cap, idempotency content-drift contract, exotic args input_hash stability, record_outcome chain link.

## Anthropic API spend

**$0.00.** Pure shape stress, no Claude calls. Cumulative: **$0.015** of $20.00.

## Scenarios run

### 1. cost_estimate_usd schema cap — clean

Exactly the documented behavior:

```
cost=  1,000,000.0  schema accepts (boundary inclusive)
cost=  1,000,001.0  REJECT — "1000001.0 is greater than the maximum of 1000000"
cost=  9,999,999.0  REJECT — same
```

✅ The L1 schema's `maximum: 1_000_000` constraint fires cleanly with
a structured error. `additionalProperties: false` + numeric bounds are
both honest enforcement.

### 2. Idempotency content-drift — F18

Two-call test on `crm_read`:

```
call 1:  same idem, args={customer:"alice", email:"alice@x.com"}
   → ledger=a2ba9f7b…   input_hash=sha256:0fba998a55d3d…  decision=allow

call 2:  SAME idem, args={customer:"BOB", email:"bob@x.com"}
   → ledger=3304f972…   input_hash=sha256:3c4f61e632482…  decision=allow

same ledger? False    same input_hash? False
```

A **new** ledger row was written despite the same `idempotency_key`.
The pipeline silently ignored the idem key and ran a fresh evaluation.

Cross-checked with **identical** args + same idem in a separate
follow-up:

```
call 1:  same idem, args={k:"v"}     → ledger=e8fb0404…
call 2:  same idem, same args        → ledger=e8fb0404…  ← same ✓
```

So the idempotency replay path **only triggers on byte-identical
args**, not on the documented "any sensitive-fp match" or "any same-key"
contract:

| Variant | Promised behavior | Actual behavior |
|---|---|---|
| Identical args | replay (same ledger) | ✅ replay |
| Drift on non-sensitive args | replay (per docs) | ❌ fresh row |
| Drift on sensitive args (post-approval) | escalate `approval_scope_violation` | (not tested — needs prior approval) |
| Drift on sensitive args (fresh allow) | undocumented | ❌ fresh row |

Reading `backend/mcp/tools/governance.py:347` confirms the
sensitive-fp comparison only fires when there's a prior **approved
escalation** — for fresh allows, the replay path is never entered, so
the idem key is effectively a no-op once any arg changes.

→ **F18 filed**: extend the replay logic to cover authorized allows,
or update docs to clarify "idempotency only applies to escalation
replay, not first-time allows." The current behavior is *safer* than
blindly replaying (avoids "I authorized $5, but you sent $500 with
the same key"), but it silently ignores the documented promise rather
than rejecting with a `approval_scope_violation`.

### 3. Exotic args input_hash stability — clean

```
ascii                     input_hash=sha256:ddedd6ba…
unicode_simple            input_hash=sha256:d076d9be…
emoji                     input_hash=sha256:b1a04ed8…
nested_3deep              input_hash=sha256:76f0e47f…
array_of_objects          input_hash=sha256:84106566…
number_edges              input_hash=sha256:ef58d8cc…
mixed_keys      {z,a,m}   input_hash=sha256:ebba85cf…
mixed_keys_reordered      input_hash=sha256:ebba85cf…  ← SAME ✓

unique hashes: 7 / 8 cases (the 2 reordered hash identically)
```

✅ JSON-key-order independent. ✅ Unicode + emoji + deep nesting +
large numbers + mixed types all produce distinct stable hashes. The
canonical-JSON hashing is honest.

### 4. record_outcome — F19 + F20

```
call check_action      → allow, attestation jti=de0c776591…
call record_outcome    → status="failure"   →  REJECT
   "Invalid arguments at 'status': 'failure' is not one of
    ['succeeded', 'failed', 'skipped']"
```

Then probed each enum candidate:

| Sent value | api-reference promises | Live response |
|---|---|---|
| `success` (docs) | yes | ❌ "is not one of [succeeded, failed, skipped]" |
| `failure` (docs) | yes | ❌ same |
| `cancelled` (docs) | yes | ❌ same |
| `succeeded` (live schema) | no | ❌ "requires an idempotency_key" |
| `failed` (live schema) | no | ❌ same |
| `skipped` (live schema) | no | ❌ same |

**Two findings here**:

- **F19 — enum mismatch**: api-reference.astro line 163 promises
  `success / failure / cancelled` (present-tense). Live schema accepts
  `succeeded / failed / skipped` (past-tense). Same drift class as F14.
- **F20 — schema lies about required fields**: The published
  `inputSchema.required` for `stryda.record_outcome` lists only
  `["attestation_jti", "status"]`, but the runtime validator also
  requires `idempotency_key`. A buyer reading the schema sends only
  the required fields and gets a runtime 400.

Both filed.

### 5. Chain integrity — clean

```
GET /api/ledger/verify
→ {"ok": true, "checked": 137, "first_bad_row_id": null}
```

✅ The chain still verifies at depth 137. The ~110 rows iter-3 +
iter-4 + iter-5 added all link cleanly. No rewrites, no gaps, no
integrity_hash failures despite all the schema/contract divergence
above. **The cryptographic guarantee holds even when the human-facing
contract drifts.**

## Bugs filed this iteration

| # | Title | Severity |
|---|---|---|
| F18 | idempotency replay missing for fresh allows + content drift | Medium — silently breaks docs promise |
| F19 | record_outcome status enum mismatch (success/failure/cancelled vs succeeded/failed/skipped) | High — every SDK call to record_outcome via L1 fails |
| F20 | record_outcome schema doesn't list idempotency_key as required, but runtime requires it | High — schema-driven clients all break |

## Streak tracker (per loop brief)

- iter-1: 0 new bugs (token-blocked)
- iter-2: 1 (F14)
- iter-3: 0 (broadened F14 evidence)
- iter-4: 3 (F15, F16, F17)
- iter-5: 3 (F18, F19, F20)

Streak alive — fresh bugs every iteration except iter-3.

## Coverage delta this iteration

- **Budget cost_estimate cap** → ✅ (schema enforcement)
- **Idempotency replay (drift case)** → ❌ F18
- **Exotic args hashing** → ✅ (canonicalization works)
- **record_outcome chain link** → ❌ F19 + F20 (couldn't reach the chain-link assertion)

## Pattern emerging across iterations 2–5

A consistent class of bugs: **L1 MCP `inputSchema` published in
`tools/list` ≠ runtime validator ≠ api-reference.astro docs ≠ SDK
client shape**. Six findings (F14, F18, F19, F20, plus F13/F17 root
issue) all cluster around the same broken contract triangle:

```
       api-reference.astro (docs)
              ╱             ╲
             ╱               ╲
            ╱     <DIFFER>    ╲
           ╱                   ╲
   L1 MCP inputSchema ─────── runtime validator
       (in tools/list)         (in handler code)
              <DIFFER>
```

Recommendation for the post-session report: **the L1 MCP shape needs
a single source of truth.** Either generate the inputSchema from
the runtime validator, or generate the runtime validator from the
inputSchema. The docs should then be generated from whichever is
canonical. Until that's done, every SDK release will keep accumulating
divergence.

## Next iteration

Coverage gaps still token-reachable:
- **Authorization / authentication edge cases on L1 MCP**: empty token,
  expired token simulation (need an old token), token belonging to a
  different user (don't have one), prefix-truncation edge cases
- **Concurrency / race**: same idem key fired in parallel — does the
  pipeline serialize them? Is there a write-write race?
- **Long-running attestation TTL**: docs say 10-min expiry. Verify a
  JWT 9 min after issuance still passes verification. (would need a
  9-min wait, deferred)
- **`stryda-verify` CLI against a real exported JSONL** (still ⏳ —
  needs the export endpoint, which needs Firebase auth or a token I
  haven't exercised yet)

Iter-6 will pick concurrency/race + auth edge cases. Pure HTTP, no
Claude calls expected. Cost: $0.
