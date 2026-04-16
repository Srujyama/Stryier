"""Anomaly Detection — statistical analysis of agent behavior patterns.

Detects cost spikes, unusual action volumes, velocity anomalies, off-hours
activity, and authorization pattern changes using statistical methods
(z-scores, moving averages, IQR). No ML required — pure statistical
anomaly detection that works from day one.
"""

import logging
import math
from datetime import datetime, timezone, timedelta
from collections import defaultdict

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select, func, and_, desc, extract
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, AccountabilityLedger, AuditLog, new_id
from auth import get_current_user_or_api_key as get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/anomalies", tags=["governance-anomalies"])


# ── Statistical helpers ──


def _mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _stddev(values: list[float]) -> float:
    if len(values) < 2:
        return 0.0
    m = _mean(values)
    variance = sum((v - m) ** 2 for v in values) / (len(values) - 1)
    return math.sqrt(variance)


def _z_score(value: float, mean: float, stddev: float) -> float:
    if stddev == 0:
        return 0.0
    return (value - mean) / stddev


def _iqr_bounds(values: list[float]) -> tuple[float, float]:
    """Calculate IQR-based outlier bounds (Q1 - 1.5*IQR, Q3 + 1.5*IQR)."""
    if len(values) < 4:
        return (0.0, float('inf'))
    sorted_v = sorted(values)
    n = len(sorted_v)
    q1 = sorted_v[n // 4]
    q3 = sorted_v[3 * n // 4]
    iqr = q3 - q1
    return (q1 - 1.5 * iqr, q3 + 1.5 * iqr)


# ── Anomaly detectors ──


async def _detect_cost_anomalies(db: AsyncSession, user_id: str, days: int) -> list[dict]:
    """Detect unusual cost spikes by comparing daily spend to historical average."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    # Get daily spend totals
    daily_spend_raw = (await db.execute(
        select(
            func.date(AccountabilityLedger.created_at).label("day"),
            func.sum(AccountabilityLedger.cost_usd).label("total"),
        ).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        ).group_by(func.date(AccountabilityLedger.created_at))
    )).all()

    if len(daily_spend_raw) < 3:
        return []

    daily_costs = [float(row[1] or 0) for row in daily_spend_raw]
    dates = [str(row[0]) for row in daily_spend_raw]

    mean_cost = _mean(daily_costs)
    std_cost = _stddev(daily_costs)
    lower_bound, upper_bound = _iqr_bounds(daily_costs)

    anomalies = []
    for date_str, cost in zip(dates, daily_costs):
        z = _z_score(cost, mean_cost, std_cost)
        if abs(z) > 2.0 or cost > upper_bound:
            anomalies.append({
                "type": "cost_spike",
                "severity": "high" if abs(z) > 3.0 else "medium",
                "date": date_str,
                "value": round(cost, 4),
                "z_score": round(z, 2),
                "mean": round(mean_cost, 4),
                "stddev": round(std_cost, 4),
                "description": f"Daily spend ${cost:.2f} on {date_str} is {abs(z):.1f} standard deviations from the mean (${mean_cost:.2f})",
            })

    return anomalies


async def _detect_volume_anomalies(db: AsyncSession, user_id: str, days: int) -> list[dict]:
    """Detect unusual action volume spikes per agent."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    # Get daily action counts per agent
    agent_daily = (await db.execute(
        select(
            AccountabilityLedger.agent_id,
            AccountabilityLedger.agent_name,
            func.date(AccountabilityLedger.created_at).label("day"),
            func.count(AccountabilityLedger.id).label("count"),
        ).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        ).group_by(
            AccountabilityLedger.agent_id,
            AccountabilityLedger.agent_name,
            func.date(AccountabilityLedger.created_at),
        )
    )).all()

    # Group by agent
    agent_counts: dict[str, list[tuple[str, int, str]]] = defaultdict(list)
    for agent_id, agent_name, day, count in agent_daily:
        agent_counts[agent_id].append((str(day), int(count), agent_name or agent_id))

    anomalies = []
    for agent_id, day_counts in agent_counts.items():
        if len(day_counts) < 3:
            continue

        counts = [c for _, c, _ in day_counts]
        mean_count = _mean([float(c) for c in counts])
        std_count = _stddev([float(c) for c in counts])

        for date_str, count, agent_name in day_counts:
            z = _z_score(float(count), mean_count, std_count)
            if abs(z) > 2.5:
                anomalies.append({
                    "type": "volume_spike",
                    "severity": "medium" if abs(z) < 3.5 else "high",
                    "agent_id": agent_id,
                    "agent_name": agent_name,
                    "date": date_str,
                    "value": count,
                    "z_score": round(z, 2),
                    "mean": round(mean_count, 1),
                    "description": f"Agent '{agent_name}' had {count} actions on {date_str} ({abs(z):.1f}σ from mean {mean_count:.0f})",
                })

    return anomalies


async def _detect_denial_anomalies(db: AsyncSession, user_id: str, days: int) -> list[dict]:
    """Detect unusual spikes in denied or escalated actions."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    daily_denials = (await db.execute(
        select(
            func.date(AccountabilityLedger.created_at).label("day"),
            func.count(AccountabilityLedger.id).label("count"),
        ).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
            AccountabilityLedger.authorization_result.in_(["denied", "escalated"]),
        ).group_by(func.date(AccountabilityLedger.created_at))
    )).all()

    if len(daily_denials) < 3:
        return []

    counts = [float(row[1]) for row in daily_denials]
    dates = [str(row[0]) for row in daily_denials]

    mean_c = _mean(counts)
    std_c = _stddev(counts)

    anomalies = []
    for date_str, count in zip(dates, counts):
        z = _z_score(count, mean_c, std_c)
        if z > 2.0:  # Only flag increases in denials
            anomalies.append({
                "type": "denial_spike",
                "severity": "high" if z > 3.0 else "medium",
                "date": date_str,
                "value": int(count),
                "z_score": round(z, 2),
                "mean": round(mean_c, 1),
                "description": f"{int(count)} denied/escalated actions on {date_str} ({z:.1f}σ above mean {mean_c:.0f}). Possible misconfigured agent or policy violation attempts.",
            })

    return anomalies


async def _detect_off_hours_activity(db: AsyncSession, user_id: str, days: int) -> list[dict]:
    """Detect agent activity during unusual hours (midnight to 5 AM)."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    # Count actions per hour
    hourly = (await db.execute(
        select(
            extract("hour", AccountabilityLedger.created_at).label("hour"),
            func.count(AccountabilityLedger.id).label("count"),
        ).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        ).group_by(extract("hour", AccountabilityLedger.created_at))
    )).all()

    if not hourly:
        return []

    total_actions = sum(int(row[1]) for row in hourly)
    off_hours_actions = sum(int(row[1]) for row in hourly if int(row[0]) in range(0, 5))

    anomalies = []
    if off_hours_actions > 0 and total_actions > 0:
        pct = off_hours_actions / total_actions * 100
        if pct > 15:  # More than 15% of activity in off-hours is unusual
            anomalies.append({
                "type": "off_hours",
                "severity": "medium" if pct < 30 else "high",
                "value": off_hours_actions,
                "total": total_actions,
                "percentage": round(pct, 1),
                "description": f"{off_hours_actions} actions ({pct:.0f}%) occurred between midnight and 5 AM UTC. Review if this is expected.",
            })

    return anomalies


async def _detect_new_action_types(db: AsyncSession, user_id: str, days: int) -> list[dict]:
    """Detect action types that appeared recently but weren't seen before."""
    recent_cutoff = datetime.now(timezone.utc) - timedelta(days=min(7, days))
    history_cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    # Recent action types
    recent_types = set()
    result = await db.execute(
        select(AccountabilityLedger.action_type).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= recent_cutoff,
        ).distinct()
    )
    for row in result.scalars().all():
        if row:
            recent_types.add(row)

    # Historical action types
    historical_types = set()
    result = await db.execute(
        select(AccountabilityLedger.action_type).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= history_cutoff,
            AccountabilityLedger.created_at < recent_cutoff,
        ).distinct()
    )
    for row in result.scalars().all():
        if row:
            historical_types.add(row)

    new_types = recent_types - historical_types
    anomalies = []
    for action_type in new_types:
        count = (await db.execute(
            select(func.count(AccountabilityLedger.id)).where(
                AccountabilityLedger.user_id == user_id,
                AccountabilityLedger.action_type == action_type,
                AccountabilityLedger.created_at >= recent_cutoff,
            )
        )).scalar() or 0

        anomalies.append({
            "type": "new_action_type",
            "severity": "low",
            "action_type": action_type,
            "count": count,
            "description": f"New action type '{action_type}' appeared in the last 7 days ({count} occurrences). Not seen in prior {days} days.",
        })

    return anomalies


# ── Endpoints ──


@router.get("/scan")
async def run_anomaly_scan(
    days: int = Query(30, ge=7, le=365, description="Analysis window in days"),
    request: Request = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Run all anomaly detectors and return findings.

    Analyzes cost patterns, action volumes, denial rates, off-hours activity,
    and new action types to surface unusual behavior.
    """
    all_anomalies = []

    detectors = [
        ("cost_spikes", _detect_cost_anomalies(db, user.id, days)),
        ("volume_spikes", _detect_volume_anomalies(db, user.id, days)),
        ("denial_spikes", _detect_denial_anomalies(db, user.id, days)),
        ("off_hours", _detect_off_hours_activity(db, user.id, days)),
        ("new_actions", _detect_new_action_types(db, user.id, days)),
    ]

    for detector_name, coro in detectors:
        try:
            findings = await coro
            all_anomalies.extend(findings)
        except Exception as e:
            logger.warning(f"Anomaly detector '{detector_name}' failed: {e}")

    # Sort by severity
    severity_order = {"high": 0, "medium": 1, "low": 2}
    all_anomalies.sort(key=lambda a: severity_order.get(a.get("severity", "low"), 3))

    by_severity = {"high": 0, "medium": 0, "low": 0}
    for a in all_anomalies:
        sev = a.get("severity", "low")
        by_severity[sev] = by_severity.get(sev, 0) + 1

    by_type = {}
    for a in all_anomalies:
        t = a.get("type", "unknown")
        by_type[t] = by_type.get(t, 0) + 1

    if request:
        await audit_log(db, user.id, "anomaly_scan", "anomaly_detection", "", {
            "anomalies_found": len(all_anomalies),
            "by_severity": by_severity,
        }, request)

    return {
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "analysis_window_days": days,
        "total_anomalies": len(all_anomalies),
        "by_severity": by_severity,
        "by_type": by_type,
        "anomalies": all_anomalies,
    }


@router.get("/summary")
async def anomaly_summary(
    days: int = Query(30, ge=7, le=365),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Quick anomaly health check — returns just counts, no details."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    total_actions = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            AccountabilityLedger.user_id == user.id,
            AccountabilityLedger.created_at >= since,
        )
    )).scalar() or 0

    total_denials = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            AccountabilityLedger.user_id == user.id,
            AccountabilityLedger.created_at >= since,
            AccountabilityLedger.authorization_result == "denied",
        )
    )).scalar() or 0

    total_cost = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(
            AccountabilityLedger.user_id == user.id,
            AccountabilityLedger.created_at >= since,
        )
    )).scalar() or 0.0

    return {
        "period_days": days,
        "total_actions": total_actions,
        "total_denials": total_denials,
        "denial_rate_pct": round((total_denials / total_actions * 100) if total_actions > 0 else 0, 1),
        "total_cost_usd": round(float(total_cost), 4),
    }
