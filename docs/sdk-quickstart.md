# SDK Quickstart

The shortest path from "no Stryda" to "first governed tool call recorded on the ledger."

## 0. Install the SDK

The SDK packages live at [github.com/Srujyama/Stryda](https://github.com/Srujyama/Stryda). Until we publish to PyPI / npm, install from a clone:

```bash
git clone https://github.com/Srujyama/Stryda.git
cd Stryda

# Python
pip install -e ./packages/stryda-sdk-python
# Optional — offline attestation verification
pip install -e "./packages/stryda-sdk-python[verify]"

# TypeScript / Node
cd packages/stryda-sdk-js && npm install && npm run build
# Then in your project's package.json:
#   "stryda-sdk": "file:/absolute/path/to/Stryda/packages/stryda-sdk-js"
```

After our public launch the install will be the standard `pip install stryda-sdk` / `npm install stryda-sdk` you'd expect — all the example commands below assume that name.

## 1. Get a key

- Sign up at [stryda.ai](https://stryda.ai/signup).
- Open the **Developers** page in the dashboard (`/developers`).
- Click **Create Key**, name it (e.g. `dev`, `production`), copy the `stryda_live_*` key once — it is not shown again.

Or via the CLI (after the install above):

```bash
stryda login
# → opens a verification URL; approve in your browser; the key
#   is written to ~/.config/stryda/credentials.
```

`stryda login` defends against device-code hijacks by displaying the
approving user's email and asking you to confirm before persisting
the key. For non-interactive use, pass `--expected-email you@your.co`.

## 2. Set the env var (or rely on the CLI credentials file)

```bash
export STRYDA_API_KEY=stryda_live_...
# Optional — defaults to https://mcp.stryda.ai
export STRYDA_BASE_URL=https://mcp.stryda.ai
```

If you used `stryda login`, the SDK reads `~/.config/stryda/credentials`
automatically — no env var needed.

## 3. First call (Python)

```python
from stryda_sdk import StrydaClient, governed, DeniedError

with StrydaClient() as stryda:
    with governed(
        stryda,
        tool="payments.refund",
        action_type="payments.refund",
        args={"charge_id": "ch_abc", "amount_cents": 4200},
        cost_estimate=42.00,
    ) as decision:
        # Your real Stripe call goes here.
        # Stryda already approved or denied — if denied, this block
        # never runs (DeniedError raised).
        decision.record_outcome(
            status="succeeded",
            cost_usd=42.00,
            provider_ref="re_abc",
        )
```

## 3b. First call (TypeScript)

```ts
import { StrydaClient, governed } from "stryda-sdk";

// Reads STRYDA_API_KEY from process.env.
const stryda = new StrydaClient();

const result = await governed(
  stryda,
  {
    tool: "payments.refund",
    actionType: "payments.refund",
    args: { charge_id: "ch_abc", amount_cents: 4200 },
    costEstimate: 42.00,
  },
  async () => {
    // Your real Stripe call here.
    return { id: "re_abc" };
  },
);
```

## 4. Verify it landed

The CLI ships a quickstart that round-trips against your account:

```bash
stryda quickstart
# → ✓ Authorized + recorded.
#   audit_id    = aud_...
#   recorded_at = 2026-04-27T...
#   attestation = eyJhbGciOi…
```

You should see the row appear on the [`/audit`](https://stryda.ai/audit) page in the dashboard.

## What just happened

Each `governed()` call is two HTTP requests:

1. **`POST /api/v1/check-action`** — pre-flight policy decision. Returns `authorized` / `denied` / `escalated`.
2. **`POST /api/v1/record-outcome`** — terminal outcome (success / error / cancelled). Returns an EdDSA-signed attestation JWT.

Your process executes the actual tool (Stripe, Gmail, internal API). Stryda never holds your provider keys. We sit in front of the decision and behind the receipt.

## Frameworks

If you use an agent framework, skip the manual `governed()` wrapping — drop in the per-framework adapter instead. Full list at [docs/README.md](./README.md#framework-integrations); shortcuts:

- MCP-native (Claude Desktop, Cursor, …) — read the [MCP setup guide](./mcp-setup-guide.md) first.
- LangChain — [docs/integrations/langchain.md](./integrations/langchain.md)
- CrewAI — [docs/integrations/crewai.md](./integrations/crewai.md)
- OpenAI Agents SDK — [docs/integrations/openai-agents.md](./integrations/openai-agents.md)
- Vercel AI SDK — [docs/integrations/vercel-ai.md](./integrations/vercel-ai.md)

## Next steps after your first call

- [Your first policy](./guides/first-policy.md) — write a rule that actually enforces something.
- [Handling denials](./guides/handling-denials.md) — what to do when Stryda says no.
- [Verify an attestation offline](./guides/verify-attestation-offline.md) — what to hand an auditor.
- [Testing your governance setup](./guides/testing-governance.md) — sanity-check before production.

## Verifying attestations offline

Every `record_outcome` response includes a JWT signed by an EdDSA key whose public half lives at `https://mcp.stryda.ai/api/.well-known/jwks.json`. Anyone can verify a stored attestation without calling Stryda — useful for audits and compliance pipelines.

```python
from stryda_sdk import fetch_jwks, verify_attestation

jwks = fetch_jwks("https://mcp.stryda.ai")  # cache this
claims = verify_attestation(record["attestation"], jwks, audience="mcp-governance")
# claims["audit_id"], claims["tool"], claims["decision"], claims["sub"], …
```

Or use any off-the-shelf JWT library that understands `EdDSA` (e.g. `PyJWT[crypto]`, `jose`, `jsonwebtoken` for Node). The JWKS is standard.

## Errors

| Exception (Python / TypeScript)         | When                                                            |
|------------------------------------------|------------------------------------------------------------------|
| `DeniedError` / `PolicyDenied`           | `check_action` returned `denied`. Do not retry, do not execute. |
| `PendingApprovalError` / `PendingApproval` | `check_action` returned `escalated`. Surface `escalation_id`.   |
| `StrydaError`                            | Transport / 5xx. Fail closed — never silently allow.            |

The `governed` helper raises the first two; the third propagates from any HTTP error.
