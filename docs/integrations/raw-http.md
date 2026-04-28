# Stryda × Raw HTTP

For when you can't (or don't want to) install an SDK. Two POST endpoints, `x-api-key` auth, JSON in / JSON out. Anything that can hit an HTTP API can integrate.

## Get a key

`/developers` → **Create Key** → copy the `stryda_live_*` once.

## Endpoints

Base URL: `https://mcp.stryda.ai`.

### `POST /api/v1/check-action`

Pre-flight policy decision. Does NOT execute the tool.

```bash
curl -sS -X POST https://mcp.stryda.ai/api/v1/check-action \
  -H "x-api-key: stryda_live_..." \
  -H "Content-Type: application/json" \
  -d '{
    "tool": "payments.refund",
    "action_type": "payments.refund",
    "args": {"charge_id": "ch_abc", "amount_cents": 4200},
    "cost_estimate": 42.0,
    "agent_id": "my-agent"
  }'
```

Response:

```json
{
  "decision": "authorized",
  "reason": "",
  "check_id": "chk_...",
  "escalation_id": null,
  "duration_ms": 12
}
```

`decision` is one of `authorized` | `denied` | `escalated`. On anything other than `authorized`, **do not execute the tool**.

### `POST /api/v1/record-outcome`

Record the terminal state of a call you already ran. Returns a signed attestation JWT.

```bash
curl -sS -X POST https://mcp.stryda.ai/api/v1/record-outcome \
  -H "x-api-key: stryda_live_..." \
  -H "Content-Type: application/json" \
  -d '{
    "tool": "payments.refund",
    "action_type": "payments.refund",
    "check_id": "chk_...",
    "outcome": "success",
    "cost_usd": 42.0,
    "latency_ms": 234,
    "provider_ref": "re_abc",
    "agent_id": "my-agent"
  }'
```

Response:

```json
{
  "audit_id": "aud_...",
  "recorded_at": "2026-04-27T...",
  "attestation": "eyJhbGci...",
  "attestation_kid": "stryda-2026",
  "attestation_jti": "...",
  "attestation_claims": {
    "iss": "stryda",
    "sub": "<user_id>",
    "aud": "mcp-governance",
    "audit_id": "aud_...",
    "tool": "payments.refund",
    "decision": "authorized",
    "...": "(other JWT claims — `iat`, `exp`, etc.)"
  }
}
```

`attestation_claims` is a convenience: the same data the JWT carries, decoded for callers that don't want to parse the token themselves. The signed `attestation` JWT is the source of truth; `attestation_claims` is read-only metadata.

`outcome` is one of `success` | `error` | `cancelled`.

## Putting it together (any language)

1. Call `/check-action` with `tool`, `action_type`, `args`, `cost_estimate`.
2. If `decision == "authorized"`, run your tool.
3. Call `/record-outcome` with the `check_id` from step 1 and the terminal `outcome`.
4. Optionally verify the returned `attestation` JWT against the JWKS at `/api/.well-known/jwks.json`.

## See also

- [SDK Quickstart](../sdk-quickstart.md) (Python / TypeScript SDK that wraps this for you)
- [Architecture](https://stryda.ai/architecture)
