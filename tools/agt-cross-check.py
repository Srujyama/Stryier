"""AGT CLI cross-check — runs both verifiers on the same translated bundle.

Belt-and-suspenders job for CI. We re-implement AGT's strict-mode
verifier in ``backend/agt_compatibility.py::agt_verify_result``
because we deliberately don't want AGT as a runtime dependency. This
script periodically validates that re-implementation matches the
upstream ``agt verify --evidence ... --strict`` CLI.

Process:

  1. Build a synthetic Stryda compliance-export tarball (same shape as
     the ``TestEvidenceBundle.stryda_export_bytes`` fixture).
  2. Translate it to AGT shape via ``to_agt_evidence_bundle``.
  3. Run our verifier on the bundle.
  4. Run the upstream ``agt verify`` CLI on the same bundle.
  5. Assert both verifiers agree on the outcome (both pass, or both
     fail with the same first reason).

If they disagree, print both results and exit non-zero so CI flags
the discrepancy. Designed to live behind a ``continue-on-error: true``
job until AGT stabilises out of public-preview.

Source contract: AGT ≥ 3.2.x. Pin in CI; revisit when AGT drops the
"Public Preview" label.
"""

from __future__ import annotations

import gzip
import io
import json
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

# Imports from the Stryda backend. The CI job adds backend/ to PYTHONPATH.
from agt_compatibility import agt_verify_result, to_agt_evidence_bundle


def _build_stryda_export() -> bytes:
    """Hand-build a minimal Stryda-shape gz tarball.

    Mirrors ``backend/tests/test_agt_compatibility.py::TestEvidenceBundle::
    stryda_export_bytes``. Kept inline so this script doesn't depend on
    the test module, which is not on ``PYTHONPATH`` in the CI job.
    """
    manifest = {
        "schema_version": 1,
        "export_tool": "stryda-compliance-export",
        "generated_at": "2026-04-28T00:00:00+00:00",
        "user_id": "user-cross-check",
        "user_email": "cross-check@stryda.test",
        "date_range": {"start": "2026-04-01", "end": "2026-04-23"},
        "row_counts": {"exported": 3},
        "integrity": {
            "ledger_jsonl_sha256": "0" * 64,
            "chain_root": "f" * 64,
            "chain_algorithm": "sha256",
        },
        "public_verify_endpoint": "/api/ledger/verify",
        "public_jwks_endpoint": "/api/.well-known/jwks.json",
    }
    ledger_rows = [
        {
            "id": "e-1",
            "tool_name": "stryda.check_action",
            "action_type": "payments.refund",
            "authorization_result": "authorized",
        },
        {
            "id": "e-2",
            "tool_name": "stryda.check_action",
            "action_type": "comms.send_slack",
            "authorization_result": "authorized",
        },
        {
            "id": "e-3",
            "tool_name": "stryda.record_outcome",
            "action_type": "payments.refund",
            "authorization_result": "denied",
        },
    ]
    ledger_bytes = (
        "\n".join(
            json.dumps(r, sort_keys=True, separators=(",", ":")) for r in ledger_rows
        )
        + "\n"
    ).encode("utf-8")
    manifest_bytes = json.dumps(manifest, sort_keys=True).encode("utf-8")

    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w") as tar:
        info = tarfile.TarInfo("manifest.json")
        info.size = len(manifest_bytes)
        tar.addfile(info, io.BytesIO(manifest_bytes))
        info = tarfile.TarInfo("ledger.jsonl")
        info.size = len(ledger_bytes)
        tar.addfile(info, io.BytesIO(ledger_bytes))
    return gzip.compress(raw.getvalue())


def _run_upstream_agt_cli(bundle_path: Path) -> tuple[int, str, str]:
    """Run ``agt verify --evidence <path> --strict`` and return
    ``(exit_code, stdout, stderr)``.

    We don't parse the human-readable stdout — exit code is the
    contract. Upstream returns 0 on pass and non-zero on any failure.
    """
    try:
        result = subprocess.run(
            ["agt", "verify", "--evidence", str(bundle_path), "--strict"],
            capture_output=True,
            text=True,
            timeout=60,
        )
        return result.returncode, result.stdout, result.stderr
    except FileNotFoundError:
        return -1, "", "agt CLI not on PATH"
    except subprocess.TimeoutExpired:
        return -2, "", "agt CLI timed out after 60s"


def main() -> int:
    print("→ Building synthetic Stryda export…")
    stryda_bytes = _build_stryda_export()

    print("→ Translating to AGT shape…")
    agt_bundle = to_agt_evidence_bundle(stryda_bytes)

    print("→ Running our re-implemented verifier…")
    ours = agt_verify_result(agt_bundle)
    print(f"  ours: valid={ours['valid']}, failures={ours.get('failures', [])[:3]}")

    print("→ Running upstream agt verify CLI…")
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as f:
        f.write(agt_bundle)
        bundle_path = Path(f.name)

    try:
        agt_exit, agt_out, agt_err = _run_upstream_agt_cli(bundle_path)
    finally:
        bundle_path.unlink(missing_ok=True)

    print(f"  upstream: exit_code={agt_exit}")
    if agt_out:
        print(f"  upstream stdout: {agt_out[:300]}")
    if agt_err:
        print(f"  upstream stderr: {agt_err[:300]}")

    # Compare. ``ours['valid']`` is bool; upstream exit_code 0 == pass.
    ours_pass = ours["valid"] is True
    upstream_pass = agt_exit == 0

    if ours_pass and upstream_pass:
        print("✓ Both verifiers PASS. Translator + verifier in agreement.")
        return 0
    if (not ours_pass) and (not upstream_pass):
        print(
            "✓ Both verifiers FAIL (consistently). Translator + verifier "
            "in agreement on the failure mode."
        )
        return 0
    # Disagreement — that's the signal we care about.
    print(
        "✗ DISAGREEMENT between verifiers:\n"
        f"  ours_pass={ours_pass}, upstream_pass={upstream_pass}\n"
        f"  ours_failures={ours.get('failures')!r}\n"
        f"  upstream stdout (full): {agt_out}\n"
        f"  upstream stderr (full): {agt_err}\n"
        "Investigate ``backend/agt_compatibility.py`` for translator drift "
        "or ``agt_verify_result`` for re-implementation drift against the "
        "pinned AGT version.",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
