# improve_loop — one iteration of agent-driven self-improvement

Boots the local backend, runs the full `claude_suite` agent tester
(four personas + stress + coverage + security invariants), picks the
single highest-leverage improvement visible in the report, writes a
proposal file to `tools/improve_loop/proposals/`, and stops.

**This loop does NOT auto-commit or auto-push.** Human-in-the-loop
for every fix. The loop's job is to surface signal; your job is to
judge the fix.

## Usage

### One-off iteration

```bash
python tools/improve_loop/run.py
```

That will:

1. Start `uvicorn main:app` on port 8000 (pulling
   `ANTHROPIC_API_KEY` + `ENCRYPTION_KEY` from AWS Secrets Manager
   if available; otherwise uses whatever's in your env).
2. Wait for `/api/health` to respond.
3. Run `python tests/claude_suite/run.py` with a fresh temp report
   path.
4. Rank the findings (critical > fail > warn; infra errors skipped).
5. Write `tools/improve_loop/proposals/PROPOSAL_<UTC>.md`
   describing the top finding and what to do about it.
6. Tear the backend down.

### Recurring via `/loop`

Run the skill under `/loop` on an interval:

```
/loop 4h python tools/improve_loop/run.py
```

The loop fires every 4 hours. Each iteration writes one proposal
file. After each iteration, pick up the file, ship the fix
(or decide not to), and let the next iteration measure whether the
scorecard moved.

Typical rhythm:

1. Iteration 1 writes `PROPOSAL_20260424T040000Z.md` pointing at
   (say) the FinanceBot idempotency replay warning.
2. Human reads, ships a fix, commits, pushes.
3. Iteration 2 runs 4h later. If the fix held, rank(0) is a
   different finding — the loop has work to do. If the fix didn't
   hold, rank(0) is the same finding and you find out immediately.

### Reuse an already-running backend

If you already have a backend up (e.g. via `uvicorn main:app` in
another terminal), pass `--reuse-backend`:

```bash
python tools/improve_loop/run.py --reuse-backend
```

### Target a different host

```bash
python tools/improve_loop/run.py --reuse-backend --base-url https://mcp.stryda.ai
```

**Production runs deliberately skip the stress + coverage layers**
(the claude_suite already has `--prod` mode for this). Don't point
the improve-loop at prod unless you understand the implications.

## Ranking

The loop's picker scores findings by severity, skipping harness
infra errors (since those aren't Stryda bugs — the claude_suite's
stress layer emits them when SQLite can't keep up).

| severity | weight |
|----------|--------|
| critical (non-infra) | 0 |
| fail                 | 1 |
| warn                 | 2 |
| info                 | 3 |
| pass                 | 4 |

Rank(0) is the proposed target. If the report has zero non-info
findings, the loop writes a proposal saying "nothing urgent" and
exits 0 — healthy baseline.

## Writing the proposals

Each proposal file is Markdown with this shape:

```
# Improve-loop proposal — <UTC>
- Title, severity, base URL, verdict, counts
## What to do
  (actionable description with persona references)
## Raw finding
  (JSON block for reproduction)
## Reference
  (backend files, prior commits)
## Rules
  (this is a proposal, not a plan of record; loop never commits)
```

The "What to do" section is hand-crafted per finding type so the
proposals are actionable, not dumps. Adding a new finding? Add a
branch to `_proposal_text` in `run.py`.

## Retention

Proposals accumulate in `proposals/`. Keep the last 20 or so — the
signal is in the trend (is rank(0) the same finding week over week?)
more than the absolute count.

## What the loop is NOT

- Not a CI replacement. CI tests tight invariants on every commit.
  The loop measures what an agent notices about the product.
- Not a fuzzer. The claude_suite personas execute scenarios in order;
  they aren't randomising inputs.
- Not a code fixer. Proposals describe fixes, humans write them.
