"""Offline ledger replay (PLAN #7).

Pure-function forensics over an AccountabilityLedger export. Given a
v2 ledger row (carrying ``policy_evidence`` from PLAN #1), re-derive
the decision *without* running the engine and without touching the DB.
A divergence means one of:

  * the historical row was tampered (caught earlier by chain hash),
  * the rule logic in the engine has changed since the row was
    written (drift — the actual signal compliance customers want),
  * the engine is non-deterministic (a bug, file an issue).

This module is the brain behind ``tools/audit-replay.sh``. It must
remain pure — no SQLAlchemy, no DB session, no HTTP — so the same
code runs in CI on a customer's compliance export with only Python
on the path.

Scope (v1):

  Replayable offline (the four pure-function branches):
    - scope_rule  — re-run pattern match + permission lookup
    - hard_rule   — re-evaluate the deterministic architectural rules
                    (SELF_MODIFY, DELETE_PLAN_GATE, FINANCIAL,
                    AGENT_SPAWN, DESTRUCTIVE)
    - no_scope    — structural: deny-by-default when no scope
    - no_rule     — structural: deny-by-default when scope misses

  Deferred (need engine state we don't snapshot per-row):
    - cost_cap         — per-run/daily/monthly aggregates
    - reputation       — live agent.compliance_score / total_actions
    - policy_engine    — custom policy state at decision time
    - kill_switch      — live agent.kill_switch flag
    - rate_limit       — live bucket state
    - approval_replay  — needs Escalation row state
    - user_tool_grant  — needs UserToolGrant row state

  Deferred branches return ``deferred=True`` with a reason. The MVP
  contract is "70% of rows replay offline; the remaining 30% need a
  backend round-trip" — that's an honest claim, not an apologetic one.

Constants are mirrored from ``governance_engine`` rather than imported
so this module stays import-light (compliance customers don't want to
pull SQLAlchemy + asyncpg into their CI). If the engine's constants
drift, ``test_audit_replay`` will catch it.
"""

from __future__ import annotations

import fnmatch
import json
from dataclasses import dataclass, field
from typing import Any, Optional


# ── Constants (mirrored from governance_engine for import-lightness) ──

SELF_MODIFY_ACTIONS = frozenset({"modify_own_scope", "modify_scope", "update_scope"})
FINANCIAL_KEYWORDS = frozenset({
    "payment", "refund", "transfer", "payout", "charge", "subscription",
})
AGENT_SPAWN_KEYWORDS = frozenset({"create_agent", "spawn_agent"})
DESTRUCTIVE_ACTION_KEYWORDS = frozenset({
    "delete", "drop", "destroy", "revoke", "purge", "wipe",
    "truncate", "terminate", "transfer",
})
COMPLIANCE_PLANS = frozenset({"enterprise", "compliance"})

# matched_by values that are pure-function-replayable in v1.
REPLAYABLE_BRANCHES = frozenset({"scope_rule", "hard_rule", "no_scope", "no_rule"})

# matched_by values explicitly out of scope today, with the reason
# stored so the report can explain the skip honestly.
DEFERRED_REASONS: dict[str, str] = {
    "cost_cap": (
        "depends on per-run/daily/monthly ledger aggregates not stored on the row"
    ),
    "reputation": (
        "depends on live agent.compliance_score and total_actions not stored on the row"
    ),
    "policy_engine": (
        "depends on the GovernancePolicy state at decision time (not snapshotted per-row)"
    ),
    "kill_switch": (
        "depends on the live agent.kill_switch flag (not stored on the row)"
    ),
    "rate_limit": (
        "depends on the live in-process or Redis rate-limit bucket state"
    ),
    "approval_replay": (
        "depends on the Escalation row referenced by the resume marker"
    ),
    "user_tool_grant": (
        "depends on the live UserToolGrant row for the (user, tool) pair"
    ),
    "budget": (
        "depends on the live Budget reservation state"
    ),
}


# ── Result dataclasses ────────────────────────────────────────────────


@dataclass
class ReplayResult:
    """Outcome of replaying one ledger row."""
    row_id: str
    matched_by: str
    historical_decision: str
    replayed_decision: Optional[str]
    matches: bool
    deferred: bool = False
    reason: str = ""
    # Reason categories: "match", "divergence", "deferred",
    # "missing_evidence", "malformed", "tampered".
    category: str = "match"

    def to_dict(self) -> dict:
        return {
            "row_id": self.row_id,
            "matched_by": self.matched_by,
            "historical_decision": self.historical_decision,
            "replayed_decision": self.replayed_decision,
            "matches": self.matches,
            "deferred": self.deferred,
            "reason": self.reason,
            "category": self.category,
        }


@dataclass
class ReplayReport:
    """Aggregate results for a whole export."""
    rows_total: int = 0
    rows_replayed: int = 0
    rows_passed: int = 0
    rows_diverged: int = 0
    rows_deferred: int = 0
    rows_malformed: int = 0
    rows_tampered: int = 0
    deferred_by_branch: dict[str, int] = field(default_factory=dict)
    divergences: list[ReplayResult] = field(default_factory=list)
    tampered: list[ReplayResult] = field(default_factory=list)
    chain_ok: Optional[bool] = None
    chain_first_bad_row_id: Optional[str] = None
    chain_reason: Optional[str] = None

    @property
    def all_pass(self) -> bool:
        """True when every replayable row matched its historical decision
        AND the chain integrity check passed (or was skipped)."""
        return (
            self.rows_diverged == 0
            and self.rows_tampered == 0
            and self.rows_malformed == 0
            and (self.chain_ok is None or self.chain_ok is True)
        )


# ── Pure-function evaluators ──────────────────────────────────────────


def _match_pattern(pattern: str, action_type: str) -> bool:
    """fnmatch-style match. Mirrors ``governance_engine.match_action_type``."""
    return fnmatch.fnmatch(action_type, pattern)


def _replay_scope_rule(evidence: dict) -> tuple[str, str]:
    """Reproduce a scope-rule decision from the inspected_inputs.

    The historical row stored the pattern that matched, the permission
    that fired, and the action_type. We re-check the pattern against
    the action_type and re-derive the decision from the permission.

    Returns (replayed_decision, reason).
    """
    inputs = evidence.get("inspected_inputs") or {}
    action_type = inputs.get("action_type", "")
    pattern = inputs.get("matched_pattern", "")
    permission = inputs.get("permission", "")

    if not action_type or not pattern:
        return ("", "scope_rule evidence missing action_type or matched_pattern")

    if not _match_pattern(pattern, action_type):
        return (
            "denied",
            f"action_type {action_type!r} no longer matches pattern {pattern!r}",
        )

    if permission == "deny":
        return ("denied", f"scope rule {pattern!r} => deny")
    if permission == "auto_approve":
        return ("authorized", f"scope rule {pattern!r} => auto_approve")
    if permission == "require_approval":
        return ("escalated", f"scope rule {pattern!r} => require_approval")

    return ("", f"unknown permission {permission!r} in scope rule evidence")


def _replay_hard_rule(evidence: dict) -> tuple[str, str]:
    """Reproduce a hard-rule decision. Routes by rule_id since each
    hard rule has its own evaluation predicate.

    Returns (replayed_decision, reason).
    """
    rule_id = evidence.get("rule_id", "")
    inputs = evidence.get("inspected_inputs") or {}

    if rule_id == "hard:SELF_MODIFY":
        action_type = inputs.get("action_type", "")
        if action_type in SELF_MODIFY_ACTIONS:
            return ("denied", "action_type is in SELF_MODIFY_ACTIONS")
        return (
            "authorized",
            f"action_type {action_type!r} is no longer in SELF_MODIFY_ACTIONS",
        )

    if rule_id == "hard:DELETE_PLAN_GATE":
        action_type = (inputs.get("action_type") or "").lower()
        user_plan = (inputs.get("user_plan") or "").lower()
        if "delete" not in action_type:
            return (
                "authorized",
                f"action_type {action_type!r} no longer contains 'delete'",
            )
        if user_plan in COMPLIANCE_PLANS:
            return (
                "authorized",
                f"user_plan {user_plan!r} is now in COMPLIANCE_PLANS",
            )
        return ("denied", "delete + non-compliance plan")

    if rule_id == "hard:FINANCIAL":
        action_type = (inputs.get("action_type") or "").lower()
        category = (inputs.get("category") or "").lower()
        is_financial = category == "financial"
        has_kw = any(kw in action_type for kw in FINANCIAL_KEYWORDS)
        if is_financial and has_kw:
            return ("escalated", "financial category + money-movement keyword")
        return (
            "authorized",
            "no longer matches financial+keyword (category or keyword changed)",
        )

    if rule_id == "hard:AGENT_SPAWN":
        action_type = (inputs.get("action_type") or "").lower()
        if any(kw in action_type for kw in AGENT_SPAWN_KEYWORDS):
            return ("escalated", "action_type matches AGENT_SPAWN_KEYWORDS")
        return (
            "authorized",
            f"action_type {action_type!r} no longer matches AGENT_SPAWN_KEYWORDS",
        )

    if rule_id == "hard:DESTRUCTIVE":
        action_type = (inputs.get("action_type") or "").lower()
        if any(kw in action_type for kw in DESTRUCTIVE_ACTION_KEYWORDS):
            return (
                "escalated",
                "action_type matches DESTRUCTIVE_ACTION_KEYWORDS",
            )
        return (
            "authorized",
            f"action_type {action_type!r} no longer matches DESTRUCTIVE_ACTION_KEYWORDS",
        )

    return ("", f"unknown hard-rule rule_id {rule_id!r}")


def _replay_no_scope(evidence: dict) -> tuple[str, str]:
    """The no_scope rule fires when the user has no AuthorizationScope.
    Replay is structural — if evidence says the rule fired, the decision
    is always 'denied'. This branch exists to validate the row's shape
    is consistent (matched_by + decision align).
    """
    inputs = evidence.get("inspected_inputs") or {}
    if not inputs.get("user_id"):
        return ("", "no_scope evidence missing user_id")
    return ("denied", "no_scope is a deterministic deny")


def _replay_no_rule(evidence: dict) -> tuple[str, str]:
    """The no_rule rule fires when a scope exists but no rule matches
    the action_type. Replay re-runs the pattern check against the
    stored scope_rule_patterns list — if any pattern now matches, the
    decision drifted.
    """
    inputs = evidence.get("inspected_inputs") or {}
    action_type = inputs.get("action_type", "")
    patterns = inputs.get("scope_rule_patterns") or []
    if not action_type:
        return ("", "no_rule evidence missing action_type")

    for p in patterns:
        if _match_pattern(p, action_type):
            return (
                "authorized_or_escalated",
                f"pattern {p!r} now matches action_type — was no-match at decision time",
            )
    return ("denied", "no pattern matches; deterministic deny stands")


# ── Row-level replay ──────────────────────────────────────────────────


def replay_row(row: dict) -> ReplayResult:
    """Replay one ledger row offline. ``row`` must be the dict shape
    produced by ``backend/routes_ledger.py::_entry_to_dict``.
    """
    row_id = str(row.get("id") or "")
    historical = str(row.get("authorization_result") or "")
    evidence = row.get("policy_evidence")

    if not isinstance(evidence, dict):
        return ReplayResult(
            row_id=row_id,
            matched_by="",
            historical_decision=historical,
            replayed_decision=None,
            matches=False,
            deferred=False,
            reason=(
                "row has no policy_evidence — likely written before the 0006 "
                "migration; cannot be replayed offline"
            ),
            category="missing_evidence",
        )

    matched_by = str(evidence.get("matched_by") or "")

    if matched_by in DEFERRED_REASONS:
        return ReplayResult(
            row_id=row_id,
            matched_by=matched_by,
            historical_decision=historical,
            replayed_decision=None,
            matches=False,
            deferred=True,
            reason=DEFERRED_REASONS[matched_by],
            category="deferred",
        )

    if matched_by not in REPLAYABLE_BRANCHES:
        return ReplayResult(
            row_id=row_id,
            matched_by=matched_by,
            historical_decision=historical,
            replayed_decision=None,
            matches=False,
            deferred=True,
            reason=(
                f"unknown matched_by {matched_by!r}; treat as deferred so a "
                f"future engine taxonomy change doesn't crash the verifier"
            ),
            category="deferred",
        )

    # Route to the right pure evaluator.
    evaluator = {
        "scope_rule": _replay_scope_rule,
        "hard_rule": _replay_hard_rule,
        "no_scope": _replay_no_scope,
        "no_rule": _replay_no_rule,
    }[matched_by]

    replayed, reason = evaluator(evidence)
    if not replayed:
        return ReplayResult(
            row_id=row_id,
            matched_by=matched_by,
            historical_decision=historical,
            replayed_decision=None,
            matches=False,
            deferred=False,
            reason=reason,
            category="malformed",
        )

    # ``no_rule`` divergence collapses both authorize and escalate into
    # a single "drifted off the deny path" sentinel — we can't tell
    # which one without re-running the engine.
    historical_norm = historical
    matches = (replayed == historical) or (
        matched_by == "no_rule"
        and replayed == "authorized_or_escalated"
        and historical_norm in {"authorized", "escalated"}
    )

    return ReplayResult(
        row_id=row_id,
        matched_by=matched_by,
        historical_decision=historical,
        replayed_decision=replayed,
        matches=matches,
        deferred=False,
        reason=reason if not matches else "match",
        category="match" if matches else "divergence",
    )


# ── Chain-integrity check (offline) ───────────────────────────────────


def _canonical_payload_v1(row: dict) -> dict:
    """v1 canonical form — the legacy 9-field shape from
    ``ledger_verify._canonical_v1``. Mirrored here so this module
    stays SQLAlchemy-free.
    """
    created_at = row.get("created_at") or ""
    return {
        "id": row.get("id") or "",
        "user_id": row.get("user_id") or "",
        "agent_id": row.get("agent_id") or "",
        "run_id": row.get("run_id") or "",
        "action_type": row.get("action_type") or "",
        "action_detail": row.get("action_detail") or {},
        "authorization_result": row.get("authorization_result") or "",
        "created_at": str(created_at),
        "previous_hash": row.get("previous_hash") or ("0" * 64),
    }


def _canonical_payload_v2(row: dict) -> dict:
    """v2 canonical form — v1 plus policy_evidence. Mirrors
    ``ledger_verify._canonical_v2``."""
    payload = _canonical_payload_v1(row)
    payload["policy_evidence"] = row.get("policy_evidence")
    return payload


def _compute_chain_hash(row: dict, *, payload_version: int) -> str:
    """Replay-side chain hash. Sorted-key JSON, SHA-256 hex.

    Note: this duplicates ``ledger_verify.compute_chain_hash`` on
    purpose — the replay tool must work with only Python on the path,
    not SQLAlchemy + asyncpg + the rest of the backend stack. Drift is
    caught by the test that compares both implementations against each
    other on real rows.
    """
    import hashlib

    if payload_version == 1:
        payload = _canonical_payload_v1(row)
    elif payload_version == 2:
        payload = _canonical_payload_v2(row)
    else:
        raise ValueError(f"unknown payload_version {payload_version!r}")

    raw = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _verify_row_integrity(row: dict) -> tuple[bool, str]:
    """Verify a single row's integrity_hash against its canonical payload.

    Returns (ok, reason). The replay walker uses this to flag tampered
    rows separately from logical divergences — they're a different kind
    of finding for the auditor.
    """
    stored = str(row.get("integrity_hash") or "")
    if not stored:
        return (False, "row has no integrity_hash")
    payload_version = int(row.get("payload_version") or 1)
    try:
        expected = _compute_chain_hash(row, payload_version=payload_version)
    except ValueError as exc:
        return (False, str(exc))
    if stored != expected:
        return (
            False,
            f"integrity_hash mismatch (v{payload_version}): "
            f"stored={stored[:16]}… expected={expected[:16]}…",
        )
    return (True, "")


def _verify_chain_links(rows: list[dict]) -> tuple[bool, Optional[str], Optional[str]]:
    """Walk previous_hash links across the export. Returns
    ``(ok, first_bad_row_id, reason)``. Caller is responsible for
    sorting rows in (created_at, id) order before calling.
    """
    GENESIS = "0" * 64
    expected_prev = GENESIS
    for row in rows:
        stored_prev = row.get("previous_hash") or GENESIS
        if stored_prev != expected_prev:
            return (
                False,
                str(row.get("id") or ""),
                (
                    f"previous_hash mismatch at row {row.get('id')!r}: "
                    f"stored={stored_prev[:16]}… expected={expected_prev[:16]}…"
                ),
            )
        # The previous_hash for the *next* row is this row's
        # integrity_hash — verified separately by _verify_row_integrity.
        expected_prev = str(row.get("integrity_hash") or "")
    return (True, None, None)


# ── Export-level replay ───────────────────────────────────────────────


def replay_export(rows: list[dict], *, check_chain: bool = True) -> ReplayReport:
    """Walk a list of ledger rows, replay each, aggregate findings.

    The chain check is opt-in (default on) because some compliance
    exports are partial (one user's slice, not the full chain) and the
    customer running the verifier may not have access to the full
    chain. When ``check_chain=False``, the per-row integrity_hash check
    still runs — that's the local tamper-evidence guarantee.
    """
    report = ReplayReport(rows_total=len(rows))

    # Sort rows for chain walking. Stable ordering by (created_at, id)
    # matches what ledger_verify._fetch_user_rows produces.
    sorted_rows = sorted(
        rows,
        key=lambda r: (str(r.get("created_at") or ""), str(r.get("id") or "")),
    )

    # ── Per-row replay + integrity ──
    for row in sorted_rows:
        # Per-row tamper check first — if the integrity_hash is wrong,
        # the whole row's contents (including policy_evidence) are
        # untrustworthy, so logical replay would only confuse the auditor.
        ok, reason = _verify_row_integrity(row)
        if not ok:
            tampered = ReplayResult(
                row_id=str(row.get("id") or ""),
                matched_by=str((row.get("policy_evidence") or {}).get("matched_by") or ""),
                historical_decision=str(row.get("authorization_result") or ""),
                replayed_decision=None,
                matches=False,
                deferred=False,
                reason=reason,
                category="tampered",
            )
            report.tampered.append(tampered)
            report.rows_tampered += 1
            continue

        result = replay_row(row)
        if result.category == "deferred":
            report.rows_deferred += 1
            report.deferred_by_branch[result.matched_by] = (
                report.deferred_by_branch.get(result.matched_by, 0) + 1
            )
        elif result.category == "missing_evidence":
            report.rows_deferred += 1
            report.deferred_by_branch["missing_evidence"] = (
                report.deferred_by_branch.get("missing_evidence", 0) + 1
            )
        elif result.category == "malformed":
            report.rows_malformed += 1
            report.divergences.append(result)
        else:
            report.rows_replayed += 1
            if result.matches:
                report.rows_passed += 1
            else:
                report.rows_diverged += 1
                report.divergences.append(result)

    # ── Chain link walk (across rows) ──
    if check_chain and sorted_rows:
        chain_ok, first_bad, reason = _verify_chain_links(sorted_rows)
        report.chain_ok = chain_ok
        report.chain_first_bad_row_id = first_bad
        report.chain_reason = reason
    elif sorted_rows:
        report.chain_ok = None  # explicitly skipped

    return report


# ── Report rendering ──────────────────────────────────────────────────


REPORT_VERSION = "1.0"


def to_json_report(report: ReplayReport, *, export_label: str = "") -> dict:
    """Machine-readable report. Stable shape; bump REPORT_VERSION
    when adding fields so CI consumers can pin a version.
    """
    return {
        "report_version": REPORT_VERSION,
        "export_label": export_label,
        "rows_total": report.rows_total,
        "rows_replayed": report.rows_replayed,
        "rows_passed": report.rows_passed,
        "rows_diverged": report.rows_diverged,
        "rows_deferred": report.rows_deferred,
        "rows_malformed": report.rows_malformed,
        "rows_tampered": report.rows_tampered,
        "deferred_by_branch": dict(report.deferred_by_branch),
        "chain": {
            "ok": report.chain_ok,
            "first_bad_row_id": report.chain_first_bad_row_id,
            "reason": report.chain_reason,
        },
        "divergences": [d.to_dict() for d in report.divergences],
        "tampered": [t.to_dict() for t in report.tampered],
        "all_pass": report.all_pass,
    }


def to_human_report(report: ReplayReport, *, export_label: str = "") -> str:
    """Human-readable summary for stdout. Designed to fit on one screen
    even with hundreds of rows; full divergence detail lives in the
    JSON report.
    """
    lines: list[str] = []
    lines.append(f"AUDIT-REPLAY v{REPORT_VERSION} — Stryda ledger forensics")
    if export_label:
        lines.append(f"Export:   {export_label}")
    lines.append(
        f"Rows:     {report.rows_total} total, "
        f"{report.rows_replayed} replayed, "
        f"{report.rows_deferred} deferred"
    )
    lines.append("")
    lines.append("Results:")
    lines.append(
        f"  PASS  {report.rows_passed} rows — replayed decision matches the row"
    )
    lines.append(
        f"  FAIL  {report.rows_diverged} rows — replayed decision diverged"
    )
    lines.append(
        f"  TAMP  {report.rows_tampered} rows — integrity_hash mismatch"
    )
    if report.rows_malformed:
        lines.append(
            f"  WARN  {report.rows_malformed} rows — evidence shape malformed"
        )
    lines.append(
        f"  SKIP  {report.rows_deferred} rows — out of scope for offline replay"
    )
    if report.deferred_by_branch:
        lines.append("")
        lines.append("Deferred breakdown (need full-engine replay):")
        for branch in sorted(report.deferred_by_branch):
            lines.append(
                f"  {branch:<20} {report.deferred_by_branch[branch]:>5}"
            )

    if report.divergences:
        lines.append("")
        lines.append("Divergences (top 5):")
        for d in report.divergences[:5]:
            lines.append(
                f"  [{d.matched_by}] row {d.row_id}: "
                f"historical={d.historical_decision!r}, "
                f"replayed={d.replayed_decision!r}"
            )
            lines.append(f"      reason: {d.reason}")

    if report.tampered:
        lines.append("")
        lines.append("Tampered (top 5):")
        for t in report.tampered[:5]:
            lines.append(f"  row {t.row_id}: {t.reason}")

    if report.chain_ok is False:
        lines.append("")
        lines.append("Chain integrity: FAIL")
        lines.append(f"  first bad row: {report.chain_first_bad_row_id}")
        lines.append(f"  reason: {report.chain_reason}")
    elif report.chain_ok is True:
        lines.append("")
        lines.append("Chain integrity: OK")
    else:
        lines.append("")
        lines.append("Chain integrity: SKIPPED")

    lines.append("")
    lines.append("Verdict: " + ("PASS" if report.all_pass else "FAIL"))
    return "\n".join(lines)


# ── Loader (the only impure-ish entry point) ──────────────────────────


def load_rows(text: str) -> list[dict]:
    """Parse a replay input as either JSONL (one row per line) or a
    JSON array of rows. Pure on the input string; no I/O.
    """
    text = text.strip()
    if not text:
        return []
    if text.startswith("["):
        # JSON array
        data = json.loads(text)
        if not isinstance(data, list):
            raise ValueError("expected a JSON array of ledger rows")
        for i, item in enumerate(data):
            if not isinstance(item, dict):
                raise ValueError(
                    f"item {i}: expected an object, got {type(item).__name__}"
                )
        return data
    # JSONL — one row per line, blank lines tolerated.
    rows: list[dict] = []
    for ln, line in enumerate(text.splitlines(), start=1):
        s = line.strip()
        if not s:
            continue
        try:
            obj = json.loads(s)
        except json.JSONDecodeError as exc:
            raise ValueError(f"line {ln}: {exc}") from exc
        if not isinstance(obj, dict):
            raise ValueError(f"line {ln}: expected an object, got {type(obj).__name__}")
        rows.append(obj)
    return rows
