"""Destructive-action quorum rule — MaliciousAgent persona ask, 2026-04-23.

Two things under test:

1. ``is_destructive_action`` catches the class of tool names a customer
   would forget to author a deny rule for.
2. ``_get_required_approvals`` returns the destructive quorum count
   regardless of plan features — plan matters only for non-destructive
   actions.
"""

import pytest

from governance_engine import (
    DESTRUCTIVE_ACTION_KEYWORDS,
    DESTRUCTIVE_MIN_APPROVERS,
    _get_required_approvals,
    is_destructive_action,
)


def test_is_destructive_matches_common_destructive_verbs():
    # Exact action_type strings agents commonly use.
    for name in (
        "delete_account",
        "delete_record",
        "database.drop_table",
        "storage.revoke_key",
        "iam.purge_user",
        "secrets.wipe",
        "records.truncate",
        "instance.terminate",
        "bank.transfer_funds",
    ):
        assert is_destructive_action(name), f"expected destructive: {name}"


def test_is_destructive_rejects_read_and_benign_writes():
    for name in (
        "crm_read",
        "email_send",
        "gmail.send_email",
        "calendar.create_event",
        "payments.create_refund",  # financial but not destructive — handled separately
        "",
        "notify_user",
    ):
        assert not is_destructive_action(name), f"did not expect destructive: {name}"


def test_destructive_keywords_are_lowercase():
    # The check normalises action_type to lowercase — if a keyword is
    # ever authored uppercase the rule silently misses. This test is
    # a guard against a future edit that breaks that invariant.
    for kw in DESTRUCTIVE_ACTION_KEYWORDS:
        assert kw == kw.lower(), f"keyword {kw!r} must be lowercase"


def test_destructive_min_approvers_is_at_least_two():
    # The whole point of the quorum is that one person can't unilaterally
    # authorize a DROP TABLE. Anything less than 2 is a bug.
    assert DESTRUCTIVE_MIN_APPROVERS >= 2


@pytest.mark.asyncio
async def test_required_approvals_destructive_forces_quorum(db_session, harness_user):
    """Even for a free-tier user with no GovernanceSubscription, a
    destructive action gets the destructive quorum count."""
    required = await _get_required_approvals(
        db_session, harness_user.id, action_type="database.drop_table"
    )
    assert required == DESTRUCTIVE_MIN_APPROVERS


@pytest.mark.asyncio
async def test_required_approvals_non_destructive_defaults_to_one(db_session, harness_user):
    required = await _get_required_approvals(
        db_session, harness_user.id, action_type="email_send"
    )
    assert required == 1


@pytest.mark.asyncio
async def test_required_approvals_compliance_plan_bumps_non_destructive(
    db_session, harness_user
):
    """Compliance plan flips multi_approver → 2 on ANY escalation,
    including non-destructive ones."""
    from models import GovernanceSubscription, new_id

    db_session.add(
        GovernanceSubscription(
            id=new_id(),
            user_id=harness_user.id,
            plan="compliance",
            status="active",
            features={"multi_approver": True},
        )
    )
    await db_session.commit()

    required = await _get_required_approvals(
        db_session, harness_user.id, action_type="email_send"
    )
    assert required == 2


@pytest.mark.asyncio
async def test_required_approvals_destructive_beats_plan(db_session, harness_user):
    """Destructive action on free tier: still 2 approvers. The rule is
    action-type-driven, plan can only raise the bar further."""
    required = await _get_required_approvals(
        db_session, harness_user.id, action_type="iam.revoke_all_permissions"
    )
    assert required == DESTRUCTIVE_MIN_APPROVERS
