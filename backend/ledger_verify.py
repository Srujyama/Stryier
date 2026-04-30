"""Hash-chain integrity for AccountabilityLedger (Session 2 + PLAN #1.3).

Each ledger row commits to the previous row in the same user's chain via
``previous_hash``. Walking the chain in (created_at, id) order lets us detect
deletion, reordering, or in-place mutation of any row — ``integrity_hash``
alone only catches in-place mutation of a single row.

Canonical hash input (sorted-key JSON, UTF-8) is **versioned per row** so
the chain stays valid across schema bumps without retroactively rehashing
historical entries.

  v1 (rows written before the 0006 migration):
    {
      "id", "user_id", "agent_id", "run_id",
      "action_type", "action_detail", "authorization_result",
      "created_at": ISO-8601 string,
      "previous_hash": 64-hex,
    }

  v2 (rows written after the 0006 migration):
    v1 ∪ {"policy_evidence": dict | null}

The genesis ``previous_hash`` for a user is ``"0" * 64``.

The verifier picks the canonical form per row by reading ``payload_version``
from the row. Older rows verify at v1; newer rows verify at v2. We never
mutate the historical hash to migrate a row from v1 to v2 — that would
defeat the tamper-evidence guarantee.

The legacy ``governance_engine.compute_integrity_hash`` stays intact for
backwards compatibility with rows written before the original Session 2
migration.
"""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import AccountabilityLedger

logger = logging.getLogger(__name__)

GENESIS_PREV_HASH = "0" * 64

# Canonical-payload schema version. Bump when the chain hash inputs change.
# v1: original 9-field form (Session 2).
# v2: adds ``policy_evidence`` (PLAN #1 — matched-rule capture).
# v3: adds ``authorization_reason`` so a DB-write attacker cannot rewrite
#     the human-readable justification without breaking the chain.
CURRENT_PAYLOAD_VERSION = 3


# ── Canonical hashing ─────────────────────────────────────────────────


def _iso(value: Any) -> str:
    """Stable ISO rendering that survives a SQLite round-trip.

    SQLite's ``DateTime`` column type stores naive datetimes and hands them
    back without ``tzinfo``, so a row written as tz-aware UTC comes back
    naive on read. Normalize to naive UTC so the hash at write time and at
    verify time match byte-for-byte.
    """
    if value is None:
        return ""
    if isinstance(value, datetime):
        dt = value
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt.isoformat()
    return str(value)


def _canonical_v1(entry: dict) -> dict:
    """Legacy 9-field canonical form. Locked — never edit, only verify."""
    return {
        "id": entry.get("id") or "",
        "user_id": entry.get("user_id") or "",
        "agent_id": entry.get("agent_id") or "",
        "run_id": entry.get("run_id") or "",
        "action_type": entry.get("action_type") or "",
        "action_detail": entry.get("action_detail") or {},
        "authorization_result": entry.get("authorization_result") or "",
        "created_at": _iso(entry.get("created_at")),
        "previous_hash": entry.get("previous_hash") or GENESIS_PREV_HASH,
    }


def _canonical_v2(entry: dict) -> dict:
    """v2 canonical form — v1 plus ``policy_evidence``.

    ``policy_evidence`` is included as the value the row commits to. Pre-v2
    rows that have NULL policy_evidence at write time will hash differently
    than they would if backfilled, so we never auto-migrate; the verifier
    branches on payload_version per row.
    """
    payload = _canonical_v1(entry)
    payload["policy_evidence"] = entry.get("policy_evidence")
    return payload


def _canonical_v3(entry: dict) -> dict:
    """v3 canonical form — v2 plus ``authorization_reason``.

    Pre-v3 rows wrote the reason but did not hash it, so an attacker with
    DB write could swap "denied: refund > cap" for "approved by manager"
    without breaking the chain. Hashing the reason closes that gap for
    new rows. Old rows still verify under v1/v2 (we do not retroactively
    promote rows — the seed-honesty rule in CLAUDE.md applies here).
    """
    payload = _canonical_v2(entry)
    payload["authorization_reason"] = entry.get("authorization_reason") or ""
    return payload


def canonical_payload(entry: dict, *, payload_version: int = 1) -> dict:
    """Return the canonical dict for chain hashing at the given version.

    Sorted-key JSON over a fixed field set so that adding unrelated columns
    to the row does not invalidate the chain. Kept in sync with
    ``compute_chain_hash``.
    """
    if payload_version == 1:
        return _canonical_v1(entry)
    if payload_version == 2:
        return _canonical_v2(entry)
    if payload_version == 3:
        return _canonical_v3(entry)
    raise ValueError(f"Unknown payload_version: {payload_version!r}")


def compute_chain_hash(entry: dict, *, payload_version: int = 1) -> str:
    """SHA-256 over the canonical payload JSON at the given version."""
    payload = canonical_payload(entry, payload_version=payload_version)
    raw = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def entry_to_hash_dict(e: AccountabilityLedger) -> dict:
    """Extract the hash inputs from an ORM row.

    Always emits the v2 superset; the verifier picks which fields actually
    enter the hash by passing ``payload_version`` to ``compute_chain_hash``.
    """
    return {
        "id": e.id,
        "user_id": e.user_id,
        "agent_id": e.agent_id,
        "run_id": e.run_id or "",
        "action_type": e.action_type,
        "action_detail": e.action_detail or {},
        "authorization_result": e.authorization_result,
        "created_at": e.created_at,
        "previous_hash": e.previous_hash or GENESIS_PREV_HASH,
        # v2-only — ignored by v1 canonical_payload, hashed by v2+.
        "policy_evidence": getattr(e, "policy_evidence", None),
        # v3-only — ignored by v1/v2 canonical_payload, hashed by v3+.
        "authorization_reason": e.authorization_reason or "",
    }


def row_payload_version(e: AccountabilityLedger) -> int:
    """Pick the canonical-payload version a row was written under.

    The column defaults to 1 server-side, so rows that pre-date the 0006
    migration verify under v1 even though they were never explicitly tagged.
    """
    return int(getattr(e, "payload_version", None) or 1)


# ── Principal abstraction (PLAN #4) ────────────────────────────────────
#
# The chain walker takes a "principal" — today always a user, but the
# shape leaves room for tenant-scoped chains the day the User model
# gains tenant_id. All scope-narrowing logic lives in
# ``_principal_filter`` so the day that change lands, that's the one
# place to teach about tenants. Verifier callers (routes_ledger,
# backfill_chain_for_user, tests) construct a principal and hand it in;
# the legacy ``user_id`` argument stays as a convenience wrapper that
# constructs a user-kind principal for the caller.
#
# Cheap insurance per the audit: refactor today is five lines; refactor
# under multi-tenant pressure later is a multi-week migration with
# corrupted cross-tenant proofs as the failure mode.

Principal = dict   # {"kind": "user", "id": str} for now; future: {"kind": "tenant", ...}


def _user_principal(user_id: str) -> Principal:
    """Construct the per-user principal — the only kind supported today."""
    return {"kind": "user", "id": user_id}


def _principal_filter(principal: Principal):
    """Return the SQLAlchemy WHERE clause that scopes the chain walker
    to one principal's rows. Centralised so the day a tenant-kind
    principal is introduced, only this function needs to learn about it.
    """
    kind = principal.get("kind")
    if kind == "user":
        return AccountabilityLedger.user_id == principal["id"]
    raise NotImplementedError(
        f"Unknown principal kind {kind!r}. The chain walker today only "
        f"supports user-kind principals; tenant-kind support lands when "
        f"User gains tenant_id (PLAN Phase 2 #6)."
    )


def _principal_label(principal: Principal) -> str:
    """Human label used in error reasons + result fields."""
    return f"{principal.get('kind', '?')}:{principal.get('id', '?')}"


# ── Verification walker ───────────────────────────────────────────────


@dataclass
class VerifyResult:
    ok: bool
    user_id: str
    checked: int
    first_bad_row_id: Optional[str] = None
    reason: Optional[str] = None

    def to_dict(self) -> dict:
        return {
            "ok": self.ok,
            "user_id": self.user_id,
            "checked": self.checked,
            "first_bad_row_id": self.first_bad_row_id,
            "reason": self.reason,
        }


async def _fetch_principal_rows(
    db: AsyncSession, principal: Principal
) -> list[AccountabilityLedger]:
    """Walk one principal's rows in insertion order (created_at, id)."""
    result = await db.execute(
        select(AccountabilityLedger)
        .where(_principal_filter(principal))
        .order_by(AccountabilityLedger.created_at.asc(), AccountabilityLedger.id.asc())
    )
    return list(result.scalars().all())


async def _fetch_user_rows(
    db: AsyncSession, user_id: str
) -> list[AccountabilityLedger]:
    """Backward-compat wrapper. Prefer ``_fetch_principal_rows``."""
    return await _fetch_principal_rows(db, _user_principal(user_id))


async def verify_principal_chain(
    db: AsyncSession, principal: Principal
) -> VerifyResult:
    """Walk one principal's chain. Returns the first row where the chain
    breaks, or ``ok=True`` if the whole chain verifies.

    A row is considered valid when:
      - ``previous_hash`` matches the previous row's ``integrity_hash``
        (or the genesis hash for the first row),
      - ``integrity_hash`` matches the recomputed canonical chain hash.

    The legacy per-user entry point (``verify_user_chain``) wraps this
    with a user-kind principal. New callers should pass a principal
    directly.
    """
    rows = await _fetch_principal_rows(db, principal)
    label = _principal_label(principal)
    # VerifyResult.user_id stays a flat string for backward compat with
    # the route response shape; callers reading ``user_id`` should treat
    # it as "the principal's identifier" and not assume it's a user id.
    pid = str(principal.get("id") or "")

    if not rows:
        return VerifyResult(ok=True, user_id=pid, checked=0)

    expected_prev = GENESIS_PREV_HASH
    for idx, row in enumerate(rows):
        stored_prev = row.previous_hash or GENESIS_PREV_HASH
        if stored_prev != expected_prev:
            return VerifyResult(
                ok=False,
                user_id=pid,
                checked=idx + 1,
                first_bad_row_id=row.id,
                reason=(
                    f"previous_hash mismatch at row {row.id} ({label}): "
                    f"stored={stored_prev[:16]}… expected={expected_prev[:16]}…"
                ),
            )

        version = row_payload_version(row)
        expected_hash = compute_chain_hash(
            entry_to_hash_dict(row), payload_version=version
        )
        if (row.integrity_hash or "") != expected_hash:
            return VerifyResult(
                ok=False,
                user_id=pid,
                checked=idx + 1,
                first_bad_row_id=row.id,
                reason=(
                    f"integrity_hash mismatch at row {row.id} ({label}, v{version}): "
                    f"stored={(row.integrity_hash or '')[:16]}… "
                    f"expected={expected_hash[:16]}…"
                ),
            )
        expected_prev = expected_hash

    return VerifyResult(ok=True, user_id=pid, checked=len(rows))


async def verify_user_chain(db: AsyncSession, user_id: str) -> VerifyResult:
    """Backward-compat wrapper. Prefer ``verify_principal_chain``.

    Kept for callers (routes_ledger, tests, admin endpoints) that pass
    a raw user_id; the wrapper constructs the user-kind principal so
    the underlying walker only has to know about principals.
    """
    return await verify_principal_chain(db, _user_principal(user_id))


# ── Back-fill at migration time ───────────────────────────────────────
#
# Rule: walk each user's rows in (created_at, id) order, set previous_hash to
# the *previous* row's recomputed chain hash (or GENESIS for the first row),
# and rewrite integrity_hash to match the new canonical form. Rows already
# carrying a matching chain hash are left untouched so re-running the
# migration is idempotent.


def _needs_backfill(row: AccountabilityLedger, expected_prev: str) -> bool:
    if (row.previous_hash or "") != expected_prev:
        return True
    version = row_payload_version(row)
    expected_hash = compute_chain_hash(
        entry_to_hash_dict(row), payload_version=version
    )
    return (row.integrity_hash or "") != expected_hash


async def backfill_chain_for_user(
    db: AsyncSession, user_id: str
) -> tuple[int, int]:
    """Back-fill the hash chain for one user.

    Returns (rows_scanned, rows_updated). Uses the session's transaction;
    caller is responsible for commit.

    Each row is rehashed at *its own* payload_version. We never silently
    promote a v1 row to v2 — that would invent evidence that wasn't
    captured at write time, violating the seed-honesty rule in CLAUDE.md.
    """
    rows = await _fetch_user_rows(db, user_id)
    expected_prev = GENESIS_PREV_HASH
    updated = 0
    for row in rows:
        version = row_payload_version(row)
        hash_dict = entry_to_hash_dict(row)
        hash_dict["previous_hash"] = expected_prev
        new_hash = compute_chain_hash(hash_dict, payload_version=version)
        if (row.previous_hash or "") != expected_prev or (row.integrity_hash or "") != new_hash:
            row.previous_hash = expected_prev
            row.integrity_hash = new_hash
            updated += 1
        expected_prev = new_hash
    return len(rows), updated


async def backfill_all_chains(db: AsyncSession) -> dict:
    """Back-fill every user's chain. Called from ``init_db``.

    Walks distinct ``user_id`` values and recomputes chains. Idempotent —
    rows that already match are left alone.
    """
    from sqlalchemy import distinct

    result = await db.execute(
        select(distinct(AccountabilityLedger.user_id))
    )
    users = [row[0] for row in result.all() if row[0]]
    total_scanned = 0
    total_updated = 0
    for user_id in users:
        scanned, updated = await backfill_chain_for_user(db, user_id)
        total_scanned += scanned
        total_updated += updated
    return {
        "users": len(users),
        "rows_scanned": total_scanned,
        "rows_updated": total_updated,
    }


# ── Insert helper ─────────────────────────────────────────────────────


async def next_previous_hash_for_principal(
    db: AsyncSession, principal: Principal
) -> str:
    """Return the integrity_hash of the most recent row for the principal,
    falling back to the genesis hash for the first row in the chain.

    Callers must wrap this lookup + the subsequent insert in a
    ``BEGIN IMMEDIATE`` SQLite transaction so concurrent writers to the
    same chain serialize.
    """
    result = await db.execute(
        select(AccountabilityLedger.integrity_hash)
        .where(_principal_filter(principal))
        .order_by(
            AccountabilityLedger.created_at.desc(),
            AccountabilityLedger.id.desc(),
        )
        .limit(1)
    )
    prev = result.scalar_one_or_none()
    return prev or GENESIS_PREV_HASH


async def next_previous_hash(db: AsyncSession, user_id: str) -> str:
    """Backward-compat wrapper. Prefer ``next_previous_hash_for_principal``."""
    return await next_previous_hash_for_principal(db, _user_principal(user_id))
