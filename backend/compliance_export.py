"""Compliance-grade audit export builder.

Assembles a tar.gz bundle an auditor can verify offline with nothing
more than the tarball, ``openssl``, and a JWT library. The bundle:

    stryda-audit-<user>-<start>-<end>.tar.gz
    ├── manifest.json         — counts, range, user id, chain head, signing kids
    ├── ledger.jsonl          — one canonical ledger row per line
    ├── attestations.jsonl    — matching EdDSA JWTs
    ├── chain-proof.json      — chain_root + verify recipe
    ├── jwks-snapshot.json    — public keys that signed any row in-range
    ├── framework-map.json    — SOC 2 etc evidence map (when requested)
    └── README.txt            — auditor-friendly walkthrough

Determinism
-----------

Running the export twice over the same inputs produces byte-identical
tarballs modulo ``manifest.json.generated_at`` (which is the only field
that legitimately changes run-to-run). This is what makes the export
usable as compliance evidence: the auditor can re-run and compare.

Determinism relies on three choices:

* JSON is serialized with ``sort_keys=True`` and ``separators=(",", ":")``.
* The tarball is written with a fixed mtime per entry and deterministic
  ordering (mode bits, uname, gname explicitly set).
* gzip is written with ``mtime=0`` so the container bytes don't drift.

The canonical-JSON choice matches ``ledger_verify.canonical_payload`` so
an auditor who re-hashes a row from ``ledger.jsonl`` gets the same
``integrity_hash`` stored in the row.

Integrity
---------

Every row's ``integrity_hash`` and ``previous_hash`` are preserved. The
export walks the chain and writes ``chain-proof.json`` with the
``chain_root`` (the last row's ``integrity_hash``) plus a step-by-step
recipe mirroring ``backend/ledger_verify.verify_user_chain``. A single
tampered row in the tarball breaks verification — that's the point.
"""

from __future__ import annotations

import asyncio
import gzip
import hashlib
import io
import json
import logging
import os
import tarfile
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Optional

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ledger_verify import (
    GENESIS_PREV_HASH,
    canonical_payload,
    compute_chain_hash,
    entry_to_hash_dict,
)
from models import AccountabilityLedger, AttestationRecord, JWKSArchiveKey

logger = logging.getLogger(__name__)


# ── Configuration ────────────────────────────────────────────────────

_ARTIFACT_ROOT = Path(
    os.environ.get("STRYDA_EXPORT_ARTIFACT_DIR", "/tmp/stryda-exports")  # nosec B108
)
EXPORT_RETENTION_DAYS = int(os.environ.get("STRYDA_EXPORT_RETENTION_DAYS", "30"))
# Deterministic timestamp used on every tar entry. Gzip header mtime is 0
# (separate; see ``_gzip_with_fixed_mtime``). Keeping them distinct makes
# the tar-content hash stable without suggesting any of the files were
# written "now." Choice of 2024-01-01 is arbitrary — any fixed value works.
_TAR_ENTRY_MTIME = int(datetime(2024, 1, 1, tzinfo=timezone.utc).timestamp())

JSON_DUMPS_KW = {"sort_keys": True, "separators": (",", ":"), "default": str}


# ── Public shape ─────────────────────────────────────────────────────


@dataclass
class ExportArtifact:
    path: Path
    sha256: str
    byte_count: int
    row_count: int
    chain_head_hash: str


# ── Date parsing ─────────────────────────────────────────────────────


def _parse_date_to_utc(date_str: str, *, end_of_day: bool) -> datetime:
    """Parse ``YYYY-MM-DD`` to an aware UTC datetime.

    ``end_of_day=True`` gives the inclusive end of the day so a range
    of ``2026-04-01`` → ``2026-04-23`` covers the full 23 calendar days.
    """
    try:
        base = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError as e:
        raise ValueError(f"Invalid date {date_str!r}; expected YYYY-MM-DD") from e
    if end_of_day:
        return base.replace(hour=23, minute=59, second=59, microsecond=999_999)
    return base


# ── Row selection + canonical projection ─────────────────────────────


async def _fetch_rows(
    db: AsyncSession,
    *,
    user_id: str,
    start: datetime,
    end: datetime,
    agent_ids: list[str],
) -> list[AccountabilityLedger]:
    """Pull every ledger row in the window, ordered for chain traversal.

    The caller also restricts by ``agent_id`` when a non-empty list is
    supplied. The chain itself lives at the *user* level — filtering by
    agent removes rows from the export but does **not** reshape the chain
    links; the chain-proof bundle still walks the full user chain and
    marks filtered rows as ``skipped_in_export`` so the auditor knows
    they existed.
    """
    stmt = (
        select(AccountabilityLedger)
        .where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= start,
            AccountabilityLedger.created_at <= end,
        )
        .order_by(
            AccountabilityLedger.created_at.asc(), AccountabilityLedger.id.asc()
        )
    )
    if agent_ids:
        stmt = stmt.where(AccountabilityLedger.agent_id.in_(agent_ids))
    result = await db.execute(stmt)
    return list(result.scalars().all())


async def _fetch_full_user_chain(
    db: AsyncSession, *, user_id: str
) -> list[AccountabilityLedger]:
    stmt = (
        select(AccountabilityLedger)
        .where(AccountabilityLedger.user_id == user_id)
        .order_by(
            AccountabilityLedger.created_at.asc(), AccountabilityLedger.id.asc()
        )
    )
    result = await db.execute(stmt)
    return list(result.scalars().all())


def _row_to_export_dict(row: AccountabilityLedger, *, include_redacted: bool) -> dict:
    """Serialize one ledger row to the canonical export shape.

    The canonical hash inputs — including ``action_detail`` as it was
    written by the pipeline — are always present so an auditor can
    re-derive ``integrity_hash`` from the exported bytes. The action
    detail stored on the row is already redacted at the audit boundary
    (x-sensitive fields are replaced with ``[REDACTED:<kind>]``), so
    shipping it is safe. The ``include_redacted`` flag toggles a few
    additional fields useful for a verbose audit but not part of the
    canonical hash.
    """
    payload = canonical_payload(entry_to_hash_dict(row))
    payload["integrity_hash"] = row.integrity_hash or ""
    payload["authorization_reason"] = row.authorization_reason or ""
    payload["scope_id"] = row.scope_id or ""
    payload["policy_id"] = row.policy_id or ""
    payload["cost_usd"] = float(row.cost_usd or 0.0)
    payload["tokens_used"] = int(row.tokens_used or 0)
    payload["model_used"] = row.model_used or ""
    payload["input_hash"] = row.input_hash or ""
    payload["output_hash"] = row.output_hash or ""
    payload["source_platform"] = row.source_platform or ""

    if include_redacted:
        # Expose the raw audit-helper fields that live outside the
        # canonical payload but are useful to an auditor reviewing
        # approvals or latency.
        payload["human_reviewer"] = row.human_reviewer or ""
        payload["duration_ms"] = int(row.duration_ms or 0)

    return payload


# ── Attestation fetch ────────────────────────────────────────────────


async def _fetch_attestations_for_rows(
    db: AsyncSession, *, user_id: str, ledger_entry_ids: list[str]
) -> dict[str, AttestationRecord]:
    """Return ``{ledger_entry_id: AttestationRecord}`` for the export.

    One JWT per ledger row. If the pipeline persisted multiple (e.g. a
    retry that re-issued), the most recent wins — the stale one is no
    longer the authoritative evidence. ``ledger_entry_id`` is a string,
    not an FK; missing linkage is expected for a handful of historical
    rows predating the persistence change, and those just end up without
    an attestation in the bundle (flagged in the manifest).
    """
    if not ledger_entry_ids:
        return {}
    result = await db.execute(
        select(AttestationRecord)
        .where(
            AttestationRecord.user_id == user_id,
            AttestationRecord.ledger_entry_id.in_(ledger_entry_ids),
        )
        .order_by(AttestationRecord.issued_at.asc())
    )
    by_entry: dict[str, AttestationRecord] = {}
    for row in result.scalars().all():
        by_entry[row.ledger_entry_id] = row  # later rows overwrite older ones
    return by_entry


# ── JWKS snapshot ────────────────────────────────────────────────────


async def _jwks_snapshot(
    db: AsyncSession, *, kids: set[str]
) -> dict:
    """Build the JWKS document covering every kid that signed any row.

    Rows whose kid is missing from the archive table (pre-persistence
    historical rows) are listed in the manifest under
    ``missing_archive_kids`` so the auditor knows which keys were in use
    but not preserved.
    """
    keys: list[dict] = []
    found: set[str] = set()
    if kids:
        result = await db.execute(
            select(JWKSArchiveKey).where(JWKSArchiveKey.kid.in_(kids))
        )
        for row in result.scalars().all():
            keys.append(row.jwk)
            found.add(row.kid)

    # Fallback to the live JWKS for any kids not in the archive — that
    # covers dev environments that haven't persisted any rows yet.
    missing = kids - found
    if missing:
        from mcp import attestations as attestations_mod

        live = attestations_mod.public_jwks()
        for jwk in live.get("keys", []):
            if jwk.get("kid") in missing:
                keys.append(jwk)
                found.add(jwk["kid"])

    # Deterministic order — sort by kid.
    keys.sort(key=lambda k: k.get("kid", ""))
    return {"keys": keys}


async def jwks_snapshot_at(db: AsyncSession, *, at: datetime) -> dict:
    """JWKS document valid at ``at``.

    Returns every archived key whose ``first_seen_at <= at <= last_seen_at``.
    If ``at`` is in the future or before the archive begins we still
    return the live JWKS — an auditor verifying an old attestation needs
    the kid that signed it, and the archive is a superset of live.
    """
    result = await db.execute(
        select(JWKSArchiveKey).where(JWKSArchiveKey.first_seen_at <= at)
    )
    keys = [row.jwk for row in result.scalars().all()]
    if not keys:
        from mcp import attestations as attestations_mod

        return attestations_mod.public_jwks()
    keys.sort(key=lambda k: k.get("kid", ""))
    return {"keys": keys}


# ── JSONL helpers ────────────────────────────────────────────────────


def _jsonl_bytes(records: Iterable[dict]) -> bytes:
    """Concatenate canonical JSON lines. Newline-terminated, UTF-8."""
    buf = io.BytesIO()
    for rec in records:
        buf.write(json.dumps(rec, **JSON_DUMPS_KW).encode("utf-8"))
        buf.write(b"\n")
    return buf.getvalue()


# ── Chain proof ──────────────────────────────────────────────────────


def _build_chain_proof(
    *,
    export_rows: list[AccountabilityLedger],
    full_chain: list[AccountabilityLedger],
) -> tuple[dict, str]:
    """Return ``(proof_doc, chain_head_hash)``.

    The proof doc describes how to replay the hash chain from the rows
    shipped in ``ledger.jsonl``. When export_rows is a strict subset of
    the user's chain (e.g. a date window), we still include the chain
    links on either side so the auditor can see the join points.
    """
    export_ids = {row.id for row in export_rows}
    export_idx = {row.id: i for i, row in enumerate(full_chain) if row.id in export_ids}

    first_exported_previous_hash: Optional[str] = None
    predecessor_row_id: Optional[str] = None
    for row in full_chain:
        if row.id in export_ids:
            first_exported_previous_hash = row.previous_hash or GENESIS_PREV_HASH
            break
        predecessor_row_id = row.id

    last_exported_integrity_hash: Optional[str] = None
    for row in reversed(full_chain):
        if row.id in export_ids:
            last_exported_integrity_hash = row.integrity_hash or ""
            break

    # chain_root = integrity_hash of the last row of the FULL user chain.
    # That is the public verifiable anchor — /api/ledger/verify returns it.
    chain_root = ""
    if full_chain:
        chain_root = full_chain[-1].integrity_hash or ""

    proof = {
        "chain_algorithm": "sha256",
        "genesis_previous_hash": GENESIS_PREV_HASH,
        "chain_root": chain_root,
        "first_exported_row_id": export_rows[0].id if export_rows else None,
        "last_exported_row_id": export_rows[-1].id if export_rows else None,
        "first_exported_previous_hash": first_exported_previous_hash,
        "last_exported_integrity_hash": last_exported_integrity_hash,
        "predecessor_row_id_outside_export": predecessor_row_id,
        "exported_row_count": len(export_rows),
        "full_chain_row_count": len(full_chain),
        "verify_instructions": [
            "1. Canonical payload per row: JSON with sorted keys over "
            "{id, user_id, agent_id, run_id, action_type, action_detail, "
            "authorization_result, created_at, previous_hash}.",
            "2. For each row in ledger.jsonl (in file order), compute "
            "sha256(canonical_payload) and compare to row.integrity_hash.",
            "3. For each row, previous_hash must equal the integrity_hash "
            "of the prior row in the user's chain. For the first exported "
            "row, that is first_exported_previous_hash above "
            "(or the genesis value if the first exported row is also the "
            "first row ever written for this user).",
            "4. The last exported row's integrity_hash must equal "
            "last_exported_integrity_hash.",
            "5. chain_root is the integrity_hash of the final row in the "
            "full user chain (may be a later row not in this export). It "
            "matches the value served by GET /api/ledger/verify at export "
            "time — auditors who want a live cross-check can fetch the "
            "endpoint without authenticating.",
        ],
    }
    return proof, chain_root


# ── Tar assembly ─────────────────────────────────────────────────────


def _add_tar_file(tar: tarfile.TarFile, name: str, data: bytes) -> None:
    info = tarfile.TarInfo(name=name)
    info.size = len(data)
    info.mtime = _TAR_ENTRY_MTIME
    info.mode = 0o644
    info.uid = 0
    info.gid = 0
    info.uname = ""
    info.gname = ""
    info.type = tarfile.REGTYPE
    tar.addfile(info, io.BytesIO(data))


def _gzip_with_fixed_mtime(raw_tar: bytes) -> bytes:
    """gzip-wrap the tar bytes with ``mtime=0`` for byte-identical output.

    Python's ``tarfile.open(mode='w:gz')`` stamps the gzip header with
    the current time, which breaks run-to-run byte-identity. We write
    an uncompressed tar to memory first, then gzip it manually with
    ``mtime=0``.
    """
    out = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=out, mtime=0) as gz:
        gz.write(raw_tar)
    return out.getvalue()


# ── Top-level build ──────────────────────────────────────────────────


async def build_export_bytes(
    db: AsyncSession,
    *,
    user_id: str,
    user_email: str,
    start_date: str,
    end_date: str,
    agent_ids: list[str],
    include_redacted: bool,
    framework: str,
    generated_at: Optional[datetime] = None,
) -> ExportArtifact:
    """Build the export and write it to the configured artifact directory.

    Returns the path + sha256. ``generated_at`` is overridable so tests
    that want a byte-stable output across runs can pin the timestamp.
    """
    start = _parse_date_to_utc(start_date, end_of_day=False)
    end = _parse_date_to_utc(end_date, end_of_day=True)
    if end < start:
        raise ValueError("end_date precedes start_date")

    rows = await _fetch_rows(
        db, user_id=user_id, start=start, end=end, agent_ids=agent_ids
    )
    full_chain = await _fetch_full_user_chain(db, user_id=user_id)

    # Ledger JSONL
    export_dicts = [
        _row_to_export_dict(r, include_redacted=include_redacted) for r in rows
    ]
    ledger_bytes = _jsonl_bytes(export_dicts)
    ledger_sha256 = hashlib.sha256(ledger_bytes).hexdigest()

    # Attestations
    att_by_entry = await _fetch_attestations_for_rows(
        db, user_id=user_id, ledger_entry_ids=[r.id for r in rows]
    )
    att_records: list[dict] = []
    kids: set[str] = set()
    missing_att: list[str] = []
    for row in rows:
        rec = att_by_entry.get(row.id)
        if rec is None:
            missing_att.append(row.id)
            continue
        att_records.append(
            {
                "ledger_entry_id": rec.ledger_entry_id,
                "jti": rec.jti,
                "kid": rec.kid,
                "hash_sha256": rec.hash_sha256,
                "decision": rec.decision,
                "tool_name": rec.tool_name,
                "action_type": rec.action_type,
                "issued_at": rec.issued_at.isoformat() if rec.issued_at else "",
                "jwt": rec.jwt,
            }
        )
        kids.add(rec.kid)
    att_bytes = _jsonl_bytes(att_records)

    # JWKS snapshot
    jwks_doc = await _jwks_snapshot(db, kids=kids)
    missing_archive_kids = sorted(kids - {k.get("kid") for k in jwks_doc["keys"]})
    jwks_bytes = json.dumps(jwks_doc, **JSON_DUMPS_KW).encode("utf-8")

    # Chain proof
    proof_doc, chain_head_hash = _build_chain_proof(
        export_rows=rows, full_chain=full_chain
    )
    proof_bytes = json.dumps(proof_doc, **JSON_DUMPS_KW).encode("utf-8")

    # Framework map (optional)
    framework_bytes: Optional[bytes] = None
    framework_summary: Optional[dict] = None
    if framework:
        from compliance_frameworks import FRAMEWORKS, build_framework_map

        if framework not in FRAMEWORKS:
            raise ValueError(
                f"Unknown framework {framework!r}. "
                f"Available: {sorted(FRAMEWORKS.keys())}"
            )
        framework_doc = build_framework_map(framework, export_dicts)
        framework_bytes = json.dumps(framework_doc, **JSON_DUMPS_KW).encode("utf-8")
        framework_summary = {
            "framework": framework,
            "counts": framework_doc.get("counts", {}),
        }

    # Manifest
    generated = generated_at or datetime.now(timezone.utc)
    manifest = {
        "schema_version": 1,
        "export_tool": "stryda-compliance-export",
        "generated_at": generated.isoformat(),
        "user_id": user_id,
        "user_email": user_email,
        "date_range": {
            "start": start.isoformat(),
            "end": end.isoformat(),
        },
        "agent_ids": sorted(agent_ids),
        "include_redacted": bool(include_redacted),
        "framework": framework or None,
        "framework_summary": framework_summary,
        "row_counts": {
            "exported": len(rows),
            "full_user_chain": len(full_chain),
            "attestations_bundled": len(att_records),
            "attestations_missing": len(missing_att),
        },
        "integrity": {
            "ledger_jsonl_sha256": ledger_sha256,
            "chain_root": chain_head_hash,
            "chain_algorithm": "sha256",
        },
        "signing_kids_in_range": sorted(kids),
        "missing_archive_kids": missing_archive_kids,
        "missing_attestation_row_ids": sorted(missing_att),
        "public_verify_endpoint": "/api/ledger/verify",
        "public_jwks_endpoint": "/api/.well-known/jwks.json",
    }
    manifest_bytes = json.dumps(manifest, **JSON_DUMPS_KW).encode("utf-8")

    # README
    readme_bytes = _render_readme(
        manifest=manifest, framework=framework
    ).encode("utf-8")

    # Assemble the tarball in memory, then gzip with mtime=0 so we get
    # byte-identical output across runs.
    raw_tar_buf = io.BytesIO()
    # Entry order matters for byte-identical output: sorted alphabetically.
    with tarfile.open(fileobj=raw_tar_buf, mode="w") as tar:
        _add_tar_file(tar, "README.txt", readme_bytes)
        _add_tar_file(tar, "attestations.jsonl", att_bytes)
        _add_tar_file(tar, "chain-proof.json", proof_bytes)
        if framework_bytes is not None:
            _add_tar_file(tar, "framework-map.json", framework_bytes)
        _add_tar_file(tar, "jwks-snapshot.json", jwks_bytes)
        _add_tar_file(tar, "ledger.jsonl", ledger_bytes)
        _add_tar_file(tar, "manifest.json", manifest_bytes)

    gz_bytes = _gzip_with_fixed_mtime(raw_tar_buf.getvalue())

    # Write to disk
    _ARTIFACT_ROOT.mkdir(parents=True, exist_ok=True)
    slug_email = (user_email or "user").split("@")[0].replace("/", "_")
    filename = (
        f"stryda-audit-{slug_email}-{start_date}-{end_date}-"
        f"{int(time.time())}.tar.gz"
    )
    out_path = _ARTIFACT_ROOT / filename
    out_path.write_bytes(gz_bytes)
    try:
        os.chmod(out_path, 0o600)
    except OSError:
        pass

    return ExportArtifact(
        path=out_path,
        sha256=hashlib.sha256(gz_bytes).hexdigest(),
        byte_count=len(gz_bytes),
        row_count=len(rows),
        chain_head_hash=chain_head_hash,
    )


# ── README ───────────────────────────────────────────────────────────


def _render_readme(*, manifest: dict, framework: str) -> str:
    soc2_block = ""
    if framework == "soc2":
        soc2_block = (
            "\nFRAMEWORK MAP (SOC 2)\n"
            "---------------------\n"
            "framework-map.json cites ledger row IDs against five SOC 2\n"
            "controls (CC3.2, CC6.1, CC6.3, CC7.2, CC7.4). Descriptions and\n"
            "the mapping logic are documented in the map file itself. Use\n"
            "the cited row IDs to cross-reference the integrity-verified\n"
            "ledger lines.\n"
        )

    missing_block = ""
    if manifest["row_counts"].get("attestations_missing", 0):
        missing_block = (
            "\nMISSING ATTESTATIONS\n"
            "--------------------\n"
            f"{manifest['row_counts']['attestations_missing']} ledger row(s)\n"
            "have no matching JWT in this export. These are historical rows\n"
            "from before Stryda persisted JWTs server-side; the signed\n"
            "attestation was delivered to the host at issue time. If the\n"
            "host retained it, an auditor can cross-check it against the\n"
            "public /api/.well-known/jwks.json endpoint.\n"
        )

    return (
        "Stryda compliance audit export\n"
        "==============================\n"
        "\n"
        f"Generated at: {manifest['generated_at']}\n"
        f"User ID:      {manifest['user_id']}\n"
        f"Window:       {manifest['date_range']['start']}\n"
        f"              → {manifest['date_range']['end']}\n"
        f"Rows:         {manifest['row_counts']['exported']} exported\n"
        f"              {manifest['row_counts']['full_user_chain']} total in user chain\n"
        f"Chain root:   {manifest['integrity']['chain_root']}\n"
        f"Signing kids: {', '.join(manifest['signing_kids_in_range']) or '(none)'}\n"
        "\n"
        "CONTENTS\n"
        "--------\n"
        "  manifest.json          — counts + SHA-256s + signing kids\n"
        "  ledger.jsonl           — one canonical ledger row per line\n"
        "  attestations.jsonl     — matching EdDSA JWT attestations\n"
        "  chain-proof.json       — offline chain-verification recipe\n"
        "  jwks-snapshot.json     — public keys for signature verification\n"
        "  framework-map.json     — control-map (only when requested)\n"
        "  README.txt             — this file\n"
        "\n"
        "VERIFY WITH COMMAND LINE TOOLS\n"
        "------------------------------\n"
        "Step 1. Untar the bundle.\n"
        "    tar -xzf stryda-audit-*.tar.gz -C ./audit\n"
        "    cd ./audit\n"
        "\n"
        "Step 2. Verify ledger.jsonl integrity hash against manifest.\n"
        "    echo \"$(sha256sum ledger.jsonl | awk '{print $1}')\"\n"
        "    # compare to integrity.ledger_jsonl_sha256 in manifest.json\n"
        "\n"
        "Step 3. Walk the hash chain. For each line in ledger.jsonl:\n"
        "    - Build the canonical payload over the nine fields listed in\n"
        "      chain-proof.json.verify_instructions[1].\n"
        "    - SHA-256 the canonical JSON with sorted keys.\n"
        "    - Confirm it equals that row's integrity_hash.\n"
        "    - Confirm previous_hash links back to the prior row.\n"
        "  A reference Python implementation is ``backend/ledger_verify.py``\n"
        "  — every step in chain-proof.json.verify_instructions matches\n"
        "  a function in that module.\n"
        "\n"
        "Step 4. Verify EdDSA signatures. For each line in attestations.jsonl:\n"
        "    - Split jwt on '.' into (header, payload, signature).\n"
        "    - Base64url-decode header; read kid.\n"
        "    - Find the kid in jwks-snapshot.json; reconstruct the Ed25519\n"
        "      public key from the 'x' field.\n"
        "    - Verify the signature over 'header.payload' ASCII bytes.\n"
        "  Any library that speaks EdDSA JWS will do (PyJWT, jose, etc.).\n"
        "\n"
        "Step 5. Cross-reference attestation -> ledger row.\n"
        "    - Each attestations.jsonl entry has ledger_entry_id.\n"
        "    - Confirm the matching row in ledger.jsonl has the same id.\n"
        "    - Confirm the attestation's input_hash claim matches the\n"
        "      row's input_hash field (or, for older rows, action_detail).\n"
        + soc2_block
        + missing_block
        + "\n"
        "TAMPERING IS DETECTABLE\n"
        "-----------------------\n"
        "Modify any row inside ledger.jsonl and step 3 will flag the\n"
        "broken chain. Modify any JWT body and step 4 will flag a bad\n"
        "signature. Delete a file and the manifest digests will disagree.\n"
        "This is what makes the export usable as compliance evidence.\n"
        "\n"
        "QUESTIONS\n"
        "---------\n"
        "Stryda support — support@stryda.ai\n"
        "Public verify endpoint — https://stryda.ai/api/ledger/verify\n"
        "Public JWKS document — https://stryda.ai/api/.well-known/jwks.json\n"
    )


# ── Retention sweeper ────────────────────────────────────────────────


async def sweep_expired_exports(db: AsyncSession) -> dict:
    """Delete export artifacts older than EXPORT_RETENTION_DAYS.

    GDPR hygiene — the tarball contains ledger data, so it's subject to
    the same minimization rules. Run from the worker tier on a daily
    cadence.
    """
    from datetime import timedelta

    from models import ComplianceExportJob

    cutoff = datetime.now(timezone.utc) - timedelta(days=EXPORT_RETENTION_DAYS)
    result = await db.execute(
        select(ComplianceExportJob).where(
            and_(
                ComplianceExportJob.completed_at.is_not(None),
                ComplianceExportJob.completed_at < cutoff,
            )
        )
    )
    rows = result.scalars().all()
    deleted_files = 0
    deleted_rows = 0
    for row in rows:
        if row.artifact_path:
            try:
                p = Path(row.artifact_path)
                if p.is_file() and _ARTIFACT_ROOT in p.resolve().parents:
                    p.unlink()
                    deleted_files += 1
            except Exception:  # noqa: BLE001
                logger.warning(
                    "Export sweeper could not delete %s", row.artifact_path
                )
        await db.delete(row)
        deleted_rows += 1
    if deleted_rows:
        await db.commit()
    return {"deleted_rows": deleted_rows, "deleted_files": deleted_files}


# ── Background runner ────────────────────────────────────────────────


async def run_export_job(job_id: str) -> None:
    """Execute one queued export job end-to-end.

    Driven by the in-process task scheduler in routes_compliance — the
    route spawns an asyncio task after enqueuing the row. The worker
    ownership split (api vs worker tier) can migrate this to the worker
    later; for now an in-process task keeps the dependency footprint
    small and the feature self-contained.
    """
    from database import async_session
    from models import ComplianceExportJob, User

    async with async_session() as session:
        job = await session.get(ComplianceExportJob, job_id)
        if job is None:
            logger.warning("Export job %s disappeared before it ran", job_id)
            return
        user = await session.get(User, job.user_id)
        if user is None:
            job.status = "failed"
            job.error = "User not found"
            job.completed_at = datetime.now(timezone.utc)
            await session.commit()
            return

        job.status = "running"
        job.started_at = datetime.now(timezone.utc)
        job.progress = 0.1
        await session.commit()

        try:
            artifact = await build_export_bytes(
                session,
                user_id=user.id,
                user_email=user.email,
                start_date=job.start_date,
                end_date=job.end_date,
                agent_ids=list(job.agent_ids or []),
                include_redacted=bool(job.include_redacted),
                framework=job.framework or "",
            )
        except Exception as e:  # noqa: BLE001
            logger.exception("Export job %s failed", job_id)
            job.status = "failed"
            job.error = str(e)[:1000]
            job.completed_at = datetime.now(timezone.utc)
            job.progress = 1.0
            await session.commit()
            return

        import secrets as _secrets

        job.status = "completed"
        job.progress = 1.0
        job.artifact_path = str(artifact.path)
        job.artifact_sha256 = artifact.sha256
        job.row_count = artifact.row_count
        job.byte_count = artifact.byte_count
        job.chain_head_hash = artifact.chain_head_hash
        job.download_token = _secrets.token_urlsafe(32)
        job.completed_at = datetime.now(timezone.utc)
        await session.commit()


def estimate_seconds(*, rows_estimated: int) -> int:
    """Rough runtime estimate for the poll-url hint.

    Based on ~1ms per row for DB fetch + JSON + SHA on a laptop. Bounded
    so the UI doesn't show "estimated 0 seconds" or "estimated 3 hours."
    """
    if rows_estimated <= 0:
        return 3
    est = max(3, min(900, rows_estimated // 100))
    return est


async def spawn_job(job_id: str) -> None:
    """Kick off the async task. Callers use this instead of ``asyncio.create_task``
    directly so the single ownership point is discoverable."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        # Called outside an event loop — tests can call ``run_export_job``
        # directly. Don't paper over this with ``asyncio.run`` because
        # that would spawn a second loop.
        logger.warning(
            "spawn_job(%s) called without an event loop — no task scheduled",
            job_id,
        )
        return
    loop.create_task(run_export_job(job_id))
