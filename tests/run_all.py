#!/usr/bin/env python3
"""
Master test runner — executes all Stryda governance test suites sequentially.

Usage:
  python tests/run_all.py                              # uses anonymous token
  python tests/run_all.py --token YOUR_FIREBASE_TOKEN  # explicit token
  python tests/run_all.py --base-url http://localhost:8080  # local dev

Each suite gets its own fresh anonymous user (separate Firebase auth token)
so tests are fully isolated and idempotent.
"""

import argparse
import subprocess
import sys
import time
from datetime import datetime

def get_token():
    """Get a fresh anonymous Firebase token."""
    result = subprocess.run(
        [sys.executable, "tests/get_token.py"],
        capture_output=True, text=True, timeout=15,
    )
    if result.returncode != 0:
        print(f"Failed to get token: {result.stderr}")
        sys.exit(1)
    return result.stdout.strip()

def run_suite(name, script, base_url, token=None):
    """Run a test suite and return (passed, failed, skipped, elapsed)."""
    tok = token or get_token()
    cmd = [sys.executable, script, "--base-url", base_url, "--token", tok]

    print(f"\n{'#'*70}")
    print(f"  Running: {name}")
    print(f"  Script:  {script}")
    print(f"{'#'*70}\n")

    start = time.time()
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    elapsed = time.time() - start

    # Print full output
    if result.stdout:
        print(result.stdout)
    if result.stderr:
        for line in result.stderr.split('\n'):
            if 'RequestsDependencyWarning' not in line and line.strip():
                print(line)

    # Parse results
    passed = failed = skipped = 0
    for line in result.stdout.split('\n'):
        if 'Passed:' in line:
            try:
                passed = int(line.split('Passed:')[1].strip())
            except (ValueError, IndexError):
                pass
        elif 'Failed:' in line:
            try:
                failed = int(line.split('Failed:')[1].strip())
            except (ValueError, IndexError):
                pass
        elif 'Skipped:' in line:
            try:
                skipped = int(line.split('Skipped:')[1].strip())
            except (ValueError, IndexError):
                pass

    return passed, failed, skipped, elapsed, result.returncode


def main():
    parser = argparse.ArgumentParser(description="Stryda Master Test Runner")
    parser.add_argument("--base-url", default="https://stryda.ai")
    parser.add_argument("--token", help="Reuse token across all suites (not recommended)")
    args = parser.parse_args()

    suites = [
        ("Governance Unit Tests", "tests/test_governance.py"),
        ("E2E Integration Tests", "tests/test_e2e_integrations.py"),
        ("Advanced Tests", "tests/test_advanced.py"),
        ("Deep Governance Tests", "tests/test_deep_governance.py"),
    ]

    print(f"\n{'='*70}")
    print(f"  STRYDA MASTER TEST RUNNER")
    print(f"  Target: {args.base_url}")
    print(f"  Suites: {len(suites)}")
    print(f"  Time:   {datetime.now().isoformat()}")
    print(f"{'='*70}")

    total_start = time.time()
    results = []

    for name, script in suites:
        passed, failed, skipped, elapsed, returncode = run_suite(
            name, script, args.base_url, args.token
        )
        results.append({
            "name": name,
            "passed": passed,
            "failed": failed,
            "skipped": skipped,
            "elapsed": elapsed,
            "returncode": returncode,
        })

    total_elapsed = time.time() - total_start

    # Grand summary
    total_passed = sum(r["passed"] for r in results)
    total_failed = sum(r["failed"] for r in results)
    total_skipped = sum(r["skipped"] for r in results)
    total_tests = total_passed + total_failed + total_skipped

    print(f"\n{'='*70}")
    print(f"  GRAND TOTAL — ALL SUITES")
    print(f"{'='*70}")
    print(f"")
    for r in results:
        status = "✅" if r["failed"] == 0 else "❌"
        print(f"  {status} {r['name']:40s}  {r['passed']:3d} pass  {r['failed']:3d} fail  {r['skipped']:2d} skip  {r['elapsed']:.1f}s")
    print(f"")
    print(f"  {'─'*66}")
    print(f"  {'✅' if total_failed == 0 else '❌'} TOTAL{' ':39s}  {total_passed:3d} pass  {total_failed:3d} fail  {total_skipped:2d} skip  {total_elapsed:.1f}s")
    print(f"{'='*70}")

    if total_failed > 0:
        print(f"\n  ⚠️  {total_failed} test(s) failed across {sum(1 for r in results if r['failed'] > 0)} suite(s)")
    else:
        print(f"\n  🎉 All {total_tests} tests passed across {len(suites)} suites!")

    print()
    sys.exit(1 if total_failed > 0 else 0)


if __name__ == "__main__":
    main()
