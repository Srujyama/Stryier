# Loop pause + ask — two ledger writers bypass the canonical pipeline

**When**: 2026-04-26 iteration 8, F8 (L2/L3 transport audit).

## What I found

Two backend files construct `AccountabilityLedger` rows directly,
bypassing `governance_engine.evaluate_action` and the chain hash
machinery the pipeline manages.

### Violation 1: `backend/routes_byok.py:_record_ledger`

```python
entry = AccountabilityLedger(id=new_id(), user_id=user_id, ...)
hash_input = f"{entry.id}|{entry.user_id}|{entry.action_type}|{entry.created_at}"
entry.integrity_hash = hashlib.sha256(hash_input.encode()).hexdigest()
```

The hash includes 4 fields but **NOT `previous_hash`**. The chain
walker at `backend/ledger_verify.py` will see this row, walk back,
fail to find a prior row whose `integrity_hash` matches this row's
`previous_hash` (because `previous_hash` is null/empty), and flag
the chain as broken.

### Violation 2: `backend/routes_platform_connectors.py` ~line 640

```python
ledger_entry = AccountabilityLedger(
    id=new_id(), user_id=user.id, agent_id=agent.external_id, ...
    source_platform=conn.platform,
)
db.add(ledger_entry)
```

**`integrity_hash` is never set.** The row goes into the DB with a
null/empty hash. The chain walker treats null integrity_hash as a
break.

## Production impact

If any user has used either feature:
- **BYOK chat completion** — every user-paid model call writes a
  broken-chain row.
- **Platform-run import** (Zapier/n8n/Make legacy import) — every
  imported run writes a broken-chain row.

Their `/api/ledger/verify` returns `first_bad_row_id` pointing at
the first such write. **The user-facing "we have an unbroken
audit chain" promise is false for these users.**

I couldn't confirm production impact this iteration — the seeded
MCP token has been revoked since iteration 7 (probably operator
rotation, possibly cleanup), so production probes return
"Invalid or revoked MCP token". The source-code finding is
unambiguous though.

## Why I can't fix autonomously

Routing BYOK + platform-import through `mcp.pipeline.run` is a
**redesign**, not a refactor:

- BYOK calls don't have a `tool_name` / `action_type` that maps
  cleanly to a governance decision. They're more like "log this
  fact" than "decide whether this is allowed".
- Platform-import is a bulk historical-data ingest — running each
  imported row through the full pipeline (validation → policy →
  budget → adapter) makes no sense; the actions already happened.

Both probably need their own narrow API on `governance_engine` or
the pipeline (e.g. `governance_engine.append_observation(user, ...)`
that does the chain math but skips policy/budget). That's a real
design decision, not a 5-line fix.

## What I shipped

`backend/tests/test_ledger_writer_invariant.py` with 3 tests:

1. **`test_only_canonical_writer_constructs_ledger_rows`** — scans
   the codebase for any new `AccountabilityLedger(` constructor
   call outside `governance_engine.py` + `models.py`. Today's
   2 known violations are grandfathered in `KNOWN_VIOLATIONS`;
   any NEW writer trips the test before it ships. Also nudges
   the operator to drop a known violation from the grandfather
   list once it's actually fixed.

2. **`test_byok_ledger_writer_lacks_chain_linkage`** — xfail(strict)
   pinning the specific bug pattern in `routes_byok.py`. When the
   fix lands, the xfail becomes the regression net.

3. **`test_platform_connectors_ledger_writer_lacks_integrity_hash`**
   — same pattern for `routes_platform_connectors.py`.

## Operator queue

Pick the redesign shape:

**Option A** (preferred per MISSION): expose
`governance_engine.append_observation(user, action_detail, source_platform)`
that runs the chain-hash math but skips policy/budget/adapter. Both
violators call it. Removes the technical debt cleanly.

**Option B**: extend the pipeline with an "observation-only" mode
controlled by a `tool.kind = "observation"` flag in `ToolDef`.
BYOK and platform-import register as observation-only tools. More
machinery, but keeps the single-writer invariant absolute.

**Option C**: leave as-is and acknowledge the chain isn't unbroken
for BYOK/platform-import users. Update marketing copy to qualify
the "verifiable ledger" claim. Worst option but cheapest.

Either A or B unblocks shipping — let me know which when AWS
creds are also refreshed.
