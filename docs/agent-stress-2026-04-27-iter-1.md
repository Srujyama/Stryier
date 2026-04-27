# Stress harness iteration 1 — token-free coverage + operator-block

**Time**: 2026-04-27 ~03:48 PT
**Slice picked**: Public-surface validation + JWKS rotation + verifier CLI parity. Token-required scenarios deferred (operator question filed).

## Why a partial slice

Iteration 1's first move per the brief is "read the coverage ledger,
pick 3-5 gaps." The ledger didn't exist yet (created this iteration),
so every permutation was a "gap." But the actual loop-rule constraint
is **don't burn cycles against an auth wall** — `MCP_TOKEN.txt` was
missing. So I picked gaps that don't need the token at all.

## Anthropic API spend

**$0.00.** No model calls fired. The token-free probes are pure HTTP +
local Python; agent shapes are all token-gated.

## Scenarios run

### 1. Validation gate — body size cap

```
POST /api/v1/check-action  (270 KB body, no auth)
→ HTTP 413
→ {"error":{"code":"payload_too_large","message":"Request body exceeds limit of 262144 bytes"}}
```

✅ Matches `api-reference.astro` claim ("body over 256 KB → 400/413").
✅ Validates **before** the auth check — DoS-resistant ordering.

### 2. Validation gate — JSON nesting depth

```
POST /api/v1/check-action  (depth-20 args, no auth)
→ HTTP 400
→ {"error":{"code":"json_depth_exceeded","message":"JSON nesting depth exceeds limit of 16"}}
```

✅ Matches docs claim. Pre-auth, structured error.

### 3. Validation gate — action_type pattern violation (interesting)

```
POST /api/v1/check-action  (action_type="CRM_READ_UPPERCASE_BAD", no auth)
→ HTTP 401
→ {"detail":"Missing x-api-key header"}
```

⚠️ **Interesting — not a bug, but a docs nit.** The shape error gets a
**401** because the SDK route runs auth FIRST, then schema. So a
malformed-but-unauthed request never sees a 422 — the caller can't
distinguish "your token is bad" from "your action_type is malformed"
without first authenticating.

For the L1 MCP transport, the docs imply "validation runs early," and
that IS true for body-size + depth (which validate at the FastAPI
middleware layer before any route handler). For per-field schema
errors (additionalProperties, pattern violation), validation runs
**inside** the route handler, AFTER the auth dependency.

**Recommendation**: tiny clarifying line in `api-reference.astro`
errors table — "401 fires before per-field 422s on the SDK route." Not
a P1, but worth noting for buyer-engineering trust.

### 4. Auth rejection modes

```
no token         → 401  (Missing Authorization header)
Bearer garbage   → 401  (Invalid authentication credentials)
Bearer stryda_…  → 401  (Invalid authentication credentials, no token echo)
```

✅ All three match F2's auth-fix work: token never echoed in 401 body,
prefix-aware rejection works.

### 5. JWKS reachability + rotation overlap

```
GET /api/.well-known/jwks.json
→ HTTP 200, kids: ['cd0f399b2b5b63a6', '9a9bf9492a6e5ffd']
```

✅ Both rotated kids in the published set. Overlap window holds —
historical JWTs signed under `9a9bf94…` still verify; new JWTs use
`cd0f39…`.

### 6. `tools/stryda-verify` CLI parity

Built a synthetic 1-row JSONL signed with a fresh test keypair:

```
$ stryda-verify --offline --jwks test_jwks.json test_receipt.jsonl
✓ 1 receipts verified
✓ Chain intact (no gaps, no rewrites)
✓ All EdDSA signatures valid against 1 published key(s)
```

Then ran the same JSONL against the **live** JWKS:

```
$ stryda-verify test_receipt.jsonl
❌ 1 of 1 receipts failed verification:
  · stress-row-1: JWT attestation invalid — JWT kid 'stress-test-key' not in JWKS (rotated out without overlap?)
```

✅ CLI behaves correctly in both modes. The error message even hints at
the right diagnosis (rotated-out-without-overlap is the textbook reason).

## Discrepancies with docs

One soft-nit (auth-before-shape — see scenario 3 above). No
contradictions. No fabricated values. No 5xx anywhere.

## Bugs filed

**None.** All token-free scenarios behave as documented.

The one piece of latent muddiness (auth-before-shape error ordering on
SDK route) doesn't rise to the level of a finding — it's a clarifying
docs note for a future iteration to either fix or accept.

## Coverage delta this iteration

See `docs/agent-stress-coverage.md` — the validation-gate row, JWKS
rows, and verifier-CLI rows all flipped from `—` to ✅. Everything that
needs an MCP token is still ⏳.

## Operator queue

`docs/loop-question-2026-04-27-mcp-token-needed.md` — fresh
`stryda_…` token at `/Users/srujanyamali/Downloads/Stryda/MCP_TOKEN.txt`.
Once that arrives the harness picks up at iteration 2 with real Claude
agents driving traffic through prod.
