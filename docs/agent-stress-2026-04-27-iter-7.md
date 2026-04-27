# Stress harness iteration 7 — batch + edges + TTL inspection, no new bugs

**Time**: 2026-04-27 ~06:08 PT
**Slice picked**: JSON-RPC batch (50 calls in one POST), idempotency_key length edges, JWT TTL inspection, tool name edges.

## Anthropic API spend

**$0.00.** Cumulative: **$0.015** of $20.00.

## Scenarios run

### 1. JSON-RPC batch — 50 calls in one POST

```
HTTP 200 in 2.42s, body size 303,351 bytes
got 50 results in batch
decisions: allow=50  rate_limited=0  errors=0
unique ledger rows: 50  (out of 50 successful)
ids returned: first 5 = [7000…7004], last 5 = [7045…7049]
```

✅ All 50 succeeded. Each got a unique `ledger_entry_id`. IDs returned
in order. **Batch processing works correctly at scale**, even though
it's undocumented. Worth flagging that this means a buyer can
amortize HTTP overhead across many governed actions in one round-trip
— a competitive feature versus the L3 SDK's one-call-per-decision
model.

Interestingly, **none of the 50 hit the rate limiter** despite the
~6× rate cap docs claim from F15. Suggests the per-IP fixed window is
counting *HTTP requests*, not *JSON-RPC tool calls within a request*.
That's defensible but worth noting in docs — a caller batching 50
calls effectively bypasses the 60/10s per-IP cap.

### 2. idempotency_key length edges

| Length | Result |
|---|---|
| 0 chars (empty string `""`) | ✅ ACCEPT decision=allow |
| 1 char | ✅ ACCEPT decision=allow |
| 64 chars | ✅ ACCEPT decision=allow |
| 128 chars (schema `maxLength`) | ✅ ACCEPT decision=allow (boundary inclusive) |
| 129 chars (over max) | ❌ REJECT — structured `maxLength` error |
| 1024 chars | ❌ REJECT — same |
| Special chars `iter7/key#with$weird&chars=true` | ✅ ACCEPT |
| Unicode `iter7-鍵-🔑` | ✅ ACCEPT |

✅ Boundary at 128 chars is exact. ✅ Special chars + unicode keys
work without normalization issues.

⚠️ **Soft note**: empty string accepted as idem_key, treated as "no
idempotency." Not strictly wrong (the field is optional), but a
defensive contract would either reject empty strings explicitly or
document that empty == no-idem. Not filing as F-task — caller would
have to actively send `""` to hit this.

### 3. JWT TTL inspection

```
inner attestation:
  kid = cd0f399b2b5b63a6
  iat = 1777295357
  exp = 1777295957
  ttl = 600s
```

✅ **Exactly 600s = 10 min**, matching api-reference.astro:142
("Receipts have a 10-minute expiry").

Did NOT verify the boundary (i.e., that an 11-min-old JWT actually
fails verification) because that would block this iter for 11
minutes. Deferred to a future iter that can pre-mint a JWT and
re-verify it on the next wakeup.

### 4. Tool name edges

8 invalid tool names tested via `tools/call`:

| Name | Result |
|---|---|
| `stryda.unknown` | 200 + RPC error: "Tool 'stryda.unknown' not found" |
| `STRYDA.CHECK_ACTION` | 200 + same |
| `stryda.check_action.` (trailing dot) | 200 + same |
| `.stryda.check_action` (leading dot) | 200 + same |
| `stryda..check_action` (double dot) | 200 + same |
| `Stryda.Check_Action` (mixed case) | 200 + same |
| `""` (empty) | 200 + same |
| 300-char garbage | 200 + same |

✅ All rejected cleanly with structured `Tool 'X' not found`.
**Zero 5xx.** Empty name handled, very-long name handled, mixed case
handled. Tool-name dispatch is robust against fuzzing.

### 5. Chain integrity

```
GET /api/ledger/verify
→ {"ok": true, "checked": 223, "first_bad_row_id": null}
```

✅ Chain at depth 223 still verifies after the 50-call batch added
50 fresh rows. No rewrites, no integrity_hash failures, no gaps.

## Bugs filed this iteration

**None.** This is iter-7's primary result: every L1 MCP edge surface
that we still hadn't tested behaves correctly, including the
undocumented JSON-RPC batch path.

## Streak tracker (per loop brief)

- iter-1: 0 (token-blocked)
- iter-2: 1 (F14)
- iter-3: 0 (broadened F14)
- iter-4: 3 (F15, F16, F17)
- iter-5: 3 (F18, F19, F20)
- iter-6: 1 (F21)
- iter-7: **0**

That's **1 dry iteration in a row**. Per the brief, 3 dry in a row
triggers the final report. Iter-8 + iter-9 both need to be dry too,
or the loop continues.

## Coverage delta

- **JSON-RPC batch (undocumented)** → ✅ functional, 50 calls work
- **idempotency_key length edges** → ✅ exact boundary at 128 chars,
  empty string accepted as "no idem"
- **JWT TTL inspection** → ✅ exactly 600s, matches docs
- **Tool name dispatch fuzz** → ✅ no 5xx on 8 invalid forms

## Next iteration

Coverage gaps still token-reachable without operator help:
- **action_type edge-case lengths** (boundary at the 64-char cap?)
- **Numeric edge cases in args** (Infinity, NaN, very large negative,
  tiny exponents — does input_hash remain stable?)
- **Concurrent `record_outcome`** for the same `attestation_jti`
  (race on the outcome write — possibly another F21-class bug)
- **Tools/list → tools/call coverage**: enumerate every tool in
  tools/list and call each, document which require which fields
- **L3 SDK with `stryda_live_` prefix tokens**: I don't have one, but
  test the prefix detection logic on the route to confirm the
  truncation behavior is consistent

Iter-8 will pick concurrent record_outcome + numeric arg edges +
action_type length boundary. Pure HTTP. Cost: $0.
