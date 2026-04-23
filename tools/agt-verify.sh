#!/usr/bin/env bash
#
# agt-verify.sh — CI-runnable AGT strict-mode verification of a Stryda
# compliance export.
#
# Usage:
#   tools/agt-verify.sh <compliance_export.tar.gz>
#
# Exit codes:
#   0  bundle translates to AGT evidence and passes strict verification
#   1  bundle failed verification (missing policy files, identity,
#      audit sink, packages, registered tools, or deny semantics)
#   2  bad input (file missing, not a tarball, caller error)
#
# On success, prints a one-line pass summary to stdout and the full
# structured result as JSON to stderr. On failure, the structured JSON
# is printed to stdout so a CI step can pipe it into an artifact.
#
# This script is the contract buyers run in their CI. It deliberately
# does NOT import from the Stryda backend at request time — it shells
# out to a self-contained Python verifier that only needs the
# ``backend/agt_compatibility.py`` module on ``PYTHONPATH``.
#
# Source: backend/agt_compatibility.py — see NOTICES for license.

set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 <compliance_export.tar.gz>" >&2
  exit 2
fi

EXPORT_PATH="$1"

if [[ ! -f "$EXPORT_PATH" ]]; then
  echo "error: file not found: $EXPORT_PATH" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"

if [[ ! -f "$BACKEND_DIR/agt_compatibility.py" ]]; then
  echo "error: backend/agt_compatibility.py not found at $BACKEND_DIR" >&2
  exit 2
fi

# Run the verification inline. Keeping it here instead of a separate
# Python file means the contract is one file — the whole check is
# reviewable in a single glance.
PYTHONPATH="$BACKEND_DIR" python3 - "$EXPORT_PATH" <<'PYCODE'
import json
import sys
from pathlib import Path

from agt_compatibility import agt_verify_result, to_agt_evidence_bundle

export_path = Path(sys.argv[1])
try:
    export_bytes = export_path.read_bytes()
except OSError as exc:
    print(
        json.dumps({"valid": False, "failures": [f"read error: {exc}"]}, indent=2)
    )
    sys.exit(2)

try:
    bundle = to_agt_evidence_bundle(export_bytes)
except Exception as exc:  # pragma: no cover — surface any translator error
    print(
        json.dumps(
            {
                "valid": False,
                "failures": [f"translation failed: {exc}"],
                "bundle_path": str(export_path),
            },
            indent=2,
        )
    )
    sys.exit(1)

result = agt_verify_result(bundle)
result["bundle_path"] = str(export_path)
result["bundle_bytes"] = len(export_bytes)

if result["valid"]:
    # Pass summary to stdout, full JSON to stderr for pipeline capture.
    print(f"PASS {export_path.name} — AGT evidence v1 strict verification OK")
    print(json.dumps(result, indent=2, sort_keys=True), file=sys.stderr)
    sys.exit(0)

# Failure: structured JSON to stdout so the CI artifact tells a story.
print(json.dumps(result, indent=2, sort_keys=True))
sys.exit(1)
PYCODE
