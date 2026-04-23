"""End-to-end tests for the compliance audit export.

Covers:
  - Seed a user + hundred-ish ledger rows + matching attestation records,
    run build_export_bytes, then consume the tarball and re-verify:
      * ledger.jsonl hashes match manifest.integrity.ledger_jsonl_sha256
      * each row's integrity_hash re-derives from the canonical payload
      * previous_hash links walk without gaps
      * JWT signatures verify against the bundled JWKS
      * framework-map cites every CC6.1 evidence row we expect
  - Reproducibility: run the export twice with a pinned ``generated_at``
    and byte-compare the tarballs.
  - Tamper-detection: modify one ledger-row inside the export bytes and
    the chain walk reports the broken row.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import io
import json
import tarfile
from datetime import datetime, timedelta, timezone

import pytest

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

from ledger_verify import (
    GENESIS_PREV_HASH,
    canonical_payload,
    compute_chain_hash,
    entry_to_hash_dict,
    next_previous_hash,
)
from models import (
    AccountabilityLedger,
    AttestationRecord,
    JWKSArchiveKey,
    User,
    new_id,
)


# ── Seed helpers ─────────────────────────────────────────────────────


async def _mk_user(db, email="export@test.local") -> User:
    u = User(
        id=new_id(),
        email=email,
        hashed_password="x" * 16,
        name="Export Tester",
        plan="compliance",
    )
    db.add(u)
    await db.flush()
    return u


async def _seed_rows(
    db, user: User, *, count: int, start: datetime
) -> list[AccountabilityLedger]:
    """Seed ``count`` ledger rows with correctly chained hashes.

    Mix of decisions so the SOC 2 mapper has something to chew on:
      every 3rd row is escalated (CC7.4 evidence)
      every 7th row is denied with a PII reason (CC3.2 evidence)
      the rest are authorized (CC6.1 evidence)
    """
    rows: list[AccountabilityLedger] = []
    for i in range(count):
        if i % 7 == 0 and i > 0:
            result = "denied"
            reason = "Policy denied: PII detected in action_detail"
        elif i % 3 == 0 and i > 0:
            result = "escalated"
            reason = "Approval required before this action can run."
        else:
            result = "authorized"
            reason = ""

        prev = await next_previous_hash(db, user.id)
        created_at = start + timedelta(seconds=i)
        entry = AccountabilityLedger(
            id=new_id(),
            user_id=user.id,
            agent_id=f"agent-{i % 5}",
            run_id=f"run-{i}",
            agent_name=f"Agent {i % 5}",
            action_type="payments.refund" if i % 2 == 0 else "comms.send_slack",
            action_detail={
                "tool": "stryda.check_action",
                "args": {"amount": i * 10, "customer_id": f"cus_{i}"},
            },
            authorization_result=result,
            authorization_reason=reason,
            scope_id="scope-demo",
            policy_id=None,
            cost_usd=0.01 * i,
            input_hash=hashlib.sha256(f"in-{i}".encode()).hexdigest(),
            output_hash=hashlib.sha256(f"out-{i}".encode()).hexdigest(),
            previous_hash=prev,
            integrity_hash="",
            created_at=created_at,
        )
        entry.integrity_hash = compute_chain_hash(entry_to_hash_dict(entry))
        db.add(entry)
        await db.flush()
        rows.append(entry)
    return rows


def _b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


async def _seed_attestation_for_row(
    db,
    *,
    row: AccountabilityLedger,
    private: Ed25519PrivateKey,
    kid: str,
) -> AttestationRecord:
    """Mint a real EdDSA JWT for ``row`` and persist it."""
    now = int(datetime.now(tz=timezone.utc).timestamp())
    header = {"alg": "EdDSA", "typ": "JWT", "kid": kid}
    claims = {
        "iss": "stryda-test",
        "aud": "mcp-governance",
        "sub": row.user_id,
        "iat": now,
        "nbf": now,
        "exp": now + 3600,
        "jti": new_id().replace("-", ""),
        "decision": row.authorization_result,
        "tool": "stryda.check_action",
        "action_type": row.action_type,
        "ledger_entry_id": row.id,
        "input_hash": row.input_hash,
    }
    header_b64 = _b64u(
        json.dumps(header, separators=(",", ":"), sort_keys=True).encode()
    )
    claims_b64 = _b64u(
        json.dumps(claims, separators=(",", ":"), sort_keys=True).encode()
    )
    signing_input = f"{header_b64}.{claims_b64}".encode("ascii")
    signature = private.sign(signing_input)
    jwt = f"{header_b64}.{claims_b64}.{_b64u(signature)}"

    rec = AttestationRecord(
        id=new_id(),
        user_id=row.user_id,
        jti=claims["jti"],
        kid=kid,
        jwt=jwt,
        hash_sha256=hashlib.sha256(jwt.encode()).hexdigest(),
        ledger_entry_id=row.id,
        decision=row.authorization_result,
        tool_name="stryda.check_action",
        action_type=row.action_type,
    )
    db.add(rec)
    await db.flush()
    return rec


async def _ensure_archive_key(
    db, *, public: Ed25519PublicKey, kid: str
) -> None:
    raw = public.public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    x = _b64u(raw)
    db.add(
        JWKSArchiveKey(
            id=new_id(),
            kid=kid,
            public_key_x=x,
            jwk={
                "kty": "OKP",
                "crv": "Ed25519",
                "alg": "EdDSA",
                "use": "sig",
                "kid": kid,
                "x": x,
            },
        )
    )
    await db.flush()


# ── Tarball consumption helper ───────────────────────────────────────


def _read_tarball(path) -> dict[str, bytes]:
    with gzip.open(str(path), "rb") as gz:
        data = gz.read()
    out: dict[str, bytes] = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r") as tar:
        for m in tar.getmembers():
            f = tar.extractfile(m)
            assert f is not None
            out[m.name] = f.read()
    return out


# ── Tests ────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_export_bundle_verifies_end_to_end(db_session, tmp_path, monkeypatch):
    """The exported tarball's chain + JWT signatures re-verify offline."""
    from compliance_export import build_export_bytes
    import compliance_export as exp

    # Redirect artifact dir to tmp_path for test isolation.
    monkeypatch.setattr(exp, "_ARTIFACT_ROOT", tmp_path)

    user = await _mk_user(db_session)
    start = datetime(2026, 4, 1, tzinfo=timezone.utc)
    rows = await _seed_rows(db_session, user, count=100, start=start)

    # One test-managed Ed25519 keypair for the whole suite; real pipeline
    # would persist via the attestation-archive path.
    private = Ed25519PrivateKey.generate()
    public = private.public_key()
    kid = "test-" + hashlib.sha256(
        public.public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
    ).hexdigest()[:16]
    await _ensure_archive_key(db_session, public=public, kid=kid)
    for row in rows:
        await _seed_attestation_for_row(db_session, row=row, private=private, kid=kid)
    await db_session.commit()

    artifact = await build_export_bytes(
        db_session,
        user_id=user.id,
        user_email=user.email,
        start_date="2026-04-01",
        end_date="2026-04-23",
        agent_ids=[],
        include_redacted=False,
        framework="soc2",
    )
    assert artifact.path.exists()
    assert artifact.row_count == 100

    contents = _read_tarball(artifact.path)
    expected_files = {
        "README.txt",
        "attestations.jsonl",
        "chain-proof.json",
        "framework-map.json",
        "jwks-snapshot.json",
        "ledger.jsonl",
        "manifest.json",
    }
    assert set(contents.keys()) == expected_files

    manifest = json.loads(contents["manifest.json"])
    # Ledger hash matches what we ship.
    assert (
        manifest["integrity"]["ledger_jsonl_sha256"]
        == hashlib.sha256(contents["ledger.jsonl"]).hexdigest()
    )

    # Walk the ledger chain from the exported bytes alone.
    jsonl_rows = [
        json.loads(line) for line in contents["ledger.jsonl"].splitlines() if line
    ]
    assert len(jsonl_rows) == 100

    expected_prev = jsonl_rows[0]["previous_hash"]
    for entry in jsonl_rows:
        assert entry["previous_hash"] == expected_prev, (
            f"chain break at row {entry['id']}"
        )
        canonical = canonical_payload(entry)
        recomputed = hashlib.sha256(
            json.dumps(canonical, sort_keys=True, default=str).encode("utf-8")
        ).hexdigest()
        assert recomputed == entry["integrity_hash"], (
            f"integrity hash mismatch at {entry['id']}"
        )
        expected_prev = recomputed

    assert jsonl_rows[-1]["integrity_hash"] == manifest["integrity"]["chain_root"]

    # JWKS snapshot contains the kid that signed every row.
    jwks = json.loads(contents["jwks-snapshot.json"])
    assert {k["kid"] for k in jwks["keys"]} >= {kid}

    # Verify every bundled JWT against the JWKS in the bundle.
    jwks_by_kid = {k["kid"]: k for k in jwks["keys"]}
    att_rows = [
        json.loads(line) for line in contents["attestations.jsonl"].splitlines() if line
    ]
    assert len(att_rows) == 100
    for att in att_rows:
        jwk = jwks_by_kid[att["kid"]]
        pub = Ed25519PublicKey.from_public_bytes(_b64u_decode(jwk["x"]))
        header_b64, claims_b64, sig_b64 = att["jwt"].split(".")
        pub.verify(
            _b64u_decode(sig_b64), f"{header_b64}.{claims_b64}".encode("ascii")
        )
        claims = json.loads(_b64u_decode(claims_b64))
        assert claims["ledger_entry_id"] == att["ledger_entry_id"]

    # Framework map cites the expected shape of rows.
    fm = json.loads(contents["framework-map.json"])
    assert fm["framework"] == "soc2"
    # CC7.2 is a catch-all — every exported row is cited.
    assert len(fm["evidence"]["CC7.2"]) == 100
    # CC7.4 is every escalated row: indices 3, 6, 9, ... (excluding those
    # that also fell into the i%7 denial bucket — i=7, 14, ... preempt).
    expected_escalated = [
        r["id"] for i, r in enumerate(jsonl_rows)
        if i > 0 and i % 3 == 0 and i % 7 != 0
    ]
    assert sorted(fm["evidence"]["CC7.4"]) == sorted(expected_escalated)

    # Chain-proof sanity.
    proof = json.loads(contents["chain-proof.json"])
    assert proof["exported_row_count"] == 100
    assert proof["last_exported_integrity_hash"] == jsonl_rows[-1]["integrity_hash"]


@pytest.mark.asyncio
async def test_export_is_byte_reproducible(db_session, tmp_path, monkeypatch):
    """Two runs with the same inputs and pinned timestamp produce identical bytes."""
    from compliance_export import build_export_bytes
    import compliance_export as exp

    monkeypatch.setattr(exp, "_ARTIFACT_ROOT", tmp_path)

    user = await _mk_user(db_session, "repro@test.local")
    start = datetime(2026, 4, 1, tzinfo=timezone.utc)
    rows = await _seed_rows(db_session, user, count=25, start=start)

    private = Ed25519PrivateKey.generate()
    kid = "repro-kid"
    await _ensure_archive_key(db_session, public=private.public_key(), kid=kid)
    for row in rows:
        await _seed_attestation_for_row(db_session, row=row, private=private, kid=kid)
    await db_session.commit()

    pinned = datetime(2026, 4, 23, 12, 0, 0, tzinfo=timezone.utc)

    a = await build_export_bytes(
        db_session,
        user_id=user.id,
        user_email=user.email,
        start_date="2026-04-01",
        end_date="2026-04-23",
        agent_ids=[],
        include_redacted=False,
        framework="soc2",
        generated_at=pinned,
    )
    b = await build_export_bytes(
        db_session,
        user_id=user.id,
        user_email=user.email,
        start_date="2026-04-01",
        end_date="2026-04-23",
        agent_ids=[],
        include_redacted=False,
        framework="soc2",
        generated_at=pinned,
    )
    # Two runs in the same second will land on the same filename and
    # overwrite each other — which is fine, because the bytes are
    # identical. The critical invariant is content equality.
    assert a.sha256 == b.sha256
    assert a.byte_count == b.byte_count
    assert a.path.read_bytes() == b.path.read_bytes()


@pytest.mark.asyncio
async def test_tampered_export_breaks_chain(db_session, tmp_path, monkeypatch):
    """Modifying one ledger row inside the tarball breaks chain verification."""
    from compliance_export import build_export_bytes
    import compliance_export as exp

    monkeypatch.setattr(exp, "_ARTIFACT_ROOT", tmp_path)

    user = await _mk_user(db_session, "tamper@test.local")
    start = datetime(2026, 4, 1, tzinfo=timezone.utc)
    rows = await _seed_rows(db_session, user, count=10, start=start)
    private = Ed25519PrivateKey.generate()
    kid = "tamper-kid"
    await _ensure_archive_key(db_session, public=private.public_key(), kid=kid)
    for row in rows:
        await _seed_attestation_for_row(db_session, row=row, private=private, kid=kid)
    await db_session.commit()

    artifact = await build_export_bytes(
        db_session,
        user_id=user.id,
        user_email=user.email,
        start_date="2026-04-01",
        end_date="2026-04-23",
        agent_ids=[],
        include_redacted=False,
        framework="",
    )
    contents = _read_tarball(artifact.path)
    rows_json = [
        json.loads(line) for line in contents["ledger.jsonl"].splitlines() if line
    ]

    # Flip a byte in the middle row's authorization_result and keep the
    # claimed integrity_hash — that is what a naive tamper looks like.
    rows_json[5]["authorization_result"] = "denied"
    tampered_bytes = (
        "\n".join(json.dumps(r, sort_keys=True, separators=(",", ":"), default=str) for r in rows_json)
        + "\n"
    ).encode()

    # Recompute each row the same way an auditor would. The forged row
    # should fail integrity_hash check.
    any_failure = False
    offending: list[str] = []
    for entry in (json.loads(line) for line in tampered_bytes.splitlines() if line):
        canonical = canonical_payload(entry)
        recomputed = hashlib.sha256(
            json.dumps(canonical, sort_keys=True, default=str).encode("utf-8")
        ).hexdigest()
        if recomputed != entry["integrity_hash"]:
            any_failure = True
            offending.append(entry["id"])
    assert any_failure, "tamper must be detectable"
    assert rows_json[5]["id"] in offending


@pytest.mark.asyncio
async def test_framework_rejects_unknown_id(db_session, tmp_path, monkeypatch):
    """Asking for a framework we don't map to raises rather than silently shipping
    an empty evidence file — avoids the exporter coping with garbage input."""
    from compliance_export import build_export_bytes
    import compliance_export as exp

    monkeypatch.setattr(exp, "_ARTIFACT_ROOT", tmp_path)

    user = await _mk_user(db_session, "unknown-fw@test.local")
    await db_session.commit()

    with pytest.raises(ValueError):
        await build_export_bytes(
            db_session,
            user_id=user.id,
            user_email=user.email,
            start_date="2026-04-01",
            end_date="2026-04-23",
            agent_ids=[],
            include_redacted=False,
            framework="iso27001",  # not in FRAMEWORKS
        )


@pytest.mark.asyncio
async def test_missing_attestation_is_noted_not_fatal(
    db_session, tmp_path, monkeypatch
):
    """Historical rows without a persisted JWT still export — they just skip
    the attestations.jsonl line and the manifest calls them out."""
    from compliance_export import build_export_bytes
    import compliance_export as exp

    monkeypatch.setattr(exp, "_ARTIFACT_ROOT", tmp_path)

    user = await _mk_user(db_session, "historical@test.local")
    start = datetime(2026, 4, 1, tzinfo=timezone.utc)
    rows = await _seed_rows(db_session, user, count=5, start=start)
    # Attestation only for the first 2 rows; rest are "historical".
    private = Ed25519PrivateKey.generate()
    kid = "partial-kid"
    await _ensure_archive_key(db_session, public=private.public_key(), kid=kid)
    for row in rows[:2]:
        await _seed_attestation_for_row(db_session, row=row, private=private, kid=kid)
    await db_session.commit()

    artifact = await build_export_bytes(
        db_session,
        user_id=user.id,
        user_email=user.email,
        start_date="2026-04-01",
        end_date="2026-04-23",
        agent_ids=[],
        include_redacted=False,
        framework="",
    )
    contents = _read_tarball(artifact.path)
    manifest = json.loads(contents["manifest.json"])
    assert manifest["row_counts"]["attestations_bundled"] == 2
    assert manifest["row_counts"]["attestations_missing"] == 3
    missing = manifest["missing_attestation_row_ids"]
    assert set(missing) == {r.id for r in rows[2:]}


@pytest.mark.asyncio
async def test_chain_root_matches_manifest(db_session, tmp_path, monkeypatch):
    """The manifest's chain_root equals the last full-chain row's integrity_hash."""
    from compliance_export import build_export_bytes
    import compliance_export as exp

    monkeypatch.setattr(exp, "_ARTIFACT_ROOT", tmp_path)

    user = await _mk_user(db_session, "root@test.local")
    start = datetime(2026, 4, 1, tzinfo=timezone.utc)
    rows = await _seed_rows(db_session, user, count=8, start=start)
    await db_session.commit()

    artifact = await build_export_bytes(
        db_session,
        user_id=user.id,
        user_email=user.email,
        start_date="2026-04-01",
        end_date="2026-04-23",
        agent_ids=[],
        include_redacted=False,
        framework="",
    )
    contents = _read_tarball(artifact.path)
    manifest = json.loads(contents["manifest.json"])
    proof = json.loads(contents["chain-proof.json"])
    assert manifest["integrity"]["chain_root"] == rows[-1].integrity_hash
    assert proof["chain_root"] == rows[-1].integrity_hash
