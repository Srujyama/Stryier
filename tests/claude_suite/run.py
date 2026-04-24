"""Main entry point. Runs all four layers and emits a single JSON report.

Usage:
    python tests/claude_suite/run.py \
        --base-url http://localhost:8000 \
        --json-report /tmp/stryda-suite.json

The report includes:
  * Executive summary (verdict, counts by severity)
  * Per-layer findings with evidence
  * Persona transcripts (every Claude turn + every backend call)
  * Stress percentiles + error breakdown
  * Coverage matrix of every endpoint hit
  * Raw evidence appendix
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

# Make the suite package importable when run as a script.
_SUITE_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _SUITE_DIR.parent.parent
sys.path.insert(0, str(_REPO_ROOT))

from tests.claude_suite import coverage as cov_mod
from tests.claude_suite import personas as personas_mod
from tests.claude_suite import security as sec_mod
from tests.claude_suite import stress as stress_mod
from tests.claude_suite.harness import (
    Env, Report,
    bootstrap, bootstrap_prod, load_claude_key, print_finding, section,
)

import requests
from anthropic import Anthropic


def _preflight(base_url: str) -> None:
    try:
        r = requests.get(f"{base_url}/api/health", timeout=3)
        r.raise_for_status()
    except Exception as e:
        print(f"ERROR: backend not reachable at {base_url}: {e}", file=sys.stderr)
        print("Start it with: cd backend && uvicorn main:app --reload", file=sys.stderr)
        sys.exit(2)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base-url", default="http://localhost:8000")
    ap.add_argument("--json-report", default="/tmp/stryda-suite.json")
    ap.add_argument("--skip", default="",
                    help="Comma-separated layers to skip (layer1,layer2,layer3,layer4)")
    ap.add_argument("--num-users", type=int, default=2,
                    help="Users to provision (>=2 for isolation tests).")
    ap.add_argument("--prod", action="store_true",
                    help="Prod mode: use --mcp-bearer, skip tests that write to the "
                         "tenant (stress, coverage writes, cross-tenant, revoke).")
    ap.add_argument("--mcp-bearer",
                    help="Bearer token for prod mode.")
    args = ap.parse_args()
    skip = {s.strip() for s in args.skip.split(",") if s.strip()}

    _preflight(args.base_url)

    claude_key = load_claude_key()
    anthropic = Anthropic(api_key=claude_key)

    section("Bootstrap")
    if args.prod:
        if not args.mcp_bearer:
            print("ERROR: --prod requires --mcp-bearer", file=sys.stderr)
            return 2
        # Prod mode auto-skips the stress layer and the coverage layer since
        # both would pollute prod data / trip real rate limits.
        skip.update({"layer2", "layer4"})
        env: Env = bootstrap_prod(args.base_url, args.mcp_bearer)
    else:
        env = bootstrap(args.base_url, num_users=args.num_users)
    print(f"  base_url={env.base_url}")
    print(f"  users={[u.label for u in env.users]}")
    print(f"  jwks_kid={env.jwks_kid}")

    report = Report()
    report.env = {
        "base_url": env.base_url,
        "jwks_kid": env.jwks_kid,
        "num_users": len(env.users),
        "users": [{
            "label": u.label,
            "firebase_uid": u.firebase_uid,
            "mcp_client_id": u.mcp_client_id,
            "scope_id": u.scope_id,
        } for u in env.users],
    }

    try:
        # Run order matters: the stress layer trips rate limits, so it goes
        # LAST. Layer 3 + 4 run before so they aren't poisoned.
        if "layer3" not in skip:
            sec_mod.run_layer3(env, report, prod=args.prod)
        if "layer4" not in skip:
            cov_mod.run_layer4(env, report)
        if "layer1" not in skip:
            personas_mod.run_layer1(anthropic, env, report, prod=args.prod)
        if "layer2" not in skip:
            stress_mod.run_layer2(env, report)
    except KeyboardInterrupt:
        print("\n  (interrupted — writing partial report)")
    except Exception as e:
        import traceback
        import requests as _requests
        traceback.print_exc()
        # Classify: a client-side infra error (timeout, connection refused,
        # DNS) is not a governance invariant — it's a harness or backend
        # availability issue. Reserve "critical" for actual security /
        # governance failures that an invariant assert caught. Network
        # errors still warrant attention; mark them "warn" so the verdict
        # doesn't lie.
        is_infra = isinstance(e, (_requests.RequestException, ConnectionError, TimeoutError))
        report.add(
            "suite",
            "harness",
            "uncaught_exception",
            False,
            detail=str(e),
            evidence={"error_type": type(e).__name__, "infra_error": is_infra},
            severity_on_fail="warn" if is_infra else "critical",
        )

    # ── Summary ────────────────────────────────────────────────────────
    section("Summary")
    counts = report.counts()
    for f in report.findings:
        if f.severity in ("fail", "critical", "warn"):
            print_finding(f)
    print("\n  counts:", dict(sorted(counts.items())))
    print(f"  verdict: {report.to_dict()['summary']['verdict']}")

    # ── Write report ───────────────────────────────────────────────────
    Path(args.json_report).write_text(json.dumps(report.to_dict(), indent=2, default=str))
    print(f"\n  JSON report written to {args.json_report}")
    return 0 if counts.get("critical", 0) == 0 and counts.get("fail", 0) == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
