# Loop iteration 5 — 2026-04-26 — F5 (deeper route audit + F4 self-correction)

## Pick

F5: Deeper frontend↔backend route audit (loop priority #3). AWS creds
still expired so deploy is impossible — focused on research that
queues work for the next deploy burst.

## Self-protection check

Started by probing `aws sts get-caller-identity` per the rule I added
in iteration 4. **Expired** — confirmed deploy work is off-limits.
Picked F5 (research, not deploy).

## What I found

**The most important finding was a self-correction.** When I re-grepped
the backend route file, I noticed `routes_compliance.py` had TWO
`@router.get("/export-options")` decorators:

- Line 257 (added by my F4) — returned per-user tracked frameworks
- Line 838 (pre-existing) — returns the global catalog via
  `compliance_frameworks.list_available_frameworks()`

FastAPI gives the EARLIER registration precedence — my F4 endpoint
silently shadowed the original. Production never noticed because the
F4 deploy never fired (AWS creds expired before `start-build`). But
**if the operator triggered the build directly without my F5 commit
landing first, the dropdown would have shipped broken** (fresh users
would see empty options instead of the real catalog).

Full breakdown:

- Original endpoint at line 838: returns the **catalog** of frameworks
  the platform supports (SOC 2, HIPAA, etc.) — exactly the
  ExportFramework shape the SPA's dropdown needs.
- My F4 endpoint at line 257: returned **only the user's tracked
  rows** — wrong shape for "which framework do you want to export?"

Reverted the F4 duplicate. Replaced the F4 test (which pinned wrong
behavior) with three tests that pin the correct contract:
1. handler returns the catalog, not per-user rows
2. catalog entries match ExportFramework shape
3. **only one `/export-options` route registered** — catches future
   silent shadowing

## Other "findings" that turned out to be false positives

Probed every parameterized route in `src/`:

| Probe | Status | Reality |
|---|---|---|
| `GET /api/governance/policies/{id}` 404 | False positive | Backend has it (line 405); production stale on td:42 |
| `GET /api/mcp/clients/{id}` 404 | False positive | No frontend caller uses GET on this path |
| `POST /api/governance/escalations/{id}/deny` 405 | False positive | Frontend uses `/reject` not `/deny` |

Net new bugs from the audit: **zero**. Net F4 self-corrections: **one**
(critical — would have shipped broken).

## Test gate

494 passing (same count as iteration 4 — 3 F5 tests replace 3 F4
tests). 0 broke.

## Operator queue updated

Updated `docs/loop-question-2026-04-26-aws-creds.md`: the S3 zip
already in `s3://stryda-deploy/stryda-source.zip` is from iteration
4 and contains the F4 bug. Operator must re-bundle + re-upload from
the current working tree before triggering the build, or else the
buggy F4 ships even though I reverted it locally.

## Reflection

The auto-deploy pipeline's "S3 upload triggers a build" pattern is
**unsafe with credential expiry windows**: code can be uploaded
and then revised in the working tree, but the S3 artifact stays the
old (uploaded) version. A safer pattern would tag the S3 upload with
the commit SHA + verify-on-build that the SHA matches the current
HEAD. Worth proposing as a future iteration if it becomes a pattern.
