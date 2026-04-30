"""PLAN #1.8 — chain integrity must survive the v1 → v2 schema bump.

The 0006 migration adds ``policy_evidence`` to the ledger and includes
it in the canonical-payload hash at ``payload_version=2``. Pre-0006
rows stay at v1; new rows write at v2. The verifier must walk a mixed
chain (some v1 rows, some v2 rows) and accept it. Tampering with a v2
row's ``policy_evidence`` must be detected — that's the whole point of
including it in the hash.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from models import AccountabilityLedger, User, new_id
from ledger_verify import (
    GENESIS_PREV_HASH,
    CURRENT_PAYLOAD_VERSION,
    compute_chain_hash,
    entry_to_hash_dict,
    next_previous_hash,
    verify_user_chain,
)


# Most tests in this file hit the DB and are async; the sync sanity check
# below is the lone exception and should not carry the asyncio mark.


async def _mk_user(db, email="versioned-chain@test.local") -> User:
    u = User(
        id=new_id(),
        email=email,
        hashed_password="x" * 16,
        name="Chain Tester",
        plan="enterprise",
    )
    db.add(u)
    await db.flush()
    return u


async def _append_v1_row(db, user, idx: int) -> AccountabilityLedger:
    """Append a payload_version=1 row — pre-0006 shape."""
    prev = await next_previous_hash(db, user.id)
    created_at = datetime.now(timezone.utc) + timedelta(seconds=idx)
    row = AccountabilityLedger(
        id=new_id(),
        user_id=user.id,
        agent_id=f"agent-v1-{idx}",
        run_id=f"run-{idx}",
        agent_name=f"Agent v1 {idx}",
        action_type="legacy_write",
        action_detail={"index": idx},
        authorization_result="authorized",
        authorization_reason="",
        scope_id=None,
        policy_id=None,
        cost_usd=0.0,
        previous_hash=prev,
        integrity_hash="",
        policy_evidence=None,
        payload_version=1,
        created_at=created_at,
    )
    row.integrity_hash = compute_chain_hash(
        entry_to_hash_dict(row), payload_version=1
    )
    db.add(row)
    await db.flush()
    return row


async def _append_v2_row(
    db, user, idx: int, *, evidence: dict | None = None
) -> AccountabilityLedger:
    """Append a payload_version=2 row — post-0006 shape with evidence."""
    prev = await next_previous_hash(db, user.id)
    created_at = datetime.now(timezone.utc) + timedelta(seconds=idx)
    ev = evidence or {
        "schema_version": 1,
        "matched": True,
        "matched_by": "scope_rule",
        "rule_id": f"scope:test:rule-{idx}",
        "rule_name": f"Test rule {idx}",
        "expression": "action_type == 'modern_write'",
        "decision": "authorized",
        "decision_reason": "ok",
        "inspected_inputs": {"action_type": "modern_write"},
        "scope_id": None,
        "scope_name": "default",
    }
    row = AccountabilityLedger(
        id=new_id(),
        user_id=user.id,
        agent_id=f"agent-v2-{idx}",
        run_id=f"run-{idx}",
        agent_name=f"Agent v2 {idx}",
        action_type="modern_write",
        action_detail={"index": idx},
        authorization_result="authorized",
        authorization_reason="ok",
        scope_id=None,
        policy_id=None,
        cost_usd=0.0,
        previous_hash=prev,
        integrity_hash="",
        policy_evidence=ev,
        payload_version=2,
        created_at=created_at,
    )
    row.integrity_hash = compute_chain_hash(
        entry_to_hash_dict(row), payload_version=2
    )
    db.add(row)
    await db.flush()
    return row


# ── Sanity ────────────────────────────────────────────────────────────


def test_current_payload_version_is_three():
    """Pin bumps in lockstep with ledger_verify so a silent version drift
    (e.g. someone bumps the constant without updating canonical_payload)
    is caught immediately. v3 added authorization_reason to the chain
    payload so DB-write attackers cannot swap the human-readable
    justification without breaking the chain."""
    assert CURRENT_PAYLOAD_VERSION == 3


# ── Pure v1 chain (legacy state) ───────────────────────────────────────


async def test_v1_only_chain_verifies(db_session):
    user = await _mk_user(db_session, "v1@test.local")
    [await _append_v1_row(db_session, user, i) for i in range(3)]
    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
    assert result.checked == 3


# ── Pure v2 chain (post-migration steady state) ────────────────────────


async def test_v2_only_chain_verifies(db_session):
    user = await _mk_user(db_session, "v2@test.local")
    [await _append_v2_row(db_session, user, i) for i in range(3)]
    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
    assert result.checked == 3


# ── Mixed chain (the actual migration steady state) ───────────────────


async def test_mixed_v1_then_v2_chain_verifies(db_session):
    """Pre-0006 rows live at v1; rows written after the deploy live at v2.
    The chain must verify across the boundary because the verifier picks
    the canonical form per row.
    """
    user = await _mk_user(db_session, "mixed@test.local")
    v1 = [await _append_v1_row(db_session, user, i) for i in range(2)]
    v2 = [await _append_v2_row(db_session, user, i + 2) for i in range(2)]

    # First v2 row's previous_hash points at last v1 row's integrity_hash.
    assert v2[0].previous_hash == v1[-1].integrity_hash

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
    assert result.checked == 4


# ── Tamper detection ──────────────────────────────────────────────────


async def test_tamper_v2_evidence_detected(db_session):
    """Mutating policy_evidence on a v2 row breaks the chain at that row.
    This is the whole reason to include evidence in the v2 canonical form
    — without it, an admin with DB access could rewrite the matched rule
    after the fact and the chain would still verify.
    """
    user = await _mk_user(db_session, "tamper-evidence@test.local")
    [await _append_v2_row(db_session, user, i) for i in range(3)]

    # Walk the user's rows in chain order so the assertion targets the
    # known middle row.
    from sqlalchemy import select
    res = await db_session.execute(
        select(AccountabilityLedger)
        .where(AccountabilityLedger.user_id == user.id)
        .order_by(AccountabilityLedger.created_at.asc())
    )
    rows = list(res.scalars().all())
    middle = rows[1]
    tampered = dict(middle.policy_evidence)
    tampered["decision"] = "denied"  # rewrite history
    tampered["decision_reason"] = "actually denied"
    middle.policy_evidence = tampered
    await db_session.flush()

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is False
    assert result.first_bad_row_id == middle.id
    assert "integrity_hash mismatch" in (result.reason or "")


# ── Principal hook (PLAN #4) ──────────────────────────────────────────


def test_principal_filter_rejects_unknown_kind():
    """The chain walker today only supports user-kind principals.
    Asking for any other kind must raise NotImplementedError, not
    silently fall through to a query that scans every row in the table.

    This is the trip-wire for PLAN Phase 2 #6 (multi-tenant ledger
    isolation): when User gains tenant_id, this test will start
    failing on the new principal kind, forcing the implementer to
    teach _principal_filter about tenants in *one* place.
    """
    from ledger_verify import _principal_filter
    with pytest.raises(NotImplementedError) as exc:
        _principal_filter({"kind": "tenant", "id": "tenant-abc"})
    assert "tenant_id" in str(exc.value).lower()


def test_user_principal_round_trips():
    from ledger_verify import _user_principal, _principal_label
    p = _user_principal("u-1")
    assert p == {"kind": "user", "id": "u-1"}
    assert _principal_label(p) == "user:u-1"


async def test_verify_principal_chain_matches_legacy_user_chain(db_session):
    """The new principal-kind walker and the legacy user_id wrapper must
    return identical results — the wrapper is the only abstraction that
    callers should be able to skip."""
    from ledger_verify import (
        _user_principal,
        verify_principal_chain,
        verify_user_chain,
    )

    user = await _mk_user(db_session, "principal-equiv@test.local")
    [await _append_v2_row(db_session, user, i) for i in range(3)]

    legacy = await verify_user_chain(db_session, user.id)
    new = await verify_principal_chain(db_session, _user_principal(user.id))
    assert legacy.to_dict() == new.to_dict()


async def test_v1_row_unaffected_by_evidence_field(db_session):
    """Adding policy_evidence to a v1 row in-place must NOT break the
    chain (v1's canonical form ignores the field). This guards against
    a subtle migration regression: if 0006 accidentally backfilled
    evidence onto historical rows AND silently promoted them to v2,
    every historical hash would be wrong.

    The migration deliberately does neither — historical rows stay v1
    with policy_evidence=NULL. This test pins that behaviour.
    """
    user = await _mk_user(db_session, "v1-untouched@test.local")
    rows = [await _append_v1_row(db_session, user, i) for i in range(2)]

    # Pretend a future code path mistakenly writes evidence onto a v1
    # row without bumping payload_version. The chain must still verify
    # because v1 canonical form excludes policy_evidence.
    rows[0].policy_evidence = {
        "schema_version": 1,
        "matched": True,
        "matched_by": "scope_rule",
        "rule_id": "scope:fabricated",
        "rule_name": "Should not enter v1 hash",
        "expression": "fake",
        "decision": "authorized",
        "decision_reason": "fake",
        "inspected_inputs": {},
        "scope_id": None,
        "scope_name": "",
    }
    await db_session.flush()

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True


# ── v3 — authorization_reason in the canonical form ──────────────────


async def _append_v3_row(
    db, user, idx: int, *, reason: str = "ok", evidence: dict | None = None
) -> AccountabilityLedger:
    """Append a payload_version=3 row — v2 plus authorization_reason in hash."""
    prev = await next_previous_hash(db, user.id)
    created_at = datetime.now(timezone.utc) + timedelta(seconds=idx)
    ev = evidence or {
        "schema_version": 1,
        "matched": True,
        "matched_by": "scope_rule",
        "rule_id": f"scope:test:rule-{idx}",
        "rule_name": f"Test rule {idx}",
        "expression": "action_type == 'modern_write'",
        "decision": "authorized",
        "decision_reason": reason,
        "inspected_inputs": {"action_type": "modern_write"},
        "scope_id": None,
        "scope_name": "default",
    }
    row = AccountabilityLedger(
        id=new_id(),
        user_id=user.id,
        agent_id=f"agent-v3-{idx}",
        run_id=f"run-{idx}",
        agent_name=f"Agent v3 {idx}",
        action_type="modern_write",
        action_detail={"index": idx},
        authorization_result="authorized",
        authorization_reason=reason,
        scope_id=None,
        policy_id=None,
        cost_usd=0.0,
        previous_hash=prev,
        integrity_hash="",
        policy_evidence=ev,
        payload_version=3,
        created_at=created_at,
    )
    row.integrity_hash = compute_chain_hash(
        entry_to_hash_dict(row), payload_version=3
    )
    db.add(row)
    await db.flush()
    return row


async def test_v3_only_chain_verifies(db_session):
    user = await _mk_user(db_session, "v3@test.local")
    [await _append_v3_row(db_session, user, i) for i in range(3)]
    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
    assert result.checked == 3


async def test_mixed_v1_v2_v3_chain_verifies(db_session):
    """A real production chain after the v3 deploy will be a mix: pre-0006
    rows at v1, post-0006/pre-v3 rows at v2, fresh rows at v3."""
    user = await _mk_user(db_session, "mixed3@test.local")
    v1 = [await _append_v1_row(db_session, user, i) for i in range(2)]
    v2 = [await _append_v2_row(db_session, user, i + 2) for i in range(2)]
    v3 = [await _append_v3_row(db_session, user, i + 4) for i in range(2)]

    assert v2[0].previous_hash == v1[-1].integrity_hash
    assert v3[0].previous_hash == v2[-1].integrity_hash

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
    assert result.checked == 6


async def test_tamper_v3_authorization_reason_detected(db_session):
    """Mutating authorization_reason on a v3 row breaks the chain at that row.
    Pre-fix, the canonical form excluded reason and a DB-write attacker could
    swap "denied: refund > cap" for "approved by manager" undetected.
    """
    user = await _mk_user(db_session, "tamper-reason@test.local")
    [await _append_v3_row(db_session, user, i, reason=f"reason-{i}") for i in range(3)]

    from sqlalchemy import select
    res = await db_session.execute(
        select(AccountabilityLedger)
        .where(AccountabilityLedger.user_id == user.id)
        .order_by(AccountabilityLedger.created_at.asc())
    )
    rows = list(res.scalars().all())
    middle = rows[1]
    middle.authorization_reason = "tampered-by-attacker"
    await db_session.flush()

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is False
    assert result.first_bad_row_id == middle.id
    assert "integrity_hash mismatch" in (result.reason or "")


async def test_tamper_authorization_reason_on_v2_row_undetected(db_session):
    """Sanity: v2 rows do NOT include authorization_reason in their hash,
    so mutating it on a v2 row remains undetected. Documents the residual
    gap for legacy rows still in the DB after the v3 cutover.
    """
    user = await _mk_user(db_session, "v2-reason-residual@test.local")
    [await _append_v2_row(db_session, user, i) for i in range(3)]

    from sqlalchemy import select
    res = await db_session.execute(
        select(AccountabilityLedger)
        .where(AccountabilityLedger.user_id == user.id)
        .order_by(AccountabilityLedger.created_at.asc())
    )
    rows = list(res.scalars().all())
    rows[1].authorization_reason = "tampered"
    await db_session.flush()

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
