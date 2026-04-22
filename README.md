# Stryda

**MCP-native governance and enforcement for AI agents.**

Stryda is a *control plane*, not a runtime. Agents execute wherever they
already do — Claude Desktop, Cursor, Zapier, n8n, Make, a Python script
on a laptop. Stryda answers two questions about each action:

1. **`stryda.check_action`** — *may this agent take this action right now?*
   → `allow` / `deny` / `escalate`, with a signed Ed25519 JWT attestation.
2. **`stryda.record_outcome`** — *here's what actually happened.*
   → Durable, hash-chained audit row linked back to the prior decision.

Every decision flows through one code path (`backend/mcp/pipeline.py`).
No route calls `governance_engine.evaluate_action` directly. No adapter
runs except through the pipeline. That is what makes the promise
"every agent action is governed" a real property of the system rather
than an aspiration.

## Architecture at a glance

```
Agent (Claude Desktop, Cursor, Zapier, n8n, Make, custom)
    │   Bearer stryda_<Argon2id-hashed>
    ▼
POST /api/mcp                          ← JSON-RPC 2.0 transport
    │
    ▼
mcp/pipeline.run(name, args, CallContext)
    ├─ schema validate (Draft 2020-12, additionalProperties:false)
    ├─ redact + hash input
    ├─ idempotency claim (user_id, key)
    ├─ policy.evaluate  → governance_engine.evaluate_action
    │       hard rules · scope match · cost caps (per-run/daily/monthly)
    │       PII + content filters · approval gates · reputation
    ├─ budget_service.reserve
    ├─ tool.handler(user, args, db, adapter)
    │       → Ed25519 JWT attestation + AccountabilityLedger row
    └─ mcp/audit.record  (dedicated session + JSONL retry queue)
```

For the full diagram + lifecycle, see [`docs/mcp-architecture.md`](docs/mcp-architecture.md).

## The two tools

| Tool | Schema contract | What it does |
|---|---|---|
| `stryda.check_action` | [`backend/mcp/tools/governance.py`](backend/mcp/tools/governance.py) | Evaluate policy for a planned action. Returns `allow / deny / escalate` + a signed Ed25519 JWT the agent can present offline as evidence. |
| `stryda.record_outcome` | [`backend/mcp/tools/governance.py`](backend/mcp/tools/governance.py) | Report the final status of an action Stryda previously authorised. Linked via the attestation `jti` to the original decision. |

That's the whole surface. No SaaS adapters — agents run their own
integrations; Stryda decides and records.

## Ingress

Three HTTP paths lead to the same pipeline:

1. **`POST /api/mcp`** — MCP JSON-RPC, bearer auth (`Argon2id` hashed).
   Claude Desktop / Cursor / any MCP client.
2. **`POST /api/governance/webhook/ingest`** — HMAC-signed HTTP for
   platforms that can't speak MCP (Zapier, Make, n8n Webhook nodes).
   Translates to `stryda.check_action`.
3. **`POST /api/v1/check-action`** / **`/record-outcome`** — SDK shim
   with `x-api-key` auth. The JS SDK at `packages/stryda-sdk-js/`
   consumes this.

All three routes end at `mcp.pipeline.run`. No code path bypasses it.

## Repo layout

```
backend/                   FastAPI + SQLAlchemy + aiosqlite/asyncpg
  main.py                  app entry, router mount, lifespan
  worker.py                background loops (escalation expiry, token
                           warning, audit-retry drain). Holds a Postgres
                           advisory lock so N replicas are safe.
  mcp/                     the MCP governance plane (see docs)
  mcp_server.py            JSON-RPC transport (Streamable HTTP + SSE)
  mcp_auth.py              Argon2id bearer token lookup
  governance_engine.py     scope + policy + cost + hash-chained ledger
  ledger_verify.py         chain-hash + verify
  compliance_checker.py    Colorado SB24-205 / EU AI Act / NIST / ISO
  alembic/                 schema migrations (replaces boot ALTER TABLE)
  routes_*.py              REST surfaces for the React app
  tests/                   pytest suites

src/                       React 19 + Vite + Tailwind + shadcn/ui
  api/authedFetch.ts       canonical HTTP wrapper (token refresh, dedupe)
  api/governance.ts        typed wrappers for every governance endpoint
  components/              layout · ui · governance · approvals · common
  pages/                   22 routed pages (governance-only)
  stores/                  Zustand (auth, theme, loading, error)

docs/                      Architecture + session contracts + OAuth
infra/                     ECS Fargate task definition
marketing/                 Astro site (stryda.ai landing / pricing)
```

## Running locally

```bash
# Backend
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt

# First boot creates schema + runs Alembic migrations
STRYDA_RUN_BACKGROUND_LOOPS=1 python main.py
# STRYDA_RUN_BACKGROUND_LOOPS=1 runs escalation-expiry in-process.
# Production deploys the worker separately: python -m worker

# Frontend
pnpm install
pnpm dev
```

## Hard contracts (`CLAUDE.md`)

Every commit has to preserve:

- `mcp/pipeline.run` is the only caller of `adapter.execute()`.
- Every registered tool schema has `additionalProperties: false`
  (boot-time assertion in `main.py`).
- Ledger writes are durable — never `# noqa: BLE001 — best-effort`.
- `/register-agent` is the canonical onboarding surface.
- MCP tokens are Argon2id-hashed; plaintext is returned once and never
  persisted.
- The attestation signing key is Ed25519; production refuses the
  dev seed.

See [`AUDIT.md`](AUDIT.md) for the full architectural brief that drove
this shape, and [`REBUILD_LOG.md`](REBUILD_LOG.md) for the per-phase
rebuild record.
