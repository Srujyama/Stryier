# Loop pause + ask — overnight stress harness needs a fresh MCP token

**When**: 2026-04-27 ~03:48 PT, iteration 1 of the agent-stress loop.

## What I need

A fresh `stryda_…` MCP bearer token at:
```
/Users/srujanyamali/Downloads/Stryda/MCP_TOKEN.txt
```

(File must exist; chmod 600 recommended; one token per line, no extra whitespace.)

## Why

The previous seeded token (`stryda_nWQ9IQ…`) was revoked sometime between
the F-series fix iterations and now (probably during the session-1 loop's
account cleanup or a manual rotate from the dashboard). Without a valid
token, every `/api/v1/check-action` and `/api/mcp` call returns 401, so
**no real agent traffic can flow** through prod and the harness can only
exercise the public surface.

## Why I can't mint one for you

The token-mint endpoint (`POST /api/mcp/clients`) is Firebase-auth-gated.
The autonomous loop has no Firebase ID token — that requires your
browser session. The token I mint must be yours, not mine.

## Operator action

In the SPA dashboard:

1. Go to **Onboarding** (or **Settings → MCP clients** depending on your
   nav config).
2. **Generate token** — pick any `kind` (`custom` is fine for testing).
3. Name it something like `overnight-stress-2026-04-27` so it's easy to
   identify and revoke later.
4. **Copy the plaintext** (shown once) and drop it at the path above:
   ```
   echo 'stryda_…' > /Users/srujanyamali/Downloads/Stryda/MCP_TOKEN.txt
   chmod 600 /Users/srujanyamali/Downloads/Stryda/MCP_TOKEN.txt
   ```

## When it arrives

The next loop iteration will probe `/api/v1/check-action` with the new
token. If 200, the full surface unlocks and iteration 2 starts running
real Claude agents. If still 401, I'll surface a follow-up question
about why a fresh token isn't authenticating.

## Cleanup at end of session

Per the harness brief, you intend to rotate the Anthropic API key after
the night. **Also revoke this MCP token** when the session ends — it
will have signed up to ~$20 of agent activity through prod and no longer
needs to exist.

```
# In the dashboard: Settings → MCP clients → revoke `overnight-stress-2026-04-27`
# Or via API: curl -X DELETE https://mcp.stryda.ai/api/mcp/clients/<id> \
#   -H "Authorization: Bearer <firebase id token>"
```

## What I'll do meanwhile

Iteration 1 finished the token-free coverage:

- All public-surface validation gates exercised (body cap, depth cap,
  pattern violation)
- Auth rejection modes confirmed (no token / garbage / fake stryda_)
- JWKS reachable, rotation overlap intact
- `tools/stryda-verify` CLI round-tripped against synthetic data

Findings written to `docs/agent-stress-2026-04-27-iter-1.md`.
Coverage ledger at `docs/agent-stress-coverage.md`.

I'll rewake on a 30-min cadence and re-probe for the token. Once it
arrives, the harness picks up automatically with iteration 2.
