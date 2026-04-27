# Stryda overnight stress harness — coverage ledger

Tracks which permutations have been exercised across the night so each
iteration can pick a fresh slice instead of repeating itself.

**Spend tracker (Anthropic API)**
- Session cap: $20.00
- **Final spend: $0.015** (iter 2: 12,559/539 tokens; iter 3-10: $0 pure HTTP shape stress)
- **Session ended at iter-11. See `docs/agent-stress-end-of-session-2026-04-27.md` for the final report.**

**Iteration index**: see `docs/agent-stress-2026-04-27-iter-N.md` for findings.

---

## Permutation matrix

Legend: ✅ exercised + verified · ❌ found a bug · ⏳ blocked on operator · — not yet attempted

### Transports

| Transport | Endpoint | Status | Iter | Notes |
|---|---|---|---|---|
| L1 MCP | `POST /api/mcp` (JSON-RPC) | ✅ | 2 | Real Claude haiku → tools/call w/ stryda.check_action both allow + deny; outer+inner JWT each |
| L3 SDK | `POST /api/v1/check-action` | ⏳ | 1 | reachable, validates body shape; needs MCP_TOKEN for end-to-end |
| L3 SDK | `POST /api/v1/record-outcome` | ⏳ | 8 | F13 blocks; even L1 record_outcome unreachable per docs (F22) |
| L2 webhook | `POST /api/governance/webhook/ingest` | ⏳ | 3 | Production rejects without HMAC; needs STRYDA_WEBHOOK_SECRET (operator-blocked) |

### Policy outcomes

| Outcome | Status | Iter | Notes |
|---|---|---|---|
| authorized | ✅ | 2 | crm_lookup → scope_rule `*_read` → ledger e2a38740 |
| denied | ✅ | 2 | payment_refund → no_rule (secure-by-default) → ledger 143de583 |
| escalated | — | — | needs token |
| rate_limited | ❌ | 4 | 159-call burst surfaces 429 at ~60/10s window. Docs say 60/min, code says 120/min, live ~360/min — F15. NO audit row written despite docs claim — F16. |
| validation_error | ✅ | 1 | 270KB body → 413; depth>16 → 400; pattern violation gets 401 first (auth-before-shape) |

### Pipeline gates

| Gate | Specific check | Status | Iter | Notes |
|---|---|---|---|---|
| Auth | bad token → 401 no echo | ✅ | 1,6 | iter1: ledger; iter6: 15 variants (truncated, wrong-prefix, uppercase, wrong-scheme, x-api-key-instead, 4096-byte fake) — every 401 clean, no token echo |
| Auth | rotated kid overlap | — | — | both kids present in JWKS; needs end-to-end JWT verify with old kid |
| Validation | additionalProperties reject | ❌ | 3 | Strict reject CONFIRMED — but rejects 4 docs-promised fields (cost_estimate, agent_id, model, tokens) — see F14 |
| Validation | body >256KB | ✅ | 1 | 413 `payload_too_large` with structured error |
| Validation | nesting >16 | ✅ | 1 | 400 `json_depth_exceeded` with structured error |
| Validation | action_type pattern | ✅ | 1,3 | iter1: SDK route 401-first; iter3: L1 MCP cleanly rejects 5 malformed inputs with structured "does not match regex" error |
| Policy | scope rule match | ✅ | 2 | `*_read` matched crm_read in 2 separate calls |
| Policy | GovernancePolicy evaluation | — | — | needs a real policy seeded on the user |
| Policy | policy_evidence shape | ✅ | 2 | schema_version:1, matched_by, rule_id, inspected_inputs all present |
| Budget | cost_estimate vs cap | ✅ | 5 | Schema cap (max=1_000_000) cleanly rejects over-cap. No GovernancePolicy budget seeded so engine path not exercised. |
| Budget | reservation/release | ❌ | 8 | F23: cost_estimate_usd accumulates as actual spend with no release path. Harness account stuck at $10,012 / $100 cap. |
| Audit | chain link | ✅ | 2,3,6 | iter2: 4 rows linked back to genesis; iter3: chain verifies at depth 5; iter6: depth 166 after parallel-race writes — chain integrity holds even when app-level dedup fails (F21) |
| Audit | attestation_records row | ✅ | 2 | 6 JWTs (3 inner + 3 outer) all signed and surfaced on the response |

### Verifiability

| Check | Status | Iter | Notes |
|---|---|---|---|
| JWKS endpoint reachable | ✅ | 1 | `/api/.well-known/jwks.json` 200, both kids present (`cd0f399b2b5b63a6`, `9a9bf9492a6e5ffd`) |
| JWKS rotation overlap (both kids) | ✅ | 1 | Both kids in the published set |
| Offline JWT verify with known key | ✅ | 1 | `tools/stryda-verify --offline` passed on a synthetic 1-row JSONL |
| Live JWKS rejects unknown kid | ✅ | 1 | CLI correctly returns "JWT kid 'X' not in JWKS" |
| Chain walk via `/api/ledger/verify` | ✅ | 2 | Note: route is `/api/ledger/verify`, NOT `/api/governance/ledger/verify` (api-reference docs say wrong path — soft nit) |
| `tools/stryda-verify` against real exported JSONL | — | — | needs token to fetch the export |

### SDK clients (from PyPI)

| Client | Status | Iter | Notes |
|---|---|---|---|
| `stryda-sdk` (Python sync) | — | — | needs token |
| `stryda-sdk` (Python async via `AsyncStrydaClient` + `agoverned`) | — | — | needs token |
| `stryda-sdk` (TypeScript) | — | — | not on npm yet — F12.2 follow-up |
| `stryda-langchain` (`StrydaToolWrapper`, `StrydaCallback`) | ❌ | 4 | F17: PyPI package 401s with MCP tokens (calls L3 /api/v1/check-action which rejects stryda_ — downstream of F13) |
| `stryda-langgraph` (`stryda_policy_node`) | ❌ | 4 | Same root as F17 — imports same StrydaClient |

### Agent shapes

| Shape | Status | Iter | Notes |
|---|---|---|---|
| Raw Anthropic SDK with tool-use loop | ✅ | 2 | claude-haiku-4-5 driving 3 governed tools (crm_lookup, email_send, payment_refund) through L1 MCP |
| LangChain ReAct via `StrydaToolWrapper` | ❌ | 4 | Wrapper itself blocked by F17 — couldn't exercise the ReAct loop |
| LangGraph state-machine via `stryda_policy_node` | ❌ | 4 | Same root as F17 |

### Honesty cross-checks (per docs)

| Claim | Status | Iter | Notes |
|---|---|---|---|
| api-reference: `POST /api/v1/check-action` host `mcp.stryda.ai` | ✅ | 1 | Verified — 401 on no auth, real path |
| api-reference: 60 req/min rate cap | ❌ | 4 | DRIVEN — live tolerates ~360/min before 429 (60/10s fixed window). Docs claim wrong by 6×. F15. |
| api-reference: 256 KB body cap | ✅ | 1 | Verified — 413 at 270 KB |
| api-reference: depth-16 cap | ✅ | 1 | Verified — 400 at depth 20 |
| sdks: PyPI publication | ✅ | 1 | All 3 packages present at https://pypi.org/project/{stryda-sdk,stryda-langchain,stryda-langgraph}/ |
| sdks: TS client on npm | ⏳ | 1 | NOT YET — npm publish queued behind 2FA bypass token |
| verify: JWKS reachable, both kids on rotation | ✅ | 1 | See above |
| verify: `tools/stryda-verify` works | ✅ | 1 | Both --offline pass + live-JWKS unknown-kid reject confirmed |
