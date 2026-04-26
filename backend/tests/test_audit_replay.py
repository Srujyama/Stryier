"""PLAN #7 — offline ledger replay (audit-replay.sh's brain).

Three concentric rings:

  1. Pure-function evaluators per branch (scope_rule, hard_rule kinds,
     no_scope, no_rule). No DB. Lock the contract that decides what
     "matches the historical decision" means.
  2. Row-level replay (replay_row): routes by matched_by, returns a
     ReplayResult with the right category. Includes deferred branches,
     missing-evidence rows, malformed evidence.
  3. Export-level replay (replay_export): walks rows in (created_at,
     id) order, runs per-row integrity check, runs chain link check,
     aggregates into a ReplayReport. Loader handles JSONL + JSON
     array. Tampered rows surface separately from logical divergences.

A separate test exercises the end-to-end story — engine writes a row,
``_entry_to_dict`` serializes it, replay consumes the JSON shape and
matches. That's the contract that makes "system of record" portable.
"""

from __future__ import annotations

import hashlib
import json

import pytest
from sqlalchemy import select

from ledger_replay import (
    DEFERRED_REASONS,
    REPLAYABLE_BRANCHES,
    ReplayReport,
    _compute_chain_hash,
    _replay_hard_rule,
    _replay_no_rule,
    _replay_no_scope,
    _replay_scope_rule,
    load_rows,
    replay_export,
    replay_row,
    to_human_report,
    to_json_report,
)
from ledger_verify import compute_chain_hash as engine_chain_hash


# Most tests are sync (pure-function evaluators); the two end-to-end
# tests at the bottom are async and pytest-asyncio's auto mode picks
# them up via their `async def` signature. No file-level mark needed.


# ── 1. Pure-function evaluators ───────────────────────────────────────


def _scope_rule_evidence(*, action_type, pattern, permission):
    return {
        "schema_version": 1,
        "matched": True,
        "matched_by": "scope_rule",
        "rule_id": f"scope:test:{pattern}",
        "rule_name": f"test rule {pattern}",
        "expression": f"action_type matches {pattern!r} => {permission}",
        "decision": {"deny": "denied", "auto_approve": "authorized",
                     "require_approval": "escalated"}[permission],
        "decision_reason": "test",
        "inspected_inputs": {
            "action_type": action_type,
            "matched_pattern": pattern,
            "permission": permission,
        },
        "scope_id": "scope-1",
        "scope_name": "default",
    }


def test_scope_rule_match_authorize():
    ev = _scope_rule_evidence(
        action_type="crm_read", pattern="crm_*", permission="auto_approve",
    )
    decision, reason = _replay_scope_rule(ev)
    assert decision == "authorized"
    assert "crm_*" in reason


def test_scope_rule_match_deny():
    ev = _scope_rule_evidence(
        action_type="delete_user", pattern="delete_*", permission="deny",
    )
    decision, reason = _replay_scope_rule(ev)
    assert decision == "denied"


def test_scope_rule_pattern_drift_diverges_from_authorized():
    """Historical row said authorized via pattern 'foo_*', but the
    action_type stored on the row no longer matches that pattern.
    Replay should report 'denied' (the pattern doesn't match anymore),
    which is what the divergence flag is for."""
    ev = _scope_rule_evidence(
        action_type="bar_baz", pattern="foo_*", permission="auto_approve",
    )
    decision, _reason = _replay_scope_rule(ev)
    assert decision == "denied"


def test_scope_rule_unknown_permission_returns_empty():
    ev = _scope_rule_evidence(
        action_type="x", pattern="x", permission="auto_approve",
    )
    ev["inspected_inputs"]["permission"] = "garbage"
    decision, reason = _replay_scope_rule(ev)
    assert decision == ""
    assert "unknown permission" in reason


def test_hard_rule_self_modify_fires():
    ev = {
        "matched_by": "hard_rule",
        "rule_id": "hard:SELF_MODIFY",
        "inspected_inputs": {"action_type": "modify_own_scope"},
    }
    decision, _ = _replay_hard_rule(ev)
    assert decision == "denied"


def test_hard_rule_self_modify_no_longer_in_set():
    """If the engine constants drift (action removed from the set),
    replay reports 'authorized' — which is the right divergence
    signal."""
    ev = {
        "matched_by": "hard_rule",
        "rule_id": "hard:SELF_MODIFY",
        "inspected_inputs": {"action_type": "harmless_thing"},
    }
    decision, _ = _replay_hard_rule(ev)
    assert decision == "authorized"


def test_hard_rule_delete_plan_gate_compliance_plan_no_longer_blocks():
    ev = {
        "matched_by": "hard_rule",
        "rule_id": "hard:DELETE_PLAN_GATE",
        "inspected_inputs": {
            "action_type": "delete_user",
            "user_plan": "compliance",
        },
    }
    decision, _ = _replay_hard_rule(ev)
    assert decision == "authorized"


def test_hard_rule_delete_plan_gate_free_plan_blocks():
    ev = {
        "matched_by": "hard_rule",
        "rule_id": "hard:DELETE_PLAN_GATE",
        "inspected_inputs": {
            "action_type": "delete_user",
            "user_plan": "free",
        },
    }
    decision, _ = _replay_hard_rule(ev)
    assert decision == "denied"


def test_hard_rule_financial_fires():
    ev = {
        "matched_by": "hard_rule",
        "rule_id": "hard:FINANCIAL",
        "inspected_inputs": {
            "action_type": "process_charge",
            "category": "financial",
        },
    }
    decision, _ = _replay_hard_rule(ev)
    assert decision == "escalated"


def test_hard_rule_destructive_fires_on_drop_keyword():
    ev = {
        "matched_by": "hard_rule",
        "rule_id": "hard:DESTRUCTIVE",
        "inspected_inputs": {"action_type": "database.drop_table"},
    }
    decision, _ = _replay_hard_rule(ev)
    assert decision == "escalated"


def test_hard_rule_unknown_id_returns_empty():
    ev = {
        "matched_by": "hard_rule",
        "rule_id": "hard:NEW_RULE_THAT_DOES_NOT_EXIST",
        "inspected_inputs": {},
    }
    decision, reason = _replay_hard_rule(ev)
    assert decision == ""
    assert "unknown hard-rule" in reason


def test_no_scope_is_deterministic_deny():
    ev = {
        "matched_by": "no_scope",
        "inspected_inputs": {"user_id": "u-1", "agent_id": "mcp:abc"},
    }
    decision, _ = _replay_no_scope(ev)
    assert decision == "denied"


def test_no_rule_with_pattern_drift_signals_authorized_or_escalated():
    """The ``no_rule`` divergence collapses authorize+escalate into
    a single sentinel — replay can't tell which one without the
    engine, but it can tell the deny path drifted."""
    ev = {
        "matched_by": "no_rule",
        "inspected_inputs": {
            "action_type": "payments.refund",
            "scope_rule_patterns": ["payments.*"],
        },
    }
    decision, reason = _replay_no_rule(ev)
    assert decision == "authorized_or_escalated"
    assert "payments.*" in reason


def test_no_rule_still_no_match_stays_denied():
    ev = {
        "matched_by": "no_rule",
        "inspected_inputs": {
            "action_type": "exotic_thing",
            "scope_rule_patterns": ["crm_*", "comms.*"],
        },
    }
    decision, _ = _replay_no_rule(ev)
    assert decision == "denied"


# ── 2. Row-level replay ───────────────────────────────────────────────


def _row(*, evidence, decision="denied", row_id="row-1"):
    """Minimal v2 row shape that replay_row can consume.

    The integrity_hash is computed over the canonical v2 payload so the
    chain check passes; that lets replay_row's caller distinguish
    "tampered" from "logical divergence" downstream.
    """
    base = {
        "id": row_id,
        "user_id": "u-1",
        "agent_id": "mcp:test",
        "run_id": "",
        "action_type": (evidence.get("inspected_inputs") or {}).get(
            "action_type", "x"
        ),
        "action_detail": {},
        "authorization_result": decision,
        "policy_evidence": evidence,
        "payload_version": 2,
        "created_at": "2026-04-25T00:00:00",
        "previous_hash": "0" * 64,
    }
    base["integrity_hash"] = _compute_chain_hash(base, payload_version=2)
    return base


def test_replay_row_match_passes():
    ev = _scope_rule_evidence(
        action_type="crm_read", pattern="crm_*", permission="auto_approve",
    )
    row = _row(evidence=ev, decision="authorized")
    res = replay_row(row)
    assert res.matches is True
    assert res.category == "match"
    assert res.replayed_decision == "authorized"


def test_replay_row_divergence_flagged():
    """Row claims authorized but the pattern doesn't match action_type.
    Replay should flag the divergence as 'denied'."""
    ev = _scope_rule_evidence(
        action_type="bar_baz", pattern="foo_*", permission="auto_approve",
    )
    row = _row(evidence=ev, decision="authorized")
    res = replay_row(row)
    assert res.matches is False
    assert res.category == "divergence"
    assert res.replayed_decision == "denied"


def test_replay_row_missing_evidence_marked_missing():
    row = {
        "id": "old-1",
        "user_id": "u-1",
        "authorization_result": "denied",
        "policy_evidence": None,  # pre-0006 row
        "payload_version": 1,
        "previous_hash": "0" * 64,
        "action_type": "x",
        "action_detail": {},
        "created_at": "2026-01-01T00:00:00",
    }
    row["integrity_hash"] = _compute_chain_hash(row, payload_version=1)
    res = replay_row(row)
    assert res.matches is False
    assert res.category == "missing_evidence"
    assert "0006" in res.reason


def test_replay_row_deferred_branches_each_carry_reason():
    """All deferred branches (cost_cap, reputation, policy_engine,
    kill_switch, rate_limit, approval_replay, user_tool_grant, budget)
    must surface a reason explaining why offline replay can't handle
    them. The MVP contract is honest, not apologetic."""
    for branch, expected_reason in DEFERRED_REASONS.items():
        ev = {
            "matched_by": branch,
            "rule_id": f"{branch}:test",
            "inspected_inputs": {},
            "decision": "denied",
        }
        row = _row(evidence=ev, decision="denied", row_id=f"r-{branch}")
        res = replay_row(row)
        assert res.deferred is True, f"branch {branch} should be deferred"
        assert res.category == "deferred"
        assert res.reason == expected_reason


def test_replay_row_unknown_matched_by_treated_as_deferred():
    """A matched_by value the verifier doesn't know about is deferred,
    not a crash. Future engine taxonomy changes shouldn't break running
    CI verifiers."""
    ev = {
        "matched_by": "future_rule_kind",
        "rule_id": "future:x",
        "inspected_inputs": {},
    }
    row = _row(evidence=ev, decision="denied")
    res = replay_row(row)
    assert res.deferred is True
    assert "unknown matched_by" in res.reason


def test_replay_row_malformed_scope_evidence_marked_malformed():
    """Scope evidence missing inputs (e.g. matched_pattern) can't
    be replayed; flag as malformed so the auditor investigates the row."""
    ev = _scope_rule_evidence(
        action_type="x", pattern="x", permission="auto_approve",
    )
    ev["inspected_inputs"].pop("matched_pattern")
    row = _row(evidence=ev, decision="authorized")
    res = replay_row(row)
    assert res.matches is False
    assert res.category == "malformed"


# ── 3. Export-level replay ────────────────────────────────────────────


def _build_chain(rows: list[dict]) -> list[dict]:
    """Rewrite previous_hash + integrity_hash so a list of v2 rows
    forms a valid chain in order. Used to seed end-to-end tests."""
    prev = "0" * 64
    out = []
    for r in rows:
        r2 = dict(r)
        r2["previous_hash"] = prev
        r2["integrity_hash"] = _compute_chain_hash(r2, payload_version=int(r2.get("payload_version") or 2))
        out.append(r2)
        prev = r2["integrity_hash"]
    return out


def test_replay_export_all_pass_on_clean_chain():
    rows = _build_chain([
        _row(
            evidence=_scope_rule_evidence(
                action_type="crm_read", pattern="crm_*", permission="auto_approve",
            ),
            decision="authorized",
            row_id="r-1",
        ),
        _row(
            evidence={
                "matched_by": "hard_rule",
                "rule_id": "hard:SELF_MODIFY",
                "inspected_inputs": {"action_type": "modify_own_scope"},
                "decision": "denied",
            },
            decision="denied",
            row_id="r-2",
        ),
    ])
    report = replay_export(rows)
    assert report.rows_total == 2
    assert report.rows_replayed == 2
    assert report.rows_passed == 2
    assert report.rows_diverged == 0
    assert report.rows_tampered == 0
    assert report.chain_ok is True
    assert report.all_pass is True


def test_replay_export_detects_tampered_decision():
    rows = _build_chain([
        _row(
            evidence=_scope_rule_evidence(
                action_type="crm_read", pattern="crm_*", permission="auto_approve",
            ),
            decision="authorized",
            row_id="r-1",
        ),
    ])
    # Tamper: rewrite the decision in-place without recomputing the hash.
    rows[0]["authorization_result"] = "denied"
    report = replay_export(rows)
    assert report.rows_tampered == 1
    assert report.tampered[0].row_id == "r-1"
    assert report.all_pass is False


def test_replay_export_chain_break_reported():
    """If previous_hash points at the wrong predecessor, the chain
    walker flags the broken link separately from per-row tamper."""
    rows = _build_chain([
        _row(
            evidence=_scope_rule_evidence(
                action_type="crm_read", pattern="crm_*", permission="auto_approve",
            ),
            decision="authorized",
            row_id="r-1",
        ),
        _row(
            evidence=_scope_rule_evidence(
                action_type="crm_read", pattern="crm_*", permission="auto_approve",
            ),
            decision="authorized",
            row_id="r-2",
        ),
    ])
    # Break the chain: rewrite r-2.previous_hash to a bogus value, but
    # recompute its integrity_hash so the per-row check passes. Now
    # only the chain walker can catch the break.
    rows[1]["previous_hash"] = "f" * 64
    rows[1]["integrity_hash"] = _compute_chain_hash(rows[1], payload_version=2)

    report = replay_export(rows)
    assert report.chain_ok is False
    assert report.chain_first_bad_row_id == "r-2"
    assert report.all_pass is False


def test_replay_export_deferred_rows_dont_fail_overall():
    """A pure-deferred export (e.g. all cost_cap rows) is not a
    failure — it's an honest 'cannot replay offline' report."""
    rows = _build_chain([
        _row(
            evidence={
                "matched_by": "cost_cap",
                "rule_id": "scope:s:cost_caps.daily",
                "inspected_inputs": {"daily_cap": 5.0},
                "decision": "escalated",
            },
            decision="escalated",
            row_id=f"r-{i}",
        )
        for i in range(3)
    ])
    report = replay_export(rows)
    assert report.rows_deferred == 3
    assert report.deferred_by_branch.get("cost_cap") == 3
    assert report.rows_passed == 0
    assert report.all_pass is True  # nothing failed; just nothing replayed


def test_replay_export_empty_input_passes():
    report = replay_export([])
    assert report.rows_total == 0
    assert report.all_pass is True


# ── 4. Loader ─────────────────────────────────────────────────────────


def test_load_rows_jsonl():
    text = '\n'.join([
        json.dumps({"id": "r1", "x": 1}),
        json.dumps({"id": "r2", "x": 2}),
        "",  # blank line tolerated
        json.dumps({"id": "r3", "x": 3}),
    ])
    rows = load_rows(text)
    assert len(rows) == 3
    assert [r["id"] for r in rows] == ["r1", "r2", "r3"]


def test_load_rows_json_array():
    text = json.dumps([{"id": "r1"}, {"id": "r2"}])
    rows = load_rows(text)
    assert len(rows) == 2


def test_load_rows_empty_string():
    assert load_rows("") == []


def test_load_rows_jsonl_bad_line_raises_with_line_number():
    text = '{"id": "r1"}\n{not valid json}\n'
    with pytest.raises(ValueError) as exc:
        load_rows(text)
    assert "line 2" in str(exc.value)


def test_load_rows_array_of_non_objects_rejected():
    with pytest.raises(ValueError):
        load_rows('["not an object"]')


# ── 5. Reports ────────────────────────────────────────────────────────


def test_to_json_report_shape_is_stable():
    report = ReplayReport(rows_total=0)
    out = to_json_report(report)
    assert out["report_version"] == "1.0"
    assert "all_pass" in out
    assert "chain" in out
    assert isinstance(out["divergences"], list)
    assert isinstance(out["tampered"], list)


def test_to_human_report_includes_pass_count():
    rows = _build_chain([
        _row(
            evidence=_scope_rule_evidence(
                action_type="crm_read", pattern="crm_*", permission="auto_approve",
            ),
            decision="authorized",
        ),
    ])
    report = replay_export(rows)
    text = to_human_report(report, export_label="test.jsonl")
    assert "PASS" in text
    assert "Verdict: PASS" in text


# ── 6. Hash compatibility with the engine's chain hash ────────────────


def test_replay_chain_hash_matches_engine_chain_hash_v2():
    """The replay tool reimplements the canonical-v2 payload to stay
    SQLAlchemy-free. This test pins drift: if the engine adds a field
    to the v2 canonical form and the replay tool doesn't, the two
    hashes diverge and customers see false-positive 'tampered' reports
    on every row. Catch it before that ships."""
    row = {
        "id": "h-1",
        "user_id": "u-1",
        "agent_id": "mcp:test",
        "run_id": "",
        "action_type": "crm_read",
        "action_detail": {"x": 1},
        "authorization_result": "authorized",
        "policy_evidence": _scope_rule_evidence(
            action_type="crm_read", pattern="crm_*", permission="auto_approve",
        ),
        "previous_hash": "0" * 64,
        "created_at": "2026-04-25T12:00:00",
    }
    replay_hash = _compute_chain_hash(row, payload_version=2)
    engine_hash = engine_chain_hash(row, payload_version=2)
    assert replay_hash == engine_hash


def test_replay_chain_hash_matches_engine_chain_hash_v1():
    row = {
        "id": "h-1",
        "user_id": "u-1",
        "agent_id": "mcp:test",
        "run_id": "",
        "action_type": "crm_read",
        "action_detail": {},
        "authorization_result": "authorized",
        "previous_hash": "0" * 64,
        "created_at": "2026-04-25T12:00:00",
    }
    assert _compute_chain_hash(row, payload_version=1) == engine_chain_hash(
        row, payload_version=1,
    )


# ── 7. End-to-end: engine writes → serialize → replay ─────────────────


from models import AccountabilityLedger, AuthorizationScope, new_id  # noqa: E402
from routes_ledger import _entry_to_dict  # noqa: E402
from tests.harness.fixtures import make_user  # noqa: E402


async def _make_scope(db, user_id, *, rules):
    s = AuthorizationScope(
        id=new_id(), user_id=user_id, name="default", is_default=True,
        rules=rules, cost_caps={},
    )
    db.add(s)
    await db.commit()
    await db.refresh(s)
    return s


async def test_engine_to_replay_round_trip(db_session):
    """The contract that makes 'system of record' portable: a row the
    engine wrote, serialized via the SAME function the API uses,
    re-derives to the same decision via the offline replay tool.
    """
    from governance_engine import evaluate_action

    user = await make_user(db_session)
    await _make_scope(
        db_session, user.id,
        rules=[{"action_type": "payments.refund", "permission": "deny"}],
    )

    out = await evaluate_action(
        agent_id=f"mcp:{new_id()}",
        action_type="payments.refund",
        action_detail={"amount": 1000},
        cost_estimate=0.0,
        user_id=user.id,
        db=db_session,
    )
    assert out["result"] == "denied"

    # Pull the row + serialize via the production helper.
    row_orm = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == out["ledger_entry_id"]
        )
    )).scalar_one()
    row_dict = _entry_to_dict(row_orm)
    # _entry_to_dict returns ISO-string created_at; replay accepts that.
    res = replay_row(row_dict)
    assert res.matches is True, f"replay diverged: {res.reason}"
    assert res.category == "match"
    assert res.replayed_decision == "denied"


async def test_engine_to_replay_detects_real_policy_mutation(db_session):
    """Mutate the scope rule between decision and replay: replay
    surfaces the divergence. This is the customer-facing demo of why
    the system-of-record claim is true even when the policy moves."""
    from governance_engine import evaluate_action

    user = await make_user(db_session)
    scope = await _make_scope(
        db_session, user.id,
        rules=[{"action_type": "payments.refund", "permission": "auto_approve"}],
    )

    out = await evaluate_action(
        agent_id=f"mcp:{new_id()}",
        action_type="payments.refund",
        action_detail={"amount": 1000, "category": "financial"},
        cost_estimate=0.0,
        user_id=user.id,
        db=db_session,
    )
    # The financial hard rule fires before scope auto_approve, so this
    # row's matched_by is "hard_rule" not "scope_rule" — still useful
    # for the round-trip but not the mutation demo. Use a non-financial
    # action_type for the mutation case instead.
    if out["policy_evidence"]["matched_by"] != "scope_rule":
        # Re-do with a non-financial action.
        out = await evaluate_action(
            agent_id=f"mcp:{new_id()}",
            action_type="harmless_thing",
            action_detail={},
            cost_estimate=0.0,
            user_id=user.id,
            db=db_session,
        )
        # No matching rule path → no_rule deny. Mutate to add a matching
        # rule, then replay should report a no_rule divergence.
        assert out["policy_evidence"]["matched_by"] == "no_rule"

    row_orm = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == out["ledger_entry_id"]
        )
    )).scalar_one()
    historical_row = _entry_to_dict(row_orm)

    # Replay BEFORE mutation — must match.
    pre = replay_row(historical_row)
    assert pre.matches is True

    # Mutate: simulate the inputs changing between decision and replay
    # by tweaking the inspected_inputs in a way the replay logic will
    # detect. (The on-disk row is immutable; we mutate the dict the
    # replay tool consumes.)
    mutated = json.loads(json.dumps(historical_row))
    mutated["policy_evidence"]["inspected_inputs"]["scope_rule_patterns"] = (
        ["harmless_*"]  # now matches — divergence from the historical "denied"
    )
    # Recompute the integrity_hash so the per-row tamper check doesn't
    # short-circuit before the logical replay runs (we want to test the
    # replay layer here, not the tamper layer).
    mutated["integrity_hash"] = _compute_chain_hash(
        mutated, payload_version=2,
    )

    post = replay_row(mutated)
    assert post.matches is False
    assert post.category == "divergence"
    assert post.replayed_decision == "authorized_or_escalated"
