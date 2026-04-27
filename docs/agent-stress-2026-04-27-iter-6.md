# Stress harness iteration 6 — auth edge cases + concurrency, F21 found

**Time**: 2026-04-27 ~05:38 PT
**Slice picked**: auth edge cases on L1 MCP, parallel-call idempotency race, JSON-RPC envelope malformity, chain integrity recheck.

## Anthropic API spend

**$0.00.** Pure HTTP. Cumulative: **$0.015** of $20.00.

## Scenarios run

### 1. Auth edge cases — clean

15 variations of the `Authorization: Bearer …` header. Every server
response was non-leaking:

| Case | Result | Notes |
|---|---|---|
| missing header | 401 "Missing Bearer token" | clean |
| empty `Bearer ` | client refused (`httpx` won't send empty header) | client-side, not a server bug |
| `Bearer stryda_` (prefix only) | 401 "Invalid or revoked MCP token" | clean |
| `Bearer <first-8-chars>` | 401 same | clean |
| `Bearer <half-token>` | 401 same | clean |
| `Basic <token>`, `Token <token>` | 401 "Missing Bearer token" | clean |
| `<token>` with no scheme | 401 same | clean |
| `Bearer striya_<rest>` (typo prefix) | 401 same | clean |
| `Bearer STRYDA_<rest>` (uppercase) | 401 same | clean |
| `x-api-key: <mcp-token>` | 401 "Missing Bearer token" | confirms F13 — MCP tokens reject x-api-key path |
| `Bearer <token>\n` | client refused | client-side |
| `Bearer  <token>` (2 spaces) | **200 OK** | ⚠️ soft nit — server tolerates RFC-violating extra whitespace |
| 4096-byte fake token | 401 "Invalid or revoked MCP token" | clean — no DoS via long-token |

✅ **No 401 body ever echoed any portion of any token.** F2's "no token
echo" guarantee holds across all auth failure modes.

⚠️ The double-space tolerance (`Bearer  <token>` → 200) is RFC 7235
non-compliant but a soft nit — most servers tolerate it. Not filing.

### 2. Concurrency: 8 parallel calls, SAME idem key + IDENTICAL args — F21

Fired 8 parallel JSON-RPC `tools/call` requests to `/api/mcp` with
**byte-identical** payloads (same user, same idempotency_key, same
args). Per `api-reference.astro:121`: "Replaying a request with the
same key returns the prior decision."

Expected ledger rows after: **1**.

```
fired 8 in parallel in 1.75s
unique ledger_entry_ids: 3
ledger ids: [46aefe24-…, 65577877-…, ee58e4ad-…]
unique attestation jtis: 8
```

Got **3 ledger rows**. Sequential calls (iter-3) replay correctly
because the first write is committed before the second probes. Under
concurrent first-arrival, multiple workers each see "no prior row
with this idem key" and each commit their own.

**→ F21 filed.** Real data-integrity issue:
- A buyer running an agent fleet that retries the same idem on
  transient network errors silently gets N ledger rows instead of 1.
- The deduplication promise breaks under exactly the failure mode it
  was designed to handle (parallel retries).
- Inflates the buyer's billable tool-call count.

Recommended fix: either (a) Postgres advisory lock keyed on
`hash(user_id, idem_key)` around the replay+write block, or (b) catch
the unique-constraint violation on `(user_id, idem_key)` and re-read
the winner row.

The 8 unique JTIs is fine separately (iter-3 already noted: replay
re-signs a fresh attestation each call) — the bug is specifically
about the ledger row count, not the attestation count.

### 3. Concurrency: 8 parallel, SAME idem + DIFFERENT args

```
fired 8 in parallel in 0.90s
unique ledger_entry_ids: 8 (per F18, expected up to 8)
decisions: 8x allow
```

✅ Consistent with F18 (no replay on content drift). All 8 produced
new ledger rows, all `allow`. No race produced contradictory
decisions. The race in scenario 2 is specifically about the
"prior-row lookup loses to concurrent first writer" path, not about
decision consistency.

### 4. Malformed JSON-RPC envelopes — clean

| Body | HTTP | RPC error |
|---|---|---|
| Missing `jsonrpc` field | 200 | `-32600 Invalid Request` |
| `jsonrpc: 1.0` | 200 | `-32600 Invalid Request` |
| Missing `method` | 200 | `-32601 Method 'None' not found` |
| Missing `id` (notification) | **204 No Content** | (correct per spec — notifications don't return bodies) |
| Unknown method `tools/banana` | 200 | `-32601 Method 'tools/banana' not found` |
| Non-JSON `"this is not json"` | 400 | `-32700 Parse error` |
| Empty body | 400 | `-32700 Parse error` |
| Array of requests (batch) | 200 | batch-formatted result back |

✅ **No 5xx anywhere.** Structured JSON-RPC error codes throughout.
Notification handling (no `id`) returns a proper 204. Batch requests
work — undocumented but functional, nice find.

### 5. Chain integrity post-iter-6

```
GET /api/ledger/verify
→ {"ok": true, "checked": 166, "first_bad_row_id": null}
```

✅ Chain still verifies at depth 166 after the parallel races. The
duplicate ledger rows from F21 were each properly chain-linked — the
race didn't break the chain, it just split one logical entry into
three concurrent ones, each correctly linked to its predecessor.
**Cryptographic integrity holds even when application-level dedup
fails.**

## Bugs filed this iteration

| # | Title | Severity |
|---|---|---|
| F21 | Idempotency race writes duplicate ledger rows under parallel calls | **High — silent data integrity issue under concurrent retries** |

## Streak tracker (per loop brief)

- iter-1: 0 new bugs (token-blocked)
- iter-2: 1 (F14)
- iter-3: 0 (broadened F14)
- iter-4: 3 (F15, F16, F17)
- iter-5: 3 (F18, F19, F20)
- iter-6: 1 (F21)

Streak alive — fresh bugs every iteration except iter-3.

## Coverage delta

- **Auth bad-token / prefix variants** → ✅ (15 variants, all clean)
- **Auth no token echo** → ✅ (F2 guarantee holds across all failure modes)
- **JSON-RPC envelope malformity** → ✅ (no 5xx, structured errors)
- **Concurrency: same idem + same args** → ❌ F21
- **Concurrency: same idem + different args** → consistent with F18
- **Batch JSON-RPC requests** → ✅ undocumented but works

## Pattern emerging

- The L1 transport's **shape contract** is broken in many places (F14, F18, F19, F20).
- The L1 transport's **runtime correctness** is mostly solid (no 5xx, no token echoes, chain integrity, signature verification all clean).
- **F21 is the first finding that crosses both** — a real concurrency bug at the data layer, not just a documentation drift issue.

## Next iteration

Coverage gaps still token-reachable without operator intervention:
- **Tool ID handling** — what happens with very-long `idempotency_key` values, special-char `agent_id`, etc.
- **Batch JSON-RPC stress** — fire 50 calls in one batch and observe if the pipeline serializes them correctly (could surface another race)
- **`stryda.check_action` from a totally fresh user (different MCP client)** — but I only have one token, so deferring
- **Time-based**: re-fire a JWT 10+ min after issuance and verify it now fails (TTL boundary)

If iter-7 finds nothing new (would be the 2nd dry iteration of the night,
after iter-3), iter-8 has to find something or we end the loop with the
final report per the brief's "3 dry iterations in a row" rule.

Iter-7 will pick batch-stress + TTL-boundary + idempotency_key length-edge.
