# stryda-stress — internal agent-factory for deep stress testing

**Internal developer tool. Not shipped to customers.**

Drives hundreds of governed tool calls per minute through Stryda's real
pipeline using Claude-designed scenarios executed as LangChain / LangGraph
agents (or raw REST for pure-throughput probes). The output is a report
of what broke, what held, and where the edges are — structured for a
human engineer to review before merging a backend change.

## Why this exists

Unit tests are narrow. The existing `tests/claude_suite/` harness exercises
one route at a time. Neither hits the pipeline with realistic concurrency,
idempotency collisions, rate-limit probing, schema drift, or budget
exhaustion at scale. MCP-native customers will. This closes that gap.

## Hard rules

1. **Default target is `http://localhost:8000`.** Prod requires
   `--i-understand-i-am-stress-testing-production` plus a dedicated
   stress-test user the operator created first.
2. **Never holds provider credentials.** Anthropic + Stryda bearer live in
   `.env.stress` (gitignored) or flags. Reports redact both.
3. **Respects the pipeline.** Goes through `stryda.check_action` /
   `stryda.record_outcome`. Does not peek behind the MCP surface.
4. **Rate limits are the product.** 429s are data, not failures.

## Install

```bash
cd tools/stress
pip install -e .[langchain,test]
```

Or, without the LangChain extras (runs `raw_rest` scenarios only):

```bash
pip install -e .
```

## Configure

Create `tools/stress/.env.stress` (gitignored):

```env
ANTHROPIC_API_KEY=sk-ant-...
STRYDA_TEST_BEARER=stryda_mcp_...
STRYDA_TARGET=http://localhost:8000
```

Both API keys can also be passed via CLI flags; flags beat env.

## Run

```bash
# Local, default safe config
python -m stryda_stress run \
  --goals concurrency,policy_edges,idempotency,rate_limits,malformed \
  --scenarios-per-goal 4 \
  --max-calls 2000 \
  --out ./stress-runs/$(date +%Y%m%dT%H%M%S)/

# Regenerate report from an existing run dir
python -m stryda_stress report ./stress-runs/20260423T120000/

# Rerun one recorded scenario deterministically
python -m stryda_stress replay ./stress-runs/20260423T120000/scenario-42/
```

## Output

Each run lands in its own directory:

```
stress-runs/20260423T120000/
├── events.jsonl         one line per pipeline event (redacted)
├── findings.jsonl       one line per finding (CI-consumable)
├── report.md            human summary
├── report.html          with latency chart
├── scenario-<id>/       per-scenario inputs + stdout (for --replay)
└── breakage/            chain or attestation failures (critical)
```

## Goals

- `concurrency` — parallel writers race against each other + the idempotency table.
- `policy_edges` — amounts exactly on the scope tier boundaries ($500, $5000).
- `idempotency` — replay semantics, same-key-different-args collisions.
- `rate_limits` — bursts that probe the per-tenant bucket.
- `malformed` — schema-violating payloads that should 400 at validation.
- `chain_integrity` — verifies the hash chain holds under load.
- `schema_attacks` — extra undeclared fields, deeply nested, oversized.
- `budget_exhaustion` — spend patterns against the daily cap.
- `long_running` — escalations sitting until expiration.

## What this tool does NOT cover

Listed in the generated `report.md` under "Blind spots". Not exhaustive, but
the common ones: multi-user tenant isolation, Redis-down scenarios,
DB-connection-pool exhaustion, cross-region latency, HSM signing outages.
Honesty is MISSION-aligned — if we don't exercise something, we say so.
