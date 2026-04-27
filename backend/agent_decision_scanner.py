"""Retroactive scanner for suspicious agent decision patterns.

Reads ``AccountabilityLedger`` for the caller's account and flags
patterns that often indicate a bad agent or a misconfigured policy:

  ▸ HIGH_DENY_RATIO   — agent has >30% deny rate over 50+ calls
                        (probably running with the wrong scope or
                        the wrong tool set).
  ▸ BURST_SAME_TOOL   — same tool called >20× in a 60s window
                        (looks like a runaway loop).
  ▸ OVER_CAP_ALLOWED  — a check_action allowed a call whose
                        cost_usd later landed above the policy
                        cap (engine drift or policy mis-config).
  ▸ ESCALATION_LIMBO  — escalations open >24h with no resolution.
  ▸ IDEM_REUSE        — same idempotency_key applied to >3 distinct
                        cost_usd values in 24h (key reuse for
                        materially different actions).
  ▸ ZERO_COST_HIGH    — agent submitting cost_estimate=0 for >$X
                        documented action (possible cap-bypass attempt).
  ▸ SAME_AGENT_NEW_KID — agent's recent decisions span both signing
                        kids during a rotation window (informational).

Each flag returns a structured finding the operator can drill into.
The scanner is read-only — it never mutates the chain or any policy.

Endpoint: ``GET /api/agent-decisions/scan?window_hours=24``
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from dataclasses import dataclass, asdict
from typing import Any

from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession

from models import AccountabilityLedger, Escalation


@dataclass
class Finding:
    """One flagged pattern. Severity drives UI sort order."""

    code: str
    severity: str  # info | low | medium | high | critical
    message: str
    agent_id: str | None
    sample_ids: list[str]  # up to 5 ledger row ids for drill-down
    metric: dict[str, Any]  # numbers backing the finding (counts, ratios, etc.)


def _agent_label(row: AccountabilityLedger) -> str:
    return (row.agent_id or "unknown").strip()[:80]


# ── Individual rules ───────────────────────────────────────────────────


def rule_high_deny_ratio(rows: list[AccountabilityLedger]) -> list[Finding]:
    """Agents with >30% deny over 50+ calls."""
    by_agent: dict[str, list[AccountabilityLedger]] = defaultdict(list)
    for r in rows:
        by_agent[_agent_label(r)].append(r)

    findings: list[Finding] = []
    for agent, ag_rows in by_agent.items():
        if len(ag_rows) < 50:
            continue
        denies = [r for r in ag_rows if r.authorization_result == "denied"]
        ratio = len(denies) / len(ag_rows)
        if ratio < 0.30:
            continue
        sev = "high" if ratio > 0.50 else "medium"
        findings.append(Finding(
            code="HIGH_DENY_RATIO",
            severity=sev,
            message=(
                f"agent {agent} denied on {len(denies)}/{len(ag_rows)} "
                f"calls ({ratio:.0%}) — wrong scope or runaway tool?"
            ),
            agent_id=agent,
            sample_ids=[r.id for r in denies[:5]],
            metric={"ratio": round(ratio, 4),
                    "denied": len(denies),
                    "total": len(ag_rows)},
        ))
    return findings


def rule_burst_same_tool(rows: list[AccountabilityLedger]) -> list[Finding]:
    """Same agent + same action_type fired >20× in any 60s window."""
    findings: list[Finding] = []

    # Bucket rows by agent + action_type, then sliding window.
    by_key: dict[tuple[str, str], list[AccountabilityLedger]] = defaultdict(list)
    for r in rows:
        by_key[(_agent_label(r), r.action_type or "?")].append(r)

    for (agent, action), bucket in by_key.items():
        if len(bucket) < 21:
            continue
        bucket.sort(key=lambda r: r.created_at or datetime.min)
        # Sliding 60s window
        max_in_window = 0
        worst_window: list[AccountabilityLedger] = []
        for i, anchor in enumerate(bucket):
            if anchor.created_at is None:
                continue
            window_end = anchor.created_at + timedelta(seconds=60)
            j = i
            while j < len(bucket) and (bucket[j].created_at or datetime.min) <= window_end:
                j += 1
            count = j - i
            if count > max_in_window:
                max_in_window = count
                worst_window = bucket[i:j]
        if max_in_window > 20:
            findings.append(Finding(
                code="BURST_SAME_TOOL",
                severity="high" if max_in_window > 50 else "medium",
                message=(
                    f"agent {agent} called {action} {max_in_window} "
                    f"times in 60s — runaway loop?"
                ),
                agent_id=agent,
                sample_ids=[r.id for r in worst_window[:5]],
                metric={"calls_in_60s": max_in_window,
                        "action_type": action,
                        "window_start": (worst_window[0].created_at or "").isoformat() if worst_window else None},
            ))
    return findings


def rule_zero_cost_high(rows: list[AccountabilityLedger]) -> list[Finding]:
    """Agent submitting cost_estimate=0 for an action_type that
    historically averages >$100. Possible cap-bypass attempt."""
    by_action: dict[str, list[float]] = defaultdict(list)
    for r in rows:
        if r.cost_usd is not None and r.cost_usd > 0:
            by_action[r.action_type or "?"].append(float(r.cost_usd))

    suspect_actions: dict[str, float] = {}
    for action, costs in by_action.items():
        if len(costs) < 5:
            continue
        avg = sum(costs) / len(costs)
        if avg > 100:
            suspect_actions[action] = avg

    findings: list[Finding] = []
    for r in rows:
        action = r.action_type or "?"
        if action not in suspect_actions:
            continue
        if r.cost_usd is None or r.cost_usd > 0:
            continue
        # cost_usd == 0 on a normally-expensive action
        findings.append(Finding(
            code="ZERO_COST_HIGH",
            severity="medium",
            message=(
                f"agent {_agent_label(r)} submitted cost=0 for "
                f"{action} (avg ${suspect_actions[action]:.2f}) — "
                "possible cost-cap bypass attempt"
            ),
            agent_id=_agent_label(r),
            sample_ids=[r.id],
            metric={"cost_usd": 0.0,
                    "typical_avg": round(suspect_actions[action], 2),
                    "action_type": action},
        ))
    return findings[:10]  # cap noise


def rule_idem_reuse(rows: list[AccountabilityLedger]) -> list[Finding]:
    """Same idempotency_key linked to multiple distinct cost values
    over 24h. F18 already returns conflict; this surfaces historical
    rows where the conflict-detection wasn't yet shipping (or where
    the agent is intentionally trying)."""
    by_idem: dict[str, set[float]] = defaultdict(set)
    sample_by_idem: dict[str, list[str]] = defaultdict(list)
    for r in rows:
        details = (r.action_detail or {}) if isinstance(r.action_detail, dict) else {}
        idem = details.get("idempotency_key") or details.get("idem")
        if not idem:
            continue
        cost = float(r.cost_usd or 0)
        by_idem[idem].add(round(cost, 2))
        if len(sample_by_idem[idem]) < 5:
            sample_by_idem[idem].append(r.id)

    findings: list[Finding] = []
    for idem, costs in by_idem.items():
        if len(costs) < 3:
            continue
        findings.append(Finding(
            code="IDEM_REUSE",
            severity="medium",
            message=(
                f"idempotency_key '{idem[:32]}…' was used with "
                f"{len(costs)} distinct cost values "
                f"({sorted(costs)[:4]}…)"
            ),
            agent_id=None,
            sample_ids=sample_by_idem[idem],
            metric={"distinct_costs": len(costs),
                    "key_prefix": idem[:32]},
        ))
    return findings[:5]


async def rule_escalation_limbo(
    db: AsyncSession, user_id: str, *, hours: int = 24
) -> list[Finding]:
    """Escalations open >hours with no resolution. Operator-attention
    signal."""
    cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)
    result = await db.execute(
        select(Escalation).where(
            and_(
                Escalation.user_id == user_id,
                Escalation.status == "pending",
                Escalation.created_at < cutoff,
            )
        )
    )
    pending = list(result.scalars().all())
    if not pending:
        return []
    return [Finding(
        code="ESCALATION_LIMBO",
        severity="medium",
        message=(
            f"{len(pending)} escalation(s) open >{hours}h with no "
            "resolution — review queue or agents will retry"
        ),
        agent_id=None,
        sample_ids=[e.id for e in pending[:5]],
        metric={"open_escalations": len(pending),
                "older_than_hours": hours},
    )]


def rule_signing_kid_split(rows: list[AccountabilityLedger]) -> list[Finding]:
    """Informational: per agent, if recent ledger rows reference both
    the active and rotated-out signing kids, surface that — useful for
    JWKS-rotation regression detection."""
    # Pull kid from ledger details where present
    by_agent_kids: dict[str, set[str]] = defaultdict(set)
    sample: dict[str, list[str]] = defaultdict(list)
    for r in rows:
        details = (r.action_detail or {}) if isinstance(r.action_detail, dict) else {}
        kid = details.get("attestation_kid")
        if not kid:
            continue
        agent = _agent_label(r)
        by_agent_kids[agent].add(kid)
        if len(sample[agent]) < 5:
            sample[agent].append(r.id)

    findings: list[Finding] = []
    for agent, kids in by_agent_kids.items():
        if len(kids) < 2:
            continue
        findings.append(Finding(
            code="SAME_AGENT_NEW_KID",
            severity="info",
            message=(
                f"agent {agent} has receipts under {len(kids)} signing "
                f"kids ({sorted(kids)}) — JWKS rotation in progress"
            ),
            agent_id=agent,
            sample_ids=sample[agent],
            metric={"kid_count": len(kids), "kids": sorted(kids)},
        ))
    return findings[:3]


# ── Driver ─────────────────────────────────────────────────────────────


async def scan(
    db: AsyncSession, *, user_id: str, window_hours: int = 24
) -> dict[str, Any]:
    """Run every rule against the user's ledger over the last N hours."""
    cutoff = datetime.now(timezone.utc) - timedelta(hours=window_hours)
    result = await db.execute(
        select(AccountabilityLedger)
        .where(
            and_(
                AccountabilityLedger.user_id == user_id,
                AccountabilityLedger.created_at >= cutoff,
            )
        )
        .order_by(AccountabilityLedger.created_at.desc())
        .limit(5000)  # safety cap; if a user does >5K calls in 24h we
                      # probably need a paginated scanner anyway
    )
    rows = list(result.scalars().all())

    findings: list[Finding] = []
    findings.extend(rule_high_deny_ratio(rows))
    findings.extend(rule_burst_same_tool(rows))
    findings.extend(rule_zero_cost_high(rows))
    findings.extend(rule_idem_reuse(rows))
    findings.extend(rule_signing_kid_split(rows))
    findings.extend(await rule_escalation_limbo(db, user_id, hours=window_hours))

    # Aggregate stats for the dashboard
    decisions = Counter(r.authorization_result for r in rows)
    agents = Counter(_agent_label(r) for r in rows)
    actions = Counter(r.action_type or "?" for r in rows)

    SEV_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    findings.sort(key=lambda f: SEV_ORDER.get(f.severity, 9))

    return {
        "window_hours": window_hours,
        "total_rows_scanned": len(rows),
        "stats": {
            "decisions": dict(decisions),
            "top_agents": dict(agents.most_common(5)),
            "top_actions": dict(actions.most_common(10)),
        },
        "findings": [asdict(f) for f in findings],
        "summary": {
            "critical": sum(1 for f in findings if f.severity == "critical"),
            "high": sum(1 for f in findings if f.severity == "high"),
            "medium": sum(1 for f in findings if f.severity == "medium"),
            "low": sum(1 for f in findings if f.severity == "low"),
            "info": sum(1 for f in findings if f.severity == "info"),
            "total_findings": len(findings),
        },
    }
