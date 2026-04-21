# Stryda System Architecture

The whole platform in one doc. Reads top-to-bottom; no forward references. If
anything here contradicts the code, the code wins and this doc is a bug.

## 1. What Stryda is (and what it isn't)

**What it is.** A governance control plane that sits between an AI agent and
the tools the agent calls. Every call is evaluated against policy first,
executed second, and receipt-signed third. The signed receipts are designed
to be handed to a SOC-2 auditor.

**What it isn't.** An AI model, an agent framework, or a drop-in replacement
for the tool being called. Stryda doesn't proxy Stripe's API — it decides
whether the refund should happen, lets the caller run it, and records what
happened.

**The compliance sale.** Stryda's wedge is: *"If you can show me a signed
attestation of every action your agent took, with a tamper-evident hash
chain and approval record, I can sign off on your SOC-2 control."* The
architecture below exists to make that claim survive a real audit.

## 2. The three enforcement layers

An agent can be governed at one of three layers, depending on how much
control Stryda has over the call site. **This is the single most important
mental model in the repo — everything else below is a detail of one of
these layers.**

```
┌────────────────────────────────────────────────────────────────────────┐
│                         Caller / agent                                 │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│  Layer 1  │  MCP-native                                                │
│           │    Claude Desktop / Cursor / custom MCP client             │
│           │    calls    POST /api/mcp  (tools/call)                    │
│           │    Stryda runs the full pipeline AND calls the adapter.    │
│           │    Used when: the agent speaks MCP at all.                 │
│           │                                                            │
│  Layer 2  │  Non-MCP webhook                                           │
│           │    Zapier / Make / n8n / Gumloop / ElevenLabs              │
│           │    calls    POST /api/governance/webhook/ingest            │
│           │    HMAC'd with STRYDA_WEBHOOK_SECRET.                      │
│           │    Platform runs the tool; Stryda governs via webhook.     │
│           │    Used when: a no-code platform already owns execution.   │
│           │                                                            │
│  Layer 3  │  SDK wrapper                                               │
│           │    Custom Python / Node process, internal service, etc.    │
│           │    calls    POST /api/v1/check-action                      │
│           │    (runs the tool locally)                                 │
│           │    calls    POST /api/v1/record-outcome                    │
│           │    Used when: the agent calls its tools directly and       │
│           │    neither MCP nor a no-code platform is in the picture.   │
│           │                                                            │
├────────────────────────────────────────────────────────────────────────┤
│                         Stryda control plane                           │
│                 (policy, ledger, audit, approvals, budget)             │
└────────────────────────────────────────────────────────────────────────┘
```

All three layers write to the same `AccountabilityLedger` and `AuditLog`
tables, hit the same `governance_engine.evaluate_action`, and produce the
same JWT attestations. The auditor doesn't care which layer was used —
they just see rows in the ledger and tokens they can verify.

## 3. The request lifecycle (single canonical flow)

Below is the Layer-1 flow (MCP) because it is the one with the most moving
parts. Layers 2 and 3 short-circuit steps and are shown in §5.

```
  Agent                 mcp_server.py         mcp/pipeline.py        governance_engine.py        Adapter       Audit/Ledger
   │                         │                      │                        │                     │                 │
   │  tools/call(name,args)  │                      │                        │                     │                 │
   ├────────────────────────►│                      │                        │                     │                 │
   │                         │ _resolve_bearer      │                        │                     │                 │
   │                         │ (user, client_id)    │                        │                     │                 │
   │                         │                      │                        │                     │                 │
   │                         │ pipeline.run()       │                        │                     │                 │
   │                         ├─────────────────────►│                        │                     │                 │
   │                         │                      │ 1. _validate_args      │                     │                 │
   │                         │                      │    (JSON Schema,       │                     │                 │
   │                         │                      │     redact for audit)  │                     │                 │
   │                         │                      │                        │                     │                 │
   │                         │                      │ 2. idem.claim()        │                     │                 │
   │                         │                      │    (write-side tools)  │                     │                 │
   │                         │                      │                        │                     │                 │
   │                         │                      │ 3. policy.evaluate     │                     │                 │
   │                         │                      ├───────────────────────►│                     │                 │
   │                         │                      │                        │ scopes, hard rules, │                 │
   │                         │                      │                        │ cost caps, reputation                 │
   │                         │                      │                        ├────────────────────────────────────►  │
   │                         │                      │                        │            (AccountabilityLedger +    │
   │                         │                      │                        │             per-user hash chain)      │
   │                         │                      │◄───────────────────────┤                     │                 │
   │                         │                      │  decision:             │                     │                 │
   │                         │                      │   authorized|escalated │                     │                 │
   │                         │                      │   |denied              │                     │                 │
   │                         │                      │                        │                     │                 │
   │                         │                      │ 4a. denied → audit.record + return payload, STOP               │
   │                         │                      │ 4b. escalated → attach spec to Escalation    ├────────────────►│
   │                         │                      │     row, park idempotency, audit.record,                       │
   │                         │                      │     return action_required, STOP                               │
   │                         │                      │                        │                     │                 │
   │                         │                      │ 5. budget.reserve()    │                     │                 │
   │                         │                      │                        │                     │                 │
   │                         │                      │ 6. tool.handler(...)   │                     │                 │
   │                         │                      ├───────────────────────────────────────────────►│               │
   │                         │                      │                        │                     │ (actual SaaS    │
   │                         │                      │                        │                     │  API call)      │
   │                         │                      │◄───────────────────────────────────────────────┤               │
   │                         │                      │                        │                     │                 │
   │                         │                      │ 7. budget.settle       │                     │                 │
   │                         │                      │    audit.record         ────────────────────────────────────►  │
   │                         │                      │    idem.mark_succeeded │                     │   (AuditLog)    │
   │                         │                      │                        │                     │                 │
   │                         │                      │ 8. attestations.issue_attestation                              │
   │                         │                      │    (EdDSA JWT, signed by active key in JWKS)                   │
   │                         │◄─────────────────────┤                        │                     │                 │
   │◄────────────────────────┤                      │                        │                     │                 │
   │  {ok, result, attest.}  │                      │                        │                     │                 │
```

Important properties of this flow:

* **The pipeline is the only caller of `adapter.execute()`.** Tool handlers
  do not have a reference to `db` or `user` that isn't routed through
  `CallContext`. That is what makes "every MCP call is governed" a
  structural property, not a code-review property.
* **Validation → policy → approval → adapter → audit → attestation is
  fixed order.** Reordering any step is a policy bug. The pipeline
  comments in `backend/mcp/pipeline.py` spell out why each step comes
  where it does.
* **Redaction happens at the audit boundary only.** The adapter sees real
  values; the ledger and audit log see redacted ones. Moving redaction
  earlier would break adapters; moving it later would leak PII.

## 4. Why this architecture (Option A)

A year ago the team considered two designs. Option A won and the repo is
built on it — writing this down so future contributors don't relitigate.

**Option A — single governed server.** One MCP URL, one pipeline, one
ledger. Adding SaaS X means adding an adapter. Customers never touch a
platform API key directly; the server holds the OAuth tokens and gates the
call.

**Option B — governance SDK shipped to every platform.** The customer
embeds a Stryda library in each platform that calls out to a Stryda
decision endpoint. More flexible, but:

1. Every platform has a different SDK surface. Slack App, Zapier Zap code,
   n8n custom node, Make Connection, Gumloop tool — five integrations
   before a single customer value-demo.
2. Governance becomes "trust the customer to install our SDK." A missing
   import is a missing audit row. For a compliance product that is a
   contradiction in terms.
3. Attestations become N parallel signers instead of one. Key rotation,
   audience validation, and JWKS publication get five times harder.

Option A gives up some flexibility (you must model every tool in the
registry) in exchange for making governance a property of the call site,
not a property of the team that wrote the agent.

The SDK wrappers (Layer 3, this session) are a *concession* — they re-open
the "trust the customer to call us" door for cases where MCP isn't
available. The door is deliberately narrow: the SDK exposes only
`check_action` and `record_outcome`, not adapter execution.

## 5. The three layers in detail

### 5.1 Layer 1 — MCP-native

**Route:** `POST /api/mcp` (Streamable HTTP) and `GET /api/mcp/sse` (legacy).

**Auth:** Bearer token minted via `/api/mcp/clients`. Stored as Argon2id
hash on `MCPClientToken`; the plaintext is shown once at creation.

**Entry point:** `backend/mcp_server.py::mcp_streamable_http` →
`_dispatch` → `mcp_pipeline.run`.

**What executes the tool:** the adapter (`backend/mcp/adapters/native.py`
or `workflow.py`). The user's OAuth token for the SaaS is fetched at the
adapter boundary via `engine._get_integration_credentials`.

**Audit rows produced:** one `AuditLog` row per call
(`action = "mcp_tool_call:<decision>"`), one `AccountabilityLedger` row
per policy evaluation (with integrity hash chain), one signed JWT
attestation.

### 5.2 Layer 2 — Non-MCP webhook

**Route:** `POST /api/governance/webhook/ingest`.

**Auth:** HMAC-SHA256 `X-Stryda-Signature` over the raw body, key
`STRYDA_WEBHOOK_SECRET`. No per-tenant secret today — prod boot refuses
to start without the env var.

**What executes the tool:** the platform (Zapier / Make / n8n / Gumloop /
ElevenLabs) that POSTs to Stryda. Stryda returns `authorized`,
`escalated`, or `denied`; the platform decides whether to continue.

**Audit rows produced:** same as Layer 1 — one `AuditLog`, one
`AccountabilityLedger`, one attestation. The `source_platform` column
tells analytics which side-of-the-pipe ran the call.

**Escalation callback:** if the webhook sets `action_detail.callback_url`,
`_send_escalation_callback` POSTs the approval decision back when a human
approves/rejects. See `backend/routes_escalations.py`.

### 5.3 Layer 3 — SDK wrapper (this session's addition)

**Routes:**

* `POST /api/v1/check-action` — pre-flight policy check, no adapter run.
* `POST /api/v1/record-outcome` — records what the caller ran locally
  and returns a signed attestation.

**Auth:** `x-api-key` header, same channel as the rest of `/api/v1/`. Key
lookup is SHA-256 of the plaintext against `PlatformApiKey.key_hash`.

**What executes the tool:** the caller's own process. Stryda is not
in the data path.

**Packages:**

* `packages/stryda-sdk-js/` — TypeScript. `governed()` sugar around
  `checkAction` + `recordOutcome`.
* `packages/stryda-sdk-python/` — Python mirror.

**Audit rows produced:** one `AuditLog` (`action = "sdk_tool_call:<outcome>"`)
on `record_outcome`. The `check_action` call also writes an
`AccountabilityLedger` row via `governance_engine.evaluate_action` — the
same path MCP uses — so policy analytics and the hash chain include SDK
calls automatically.

**Why two routes, not one?** Because the SDK use case deliberately
separates *decision* from *execution*. If we had a single `govern()` route
that took a tool payload and returned the final result, we'd be back to
Layer 1 (Stryda runs the adapter), which defeats the point of Layer 3. The
split is a load-bearing constraint.

## 6. Attestation: what it is and how to verify it

Every governed action produces a signed EdDSA (Ed25519) JWT. The JWT is the
compliance artifact: an auditor who has the public key can prove the row
exists and has not been altered, without calling Stryda.

### 6.1 Claim shape

Issued by `backend/mcp/attestations.py::issue_attestation`.

```json
{
  "iss": "stryda",
  "aud": "mcp-governance",
  "sub": "<user_id>",
  "iat": 1735689600,
  "nbf": 1735689600,
  "exp": 1735690200,
  "jti": "<unique attestation id>",
  "decision": "authorized | escalated | denied | error",
  "tool": "comms.send_slack_message",
  "action_type": "message_send",
  "input_hash": "<sha256 of redacted input>",
  "ledger_entry_id": "<AccountabilityLedger.id>",
  "escalation_id": "<optional, when escalated>",
  "policy_reason": "<human-readable reason>",
  "client_id": "<MCP client or SDK caller identifier>",
  // SDK-only extras (Layer 3):
  "source": "sdk",
  "audit_id": "<AuditLog.id>",
  "check_id": "<ledger_entry_id from check_action>",
  "cost_usd": 0.12,
  "recorded_at": "2026-04-20T12:34:56+00:00",
  "audit_integrity_hash": "<hex sha256>"
}
```

### 6.2 Key rotation + JWKS

Signing keys live in `backend/mcp/attestation_keys.py`. The active key
signs new tokens; rotated-out keys stay in the JWKS so historical tokens
still verify. The public set is served at
`GET /api/.well-known/jwks.json` (unauthenticated, 5-minute cache).

### 6.3 Verifying offline

No round-trip required. Fetch the JWKS once, cache it, verify every token
locally.

**Python (with cryptography):**

```python
from stryda_sdk import fetch_jwks, verify_attestation

jwks = fetch_jwks("https://api.stryda.ai")            # cache this
claims = verify_attestation(token, jwks, audience="mcp-governance")
```

**Python (with PyJWT[crypto]):**

```python
import httpx, jwt, jwt.algorithms
jwks = httpx.get("https://api.stryda.ai/api/.well-known/jwks.json").json()
header = jwt.get_unverified_header(token)
key = jwt.algorithms.OKPAlgorithm.from_jwk(
    next(k for k in jwks["keys"] if k["kid"] == header["kid"])
)
claims = jwt.decode(token, key=key, algorithms=["EdDSA"], audience="mcp-governance")
```

**TypeScript:**

```ts
import { fetchJwks, verifyAttestation } from "stryda-sdk";
const jwks = await fetchJwks("https://api.stryda.ai");
const claims = await verifyAttestation(token, jwks, { audience: "mcp-governance" });
```

The SDK verifiers are the same code path the platform uses in
`backend/routes_attestations.py::verify_attestation_endpoint` — there is
no server-side shortcut an auditor can't reproduce.

## 7. Threat model

Stryda makes claims. It's important to be precise about which claims the
design actually supports.

### 7.1 What Stryda prevents

* **Unauthorized tool calls** (given a configured scope / policy).
  Policy is checked before the adapter runs. A scope violation never
  reaches Slack / Stripe / Gmail.
* **Budget blow-ups.** Per-account budget caps are enforced at the
  `budget_service.reserve` gate in the pipeline. Concurrent callers
  cannot race past the cap because reservations serialize on idempotency
  key.
* **Silent execution of high-risk actions.** Tools flagged
  `requires_approval=True` (e.g. `payments.create_refund`) are forced to
  escalate even when scope allows. No in-registry flag means no approval,
  so risk levels live with the tool definition, not with a separate
  config.
* **Ledger tampering.** `AccountabilityLedger` rows form a per-user hash
  chain (`previous_hash`) plus a per-row `integrity_hash`. Deleting a
  row, reordering rows, or mutating one in place all break verification.
  The `/api/ledger/verify` endpoint walks the chain.
* **Forged attestations.** EdDSA JWTs from a non-Stryda signer have no
  matching `kid` in the JWKS and fail verification.
* **Plaintext bearer leakage.** MCP bearer tokens are stored as Argon2id
  hashes; a DB dump does not contain verifiable bearer material.
* **Replay of write-side calls.** Idempotency keys gate every write-side
  tool in the MCP pipeline. A retry with the same key returns the stored
  outcome rather than executing twice.

### 7.2 What Stryda does **not** prevent

Being honest about this is what makes the rest of the claims credible.

* **A compromised agent that never calls Stryda.** If the agent is
  rooted and decides to skip `check_action` entirely, Stryda has no
  visibility. Layer 1 (MCP) mitigates this because the agent has to call
  *some* tool endpoint and `/api/mcp` is the only one issued a bearer
  for; Layers 2 and 3 require the caller to cooperate.
* **A compromised Stryda deployment.** If an attacker has DB write access
  they can add rows, but the hash chain detects it. They cannot mint
  backdated attestations without the private signing key, and rotating
  the key invalidates any they already minted on old keys.
* **Policy errors in the user's scope config.** A scope that authorizes
  `payment_*` for an agent that shouldn't have it is user error, not a
  platform guarantee. The dashboard surfaces the authorized scope tree
  for review but it doesn't second-guess the admin.
* **Leaking data through the tool itself.** If Gmail is authorized and
  the agent writes a sensitive mail, the mail goes out. Stryda governs
  the decision, not the content.
* **"Kill every running tool for user X" in one click.** There is policy
  denial, there are escalations, there is revocation — there is no
  universal emergency switch, and the landing page says so.

### 7.3 What the compliance sale buys

A SOC-2 auditor asks three things:

1. *Show me a complete log of every AI action.* → `AccountabilityLedger`,
   integrity-hash-chained, exported via `/api/ledger/export`.
2. *Show me the approvals that happened.* → `Escalation` rows joined to
   `AccountabilityLedger` by `ledger_entry_id`; the
   `/approvals` surface shows them live.
3. *Prove none of that was tampered with.* → JWT attestations with a
   published JWKS, plus the ledger hash-chain verifier. Either one fails
   catches tampering; together they cover both in-row and cross-row
   mutations.

That's the sell. The rest of the architecture exists in service of it.

## 8. Data flow diagrams

### 8.1 Happy path (Layer 1, authorized)

```
 MCP client ──tools/call──► /api/mcp ──► pipeline.run ──► policy.evaluate
                                                              │
                                                     authorized (ledger row + chain hash)
                                                              │
                                           ┌──────────────────┴─────────────────┐
                                           │                                    │
                                    budget.reserve                    attestation prepared
                                           │
                                   tool.handler ──► adapter.execute ──► SaaS API
                                           │                                 │
                                     (result, cost)                   (provider_ref)
                                           │
                                    budget.settle
                                           │
                                    audit.record ────────────────────► AuditLog row
                                           │                                 │
                                      JWT signed ◄──────────────────── integrity_hash
                                           │
                                   returned to client: {ok, result, attestation}
```

### 8.2 Escalation (Layer 1, needs approval)

```
 MCP client ──tools/call──► pipeline.run ──► policy.evaluate
                                                 │
                                    escalated (Escalation row + spec stashed)
                                                 │
                               idem.park_for_approval ── AuditLog row
                                                 │
                              returned: {ok:false, status:"action_required",
                                          escalation_id, tool}
                                                 │
                                    ┌────────────┴────────────┐
                                    │                         │
                            Slack/email notify          UI: /approvals
                                                              │
                                                        human approves
                                                              │
                                              routes_approvals decide_escalation
                                                              │
                                                      _replay_escalation
                                                              │
                                              pipeline.run w/ resume marker
                                                              │
                                          policy.evaluate short-circuits to authorized
                                                              │
                                                        adapter.execute
                                                              │
                                                     attestation + result
```

### 8.3 SDK wrapper (Layer 3)

```
 Your agent (Node/Python)                           Stryda
       │                                              │
       │  governed(stryda, spec, execute)             │
       │                                              │
       │  POST /api/v1/check-action (x-api-key)       │
       ├─────────────────────────────────────────────►│  governance_engine.evaluate_action
       │                                              │    → AccountabilityLedger row (chain-hashed)
       │◄─────────────────────────────────────────────┤
       │  {decision, check_id, escalation_id?}        │
       │                                              │
       │  if authorized: execute() runs locally       │
       │  (direct Stripe/Twilio/internal API call)    │
       │                                              │
       │  POST /api/v1/record-outcome (x-api-key)     │
       ├─────────────────────────────────────────────►│  routes_audit.log_audit
       │                                              │  attestations.issue_attestation
       │◄─────────────────────────────────────────────┤    → AuditLog row
       │  {audit_id, attestation JWT, claims}         │    → EdDSA JWT signed with active JWKS key
       │                                              │
       │  caller persists attestation                 │
       │  (file store, S3, Postgres — anywhere)       │
```

## 9. Every table, route, and audit event

### 9.1 Tables (persistence boundary)

| Table | Written by | Purpose |
| --- | --- | --- |
| `AccountabilityLedger` | `governance_engine.evaluate_action` | Policy decision + hash chain (`previous_hash`, `integrity_hash`). |
| `AuditLog` | `routes_audit.log_audit` (via `mcp/audit.py`, `routes_sdk.py`, every router that cares) | Per-operation audit row with integrity hash. |
| `Escalation` | `governance_engine` (created) / `routes_escalations` (decided) | Pending human approvals; stashes full call spec for replay. |
| `IdempotentExecution` | `idempotency.claim` / `mark_*` | Write-side replay prevention; one row per (user, key). |
| `Agent` | `routes_agents` | Agent definitions + guardrails. |
| `AuthorizationScope` | `routes_scopes` | Scopes that policies evaluate against. |
| `GovernancePolicy` | `routes_policies` | Scope-aware rules. |
| `PolicyViolation` | `governance_engine` | Denials/violations for analytics. |
| `PlatformConnection` | `routes_platform_connectors`, `routes_mcp_clients` | SaaS OAuth + MCP client rows. |
| `MCPClientToken` | `routes_mcp_clients` | Argon2id-hashed MCP bearer tokens. |
| `PlatformApiKey` | `routes_byok`, SDK key minting | SHA-256-hashed `x-api-key` values (used by `/api/v1/*` and the SDK). |
| `Integration` | `routes_integrations` | Per-user OAuth tokens for SaaS adapters. |
| `RegisteredCallback` | `routes_callbacks` | URLs Stryda is allowed to POST signed callbacks to. |
| `AgentApproval`, `AgentRun`, `AgentActionLog` | `routes_agents`, `agent_engine` | Classic agent-run machinery. |

### 9.2 Routes (governance surface)

| Route | Layer | Auth | Purpose |
| --- | --- | --- | --- |
| `POST /api/mcp` | L1 | MCP bearer | JSON-RPC transport; `initialize`/`tools/list`/`tools/call`. |
| `GET /api/mcp/sse` + `POST /api/mcp/messages` | L1 | MCP bearer | Legacy SSE transport. |
| `GET /api/mcp/info` | L1 | public | Capability probe. |
| `POST /api/mcp/clients` | L1 | Firebase | Mint/rotate/revoke MCP bearer. |
| `GET /api/mcp/tools` (+ `/api/v1/mcp/tools`) | — | public | Tool catalog for docs. |
| `POST /api/governance/webhook/ingest` | L2 | HMAC | Non-MCP platform governance hook. |
| `POST /api/governance/escalations/{id}/approve` | shared | Firebase | Approve a parked action. |
| `POST /api/v1/check-action` | L3 | `x-api-key` | Pre-flight policy check. |
| `POST /api/v1/record-outcome` | L3 | `x-api-key` | Post-call audit + attestation. |
| `GET /api/.well-known/jwks.json` | shared | public | Public JWKS for attestation verifiers. |
| `POST /api/attestations/verify` | shared | Firebase/API key | Convenience verifier for internal use. |
| `GET /api/ledger/verify` | shared | Firebase | Walk the caller's hash chain. |
| `GET /api/ledger/export` | shared | Firebase | Compliance export. |

### 9.3 Audit events (action strings)

The `AuditLog.action` column is a stable string enum used by the product
UI, the compliance export, and the anomaly detector. Keep this table in
sync when you add events.

| Action | Emitter | Notes |
| --- | --- | --- |
| `mcp_tool_call:authorized` | `backend/mcp/audit.py` | Successful MCP call. |
| `mcp_tool_call:escalated`  | `backend/mcp/audit.py` | Parked for approval. |
| `mcp_tool_call:denied`     | `backend/mcp/audit.py` | Policy denial or grant denial. |
| `mcp_auth_failed`          | `backend/mcp_server.py` | Bearer rejected (missing / invalid / revoked / disconnected). |
| `sdk_tool_call:success`    | `backend/routes_sdk.py` | Layer-3 tool succeeded. |
| `sdk_tool_call:error`      | `backend/routes_sdk.py` | Layer-3 tool raised. |
| `sdk_tool_call:cancelled`  | `backend/routes_sdk.py` | Layer-3 tool was cancelled client-side. |
| `approval_approved` / `approval_rejected` | `routes_agents`, `routes_escalations` | Human decisions. |
| `kill_switch_activated` / `kill_switch_deactivated` | `routes_agents` | Per-agent emergency stop. |
| `created` / `updated` / `deleted` / `duplicated` / `run` | `routes_agents`, friends | Per-resource CRUD. |

## 10. How to extend the system

1. **Add a new tool.** Pick a namespace (`comms`, `payments`, `crm`,
   `workflow`), add a handler in `backend/mcp/tools/<ns>.py`, register it
   with `mcp/registry.register`. If it needs a new adapter, extend
   `backend/mcp/adapters/native.py` or `workflow.py`. See
   `docs/mcp-architecture.md` §"Adding a new tool" for the full checklist.
2. **Add a new enforcement layer.** Don't. There are three — that's the
   invariant. If you really have a case that fits none of them, the
   answer is almost always "write an adapter for Layer 1" or "use the
   SDK wrapper." Before adding a fourth layer, update this doc and the
   CLAUDE.md invariant.
3. **Add a new attestation claim.** Add it to `issue_attestation`'s
   `extra=` block at the call site. Do not change the top-level claim
   shape — external verifiers may hardcode field names.
4. **Rotate signing keys.** `backend/mcp/attestation_keys.py` manages the
   active-vs-retired set. The active key signs; all known keys appear in
   the JWKS so historical tokens keep verifying.

## 11. Pointers

* MCP details: `docs/mcp-architecture.md`.
* OAuth setup: `docs/OAUTH_SETUP.md`.
* AWS deployment: `docs/aws-deployment.md`.
* CLAUDE.md: repo-wide guardrails (invariants that must not drift).
* SDK sources: `packages/stryda-sdk-js/`, `packages/stryda-sdk-python/`.
