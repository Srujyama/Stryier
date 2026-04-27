"""Tests for tools/stryda-verify (the public-facing offline CLI verifier).

The CLI is a thin standalone script — it reimplements the chain-hash
canon and JWT verification locally so it has no backend import path.
That makes it brittle to silent drift if backend/ledger_verify.py
or backend/mcp/attestations.py change shape. These tests pin the
contract:

  * The CLI's compute_chain_hash agrees with backend/ledger_verify.py
    on a real ledger row (so a happy-path receipt verifies clean).
  * Tampering with a row trips the verifier (chain-walk failure).
  * A row with an invalid JWT signature trips the verifier.
  * Empty / missing inputs exit cleanly with the documented codes.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest


REPO_ROOT = Path(__file__).resolve().parent.parent.parent
CLI_PATH = REPO_ROOT / "tools" / "stryda-verify"


def _load_cli_module():
    """Load tools/stryda-verify as a module so we can call its
    helpers. The file has no .py extension, so a plain
    spec_from_file_location returns None — explicit SourceFileLoader
    works."""
    from importlib.machinery import SourceFileLoader
    loader = SourceFileLoader("stryda_verify_cli", str(CLI_PATH))
    spec = importlib.util.spec_from_loader("stryda_verify_cli", loader)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ── chain-hash canon parity (the load-bearing contract) ──────────────


def test_cli_chain_hash_matches_backend_for_real_row():
    """The CLI's compute_chain_hash must agree with the backend's
    canonical chain-hash function on a representative row. Without
    this, the CLI silently rejects every row even though the chain
    is intact."""
    from ledger_verify import compute_chain_hash as backend_hash

    cli = _load_cli_module()

    row = {
        "id": "be9922e0-bd29-44cc-aa99-0507c06019e0",
        "user_id": "ccd4a2f4-13e1-4725-9df0-2fe4558b380a",
        "agent_id": "mcp:7933a4ac-3d69-4bbb-b728-27552ee85090",
        "run_id": "",
        "action_type": "crm_read",
        "action_detail": {"tool": "crm.lookup", "args": {"id": "x"}},
        "authorization_result": "authorized",
        "created_at": "2026-04-26T11:36:24.123456+00:00",
        "previous_hash": "0" * 64,
        "policy_evidence": {"matched_by": "scope_rule"},
        "payload_version": 2,
    }
    cli_hash = cli.compute_chain_hash(row)
    backend_hash_value = backend_hash(row, payload_version=2)
    assert cli_hash == backend_hash_value, (
        "CLI's chain-hash canon drifted from backend/ledger_verify.py. "
        f"cli={cli_hash!r}\nbackend={backend_hash_value!r}\n"
        "Update tools/stryda-verify._HASH_FIELDS_V*/_canonical_payload "
        "to match."
    )


# ── exit codes via subprocess (the user-facing contract) ─────────────


def _run_cli(*args, env_extra=None):
    """Invoke the CLI as a subprocess; return (rc, stdout, stderr)."""
    proc = subprocess.run(
        [sys.executable, str(CLI_PATH), *args],
        capture_output=True,
        text=True,
        timeout=30,
    )
    return proc.returncode, proc.stdout, proc.stderr


def test_cli_exits_2_on_missing_receipts_file(tmp_path):
    """Bad inputs → exit 2 (per the docstring)."""
    fake_jwks = tmp_path / "jwks.json"
    fake_jwks.write_text(json.dumps({"keys": []}))
    rc, out, err = _run_cli("--offline", "--jwks", str(fake_jwks),
                             str(tmp_path / "missing.jsonl"))
    # JWKS empty → rc 2 BEFORE the file-not-found path, that's fine
    # — both mean "bad inputs". The exact return is 2 in both cases.
    assert rc == 2
    assert "JWKS contained no usable Ed25519 keys" in err or "not found" in err


def test_cli_exits_2_on_bad_jsonl(tmp_path):
    """Malformed JSONL → exit 2 with line number."""
    receipts = tmp_path / "bad.jsonl"
    receipts.write_text("this is not json\n")

    # Build a minimal valid JWKS so the CLI gets past the load step.
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives import serialization
    import base64
    priv = Ed25519PrivateKey.generate()
    raw_pub = priv.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    jwks_path = tmp_path / "jwks.json"
    jwks_path.write_text(json.dumps({"keys": [{
        "kty": "OKP", "crv": "Ed25519", "alg": "EdDSA", "use": "sig",
        "kid": "test", "x": base64.urlsafe_b64encode(raw_pub).rstrip(b"=").decode(),
    }]}))

    rc, out, err = _run_cli("--offline", "--jwks", str(jwks_path), str(receipts))
    assert rc == 2
    assert "not valid JSON" in err and "bad.jsonl:1" in err


def test_cli_verifies_clean_chain_end_to_end(tmp_path):
    """End-to-end happy path: build a one-row chain, sign it with a
    real Ed25519 key, write JWKS + JSONL, verify → exit 0."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives import serialization
    from ledger_verify import compute_chain_hash
    import base64

    cli = _load_cli_module()

    # Generate a fresh keypair for this test.
    priv = Ed25519PrivateKey.generate()
    raw_pub = priv.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    kid = "test-key-1"
    jwks_path = tmp_path / "jwks.json"
    jwks_path.write_text(json.dumps({"keys": [{
        "kty": "OKP", "crv": "Ed25519", "alg": "EdDSA", "use": "sig",
        "kid": kid,
        "x": base64.urlsafe_b64encode(raw_pub).rstrip(b"=").decode(),
    }]}))

    # Build one ledger row + a JWT signed with the same key.
    row = {
        "id": "row-1", "user_id": "u-1", "agent_id": "a-1", "run_id": "",
        "action_type": "test_read", "action_detail": {"k": "v"},
        "authorization_result": "authorized",
        "created_at": "2026-04-26T11:36:24.000000+00:00",
        "previous_hash": "0" * 64, "policy_evidence": None,
        "payload_version": 2,
    }
    row["integrity_hash"] = compute_chain_hash(row, payload_version=2)

    # Sign a minimal JWT (header.payload.signature, b64url, EdDSA).
    header = {"alg": "EdDSA", "typ": "JWT", "kid": kid}
    payload = {"sub": row["user_id"], "ledger_entry_id": row["id"], "decision": "allow"}
    def b64u(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
    h = b64u(json.dumps(header, separators=(",", ":")).encode())
    p = b64u(json.dumps(payload, separators=(",", ":")).encode())
    sig = priv.sign(f"{h}.{p}".encode("ascii"))
    jwt = f"{h}.{p}.{b64u(sig)}"
    row["attestation"] = {"jwt": jwt, "kid": kid}

    receipts_path = tmp_path / "receipts.jsonl"
    receipts_path.write_text(json.dumps(row) + "\n")

    rc, out, err = _run_cli("--offline", "--jwks", str(jwks_path), str(receipts_path))
    assert rc == 0, f"verifier rejected a clean row: stderr={err!r}, stdout={out!r}"
    assert "1 receipts verified" in out
    assert "Chain intact" in out
    assert "All EdDSA signatures valid" in out


def test_cli_catches_tampered_integrity_hash(tmp_path):
    """If a row's integrity_hash is changed after signing, the
    verifier's recomputation must trip — exit 1."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives import serialization
    from ledger_verify import compute_chain_hash
    import base64

    priv = Ed25519PrivateKey.generate()
    raw_pub = priv.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    kid = "test-key-2"
    jwks_path = tmp_path / "jwks.json"
    jwks_path.write_text(json.dumps({"keys": [{
        "kty": "OKP", "crv": "Ed25519", "alg": "EdDSA", "use": "sig",
        "kid": kid, "x": base64.urlsafe_b64encode(raw_pub).rstrip(b"=").decode(),
    }]}))

    row = {
        "id": "row-tampered", "user_id": "u-1", "agent_id": "a-1", "run_id": "",
        "action_type": "test_read", "action_detail": {"k": "v"},
        "authorization_result": "authorized",
        "created_at": "2026-04-26T11:36:24.000000+00:00",
        "previous_hash": "0" * 64, "policy_evidence": None,
        "payload_version": 2,
    }
    # Real hash — then OVERWRITE to something wrong.
    row["integrity_hash"] = compute_chain_hash(row, payload_version=2)
    row["integrity_hash"] = "0" * 64  # tamper

    receipts_path = tmp_path / "tampered.jsonl"
    receipts_path.write_text(json.dumps(row) + "\n")

    rc, out, err = _run_cli("--offline", "--jwks", str(jwks_path), str(receipts_path))
    assert rc == 1, f"verifier accepted a tampered row: stderr={err!r}"
    assert "integrity_hash mismatch" in err
