"""Audit trail routes — immutable activity logs for compliance, with feature gating."""

import csv
import hashlib
import hmac
import io
import json as json_module
import logging
import os
import re
from datetime import datetime, timezone, timedelta

logger = logging.getLogger(__name__)

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select, func, desc, and_
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, AuditLog
from auth import get_current_user
from feature_gates import get_user_limits, get_user_addons

router = APIRouter(prefix="/api/audit", tags=["audit"])


# ── Retention helper ─────────────────────────────────────────────────


async def _get_retention_days(user: User, db: AsyncSession) -> int:
    """Return the effective audit retention window in days for this user.

    Checks governance subscription first, falls back to base plan limits.
    Returns -1 for unlimited retention.
    """
    from models import GovernanceSubscription
    result = await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.user_id == user.id)
    )
    gov_sub = result.scalar_one_or_none()
    if gov_sub and gov_sub.audit_retention_days:
        return gov_sub.audit_retention_days

    limits = await get_user_limits(user, db)
    return limits.get("audit_retention_days", 30)


# ── Validation constants ──────────────────────────────────────────────
MAX_FILTER_LENGTH = 100
_ID_RE = re.compile(r"^[a-zA-Z0-9_\-]{1,64}$")
VALID_RESOURCE_TYPES = {"workflow", "agent", "chatbot", "table", "form", "connection", "memory", "api_gateway", "schedule", "team", "billing", "settings", "deploy"}
VALID_ACTIONS = {"created", "updated", "deleted", "executed", "approved", "rejected", "exported", "imported", "connected", "disconnected", "login", "deployed"}


def _validate_optional_filter(value: str | None, field: str, valid_set: set[str] | None = None) -> str | None:
    """Validate an optional string filter parameter."""
    if not value:
        return None
    value = value.strip()
    if len(value) > MAX_FILTER_LENGTH:
        raise HTTPException(status_code=400, detail=f"{field} must be at most {MAX_FILTER_LENGTH} characters")
    if valid_set and value not in valid_set:
        raise HTTPException(status_code=400, detail=f"Invalid {field} '{value}'. Valid: {sorted(valid_set)}")
    return value

_AUDIT_SIGNING_KEY = os.environ.get("AUDIT_SIGNING_KEY", "zapier-audit-default-key-change-me")


def _compute_integrity_hash(
    user_id: str,
    resource_type: str,
    action: str,
    timestamp: str,
    details: dict | None,
) -> str:
    """Compute HMAC-SHA256 over the key audit fields."""
    payload = json_module.dumps(
        {
            "user_id": user_id,
            "resource_type": resource_type,
            "action": action,
            "timestamp": timestamp,
            "details": details or {},
        },
        sort_keys=True,
        default=str,
    )
    return hmac.new(
        _AUDIT_SIGNING_KEY.encode(), payload.encode(), hashlib.sha256
    ).hexdigest()


@router.get("")
async def list_audit_logs(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    resource_type: str | None = Query(None),
    action: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List audit logs for the current user, newest first. Respects plan retention window."""
    resource_type = _validate_optional_filter(resource_type, "resource_type", VALID_RESOURCE_TYPES)
    action = _validate_optional_filter(action, "action", VALID_ACTIONS)

    q = select(AuditLog).where(AuditLog.user_id == user.id)

    # Apply retention window — only show logs within the user's plan retention period
    retention = await _get_retention_days(user, db)
    if retention > 0:
        cutoff = datetime.now(timezone.utc) - timedelta(days=retention)
        q = q.where(AuditLog.created_at >= cutoff)
    if resource_type:
        q = q.where(AuditLog.resource_type == resource_type)
    if action:
        q = q.where(AuditLog.action == action)
    q = q.order_by(desc(AuditLog.created_at)).offset(offset).limit(limit)

    result = await db.execute(q)
    logs = result.scalars().all()

    count_q = select(func.count()).select_from(AuditLog).where(AuditLog.user_id == user.id)
    if retention > 0:
        count_q = count_q.where(AuditLog.created_at >= cutoff)
    if resource_type:
        count_q = count_q.where(AuditLog.resource_type == resource_type)
    if action:
        count_q = count_q.where(AuditLog.action == action)
    total = (await db.execute(count_q)).scalar() or 0

    return {
        "logs": [{
            "id": log.id,
            "action": log.action,
            "resource_type": log.resource_type,
            "resource_id": log.resource_id,
            "resource_name": log.resource_name,
            "details": log.details,
            "integrity_hash": log.integrity_hash or None,
            "created_at": log.created_at.isoformat() if log.created_at else None,
        } for log in logs],
        "total": total,
        "limit": limit,
        "offset": offset,
        "retention_days": retention,
    }


@router.get("/stats")
async def audit_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get audit summary stats."""
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=7)

    total = (await db.execute(
        select(func.count()).select_from(AuditLog).where(AuditLog.user_id == user.id)
    )).scalar() or 0

    today = (await db.execute(
        select(func.count()).select_from(AuditLog).where(
            AuditLog.user_id == user.id, AuditLog.created_at >= today_start
        )
    )).scalar() or 0

    this_week = (await db.execute(
        select(func.count()).select_from(AuditLog).where(
            AuditLog.user_id == user.id, AuditLog.created_at >= week_start
        )
    )).scalar() or 0

    # Count by resource type
    by_type_q = select(AuditLog.resource_type, func.count()).where(
        AuditLog.user_id == user.id
    ).group_by(AuditLog.resource_type)
    by_type = {row[0]: row[1] for row in (await db.execute(by_type_q)).all()}

    # Count by action
    by_action_q = select(AuditLog.action, func.count()).where(
        AuditLog.user_id == user.id
    ).group_by(AuditLog.action)
    by_action = {row[0]: row[1] for row in (await db.execute(by_action_q)).all()}

    retention_days = await _get_retention_days(user, db)

    return {
        "total": total,
        "today": today,
        "this_week": this_week,
        "by_resource_type": by_type,
        "by_action": by_action,
        "retention_days": retention_days,
    }


@router.get("/{audit_id}/verify")
async def verify_audit_entry(
    audit_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify the integrity of an audit log entry by recomputing its HMAC hash."""
    audit_id = (audit_id or "").strip()
    if not audit_id or not _ID_RE.match(audit_id):
        raise HTTPException(status_code=400, detail="Invalid audit_id: must be 1-64 alphanumeric/dash/underscore characters")

    result = await db.execute(
        select(AuditLog).where(AuditLog.id == audit_id, AuditLog.user_id == user.id)
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Audit entry not found")

    if not entry.integrity_hash:
        return {
            "id": entry.id,
            "valid": False,
            "reason": "Entry has no integrity hash (created before hashing was enabled)",
        }

    timestamp_str = entry.created_at.isoformat() if entry.created_at else ""
    expected = _compute_integrity_hash(
        user_id=entry.user_id,
        resource_type=entry.resource_type,
        action=entry.action,
        timestamp=timestamp_str,
        details=entry.details,
    )
    is_valid = hmac.compare_digest(expected, entry.integrity_hash)

    return {
        "id": entry.id,
        "valid": is_valid,
        "reason": "Integrity hash matches" if is_valid else "Integrity hash mismatch — entry may have been tampered with",
    }


async def _require_audit_addon(user: User, db: AsyncSession):
    """Check that user has audit_compliance add-on, enterprise plan, or is admin."""
    if getattr(user, "is_admin", False):
        return
    if user.plan == "enterprise":
        return
    active = await get_user_addons(user.id, db)
    if "audit_compliance" not in active:
        raise HTTPException(
            status_code=403,
            detail="This feature requires the Audit Trail & Compliance add-on ($29/mo). Upgrade in Settings > Billing.",
        )


@router.get("/export")
async def export_audit_logs(
    format: str = Query("csv", regex="^(csv|json)$"),
    days: int = Query(30, ge=1, le=365),
    resource_type: str | None = Query(None),
    action: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export audit logs for compliance reporting. Requires audit_compliance add-on."""
    await _require_audit_addon(user, db)

    resource_type = _validate_optional_filter(resource_type, "resource_type", VALID_RESOURCE_TYPES)
    action = _validate_optional_filter(action, "action", VALID_ACTIONS)

    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)

    q = (
        select(AuditLog)
        .where(AuditLog.user_id == user.id, AuditLog.created_at >= cutoff)
        .order_by(desc(AuditLog.created_at))
    )
    if resource_type:
        q = q.where(AuditLog.resource_type == resource_type)
    if action:
        q = q.where(AuditLog.action == action)

    result = await db.execute(q)
    logs = result.scalars().all()

    if format == "json":
        rows = [
            {
                "timestamp": log.created_at.isoformat() if log.created_at else "",
                "action": log.action,
                "resource_type": log.resource_type,
                "resource_id": log.resource_id,
                "resource_name": log.resource_name,
                "user_id": log.user_id,
                "ip_address": log.ip_address,
                "details": log.details,
            }
            for log in logs
        ]
        content = json_module.dumps(rows, indent=2, default=str)
        return StreamingResponse(
            iter([content]),
            media_type="application/json",
            headers={"Content-Disposition": f"attachment; filename=audit_export_{now.strftime('%Y%m%d')}.json"},
        )

    # CSV export
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["timestamp", "action", "resource_type", "resource_id", "resource_name", "user_id", "ip_address", "details"])
    for log in logs:
        writer.writerow([
            log.created_at.isoformat() if log.created_at else "",
            log.action,
            log.resource_type,
            log.resource_id,
            log.resource_name,
            log.user_id,
            log.ip_address,
            json_module.dumps(log.details) if log.details else "",
        ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=audit_export_{now.strftime('%Y%m%d')}.csv"},
    )


@router.get("/anomalies")
async def detect_anomalies(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Detect anomalous activity patterns. Requires audit_compliance add-on."""
    await _require_audit_addon(user, db)

    now = datetime.now(timezone.utc)
    anomalies = []

    # 1. Unusual volume: >3x normal daily event count
    thirty_days_ago = now - timedelta(days=30)
    daily_counts_q = (
        select(func.date(AuditLog.created_at).label("day"), func.count().label("cnt"))
        .where(AuditLog.user_id == user.id, AuditLog.created_at >= thirty_days_ago)
        .group_by(func.date(AuditLog.created_at))
    )
    daily_rows = (await db.execute(daily_counts_q)).all()
    if len(daily_rows) > 1:
        avg_daily = sum(r[1] for r in daily_rows) / len(daily_rows)
        for day_str, cnt in daily_rows:
            if cnt > avg_daily * 3 and avg_daily > 0:
                anomalies.append({
                    "type": "high_volume",
                    "severity": "high" if cnt > avg_daily * 5 else "medium",
                    "description": f"Unusual activity volume: {cnt} events on {day_str} ({cnt / avg_daily:.1f}x normal average of {avg_daily:.0f})",
                    "timestamp": str(day_str),
                    "details": {"count": cnt, "average": round(avg_daily, 1)},
                })

    # 2. Off-hours activity: events between midnight-6am UTC
    off_hours_q = (
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.user_id == user.id,
            AuditLog.created_at >= now - timedelta(days=7),
            func.extract("hour", AuditLog.created_at) < 6,
        )
    )
    off_hours_count = (await db.execute(off_hours_q)).scalar() or 0
    if off_hours_count > 0:
        anomalies.append({
            "type": "off_hours",
            "severity": "low" if off_hours_count < 5 else "medium",
            "description": f"{off_hours_count} events detected between midnight and 6 AM in the last 7 days",
            "timestamp": now.isoformat(),
            "details": {"count": off_hours_count, "window": "00:00-06:00 UTC"},
        })

    # 3. Bulk deletions: >5 deletes in 10 minutes (check recent 24h)
    yesterday = now - timedelta(days=1)
    delete_logs_q = (
        select(AuditLog.created_at)
        .where(
            AuditLog.user_id == user.id,
            AuditLog.action == "deleted",
            AuditLog.created_at >= yesterday,
        )
        .order_by(AuditLog.created_at)
    )
    delete_times = [row[0] for row in (await db.execute(delete_logs_q)).all()]
    for i in range(len(delete_times)):
        window_end = delete_times[i] + timedelta(minutes=10)
        window_count = sum(1 for t in delete_times[i:] if t <= window_end)
        if window_count > 5:
            anomalies.append({
                "type": "bulk_delete",
                "severity": "high",
                "description": f"Bulk deletion detected: {window_count} resources deleted within 10 minutes",
                "timestamp": delete_times[i].isoformat(),
                "details": {"count": window_count, "window_minutes": 10},
            })
            break  # Report once

    # 4. New IP addresses: IPs not seen in last 30 days but appeared recently
    recent_ips_q = (
        select(AuditLog.ip_address)
        .where(
            AuditLog.user_id == user.id,
            AuditLog.created_at >= now - timedelta(days=7),
            AuditLog.ip_address != "",
        )
        .distinct()
    )
    recent_ips = {row[0] for row in (await db.execute(recent_ips_q)).all()}

    old_ips_q = (
        select(AuditLog.ip_address)
        .where(
            AuditLog.user_id == user.id,
            AuditLog.created_at >= now - timedelta(days=30),
            AuditLog.created_at < now - timedelta(days=7),
            AuditLog.ip_address != "",
        )
        .distinct()
    )
    old_ips = {row[0] for row in (await db.execute(old_ips_q)).all()}

    new_ips = recent_ips - old_ips
    if new_ips and old_ips:  # Only flag if we have historical data to compare
        anomalies.append({
            "type": "new_ip",
            "severity": "medium" if len(new_ips) > 2 else "low",
            "description": f"{len(new_ips)} new IP address(es) detected in the last 7 days",
            "timestamp": now.isoformat(),
            "details": {"new_ips": list(new_ips)[:10], "count": len(new_ips)},
        })

    # Calculate risk score (0-100)
    risk_score = 0.0
    severity_weights = {"low": 10, "medium": 25, "high": 40}
    for a in anomalies:
        risk_score += severity_weights.get(a["severity"], 0)
    risk_score = min(risk_score, 100.0)

    return {
        "anomalies": anomalies,
        "risk_score": round(risk_score, 1),
        "last_checked": now.isoformat(),
    }


@router.get("/compliance-report")
async def compliance_report(
    period: str = Query("month", regex="^(week|month|quarter|year)$"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Generate compliance summary report."""
    await _require_audit_addon(user, db)

    now = datetime.now(timezone.utc)
    period_days = {"week": 7, "month": 30, "quarter": 90, "year": 365}
    cutoff = now - timedelta(days=period_days.get(period, 30))

    base_filter = and_(AuditLog.user_id == user.id, AuditLog.created_at >= cutoff)

    # Total events
    total_events = (await db.execute(
        select(func.count()).select_from(AuditLog).where(base_filter)
    )).scalar() or 0

    # Events by action
    by_action_q = (
        select(AuditLog.action, func.count())
        .where(base_filter)
        .group_by(AuditLog.action)
    )
    events_by_action = {row[0]: row[1] for row in (await db.execute(by_action_q)).all()}

    # Events by resource type
    by_resource_q = (
        select(AuditLog.resource_type, func.count())
        .where(base_filter)
        .group_by(AuditLog.resource_type)
    )
    events_by_resource = {row[0]: row[1] for row in (await db.execute(by_resource_q)).all()}

    # Unique users (IPs as proxy since user_id is always the account owner)
    unique_ips = (await db.execute(
        select(func.count(func.distinct(AuditLog.ip_address)))
        .select_from(AuditLog)
        .where(base_filter, AuditLog.ip_address != "")
    )).scalar() or 1

    # Data modifications
    modification_actions = ["created", "updated", "deleted"]
    data_modifications = sum(events_by_action.get(a, 0) for a in modification_actions)

    # Approval stats
    approval_total = events_by_action.get("approved", 0) + events_by_action.get("rejected", 0)
    approval_stats = {
        "total": approval_total,
        "approved": events_by_action.get("approved", 0),
        "rejected": events_by_action.get("rejected", 0),
        "avg_response_time_minutes": 0.0,
    }

    # Security events
    off_hours = (await db.execute(
        select(func.count()).select_from(AuditLog).where(
            base_filter,
            func.extract("hour", AuditLog.created_at) < 6,
        )
    )).scalar() or 0

    new_ips_q = (
        select(func.count(func.distinct(AuditLog.ip_address)))
        .select_from(AuditLog)
        .where(
            AuditLog.user_id == user.id,
            AuditLog.created_at >= now - timedelta(days=7),
            AuditLog.ip_address != "",
        )
    )
    new_ip_count = (await db.execute(new_ips_q)).scalar() or 0

    bulk_ops = (await db.execute(
        select(func.count()).select_from(AuditLog).where(
            base_filter,
            AuditLog.action == "deleted",
        )
    )).scalar() or 0

    return {
        "period": period,
        "total_events": total_events,
        "events_by_action": events_by_action,
        "events_by_resource": events_by_resource,
        "unique_users": unique_ips,
        "data_modifications": data_modifications,
        "approval_stats": approval_stats,
        "security_events": {
            "new_ips": new_ip_count,
            "off_hours_access": off_hours,
            "bulk_operations": bulk_ops,
        },
    }


# ── Helper to log audit events from other modules ──

async def log_audit(
    db: AsyncSession,
    user_id: str,
    action: str,
    resource_type: str,
    resource_id: str = "",
    resource_name: str = "",
    details: dict | None = None,
    ip_address: str = "",
    user_agent: str = "",
):
    """Create an immutable audit log entry with HMAC integrity hash."""
    entry = AuditLog(
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        resource_name=resource_name,
        details=details or {},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.add(entry)
    await db.flush()
    # Compute integrity hash after flush so created_at is populated
    timestamp_str = entry.created_at.isoformat() if entry.created_at else ""
    entry.integrity_hash = _compute_integrity_hash(
        user_id=entry.user_id,
        resource_type=entry.resource_type,
        action=entry.action,
        timestamp=timestamp_str,
        details=entry.details,
    )
    await db.flush()
    return entry


# ── Retention enforcement ────────────────────────────────────────────


@router.post("/enforce-retention")
async def enforce_retention(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete audit logs older than the user's plan retention window.

    This is the real enforcement mechanism behind the per-plan retention
    claims (Starter=30d, Governance=1yr, Compliance=3yr). Should be called
    periodically via cron or on user request.
    """
    retention = await _get_retention_days(user, db)

    if retention <= 0:
        return {"deleted": 0, "retention_days": retention, "message": "Unlimited retention — nothing to purge."}

    cutoff = datetime.now(timezone.utc) - timedelta(days=retention)

    # Count rows to be deleted
    count_q = select(func.count()).select_from(AuditLog).where(
        AuditLog.user_id == user.id,
        AuditLog.created_at < cutoff,
    )
    expired_count = (await db.execute(count_q)).scalar() or 0

    if expired_count == 0:
        return {"deleted": 0, "retention_days": retention, "message": "No expired audit logs."}

    # Delete in batches to avoid long locks
    from sqlalchemy import delete
    batch_size = 1000
    total_deleted = 0

    while True:
        # Get IDs of a batch of expired logs
        batch_ids_q = (
            select(AuditLog.id)
            .where(AuditLog.user_id == user.id, AuditLog.created_at < cutoff)
            .limit(batch_size)
        )
        batch_ids = [row[0] for row in (await db.execute(batch_ids_q)).all()]
        if not batch_ids:
            break

        await db.execute(
            delete(AuditLog).where(AuditLog.id.in_(batch_ids))
        )
        await db.commit()
        total_deleted += len(batch_ids)

        if len(batch_ids) < batch_size:
            break

    logger.info("Retention enforced for user=%s: deleted %d logs older than %d days", user.id, total_deleted, retention)

    return {
        "deleted": total_deleted,
        "retention_days": retention,
        "cutoff": cutoff.isoformat(),
        "message": f"Purged {total_deleted} audit log(s) older than {retention} days.",
    }
