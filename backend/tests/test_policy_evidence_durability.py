"""PLAN #1.9 — historical evidence must survive policy mutation.

This is the test that proves the system-of-record claim. We:

1. Configure a deny rule on a scope.
2. Run a tool call → captured as a denied ledger row with evidence.
3. Mutate the scope: delete the rule entirely, then delete the scope.
4. Re-walk the chain: the historical row's evidence is unchanged AND
   the chain still verifies.
5. Re-evaluate the SAME action against the now-mutated policy: result
   differs (the rule is gone, so the secure-by-default no_rule path
   fires) — but the historical row's evidence still says ``denied`` for
   the original reason.

If any step regresses, the "system of record" claim is a marketing lie.
"""

from __future__ import annotations

import pytest
from sqlalchemy import delete, select

from models import (
    AccountabilityLedger,
    AuthorizationScope,
    new_id,
)
from ledger_verify import verify_user_chain
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


async def _make_scope(db, user_id, *, rules):
    scope = AuthorizationScope(
        id=new_id(),
        user_id=user_id,
        name="default",
        is_default=True,
        rules=rules,
        cost_caps={},
    )
    db.add(scope)
    await db.commit()
    await db.refresh(scope)
    return scope


async def test_historical_evidence_survives_policy_mutation(db_session):
    from governance_engine import evaluate_action

    user = await make_user(db_session)
    scope = await _make_scope(
        db_session, user.id,
        rules=[{"action_type": "payments.refund", "permission": "deny"}],
    )

    # ── 1. Original decision: denied by the deny rule. ──
    out1 = await evaluate_action(
        agent_id=f"mcp:{new_id()}",
        action_type="payments.refund",
        action_detail={"amount": 1000, "currency": "usd"},
        cost_estimate=0.0,
        user_id=user.id,
        db=db_session,
    )
    assert out1["result"] == "denied"
    assert out1["policy_evidence"]["matched_by"] == "scope_rule"
    assert out1["policy_evidence"]["decision"] == "denied"
    original_evidence = dict(out1["policy_evidence"])  # snapshot
    original_ledger_id = out1["ledger_entry_id"]

    # Capture the row from disk so we know what's persisted.
    orig_row = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == original_ledger_id
        )
    )).scalar_one()
    assert orig_row.policy_evidence == original_evidence
    from ledger_verify import CURRENT_PAYLOAD_VERSION
    assert orig_row.payload_version == CURRENT_PAYLOAD_VERSION
    orig_integrity = orig_row.integrity_hash

    # Verify the chain BEFORE mutation.
    pre = await verify_user_chain(db_session, user.id)
    assert pre.ok is True

    # ── 2. Mutate the policy: drop the deny rule entirely. ──
    # In real life an admin might "soften" a rule from deny to
    # auto_approve and deploy. From a forensics standpoint the worst
    # case is the rule disappearing — there is literally no current
    # config that would explain the historical denial.
    await db_session.execute(
        delete(AuthorizationScope).where(AuthorizationScope.id == scope.id)
    )
    await db_session.commit()

    # ── 3. Re-walk the chain — historical row + hash unchanged. ──
    surv_row = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == original_ledger_id
        )
    )).scalar_one()
    assert surv_row.policy_evidence == original_evidence
    assert surv_row.integrity_hash == orig_integrity, (
        "policy mutation must not retroactively alter the historical hash"
    )

    post = await verify_user_chain(db_session, user.id)
    assert post.ok is True, (
        f"chain broke after policy mutation: {post.reason}"
    )

    # ── 4. Re-evaluate the SAME action — current decision differs. ──
    out2 = await evaluate_action(
        agent_id=f"mcp:{new_id()}",
        action_type="payments.refund",
        action_detail={"amount": 1000, "currency": "usd"},
        cost_estimate=0.0,
        user_id=user.id,
        db=db_session,
    )
    # Scope is gone → no_scope hard rule fires (deny by default). The
    # decision is still "denied" but for a *different reason*, which is
    # exactly what the historical evidence captures.
    assert out2["result"] == "denied"
    assert out2["policy_evidence"]["matched_by"] == "no_scope"
    assert out2["policy_evidence"]["matched_by"] != original_evidence["matched_by"]
    assert (
        out2["policy_evidence"]["decision_reason"]
        != original_evidence["decision_reason"]
    )

    # The historical row STILL says it was denied by the scope_rule —
    # the replay tool (Phase 2 #7) can therefore reconstruct the
    # original decision context without needing the deleted rule.


async def test_policy_evidence_round_trip_via_ledger_api(db_session):
    """The /api/governance/ledger response shape must include the new
    evidence + payload_version fields so the SPA / replay tool can
    consume them without re-querying the engine."""
    from governance_engine import evaluate_action
    from routes_ledger import _entry_to_dict

    user = await make_user(db_session)
    await _make_scope(
        db_session, user.id,
        rules=[{"action_type": "*", "permission": "deny"}],
    )

    out = await evaluate_action(
        agent_id=f"mcp:{new_id()}",
        action_type="anything",
        action_detail={},
        cost_estimate=0.0,
        user_id=user.id,
        db=db_session,
    )
    assert out["result"] == "denied"

    row = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == out["ledger_entry_id"]
        )
    )).scalar_one()
    serialized = _entry_to_dict(row)

    assert "policy_evidence" in serialized
    assert "payload_version" in serialized
    from ledger_verify import CURRENT_PAYLOAD_VERSION
    assert serialized["payload_version"] == CURRENT_PAYLOAD_VERSION
    assert serialized["policy_evidence"]["matched_by"] == "scope_rule"
    assert serialized["policy_evidence"]["decision"] == "denied"
