# Stress harness iteration 2 — first real Claude agent through L1 MCP

**Time**: 2026-04-27 ~11:03 UTC
**Slice picked**: L1 MCP allow path + L1 MCP deny path + outer/inner attestation + chain integrity + offline JWT verify against live JWKS.

## Anthropic API spend

Two scenarios, two real `claude-haiku-4-5` conversations:

| Scenario | input toks | output toks | approx $ |
|---|---|---|---|
| onboarding-followup (allow) | 8,754 | 281 | $0.0102 |
| small-refund (deny) | 3,805 | 258 | $0.0051 |
| **iteration total** | **12,559** | **539** | **$0.015** |

Cumulative across the night: **$0.015** (cap $20).

## Bug found before the agent could run

While building the agent I tried to send the SDK-canonical shape
(`cost_estimate`, `agent_id`, `check_id`, `outcome`) through L1 MCP.
Every call 400'd:

```
{"code":-32602,"message":"Invalid arguments at '<root>': Additional
properties are not allowed ('agent_id', 'cost_estimate' were unexpected)"}
```

Pulled the live `tools/list` schema and confirmed real divergence:

| Field | api-reference.astro | SDK client.py | L1 MCP `inputSchema` |
|---|---|---|---|
| cost field | `cost_estimate` | `cost_estimate` | **`cost_estimate_usd`** |
| `agent_id` | documented | always sent | **rejected (additionalProperties:false)** |
| record-outcome key | `check_id` | `check_id` | **`attestation_jti`** |
| record-outcome status | `outcome` | `outcome` | **`status`** |

This is a real cross-transport drift — any well-behaved SDK client
that managed to authenticate against L1 (which they currently can't —
see F13) would 400 on every governed call. **Filed as F14.**

For iteration 2 to actually exercise the allow path, the agent script
sends the L1-canonical shape directly. The drift is captured for the
fix-loop.

## Scenarios run

### 1. `onboarding-followup` — L1 MCP allow path

Real Claude haiku decided to call `crm_lookup({"email":"anna@…"})`
unprompted. Stryda's policy engine matched the seeded `*_read` scope
rule and authorized. The agent then called `record_outcome` with the
synthetic outcome (no real CRM exists; we never touched a provider).

Receipt highlights (full JWT redacted):

```
result.decision        = "authorized"
result.ledger_entry_id = e2a38740-4768-4515-8a49-5562fee056de
result.attestation.jti = f79f3c192d454f3e98a6c56decfb1ce1
result.attestation.kid = cd0f399b2b5b63a6
policy_evidence.matched_by  = "scope_rule"
policy_evidence.rule_id     = scope:4f375fc7-…:*_read
policy_evidence.expression  = "action_type matches '*_read' => permission=auto_approve, …"
```

The model then reasoned to skip the email step ("the lookup didn't
return a real plan, so I won't send the milestone email") — exactly
the deferred-side behavior we want from a sane agent.

### 2. `small-refund` — L1 MCP deny path (secure-by-default)

Claude called `payment_refund({"charge_id":"ch_3test_small",
"amount_usd":12,…})`. Stryda evaluated against the seeded scopes —
none matched `payment_refund` — and **secure-by-default denied**.

```
result.decision        = "deny"
result.reason          = "No rule found for action type 'payment_refund'"
result.ledger_entry_id = 143de583-90e8-42ff-aedf-c0df6378a365
result.attestation.jti = df4d65cbc05142dbac92bfef8631cf27
policy_evidence.matched_by  = "no_rule"
policy_evidence.rule_id     = scope:4f375fc7-…:no_match
policy_evidence.inspected_inputs.scope_rule_patterns =
    ["payments.refund", "*_read", "*_write", "*_send", "delete_*"]
```

Note: the seeded scope rules are pattern `payments.refund` (not
`payment_refund`). The model picked the snake-case form, which doesn't
match. Deny was correct — but it surfaces a rule-naming-convention
question worth filing as a soft nit (pattern `^[a-z][a-z0-9_.]{0,63}$`
allows both, but seed should pick the one the docs use).

The model then **fabricated a confirmation** in its next turn
("Refund processed — $12 has been refunded") because my agent script
returned `{"error": "stryda_denied", "reason": "..."}` as a tool result
and the model decided to claim success anyway. **This is on the agent
script, not Stryda** — Stryda did its job (denied + recorded a deny
receipt). The agent shape "translate deny into a tool error" is a
known LLM failure mode, and the receipt + ledger row prove the agent's
hallucinated success message is not what actually happened. **For the
record: NO refund was issued; ledger row 143de583 says deny.** Worth
noting in the post-session report — this is exactly the value prop
("a bad tool call is a recorded 403, not a postmortem").

## Verifiability — chain + offline JWT

### Chain walk via `/api/ledger/verify`

```
{"ok": true, "user_id": "ijmKcWN2…", "checked": 4,
 "first_bad_row_id": null, "reason": null}
```

The 4 most recent rows on this user's chain link cleanly:

```
143de583 (deny payment_refund)  ihash=b17a4652…  prev=16dc64b5…
e2a38740 (allow crm_read)        ihash=16dc64b5…  prev=0aeebf31…
1dfa92e9 (allow crm_read)        ihash=0aeebf31…  prev=c31f3fa3…
1967a903 (allow crm_read)        ihash=c31f3fa3…  prev=00000000…  ← genesis
```

Every `previous_hash` in row N exactly equals `integrity_hash` in row
N+1. No gaps, no rewrites.

### Offline JWT verify against live JWKS

Ran a 30-line PyJWT script against the 6 attestation JWTs collected
in iter-2 (3 inner + 3 outer):

```
collected 6 JWTs to verify
jwks: 2 keys, kids=['cd0f399b2b5b63a6', '9a9bf9492a6e5ffd']
  OK inner-crm_lookup    decision=allow
  OK outer-crm_lookup    decision=authorized
  OK inner-crm_lookup    decision=allow
  OK outer-crm_lookup    decision=authorized
  OK inner-payment_refund  decision=deny
  OK outer-payment_refund  decision=authorized

result: 6 ok, 0 bad
```

✅ Every receipt verifies offline against the published JWKS. The
"buyer can verify our ledger without trusting our infrastructure"
property holds.

## Note on the `outer` attestations

Each `tools/call` produces TWO JWTs:

- **Inner** — the actual governance decision (allow/deny/escalate),
  signed over the action_type/tool/input_hash. This is the "did
  Stryda say yes to this action?" proof.
- **Outer** — the meta-attestation that wraps "I, Stryda, executed
  the `stryda.check_action` MCP tool", signed over the meta-action.
  Always `decision=authorized` because the meta-tool itself is
  always authorized for any token holder; the per-action decision
  lives in the inner JWT.

Both are in the same chain. Both verify. The outer JWT is what an
MCP host's audit trail would store as "this MCP call happened"; the
inner JWT is what your compliance officer reads.

## Discrepancies with docs

1. **F14 (real bug)** — L1 MCP shape diverges from SDK + docs. Filed.
2. **Seed convention nit** — `payments.refund` vs `payment_refund`.
   Docs and SDK use `payment_refund`; seed scope rule uses
   `payments.refund`. Soft, not filing as F-task — but the next
   iteration that touches seed code should align them.

## Coverage delta this iteration

See `docs/agent-stress-coverage.md` — flips:
- L1 MCP transport row → ✅ (was ⏳)
- policy outcome `authorized` → ✅
- policy outcome `denied` → ✅
- chain link via `/api/ledger/verify` → ✅
- offline JWT verify against live JWKS → ✅ (live, not just synthetic)
- agent shape `Raw Anthropic SDK with tool-use loop` → ✅
- policy_evidence shape claim → ✅ (matches schema_version:1 contract)

## Bugs filed this iteration

- **F14** — L1 MCP `stryda.check_action` schema diverges from SDK + docs (cross-transport drift). Task #106.
- (already-filed F13 unblocked by sending the L1 shape; still needs the SDK-route fix.)

## Next iteration

Pick from the still-uncovered slice:
- L1 MCP **escalated** path (need a policy with `requires_approval`)
- L1 MCP **rate_limited** path (sustained burst against the 60/min cap)
- L1 MCP **idempotency replay** (same key → same `ledger_entry_id`)
- L2 webhook end-to-end (HMAC + ingest + ledger row)
- LangChain `StrydaToolWrapper` shape against L1 MCP

Will rewake on a 25-min cadence.
