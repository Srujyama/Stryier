#!/usr/bin/env bash
#
# audit-replay.sh — Offline forensics replay of a Stryda accountability
# ledger export. Re-derives every governance decision from the matched-
# rule evidence stored on each row (PLAN #1) and reports divergences,
# tampering, and chain-integrity breaks.
#
# Usage:
#   tools/audit-replay.sh <ledger.jsonl|ledger.json>
#   tools/audit-replay.sh <ledger.jsonl> --json
#
# Input is either:
#   * JSONL — one ledger row per line (the shape /api/governance/ledger
#     emits via _entry_to_dict),
#   * JSON  — a single array of row objects.
#
# Exit codes:
#   0  every replayable row matched its historical decision AND the
#      previous_hash chain verified
#   1  at least one row diverged, was tampered, or the chain broke
#   2  bad input (file missing, malformed JSON, caller error)
#
# Output:
#   default          human-readable summary on stdout, exit code only
#   --json           machine-readable report on stdout (CI-friendly)
#   --quiet          suppress human summary (use with --json in pipes)
#
# Like agt-verify.sh, this script is the contract buyers run in CI.
# It deliberately does NOT import the FastAPI/SQLAlchemy stack — only
# ``backend/ledger_replay.py`` (pure Python) is on the path. A
# customer with python3 can run it offline against a downloaded
# export.
#
# Source: backend/ledger_replay.py — see PLAN.md Phase 2 #7.

set -euo pipefail

INPUT_PATH=""
EMIT_JSON=0
QUIET=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --json)
      EMIT_JSON=1
      shift
      ;;
    --quiet)
      QUIET=1
      shift
      ;;
    -h|--help)
      sed -n '1,30p' "$0" | sed 's/^# \{0,1\}//' >&2
      exit 0
      ;;
    -*)
      echo "error: unknown flag: $1" >&2
      exit 2
      ;;
    *)
      if [[ -n "$INPUT_PATH" ]]; then
        echo "error: only one input file may be supplied" >&2
        exit 2
      fi
      INPUT_PATH="$1"
      shift
      ;;
  esac
done

if [[ -z "$INPUT_PATH" ]]; then
  echo "usage: $0 <ledger.jsonl|ledger.json> [--json] [--quiet]" >&2
  exit 2
fi

if [[ ! -f "$INPUT_PATH" ]]; then
  echo "error: file not found: $INPUT_PATH" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"

if [[ ! -f "$BACKEND_DIR/ledger_replay.py" ]]; then
  echo "error: backend/ledger_replay.py not found at $BACKEND_DIR" >&2
  exit 2
fi

# Inline Python keeps the contract reviewable in one file, matching
# agt-verify.sh. The verifier only imports ledger_replay (pure
# Python), so a customer running this offline doesn't need the
# backend's transitive deps installed.
PYTHONPATH="$BACKEND_DIR" python3 - "$INPUT_PATH" "$EMIT_JSON" "$QUIET" <<'PYCODE'
import json
import sys
from pathlib import Path

from ledger_replay import (
    load_rows,
    replay_export,
    to_human_report,
    to_json_report,
)

input_path = Path(sys.argv[1])
emit_json = sys.argv[2] == "1"
quiet = sys.argv[3] == "1"

try:
    text = input_path.read_text(encoding="utf-8")
except OSError as exc:
    print(f"error: read failed: {exc}", file=sys.stderr)
    sys.exit(2)

try:
    rows = load_rows(text)
except (ValueError, json.JSONDecodeError) as exc:
    print(f"error: parse failed: {exc}", file=sys.stderr)
    sys.exit(2)

if not rows:
    # Empty export is not a failure — a fresh account has nothing to
    # replay. Match the empty-state contract documented in CLAUDE.md.
    if emit_json:
        print(json.dumps({
            "report_version": "1.0",
            "rows_total": 0,
            "all_pass": True,
        }, indent=2, sort_keys=True))
    elif not quiet:
        print(f"AUDIT-REPLAY: 0 rows in {input_path.name} — nothing to replay.")
    sys.exit(0)

report = replay_export(rows, check_chain=True)

if emit_json:
    print(json.dumps(to_json_report(report, export_label=input_path.name),
                     indent=2, sort_keys=True))
elif not quiet:
    print(to_human_report(report, export_label=input_path.name))

sys.exit(0 if report.all_pass else 1)
PYCODE
