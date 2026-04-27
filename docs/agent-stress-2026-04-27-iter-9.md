# Stress harness iteration 9 — introspection + SSE + JWKS load

**Time**: 2026-04-27 ~07:08 PT
**Slice picked**: tools/list full introspection, MCP `initialize` + resources/prompts probes, `/api/ledger/stream` SSE, JWKS under parallel load + method check.

## Anthropic API spend

**$0.00.** Cumulative: **$0.015** of $20.00.

## Scenarios run

### 1. tools/list — full enumeration

```
total tools published: 2
- stryda.check_action
    required: ['tool', 'action_type']
    properties: ['tool','action_type','args','cost_estimate_usd','idempotency_key']
    additionalProperties: False
- stryda.record_outcome
    required: ['attestation_jti', 'status']
    properties: ['attestation_jti','status','duration_ms','cost_usd',
                 'provider_ref','error_message']
    additionalProperties: False
```

✅ Confirms only 2 tools exist. No hidden `stryda.escalate`,
`stryda.cancel`, or admin tool. Surface is exactly what `MISSION.md`
specifies: "the only two tools."

### 1b. MCP `resources/list`, `prompts/list`, `logging/setLevel`

```
resources/list      ERR: Method 'resources/list' not found
prompts/list        ERR: Method 'prompts/list' not found
logging/setLevel    ERR: Method 'logging/setLevel' not found
```

✅ Stryda exposes only the `tools/*` surface — no resources, no
prompts, no log-level mutation. Clean rejection of standard MCP
methods that don't apply.

### 1c. MCP `initialize`

```
protocolVersion: 2024-11-05
serverInfo: {name: "stryda", version: "1.0.0"}
capabilities: {"tools": {"listChanged": false}}
```

✅ Standard MCP `initialize` works. Server identifies itself
correctly. `listChanged: false` means clients won't get notifications
when the tool list changes — fine since the tool list IS fixed.

### 2. `/api/ledger/stream` SSE — F25

Initial probe at the wrong path (`/api/ledger/verify/stream`) → 404
clean. Re-probed at the correct `/api/ledger/stream` (router prefix
`/api/ledger`, route path `/stream`):

```
http=200, content-type=text/event-stream; charset=utf-8
transfer-encoding=chunked
[18 seconds]
total bytes received: 0
```

The connection accepts, returns HTTP 200 with the right SSE headers,
declares `transfer-encoding: chunked` — but **no bytes flow** for the
full 18s wait. The generator at `routes_ledger.py:566` yields an
initial `event: cursor` immediately and a heartbeat every ~15s, so we
should see **at least one event in 18s**.

**→ F25 filed.** Most likely cause: CloudFront/ALB ignoring the
`X-Accel-Buffering: no` header (which is nginx-specific) and buffering
chunks until the connection closes. The endpoint exists, looks alive,
returns the right headers — but is **functionally non-operational**.

Same shape as F22 (documented endpoint, schema works, runtime broken).

### 3. JWKS under 10 parallel requests

```
fired 10 parallel
unique kids-sets: 1  (expected: 1) ✓
http codes: [200]
elapsed_ms: min=112  median≈208  max=241
cache-control: {'public, max-age=300'}  ✓
etags: NONE  (soft note)
body sizes: {272}  ✓ identical across all 10
```

✅ JWKS is consistent under load. Same kid set
(`cd0f399b…`, `9a9bf94…`) every time, same body bytes, same
cache headers. No race or stampede.

⚠️ **Soft note**: no `ETag` header. With `cache-control: max-age=300`
that's not strictly necessary, but ETags would let clients do
conditional GETs after the 300s mark. Not filing.

### 4. JWKS method check

```
POST    → 405 "Method Not Allowed"
PUT     → 405 same
DELETE  → 405 same
PATCH   → 405 same
```

✅ Clean 405s. No 5xx, no surprises.

### 5. Chain integrity

```
GET /api/ledger/verify
→ {"ok": true, "checked": 242, "first_bad_row_id": null}
```

✅ Chain at depth 242 still verifies after 9 iterations of stress.

## Bugs filed this iteration

| # | Title | Severity |
|---|---|---|
| F25 | /api/ledger/stream SSE 200 + chunked but zero bytes flow (CloudFront/ALB buffering) | Medium-High — documented live-tail endpoint is non-operational |

## Streak tracker (per loop brief)

- iter-1: 0 (token-blocked)
- iter-2: 1 (F14)
- iter-3: 0
- iter-4: 3 (F15-F17)
- iter-5: 3 (F18-F20)
- iter-6: 1 (F21)
- iter-7: 0
- iter-8: 3 (F22-F24)
- iter-9: **1** (F25)

Streak: **0 dry in a row** (iter-9 found one). Loop continues.

## What's left to test on the available token surface

After 9 iterations, almost everything reachable from a single MCP
token has been exercised at least once:

**Still operator-blocked (won't fix tonight)**:
- L2 webhook end-to-end (HMAC secret)
- L3 SDK end-to-end (F13)
- Escalated policy outcome (needs seeded policy)
- JWKS rotated-kid functional verify (needs pre-rotation JWT)
- `tools/stryda-verify` against real exported JSONL (needs export)
- GovernancePolicy evaluation (needs seeded policy)

**Token-reachable but already covered**:
- L1 MCP transport ✓ (iter-2)
- All envelope edges ✓ (iter-3, iter-6, iter-7, iter-8)
- All shape+schema edges ✓ (iter-3 through iter-8)
- Chain integrity ✓ (every iter)
- Auth edge cases ✓ (iter-6)
- Concurrency ✓ (iter-6)
- Introspection ✓ (iter-9)
- SSE tail ❌ → F25 (iter-9)

The test surface is **functionally exhausted** for what one MCP token
can reach without operator help. The remaining gaps all need either
(a) Firebase admin to seed policies/budgets, (b) an HMAC secret, or
(c) a second user to test cross-tenant isolation.

## Next iteration

Two options:
- **iter-10 = end-of-session report.** Per the loop brief, "if 3 dry
  iterations in a row, write the final report." We're at 1 dry, but
  the *coverage* argument is stronger: the surface is exhausted.
  Continuing will likely re-find the same patterns or hit
  operator-blocked walls.
- **iter-10 = re-verify F-findings against the live system to make
  sure none have shifted under the night's stress** (e.g., F23 still
  blocking budget? F22 still requires `_meta`?). This gives the
  fix-loop a confirmed-as-of-end-of-session pin.

I'll do **option 2 in iter-10**: a sweep that touches every F-finding
from F13–F25 with a 1-shot probe to confirm the bug is still present.
That's a useful artifact for the morning's fix queue. Then iter-11
writes the end-of-session report and stops the loop.
