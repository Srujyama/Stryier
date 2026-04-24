"""One iteration of the Stryda improvement loop.

Designed to be invoked by ``/loop`` on a periodic interval
(e.g. ``/loop 4h python tools/improve_loop/run.py``). Each invocation
produces a short, actionable PROPOSAL_<timestamp>.md describing the
single highest-leverage improvement visible in the latest agent-tester
report. That's it. The loop does NOT:

  * commit code
  * push to origin
  * self-apply the proposal

Human-in-the-loop is deliberate. The loop from the 2026-04-22–23
overnight run that shipped seven scorecard items made nine commits
with direct human approval between each commit via the `/loop`
runtime. We keep that rhythm.

What one iteration does:

  1. Ensure a backend is reachable at ``--base-url`` (default
     ``http://localhost:8000``). If not, start one and wait for
     ``/api/health`` to respond 200.
  2. Run ``python tests/claude_suite/run.py`` writing its JSON report
     to a per-run temp file.
  3. Parse the report. Choose the single weakest finding by the
     scoring rules below.
  4. Emit ``tools/improve_loop/proposals/PROPOSAL_<UTC>.md``
     describing what to fix and pointing at the evidence.

Scoring (most-to-least urgent):

  * any finding with severity=``critical`` that's NOT an infra error
    (unhandled_exception where ``infra_error`` is True is skipped)
  * any finding with severity=``fail``
  * any finding with severity=``warn``
  * high p95 latency outside the pass/fail matrix
  * (nothing to improve — record that fact and exit 0)

Usage:

    python tools/improve_loop/run.py                       # fresh run
    python tools/improve_loop/run.py --reuse-backend       # assume
                                                            # backend already up
    python tools/improve_loop/run.py --base-url URL
    python tools/improve_loop/run.py --proposal-dir DIR
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import requests

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_PROPOSAL_DIR_DEFAULT = Path(__file__).resolve().parent / "proposals"


@dataclass
class RankedFinding:
    rank: int
    severity: str
    layer: str
    category: str
    name: str
    detail: str
    evidence: dict


def _is_infra_finding(finding: dict) -> bool:
    ev = finding.get("evidence") or {}
    return bool(ev.get("infra_error")) or finding.get("name") == "uncaught_exception" and ev.get("infra_error")


def _rank(findings: list[dict]) -> list[RankedFinding]:
    ordered: list[RankedFinding] = []
    # severity weight — lower numbers go first
    weights = {"critical": 0, "fail": 1, "warn": 2, "info": 3, "pass": 4}
    ranked = sorted(
        (f for f in findings if not (f.get("severity") == "critical" and _is_infra_finding(f))),
        key=lambda f: (weights.get(f.get("severity", "info"), 99), f.get("layer", ""), f.get("name", "")),
    )
    for i, f in enumerate(ranked):
        ordered.append(
            RankedFinding(
                rank=i,
                severity=f.get("severity", "info"),
                layer=f.get("layer", "?"),
                category=f.get("category", "?"),
                name=f.get("name", "?"),
                detail=f.get("detail", ""),
                evidence=f.get("evidence") or {},
            )
        )
    return ordered


def _wait_for_health(base_url: str, timeout: float = 30.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            r = requests.get(f"{base_url}/api/health", timeout=2)
            if r.status_code == 200:
                return True
        except Exception:  # noqa: BLE001 — connection refused is expected during startup
            pass
        time.sleep(1)
    return False


def _start_backend() -> Optional[subprocess.Popen]:
    """Start backend on localhost:8000. Returns the Popen so the
    caller can shut it down. Expects env vars the app needs (auto-
    pulls ANTHROPIC_API_KEY + ENCRYPTION_KEY from AWS Secrets Manager
    if available; otherwise leaves them for the caller to provide).
    """
    env = os.environ.copy()
    # Opportunistic fetch of secrets from AWS for convenience. If the
    # caller has already exported them or AWS isn't available, skip.
    for secret_name, env_name in [
        ("stryda/ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY"),
        ("stryda/ENCRYPTION_KEY", "ENCRYPTION_KEY"),
    ]:
        if env.get(env_name):
            continue
        try:
            got = subprocess.run(
                ["aws", "secretsmanager", "get-secret-value", "--secret-id", secret_name,
                 "--query", "SecretString", "--output", "text"],
                env={**env, "AWS_REGION": "us-east-1"},
                capture_output=True, text=True, timeout=10,
            )
            if got.returncode == 0 and got.stdout.strip():
                env[env_name] = got.stdout.strip()
        except Exception:  # noqa: BLE001 — best-effort
            pass

    env.setdefault("JWT_SECRET", "improve-loop-secret")
    env.setdefault("DATABASE_URL", "sqlite+aiosqlite:///./stryda.db")
    env.setdefault("PYTHONUNBUFFERED", "1")

    proc = subprocess.Popen(
        ["uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8000", "--log-level", "warning"],
        cwd=_REPO_ROOT / "backend",
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return proc


def _run_suite(base_url: str, report_path: Path) -> bool:
    """Run claude_suite. Returns True if the harness itself completed
    (regardless of its verdict — a FAIL or CRITICAL run is useful
    signal for a proposal). Returns False if we couldn't even start."""
    try:
        result = subprocess.run(
            [
                sys.executable,
                str(_REPO_ROOT / "tests" / "claude_suite" / "run.py"),
                "--base-url", base_url,
                "--json-report", str(report_path),
                # Full run — every layer contributes signal.
            ],
            cwd=_REPO_ROOT,
            timeout=1200,  # 20 min ceiling per iteration
        )
        return result.returncode in (0, 1)
    except subprocess.TimeoutExpired:
        return False


def _proposal_text(
    report: dict, ranked: list[RankedFinding], run_stamp: str, base_url: str
) -> str:
    if not ranked:
        body = (
            "The agent tester run produced no non-infra findings worth a "
            "targeted improvement. Either everything that can pass, "
            "passes — or the harness's infra bucket is hiding a real "
            "signal. Check the raw report before declaring victory."
        )
        return _format_proposal(
            title="Nothing urgent",
            severity="info",
            body=body,
            run_stamp=run_stamp,
            report_summary=report.get("summary", {}),
            base_url=base_url,
            references=[],
        )

    top = ranked[0]
    references = []

    # Rewrite the summary into something actionable depending on the finding shape.
    if top.name == "idempotent_recheck_after_approval_returns_allow":
        body = (
            "FinanceBot's idempotency-replay invariant is flagging. "
            "This test asserts that a check_action with the same "
            "idempotency_key after a human approval returns `allow`. "
            "If it's warning, either the replay code path has "
            "regressed or the fingerprint binding is rejecting a "
            "legitimate retry.\n\n"
            "**Next steps:**\n"
            "- Inspect the persona transcript for FinanceBot to see "
            "what args the second check_action used.\n"
            "- If sensitive fields legitimately differ, the taxonomy "
            "in `_SENSITIVE_FIELDS_BY_ACTION` may need another entry.\n"
            "- If the escalation approval never committed, look for a "
            "`database is locked` in the backend log during the "
            "approve step."
        )
        references.extend([
            "`backend/mcp/tools/governance.py::_replay_prior_decision`",
            "`backend/mcp/tools/governance.py::_sensitive_fingerprint`",
            "`backend/tests/test_approval_fingerprint.py`",
        ])
    elif top.name == "no_5xx" and top.layer == "layer2":
        sd = top.evidence.get("status_distribution") or {}
        body = (
            f"Stress layer recorded HTTP 5xx responses: "
            f"`{json.dumps(sd)}`. This is the exact class of bug "
            f"CLAUDE.md rule 4 flags — 500s without a server log line "
            f"are unacceptable. Check `backend/main.py`'s catch-all "
            f"exception handler output and find the root route.\n\n"
            "**Next steps:**\n"
            "- `grep unhandled_exception /tmp/backend*.log` for the "
            "traceback.\n"
            "- If it's SQLite contention, the fix pattern is "
            "fire-and-forget telemetry writes (see the `last_used_at` "
            "change in commit 61fdd1f).\n"
            "- If it's a pipeline-level exception, add an explicit "
            "catch in `_dispatch`."
        )
        references.extend([
            "`backend/main.py` (catch-all exception handler)",
            "`backend/mcp_server.py::_dispatch`",
            "commit 61fdd1f (prior SQLite contention fix for reference)",
        ])
    elif "approval_scope_violation" in top.detail:
        body = (
            "An approval fingerprint mismatch fired where the test "
            "expected a clean replay. Either the taxonomy is too "
            "broad (a field we consider sensitive is actually "
            "non-deterministic) or the retry legitimately changed "
            "something that deserves a fresh approval.\n\n"
            "**Next steps:**\n"
            "- Inspect the args on both `check_action` calls.\n"
            "- If a field like `request_id` is being included in "
            "`_SENSITIVE_FIELDS_BY_ACTION`, remove it."
        )
        references.extend([
            "`backend/mcp/tools/governance.py::_SENSITIVE_FIELDS_BY_ACTION`",
        ])
    elif top.name in ("p95_under_2s", "success_rate_excluding_ratelimit_above_98pct"):
        sd = top.evidence.get("status_distribution") or {}
        lat = top.evidence.get("latency_successful_only_ms") or {}
        body = (
            f"Throughput assertion failed. Status distribution "
            f"`{json.dumps(sd)}`, p95={lat.get('p95_ms')}ms, "
            f"p99={lat.get('p99_ms')}ms. No 5xx — this is pure latency "
            "or timeout pressure.\n\n"
            "**Most likely cause on local dev:** SQLite's single-writer "
            "lock serialises concurrent writes, so p50/p95 balloon "
            "under the 80-at-8-workers stress. Production uses Postgres "
            "and won't see this shape.\n\n"
            "**Next steps:**\n"
            "- Confirm DATABASE_URL is SQLite on the test target "
            "(`echo $DATABASE_URL`).\n"
            "- If yes, this is a harness-on-SQLite limitation, not a "
            "Stryda regression. Either: adjust the stress concurrency "
            "bar for SQLite targets, or run the suite against Postgres "
            "dev.\n"
            "- If DATABASE_URL is Postgres and p95 is still > 2s, that "
            "IS a real regression — profile `/api/mcp` tools/call."
        )
        references.extend([
            "`tests/claude_suite/stress.py::_stress_throughput`",
            "commit 61fdd1f (prior SQLite contention fix)",
            "FOLLOWUPS.md (SQLite harness caveat)",
        ])
    else:
        body = (
            f"The claude_suite flagged `{top.layer}/{top.category}/"
            f"{top.name}` at severity `{top.severity}`. Evidence:\n\n"
            f"```\n{json.dumps(top.evidence, indent=2, default=str)}\n```\n\n"
            "**Next steps:** read the raw report at "
            f"`{_REPO_ROOT / 'tools' / 'improve_loop' / 'proposals'}` "
            "for the full context, and cross-reference the persona "
            "transcript if the layer is `layer1`."
        )

    return _format_proposal(
        title=f"{top.layer} {top.category} — {top.name}",
        severity=top.severity,
        body=body,
        run_stamp=run_stamp,
        report_summary=report.get("summary", {}),
        base_url=base_url,
        references=references,
        top_finding=top,
    )


def _format_proposal(
    *,
    title: str,
    severity: str,
    body: str,
    run_stamp: str,
    report_summary: dict,
    base_url: str,
    references: list[str],
    top_finding: Optional[RankedFinding] = None,
) -> str:
    lines = [
        f"# Improve-loop proposal — {run_stamp}",
        "",
        f"- **Title:** {title}",
        f"- **Severity:** `{severity}`",
        f"- **Base URL tested:** {base_url}",
        f"- **Verdict this run:** {report_summary.get('verdict', 'unknown')}",
        f"- **Counts:** {json.dumps(report_summary.get('by_severity', {}))}",
        "",
        "## What to do",
        "",
        body,
        "",
    ]
    if top_finding is not None:
        lines.extend([
            "## Raw finding",
            "",
            "```json",
            json.dumps(
                {
                    "layer": top_finding.layer,
                    "category": top_finding.category,
                    "name": top_finding.name,
                    "severity": top_finding.severity,
                    "detail": top_finding.detail,
                    "evidence": top_finding.evidence,
                },
                indent=2,
                default=str,
            ),
            "```",
            "",
        ])
    if references:
        lines.extend([
            "## Reference",
            "",
            *[f"- {r}" for r in references],
            "",
        ])
    lines.extend([
        "## Rules",
        "",
        "- This is a proposal, not a plan of record. A human decides "
        "whether to ship it.",
        "- The loop does NOT commit code. Each iteration writes a "
        "file at `tools/improve_loop/proposals/` and stops.",
        "- If you ship the fix, the next iteration's rank(0) should "
        "move to a different finding. If it doesn't, the fix didn't "
        "hold.",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base-url", default="http://localhost:8000")
    ap.add_argument("--reuse-backend", action="store_true",
                    help="Assume a backend is already running at --base-url; don't start one.")
    ap.add_argument(
        "--proposal-dir",
        default=str(_PROPOSAL_DIR_DEFAULT),
        help="Where to write PROPOSAL_<UTC>.md. Default: tools/improve_loop/proposals/",
    )
    args = ap.parse_args()

    proposal_dir = Path(args.proposal_dir)
    proposal_dir.mkdir(parents=True, exist_ok=True)
    run_stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    report_path = Path("/tmp") / f"improve-loop-{run_stamp}.json"
    proposal_path = proposal_dir / f"PROPOSAL_{run_stamp}.md"

    backend: Optional[subprocess.Popen] = None
    try:
        if not args.reuse_backend:
            print(f"[improve-loop] starting backend at {args.base_url}")
            backend = _start_backend()
            if not _wait_for_health(args.base_url):
                print("[improve-loop] backend did not become healthy in 30s; aborting")
                return 2

        print(f"[improve-loop] running claude_suite — report → {report_path}")
        ok = _run_suite(args.base_url, report_path)
        if not ok:
            print("[improve-loop] claude_suite did not complete; aborting")
            return 2

        report = json.loads(report_path.read_text())
        ranked = _rank(report.get("findings", []))
        text = _proposal_text(report, ranked, run_stamp, args.base_url)
        proposal_path.write_text(text)
        print(f"[improve-loop] wrote {proposal_path}")
        print(f"[improve-loop] verdict: {report.get('summary', {}).get('verdict')}")
        return 0
    finally:
        if backend is not None:
            try:
                backend.send_signal(signal.SIGTERM)
                backend.wait(timeout=10)
            except Exception:
                try:
                    backend.kill()
                except Exception:  # noqa: BLE001 — best-effort shutdown
                    pass


if __name__ == "__main__":
    sys.exit(main())
