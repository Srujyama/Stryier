# Verify an attestation offline

Every `record_outcome` returns a signed Ed25519 JWT — the **attestation**. This guide shows how to verify an attestation without making any network call to Stryda, which is what auditors will want.

## What gets signed

Each attestation JWT carries:

| Claim | Meaning |
|-------|---------|
| `iss` | Always `stryda` |
| `aud` | `mcp-governance` |
| `sub` | Your user_id (the Stryda account that owns the action) |
| `audit_id` | Stable id for the row on `/audit` |
| `tool` | The `tool` string the agent submitted (e.g. `payments.refund`) |
| `decision` | `authorized`, `denied`, or `escalated` |
| `iat` / `exp` | Issued / expiry timestamps |
| `jti` | Unique ID for this attestation |

The signature covers all of this. If a single byte changes — the tool name, the decision, the user — the signature fails.

## Get the JWKS

The signing key's public half is published at:

```
https://mcp.stryda.ai/api/.well-known/jwks.json
```

This is a standard RFC 7517 JWKS document with one or more `Ed25519` keys. **Cache this file** — keys rotate but a key is published well before it's used and stays in the JWKS until any attestation it signed could plausibly still be referenced. Hours of cache is fine; weeks is fine.

```bash
curl -sS https://mcp.stryda.ai/api/.well-known/jwks.json > stryda-jwks.json
```

## Verify with the Python SDK

```python
import json
from stryda_sdk import fetch_jwks, verify_attestation

# Once at process start.
jwks = fetch_jwks("https://mcp.stryda.ai")

# When you have an attestation JWT in hand:
claims = verify_attestation(token, jwks, audience="mcp-governance")
# Raises StrydaError on signature mismatch / expired / wrong audience.

print(claims["audit_id"], claims["tool"], claims["decision"])
```

The verifier does NOT phone home. It runs entirely on the local JWKS document. Fail closed: any verification error means do not trust the JWT.

## Verify with PyJWT (no Stryda dependency)

For environments that don't run the Stryda SDK (regulated audit tooling, downstream compliance pipelines):

```python
import json, base64, jwt, httpx

jwks = httpx.get("https://mcp.stryda.ai/api/.well-known/jwks.json").json()

# The kid lives in the JWT header — parse it to pick the right key.
header = json.loads(base64.urlsafe_b64decode(token.split(".")[0] + "=="))
jwk = next(k for k in jwks["keys"] if k["kid"] == header["kid"])

claims = jwt.decode(
    token,
    key=jwt.algorithms.OKPAlgorithm.from_jwk(jwk),
    algorithms=["EdDSA"],
    audience="mcp-governance",
)
```

`PyJWT[crypto]` ≥ 2.6 understands `EdDSA` natively.

## Verify with `jose` (Node)

```ts
import * as jose from "jose";

const JWKS = jose.createRemoteJWKSet(
  new URL("https://mcp.stryda.ai/api/.well-known/jwks.json"),
);

const { payload } = await jose.jwtVerify(token, JWKS, {
  audience: "mcp-governance",
});
console.log(payload.audit_id, payload.tool, payload.decision);
```

`jose` caches the JWKS automatically — exactly the right shape.

## What an auditor wants

Hand the auditor:

1. The attestation JWT(s) for the actions in scope (from your audit logs).
2. A snapshot of the JWKS (`stryda-jwks.json`) for the time range.
3. One of the verification scripts above.

They can replay verification with no Stryda involvement. The scheme is publicly inspectable — there's no "trust us" step.

## Key rotation

When we rotate the signing key:

1. The new key appears in the JWKS alongside the old one.
2. New attestations are signed with the new key (`kid` changes).
3. Old attestations remain verifiable as long as the old key stays in the JWKS.

Cached JWKS clients should refresh on `kid not found` — `stryda_sdk.verify_attestation` raises with a clear "unknown kid" reason in this case so a polled refresh fixes it.

## Where to next

- [Architecture: how the receipt is built](https://stryda.ai/architecture)
- [Public ledger verification](../../backend/ledger_verify.py) — separate from per-row attestation; walks the hash-chain of an entire account.
