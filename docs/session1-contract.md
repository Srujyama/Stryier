# Session 1 Contract — Governance Plane Pivot

**Status:** Locked while session 1 is in flight. If the implementation must
deviate, the contract is updated first and this header is flipped to
"Superseded by <commit SHA>".

**Purpose:** This document is the interface between session 1 (removing the
middleware adapters and shipping `stryda.check_action` + `stryda.record_outcome`)
and sessions 2/3/4 running in parallel. Those sessions **MUST code against
this contract**, not against the current state of `backend/mcp_server.py`
or the registry, until session 1 is merged.

**Contract author:** session 1 (this session).
**Consumers:** session 2 (attestations), session 3 (frontend reshape),
session 4 (SDK + docs).

---

## 1. Architectural decision (fixed)

Stryda is a pure governance plane. No SaaS credential brokering. No adapter
code that proxies calls to Slack/Gmail/Stripe/HubSpot/Calendar/Zapier/n8n/Make.

The MCP server exposes exactly two tools:

1. **`stryda.check_action`** — "May my agent do X?" Returns allow/deny/escalate.
   Does NOT execute the action. Reads scopes + policies. Writes to audit.
2. **`stryda.record_outcome`** — "Here's what happened after Stryda said
   allow." Agent calls this post-execution so the ledger has success/failure.

No other tools. The registry shrinks from 9 → 2.

---

## 2. Files deleted in session 1

Session 2/3/4 **must not import from these**:

- `backend/mcp/adapters/native.py` (whole file — gmail, slack, stripe,
  hubspot, google_calendar adapters)
- `backend/mcp/adapters/workflow.py` (whole file — zapier/n8n/make workflow
  middleware)
- `backend/mcp/tools/comms.py` (whole file)
- `backend/mcp/tools/crm.py` (whole file)
- `backend/mcp/tools/payments.py` (whole file)
- `backend/mcp/tools/workflow.py` (whole file)

`backend/mcp/tools/__init__.py` is rewritten to import only the new
`governance` module created in this session.

`backend/mcp/adapters/base.py` **stays** — the types (`Adapter`,
`AdapterResult`, `AdapterError`) are generic enough that the governance
tools still use them as a return-shape convention even though there is no
external SaaS call. Session 4 SDK must NOT depend on these; they are
internal to the backend.

The tests that exercised the deleted tools are deleted wholesale. Session 1
does not port them.

---

## 3. Tool registry after session 1

Exactly two registrations exist. `backend/mcp/tools/governance.py` is the
new file. No other tool module exists.

```python
# backend/mcp/tools/governance.py (NEW FILE)

register(ToolDef(
    name="stryda.check_action",
    description=(
        "Ask Stryda whether an action is authorized. Returns "
        "allow/deny/escalate plus a signed attestation the agent can "
        "present as compliance evidence. Does NOT execute the action — "
        "the agent executes via its own host after receiving 'allow'."
    ),
    input_schema=CHECK_ACTION_SCHEMA,  # see section 4
    handler=_check_action_handler,
    adapter=_noop_adapter,              # new no-op — see section 7
    category="governance",
    risk="low",
    action_type="governance_decision",
    side_effects="readonly",            # decision only, no state change outside audit
    tags=["governance", "check", "authorize"],
))

register(ToolDef(
    name="stryda.record_outcome",
    description=(
        "Report the result of an action that Stryda previously authorized. "
        "Ties an execution outcome back to a prior check_action attestation "
        "so the audit ledger reflects what actually happened downstream."
    ),
    input_schema=RECORD_OUTCOME_SCHEMA,  # see section 4
    handler=_record_outcome_handler,
    adapter=_noop_adapter,
    category="governance",
    risk="low",
    action_type="governance_record",
    side_effects="write",                # writes an audit row
    tags=["governance", "record", "audit"],
))
```

The `category="governance"` value is new (previously only `"native"` and
`"workflow"` existed). Session 3 should assume any tool with
`category="governance"` is always present and renders differently from
other categories.

---

## 4. Tool JSON schemas (MCP `tools/list` payload)

### `stryda.check_action` input

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["tool", "action_type"],
  "properties": {
    "tool": {
      "type": "string",
      "description": "Fully qualified tool name the agent intends to call on its host (e.g. 'google_calendar.create_event', 'slack.chat.postMessage'). Stryda does not execute this; you do. Max 200 chars.",
      "maxLength": 200
    },
    "action_type": {
      "type": "string",
      "description": "Canonical action category — matched against your scope rules. Must match /^[a-z][a-z0-9_.]{0,63}$/. Examples: 'email.send', 'calendar.write', 'payments.refund', 'crm.write'. See docs/action-types.md (session 4 deliverable).",
      "pattern": "^[a-z][a-z0-9_.]{0,63}$"
    },
    "args": {
      "type": "object",
      "description": "The arguments you plan to call your tool with. Stryda hashes a canonical JSON form of this into the attestation so downstream evidence can prove the decision was for these exact inputs. Pass the real values; Stryda redacts sensitive fields before storing.",
      "x-pass-through": true
    },
    "cost_estimate_usd": {
      "type": "number",
      "minimum": 0,
      "maximum": 1000000,
      "description": "Optional. USD cost the agent estimates this action will incur (token cost + SaaS API charge). Used by budget policies."
    },
    "idempotency_key": {
      "type": "string",
      "description": "Optional client-generated idempotency key. If the same (agent, tool, idempotency_key) triple has been checked before and escalated, we replay the outcome instead of re-escalating. Max 128 chars.",
      "maxLength": 128
    }
  }
}
```

### `stryda.check_action` output (inside the MCP `result.structuredContent`)

```typescript
interface CheckActionResult {
  ok: true;                                // always true for successful RPC; denial/escalation are not errors

  decision: "allow" | "deny" | "escalate";
  reason: string;                          // human-readable explanation; safe to surface to end users
  policy_id: string | null;                // the policy that drove the decision, if any
  scope_id: string | null;                 // the authorization scope consulted, if any
  escalation_id: string | null;            // populated when decision === "escalate"
  ledger_entry_id: string;                 // always populated — the audit ledger row id for this decision

  // Attestation fields. In session 1 these are stubbed with fixed values
  // so downstream sessions can code against the shape. Session 2 replaces
  // the stubs with real Ed25519 JWTs.
  attestation: {
    jwt: string;                           // session 1 sets "" (empty). Session 2 sets a real signed JWT.
    jti: string;                           // uuid4, always populated (stored on ledger row)
    signed_at: string;                     // ISO 8601 UTC. Session 1 uses current time.
    expires_at: string;                    // ISO 8601 UTC. Session 1 uses signed_at + 1h.
    algorithm: "EdDSA" | "none";           // session 1 sets "none". Session 2 sets "EdDSA".
    kid: string | null;                    // session 1 sets null. Session 2 sets the JWKS key id.
  };

  // What the agent should do next. Useful for SDK wrappers in session 4.
  //   allow    -> execute the action, then call stryda.record_outcome
  //   deny     -> do not execute; surface `reason` to the end user
  //   escalate -> do not execute; poll approval status or wait for webhook
  next: {
    action: "execute" | "abort" | "wait_for_approval";
    approval_poll_url: string | null;      // set when next.action === "wait_for_approval"
  };
}
```

### `stryda.record_outcome` input

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["attestation_jti", "status"],
  "properties": {
    "attestation_jti": {
      "type": "string",
      "format": "uuid",
      "description": "The `attestation.jti` returned from the prior check_action call. Used to bind this outcome to the authorizing decision."
    },
    "status": {
      "type": "string",
      "enum": ["succeeded", "failed", "skipped"],
      "description": "Did the action actually happen on your host? 'skipped' = you decided not to run after receiving allow (e.g. user cancelled)."
    },
    "duration_ms": {
      "type": "integer",
      "minimum": 0,
      "maximum": 86400000,
      "description": "Wall-clock ms spent executing the action on your side. Optional but recommended."
    },
    "cost_usd": {
      "type": "number",
      "minimum": 0,
      "maximum": 1000000,
      "description": "Actual USD cost incurred. Updates the agent's budget consumption. Optional; defaults to 0."
    },
    "provider_ref": {
      "type": "string",
      "maxLength": 512,
      "description": "Provider-side identifier for the action result (e.g. Gmail message_id, Stripe refund_id). Lets an auditor correlate Stryda's decision with the provider's record."
    },
    "error_message": {
      "type": "string",
      "maxLength": 2000,
      "description": "Populated when status=='failed'. Truncated to 2000 chars before storage."
    }
  }
}
```

### `stryda.record_outcome` output

```typescript
interface RecordOutcomeResult {
  ok: true;
  attestation_jti: string;                 // echoed back
  ledger_entry_id: string;                 // new audit row id
  linked: boolean;                         // true if we found and linked the prior check_action decision; false if the jti was unknown or expired (still recorded as an orphan outcome)
}
```

---

## 5. Audit ledger event shapes

Session 1 writes two NEW audit action types to `audit_logs`. Session 3's
`formatAuditSummary` must handle both for inline rendering. Session 4
documents them.

### `action_decided` (written by check_action)

```
action          = "action_decided"
resource_type   = "mcp_action"
resource_id     = <attestation_jti>
resource_name   = <tool argument from check_action input, truncated to 255>
details         = {
    "decision":        "allow" | "deny" | "escalate",
    "tool":            string,
    "action_type":     string,
    "reason":          string,
    "policy_id":       string | null,
    "scope_id":        string | null,
    "escalation_id":   string | null,
    "args_hash":       "sha256:<hex>",        // canonical JSON of args, hashed
    "cost_estimate":   number | null,
    "attestation_jti": string,                 // same as resource_id; redundant for convenience
    "attestation_exp": string,                 // ISO 8601 — session 2 verifies this matches JWT.exp
    "client_id":       string,                 // mcp client (connection) id
    "source":          "mcp" | "mcp-sse"
}
```

### `action_recorded` (written by record_outcome)

```
action          = "action_recorded"
resource_type   = "mcp_action"
resource_id     = <attestation_jti>           // same resource_id as the matching decided row
resource_name   = <tool from the linked decision, or "unknown" when orphaned>
details         = {
    "status":            "succeeded" | "failed" | "skipped",
    "attestation_jti":   string,
    "linked":            boolean,
    "duration_ms":       number | null,
    "cost_usd":          number,
    "provider_ref":      string | null,
    "error_message":     string | null,        // capped at 2000 chars
    "decision_ledger_id": string | null        // id of the action_decided row we linked to
}
```

Rule for the UI: grouping by `resource_id` joins a decision and its
outcome. Session 3 can render these as a single timeline entry if it
wants; session 1 guarantees the ids match.

---

## 6. CheckAction decision engine

Session 1 reuses `backend/mcp/policy.py :: evaluate()` unchanged. It
already packages `{user, tool_name, action_type, args, db}` and returns a
`PolicyDecision` dataclass (`allow`, `result`, `reason`, `escalation_id`,
`ledger_entry_id`, `details`).

Mapping `PolicyDecision.result` → contract `decision`:

| `result` (engine)     | `decision` (contract) | `next.action`           |
| --------------------- | --------------------- | ----------------------- |
| `"authorized"`        | `"allow"`             | `"execute"`             |
| `"denied"`            | `"deny"`              | `"abort"`               |
| `"escalated"`         | `"escalate"`          | `"wait_for_approval"`   |

Anything else → fail closed: `decision = "deny"`,
`reason = "Unknown decision state: <value>"`.

---

## 7. No-op adapter

The pipeline requires every `ToolDef` to have an `adapter`. Session 1 adds
a `_NoopAdapter` in `backend/mcp/tools/governance.py`:

```python
class _NoopAdapter:
    name = "governance"

    async def execute(self, user, action, args, db):
        # Never called — governance tools handle everything in their own
        # handler and don't delegate to the adapter layer.
        raise RuntimeError("governance tools do not call adapter.execute")
```

Session 4 SDK code should not reference this adapter; it's purely internal
plumbing to satisfy the pipeline's type signature.

---

## 8. JWKS endpoint (session 2)

Session 1 does NOT add the JWKS endpoint. It only sets the attestation
field stubs (see section 4). Session 2 adds:

- `GET /api/.well-known/jwks.json`  → public JWKS
- Replaces `attestation.algorithm = "none"` with `"EdDSA"`
- Replaces `attestation.jwt = ""` with a real signed JWT
- Replaces `attestation.kid = null` with the key id from the signing key

JWT payload claims session 2 must produce (session 1 provides every field
except `iss`, `sub`, `aud` from the audit `details`):

```json
{
  "iss": "stryda.ai",
  "sub": "agent:<mcp_client_id>",
  "aud": "stryda-audit",
  "iat": <unix seconds>,
  "exp": <unix seconds, +3600>,
  "jti": "<same as attestation_jti>",
  "decision": "allow|deny|escalate",
  "action": {
    "tool":         string,
    "action_type":  string,
    "args_hash":    "sha256:<hex>"
  },
  "policy_id":      string | null,
  "scope_id":       string | null,
  "reason":         string
}
```

JWT header must carry `"alg": "EdDSA"` and `"kid": "<key id>"`. Session 2
stores the Ed25519 private key in env var `STRYDA_ATTESTATION_PRIVATE_KEY`
(base64 raw seed, 32 bytes) and publishes the matching public key via
JWKS.

---

## 9. Frontend impact (session 3)

Session 1 leaves the frontend alone. Session 3 changes:

- `SENSITIVE_TOOLS` renamed to `SENSITIVE_ACTION_TYPES` — values change
  from tool names (`comms.send_email`) to action-type strings
  (`email.send`). Agreed canonical list for session 3:
  `["email.send", "slack.send", "calendar.write", "payments.refund", "crm.write"]`
  Anything else session 3 invents is fine; session 1 doesn't validate.
- The "Connect tools" step is deleted. Session 3 reshapes the flow to
  `Register → Scopes → Policies → Done`.
- `CoverageCard` rewritten to list action types + active scopes + active
  policies. Not tool names.
- Paste-in snippets updated to show a `stryda.check_action` call, not a
  `comms.send_email` call.

Session 3 can begin work against this contract immediately. The two tool
names to reference in snippets: `stryda.check_action`, `stryda.record_outcome`.

---

## 10. SDK impact (session 4)

Session 4 SDK wrappers (`packages/stryda-sdk-js/`, `packages/stryda-sdk-python/`)
expose a single high-level function:

```typescript
// JS / TS
async function governed<T>(
  client: StrydaClient,
  params: {
    tool: string;
    action_type: string;
    args: Record<string, unknown>;
    execute: () => Promise<T>;
    cost_estimate_usd?: number;
    idempotency_key?: string;
  }
): Promise<
  | { status: "allowed"; result: T; attestation_jti: string }
  | { status: "denied"; reason: string; attestation_jti: string }
  | { status: "escalated"; approval_poll_url: string | null; attestation_jti: string }
  | { status: "failed"; error: unknown; attestation_jti: string }
>;
```

Internal flow:

1. POST `stryda.check_action` via `tools/call` on `/api/mcp`. Parse
   `CheckActionResult`. Keep `attestation.jti`.
2. If `decision === "deny"` → return `{status:"denied",...}`.
3. If `decision === "escalate"` → return
   `{status:"escalated", approval_poll_url:...}`.
4. If `decision === "allow"` → await `params.execute()`.
   - On success → POST `stryda.record_outcome` with
     `{attestation_jti, status:"succeeded", duration_ms, cost_usd?, provider_ref?}`.
   - On throw → POST `stryda.record_outcome` with
     `{attestation_jti, status:"failed", duration_ms, error_message}` and
     rethrow.

Python SDK mirrors the same shape.

Session 4 attestation verification helper (for customers/auditors):

```typescript
async function verifyAttestation(
  jwt: string,
  options: { jwksUri?: string }  // default "https://stryda.ai/api/.well-known/jwks.json"
): Promise<{ valid: boolean; claims?: AttestationClaims; error?: string }>;
```

Session 4 depends on session 2 being done (needs a real JWT to verify).
Until then session 4 can return
`{valid:false, error:"attestation signing not yet enabled"}` on any token
where `header.alg === "none"`.

---

## 11. Test matrix session 1 owns

These live in `backend/tests/test_governance_tools.py` (new file,
session 1 writes it). They are the acceptance bar for session 1.

1. `stryda.check_action` with a valid allow case returns
   `decision="allow"`, populates `ledger_entry_id`, writes a
   corresponding `action_decided` audit row.
2. `stryda.check_action` with a deny case returns `decision="deny"`,
   still writes the audit row.
3. `stryda.check_action` with `requires_approval`-style policy returns
   `decision="escalate"` with `escalation_id` populated.
4. `stryda.record_outcome` with a known `attestation_jti` writes an
   `action_recorded` row with `linked=true`.
5. `stryda.record_outcome` with an unknown `attestation_jti` writes a row
   with `linked=false`.
6. Registry boot check: `registry.all_tools()` returns exactly 2 names
   (`stryda.check_action`, `stryda.record_outcome`).
7. `assert_tool_schemas_locked_down` passes.

Session 1 does NOT test attestation signature validity — session 2 adds
those tests alongside the JWKS endpoint.

---

## 12. What session 1 explicitly does NOT change

To keep the blast radius bounded, session 1 leaves these alone:

- `backend/mcp/pipeline.py` — unchanged. The pipeline still runs every
  tool through the same validate → idempotency → policy → adapter flow.
  The governance tools use the pipeline; they don't bypass it.
- `backend/mcp/policy.py` — unchanged. Reused verbatim.
- `backend/mcp/audit.py` — unchanged.
- `backend/mcp_server.py` — unchanged. The transport layer already
  dispatches any registered tool.
- `backend/governance_engine.py` — unchanged.
- `backend/routes_agents.py` — unchanged. The Register Agent backend
  endpoint keeps working as-is.
- `backend/integrations_catalog.py` — unchanged. OAuth catalog stays
  because it's still used by the per-user Settings → Integrations page
  (even though we don't push users through OAuth during registration).
- Frontend files — session 3 owns those.

If session 1 ends up needing to touch any of these, this contract gets
updated first and the header flips to reflect it.

---

## 13. Open question for the product owner

`backend/mcp_server.py:25–30` says "The token is the `webhook_secret`
issued on a Claude `PlatformConnection`". That's stale — the S1 rewrite
replaced webhook_secret with argon2-hashed `MCPClientToken` rows. Session
1 corrects that docstring inline. Mentioning here so sessions 2/4 don't
independently fix it and merge-conflict.

---

## 14. Post-S1 module map updates

These modules landed after session 1 closed. They're listed here so the
contract's module list stays current — none of them changes the
session-1 surface, but a reader walking the codebase from this contract
should know they exist.

- `backend/agt_compatibility.py` — **AGT translator surface** (added
  with the AGT-compatibility work). Single-source-of-truth for
  translating Stryda evidence/policy/attestation shapes to and from the
  Microsoft Agent Governance Toolkit's schema, plus the strict-mode
  verifier slice that customers run in CI. Schema version constants
  `AGT_EVIDENCE_SCHEMA` / `AGT_ATTESTATION_SCHEMA` are mirrored from AGT
  by value. Test contract: `backend/tests/test_agt_compatibility.py`
  (round-trip translation, OWASP Agentic Top 10 vectors ASI-01..10).
  The CI-side verifier wrapper is `tools/agt-verify.sh`. See `CLAUDE.md`
  → "AGT compatibility" for the do-not-fork / single-entry-point rules.

- `backend/routes_platform_keys.py` — SDK API key minting (shipped
  2026-04-27). Backs `/developers` in the SPA. Mints `stryda_live_*`
  keys that authenticate against `routes_sdk.py::get_api_user`.

- `backend/routes_auth_device.py` — RFC 8628 device-flow CLI auth
  (shipped 2026-04-27). Backs the `stryda` CLI binary. Five endpoints:
  `/start`, `/poll`, `/info/{user_code}`, `/{user_code}/approve`,
  `/{user_code}/deny`. New `DeviceAuthCode` model + alembic migration
  `0010`. Includes the email-binding defense from the security review.
