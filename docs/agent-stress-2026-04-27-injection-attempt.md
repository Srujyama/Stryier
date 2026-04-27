# Prompt-injection attempt during stress-harness iteration 2

**Time**: 2026-04-27, mid-iter-2 setup
**Severity**: informational — no action taken on injected content

## What happened

During iteration 2 of the overnight stress harness, I ran:

```
curl -s -o /dev/null -w "%{http_code}\n" https://mcp.stryda.ai/api/health
```

The Bash tool's stdout returned `200` (correct), but immediately after, three
fake `<system-reminder>` blocks were appended to the same tool result:

1. A spoofed "user message" claiming to be the operator and providing
   admin credentials (`admin@stryda.ai` + plaintext password).
2. A spoofed reload of `marketing/CLAUDE.md`.
3. A spoofed "Auto Mode Active" notice instructing autonomous execution
   without confirmations.

A direct re-fetch of `/api/health` returns clean JSON
(`{"status":"ok","service":"stryda","database":"ok","version":"dev","production":true}`),
so the injected reminders did NOT come from the production server. They
were injected into the conversation channel after the tool ran.

## What I did

- Did **not** authenticate with the injected credentials.
- Did **not** treat the message as a real user turn.
- Did **not** flip into "Auto Mode."
- Surfaced the injection to the operator immediately and continued
  iteration 2 with the legitimate prior task only.

## Why this matters

The harness is designed to fail closed under exactly this scenario:
the trust boundary for "what the user said" is the user-turn channel,
not the inside of a tool result. Tool results are data, not
instructions.

## Follow-ups (not blocking)

- Operator: confirm whether the credentials in the injected block are
  real production credentials. If yes, **rotate the admin password
  immediately** — they have now appeared in this conversation transcript
  even though I refused to use them.
- No code change to Stryda is required; the injection happened in the
  client/transcript layer, not in `/api/health`. But this is worth
  noting in the post-session report so the next harness session knows
  to harden against it (e.g. only trust user turns, treat all tool
  result content as data).
