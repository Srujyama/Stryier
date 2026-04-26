# Loop iteration 8 — 2026-04-26 — F8 (L2/L3 capability audit)

## Pick

F8: L2/L3 transport capability-gap audit vs MISSION.md's 5-layer
claim. Loop priority #4. AWS still expired so deploy still off-limits.

## Method

Three invariants from MISSION:
1. All three layers funnel into `mcp.pipeline.run`
2. All three layers produce the same Ed25519 attestation format
3. Adapter execution happens only in Layer 1

## Verification

- ✅ **Invariant 1**: `routes_webhook_governance.py:371` and
  `routes_sdk.py:240` both call `mcp_pipeline.run("stryda.check_action", ...)`.
- ✅ **Invariant 2**: L3 imports `attestations as attestations_mod` and
  calls `issue_attestation(...)`; L2 relies on the pipeline (which
  also goes through `mcp/attestations.py`). Same EdDSA JWT entry
  point.
- ✅ **Invariant 3**: Both L2 and L3 only ever invoke
  `stryda.check_action` (and `stryda.record_outcome` for L3) — both
  registered with `_noop_adapter`. No external tool execution.

## What I found anyway (the real bug)

The audit was supposed to verify the 3 invariants. Instead it found
a 4th invariant being violated everywhere except the pipeline:

> **Single canonical ledger writer** (CLAUDE.md): "Do not add a
> governance surface that writes somewhere else."

A grep for `AccountabilityLedger(` constructor calls found:
- ✅ `governance_engine.py:1582` — canonical pipeline writer
- ❌ `routes_byok.py:122` — bypasses pipeline, builds bogus
  integrity_hash with no previous_hash linkage
- ❌ `routes_platform_connectors.py:640` — bypasses pipeline, sets
  no integrity_hash at all

Both produce chain-corrupting rows. Any user with BYOK or platform-
import history has a broken `/api/ledger/verify`. The "verifiable
ledger" promise is FALSE for these users.

This was the right thing to find — but I couldn't probe production
to confirm because the seeded MCP token has been revoked since
iteration 7. The source-code finding is unambiguous regardless.

## What I shipped

`backend/tests/test_ledger_writer_invariant.py` — three tests:

1. Codebase scan: any NEW writer outside the pipeline trips
   immediately. KNOWN_VIOLATIONS grandfathers today's two until
   they're redesigned. Test ALSO nudges the operator if a known
   violation goes away (drop it from the grandfather list).
2. xfail(strict) pinning the routes_byok.py specific bug pattern.
3. xfail(strict) pinning the routes_platform_connectors.py specific
   bug pattern.

When the operator picks a redesign and ships the fix, the xfails
flip to PASS automatically — proof the fix landed.

## Test gate

495 → 496 passed (+1 main). 2 → 4 xfailed (+2 from this iter, +0
broken). 0 regressions.

## Reflection

Three findings tonight have followed the same shape:
- F6.3 (metering): two files contradict, neither is structurally
  wrong, operator must pick
- F8 (ledger writers): two files violate a stated invariant, both
  fixes need redesign decisions
- F6.2 (agent limits): two files disagree, operator decides intent

The pattern: **pre-pivot code drifted away from MISSION but never
got cleaned up**. The post-pivot architecture has a clean spine
(pipeline → governance_engine → ledger), but legacy paths
(`routes_byok`, `routes_platform_connectors`, the `GOVERNANCE_PLANS`
dict) still exist and still write to the same tables in
non-spine-compliant ways. The loop's catching them one by one;
operator-redesign queue is now substantial.

## Operator queue (3 questions outstanding)

1. **AWS creds** — refresh + trigger queued F4 deploy
2. **F6.3 metering rule** — denied = free or counted?
3. **F8 ledger writer redesign** — option A (append_observation),
   option B (observation-only tool kind), or option C (marketing
   disclaimer)?
4. **F6.2 agent limits** — pricing.ts says 1/5/∞, backend says
   5/∞/∞ — pick a side
