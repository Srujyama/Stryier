"""Audit, governance dashboard, anomaly detection, and PDF report routes.

This module consolidates four formerly-separate route modules into one file
while preserving every URL path and HTTP method exactly. The sub-routers are:

  - ``router``                 → /api/audit                        (audit trail CRUD, export, retention)
  - ``reports_router``         → /api/governance/reports           (PDF audit reports; was routes_audit_report)
  - ``dashboard_router``       → /api/governance/dashboard         (governance dashboard aggregation; was routes_governance_dashboard)
  - ``anomalies_router``       → /api/governance/anomalies         (statistical anomaly detection on AccountabilityLedger; was routes_anomaly)

The two "anomaly" endpoints operate on *different* tables and remain distinct:
``/api/audit/anomalies`` scans the ``AuditLog`` table (CRUD trail — volume,
off-hours, bulk deletes, new IPs), while ``/api/governance/anomalies/scan``
scans ``AccountabilityLedger`` (agent actions — cost/volume/denial z-scores,
off-hours, new action types).
"""

import csv
import hashlib
import hmac
import io
import json as json_module
import logging
import math
import os
import re
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select, func, desc, and_, extract
from sqlalchemy.ext.asyncio import AsyncSession

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    PageBreak,
    HRFlowable,
)

from database import get_db
from models import (
    User,
    AuditLog,
    AuditReport,
    AccountabilityLedger,
    Agent,
    ComplianceFramework,
    ComplianceRequirement,
    AuthorizationScope,
    Escalation,
    GovernancePolicy,
    PolicyViolation,
    RiskAssessment,
    AISystemRegistry,
    Approval,
    Budget,
    CostLog,
    Workflow,
    WorkflowRun,
    Chatbot,
    new_id,
)
from auth import get_current_user, get_current_user_or_api_key
from feature_gates import get_user_limits
from audit_helpers import audit_log as audit_helper_log
from budget_service import get_or_create_account_budget

logger = logging.getLogger(__name__)


# ═══════════════════════════════════════════════════════════════════════
#  Section 1 — Audit trail CRUD / export / anomaly / retention
#  Mounted at /api/audit
# ═══════════════════════════════════════════════════════════════════════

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
VALID_RESOURCE_TYPES = {
    "workflow", "agent", "chatbot", "table", "form", "connection", "memory",
    "api_gateway", "schedule", "team", "billing", "settings", "deploy",
    # MCP tool calls are logged by backend/mcp/audit.py with resource_type
    # "mcp_tool". Keeping the filter whitelist in sync means the audit UI
    # can narrow to MCP rows without silently rejecting the query.
    "mcp_tool",
    # Governance-plane decisions / outcomes (stryda.check_action /
    # stryda.record_outcome) write resource_type "mcp_action" via
    # backend/mcp/tools/governance.py. Without this entry the audit UI
    # would 400 when filtering for governance rows.
    "mcp_action",
    # MCP transport auth failures get logged with resource_type
    # "mcp_client" by mcp_server._audit_mcp_auth_failure.
    "mcp_client",
}
VALID_ACTIONS = {
    "created", "updated", "deleted", "executed", "approved", "rejected",
    "exported", "imported", "connected", "disconnected", "login", "deployed",
    # Budget lifecycle actions emitted by routes_budget.py's CRUD and
    # pause/resume endpoints so operators can audit spend-control changes.
    "budget_update", "budget_delete", "budget_pause", "budget_resume",
    # MCP action strings follow "mcp_tool_call:{decision}" where decision is
    # one of authorized / escalated / denied (see mcp/audit.py::record).
    "mcp_tool_call:authorized", "mcp_tool_call:escalated", "mcp_tool_call:denied",
    # Governance plane (post 2026-04-20 pivot) emits these via
    # backend/mcp/tools/governance.py. action_decided is the
    # stryda.check_action authorize/deny/escalate record; action_recorded
    # is the stryda.record_outcome execution result.
    "action_decided", "action_recorded",
    # Auth-layer failures from mcp_server._audit_mcp_auth_failure.
    "mcp_auth_failed",
}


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

# Historical default literal — the live HMAC key in environments without an
# AUDIT_SIGNING_KEY env var. DO NOT change this value: it is the de-facto
# signing secret in production and rotating it would invalidate every existing
# audit-record hash signed under it. Set AUDIT_SIGNING_KEY in deployment
# config to override. The "zapier-" prefix is an artifact of the original
# repo name; the audit subsystem has nothing to do with Zapier the product.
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
    user: User = Depends(get_current_user_or_api_key),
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
    user: User = Depends(get_current_user_or_api_key),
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

    by_type_q = select(AuditLog.resource_type, func.count()).where(
        AuditLog.user_id == user.id
    ).group_by(AuditLog.resource_type)
    by_type = {row[0]: row[1] for row in (await db.execute(by_type_q)).all()}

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


_AUDIT_TIER_PLANS = {"governance", "compliance", "enterprise"}


async def _require_audit_tier(user: User, db: AsyncSession):
    """Audit export requires Governance tier or higher.

    Why: matches the 2026-04-23 pricing ladder — Starter gets 30-day
    retention + CSV export (already available without this gate);
    PDF/JSON compliance export, integrity-verified rows, and the full
    retention window are Governance+. Admins always pass.
    """
    if getattr(user, "is_admin", False):
        return
    if (user.plan or "").lower() not in _AUDIT_TIER_PLANS:
        raise HTTPException(
            status_code=403,
            detail="Audit export is available on Governance ($399/mo) and Compliance ($899/mo) plans. Upgrade in Settings > Billing.",
        )


@router.get("/export")
async def export_audit_logs(
    format: str = Query("csv", pattern="^(csv|json)$"),
    days: int = Query(30, ge=1, le=365),
    resource_type: str | None = Query(None),
    action: str | None = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export audit logs for compliance reporting."""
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
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Detect anomalous activity patterns in the AuditLog (CRUD trail).

    Complements ``/api/governance/anomalies/scan`` which looks at the
    AccountabilityLedger (agent actions). This endpoint flags unusual volume,
    off-hours access, bulk deletes, and new IPs from the human CRUD trail.
    """
    now = datetime.now(timezone.utc)
    anomalies = []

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

    # "Off hours" should flag suspicious agent *runtime* activity overnight,
    # not benign admin actions. Registering an agent or creating an MCP token
    # at 2 AM is a normal onboarding moment, not an anomaly — before this
    # filter a single "created" row would trigger a red banner on the Risk
    # page for every new user.
    #
    # Heuristics:
    #   - Only count actions that indicate the agent actually DID something.
    #   - Require >=3 off-hours events in 7 days (one isolated action is noise).
    #   - Require >=10 total events in the same window, else signal is too thin.
    RUNTIME_ACTIONS = ("run", "tool_call", "approval_granted", "approval_denied", "policy_violated")
    seven_days_ago = now - timedelta(days=7)

    off_hours_q = (
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.user_id == user.id,
            AuditLog.created_at >= seven_days_ago,
            func.extract("hour", AuditLog.created_at) < 6,
            AuditLog.action.in_(RUNTIME_ACTIONS),
        )
    )
    off_hours_count = (await db.execute(off_hours_q)).scalar() or 0

    total_runtime_q = (
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.user_id == user.id,
            AuditLog.created_at >= seven_days_ago,
            AuditLog.action.in_(RUNTIME_ACTIONS),
        )
    )
    total_runtime_count = (await db.execute(total_runtime_q)).scalar() or 0

    if off_hours_count >= 3 and total_runtime_count >= 10:
        anomalies.append({
            "type": "off_hours",
            "severity": "low" if off_hours_count < 5 else "medium",
            "description": f"{off_hours_count} agent actions detected between midnight and 6 AM in the last 7 days",
            "timestamp": now.isoformat(),
            "details": {
                "count": off_hours_count,
                "total_runtime_events": total_runtime_count,
                "window": "00:00-06:00 UTC",
            },
        })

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
            break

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
    if new_ips and old_ips:
        anomalies.append({
            "type": "new_ip",
            "severity": "medium" if len(new_ips) > 2 else "low",
            "description": f"{len(new_ips)} new IP address(es) detected in the last 7 days",
            "timestamp": now.isoformat(),
            "details": {"new_ips": list(new_ips)[:10], "count": len(new_ips)},
        })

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
    period: str = Query("month", pattern="^(week|month|quarter|year)$"),
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Generate compliance summary report from AuditLog over a rolling period.

    Distinct from ``/api/governance/compliance/report`` (in routes_compliance.py)
    which reports on regulatory framework completion — this endpoint summarizes
    raw audit activity (actions, unique IPs, security events).
    """
    now = datetime.now(timezone.utc)
    period_days = {"week": 7, "month": 30, "quarter": 90, "year": 365}
    cutoff = now - timedelta(days=period_days.get(period, 30))

    base_filter = and_(AuditLog.user_id == user.id, AuditLog.created_at >= cutoff)

    total_events = (await db.execute(
        select(func.count()).select_from(AuditLog).where(base_filter)
    )).scalar() or 0

    by_action_q = (
        select(AuditLog.action, func.count())
        .where(base_filter)
        .group_by(AuditLog.action)
    )
    events_by_action = {row[0]: row[1] for row in (await db.execute(by_action_q)).all()}

    by_resource_q = (
        select(AuditLog.resource_type, func.count())
        .where(base_filter)
        .group_by(AuditLog.resource_type)
    )
    events_by_resource = {row[0]: row[1] for row in (await db.execute(by_resource_q)).all()}

    unique_ips = (await db.execute(
        select(func.count(func.distinct(AuditLog.ip_address)))
        .select_from(AuditLog)
        .where(base_filter, AuditLog.ip_address != "")
    )).scalar() or 1

    modification_actions = ["created", "updated", "deleted"]
    data_modifications = sum(events_by_action.get(a, 0) for a in modification_actions)

    approval_total = events_by_action.get("approved", 0) + events_by_action.get("rejected", 0)
    approval_stats = {
        "total": approval_total,
        "approved": events_by_action.get("approved", 0),
        "rejected": events_by_action.get("rejected", 0),
        "avg_response_time_minutes": 0.0,
    }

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
    """Delete audit logs older than the user's plan retention window."""
    retention = await _get_retention_days(user, db)

    if retention <= 0:
        return {"deleted": 0, "retention_days": retention, "message": "Unlimited retention — nothing to purge."}

    cutoff = datetime.now(timezone.utc) - timedelta(days=retention)

    count_q = select(func.count()).select_from(AuditLog).where(
        AuditLog.user_id == user.id,
        AuditLog.created_at < cutoff,
    )
    expired_count = (await db.execute(count_q)).scalar() or 0

    if expired_count == 0:
        return {"deleted": 0, "retention_days": retention, "message": "No expired audit logs."}

    from sqlalchemy import delete
    batch_size = 1000
    total_deleted = 0

    while True:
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


# ═══════════════════════════════════════════════════════════════════════
#  Section 2 — PDF audit reports
#  Mounted at /api/governance/reports  (formerly routes_audit_report.py)
# ═══════════════════════════════════════════════════════════════════════

reports_router = APIRouter(prefix="/api/governance/reports", tags=["governance-reports"])

BRAND_NAVY = colors.HexColor("#1a1a2e")
BRAND_BLUE = colors.HexColor("#4361ee")
BRAND_LIGHT = colors.HexColor("#f0f2f5")
BRAND_GREEN = colors.HexColor("#22c55e")
BRAND_RED = colors.HexColor("#ef4444")
BRAND_ORANGE = colors.HexColor("#f59e0b")
BRAND_GRAY = colors.HexColor("#6b7280")
TABLE_HEADER_BG = colors.HexColor("#1e293b")
TABLE_STRIPE_BG = colors.HexColor("#f8fafc")


class ReportRequest(BaseModel):
    report_type: str = "full"
    date_range: Optional[dict] = None
    agent_id: Optional[str] = None
    include_ledger: bool = True
    include_compliance: bool = True
    include_risk: bool = True


def _build_styles():
    """Build custom paragraph styles for the PDF."""
    styles = getSampleStyleSheet()

    styles.add(ParagraphStyle(
        "CoverTitle", parent=styles["Title"], fontName="Helvetica-Bold",
        fontSize=28, textColor=BRAND_NAVY, alignment=TA_CENTER, spaceAfter=12,
    ))
    styles.add(ParagraphStyle(
        "CoverSubtitle", parent=styles["Normal"], fontName="Helvetica",
        fontSize=14, textColor=BRAND_GRAY, alignment=TA_CENTER, spaceAfter=8,
    ))
    styles.add(ParagraphStyle(
        "SectionHeader", parent=styles["Heading1"], fontName="Helvetica-Bold",
        fontSize=16, textColor=BRAND_NAVY, spaceBefore=20, spaceAfter=10,
        borderPadding=(0, 0, 4, 0),
    ))
    styles.add(ParagraphStyle(
        "SubSection", parent=styles["Heading2"], fontName="Helvetica-Bold",
        fontSize=12, textColor=BRAND_BLUE, spaceBefore=12, spaceAfter=6,
    ))
    styles.add(ParagraphStyle(
        "BodyText2", parent=styles["Normal"], fontName="Helvetica",
        fontSize=9, textColor=colors.black, spaceAfter=4,
    ))
    styles.add(ParagraphStyle(
        "TableCell", fontName="Helvetica", fontSize=7.5,
        textColor=colors.black, leading=10,
    ))
    styles.add(ParagraphStyle(
        "TableHeader", fontName="Helvetica-Bold", fontSize=8,
        textColor=colors.white, leading=10,
    ))
    styles.add(ParagraphStyle(
        "FooterStyle", fontName="Helvetica", fontSize=7,
        textColor=BRAND_GRAY, alignment=TA_CENTER,
    ))
    return styles


_STANDARD_TABLE_STYLE = TableStyle([
    ("BACKGROUND", (0, 0), (-1, 0), TABLE_HEADER_BG),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
    ("FONTSIZE", (0, 0), (-1, 0), 8),
    ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
    ("FONTSIZE", (0, 1), (-1, -1), 7.5),
    ("ALIGN", (0, 0), (-1, -1), "LEFT"),
    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#d1d5db")),
    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, TABLE_STRIPE_BG]),
    ("TOPPADDING", (0, 0), (-1, -1), 4),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ("LEFTPADDING", (0, 0), (-1, -1), 6),
    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
])


def _make_table(headers: list[str], rows: list[list], col_widths=None):
    """Build a styled Table with header row."""
    data = [headers] + rows
    t = Table(data, colWidths=col_widths, repeatRows=1)
    t.setStyle(_STANDARD_TABLE_STYLE)
    return t


def _add_page_number(canvas, doc):
    """Add page number footer to every page."""
    page_num = canvas.getPageNumber()
    canvas.saveState()
    canvas.setFont("Helvetica", 7)
    canvas.setFillColor(BRAND_GRAY)
    canvas.drawCentredString(LETTER[0] / 2, 0.5 * inch, f"Page {page_num}")
    canvas.drawRightString(LETTER[0] - 0.75 * inch, 0.5 * inch, "CONFIDENTIAL")
    canvas.restoreState()


async def _fetch_report_data(
    user_id: str,
    db: AsyncSession,
    date_start: Optional[str],
    date_end: Optional[str],
    agent_id: Optional[str],
    include_ledger: bool,
    include_compliance: bool,
):
    """Fetch all data needed for the report from the database."""
    data = {}

    date_filters = []
    if date_start:
        try:
            dt_start = datetime.fromisoformat(date_start).replace(tzinfo=timezone.utc)
            date_filters.append(AccountabilityLedger.created_at >= dt_start)
        except ValueError:
            pass
    if date_end:
        try:
            dt_end = datetime.fromisoformat(date_end).replace(tzinfo=timezone.utc)
            date_filters.append(AccountabilityLedger.created_at <= dt_end)
        except ValueError:
            pass

    base_filter = and_(
        AccountabilityLedger.user_id == user_id,
        *date_filters,
    )
    if agent_id:
        base_filter = and_(base_filter, AccountabilityLedger.agent_id == agent_id)

    total_actions = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(base_filter)
    )).scalar() or 0

    authorized = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            and_(base_filter, AccountabilityLedger.authorization_result == "authorized")
        )
    )).scalar() or 0

    escalated = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            and_(base_filter, AccountabilityLedger.authorization_result == "escalated")
        )
    )).scalar() or 0

    denied = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            and_(base_filter, AccountabilityLedger.authorization_result == "denied")
        )
    )).scalar() or 0

    total_cost = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(base_filter)
    )).scalar() or 0.0

    data["summary"] = {
        "total_actions": total_actions,
        "authorized": authorized,
        "escalated": escalated,
        "denied": denied,
        "total_cost": round(float(total_cost), 4),
    }

    agents_result = await db.execute(
        select(Agent).where(Agent.user_id == user_id, Agent.is_active == True)
    )
    agents = agents_result.scalars().all()
    data["agents"] = agents
    data["summary"]["active_agents"] = len(agents)

    # Empty-state honesty: no actions means no score. A new account must not
    # read as "100% compliant" — there's nothing to be compliant about yet.
    # The Dashboard UI renders null as "—/100" which is the truthful answer.
    if total_actions > 0:
        compliance_rate = (authorized + escalated) / total_actions
        data["summary"]["governance_score"] = min(100, int(compliance_rate * 100))
    else:
        data["summary"]["governance_score"] = None

    if total_actions == 0:
        data["summary"]["compliance_status"] = "No activity yet"
    elif denied / total_actions > 0.2:
        data["summary"]["compliance_status"] = "Needs Attention"
    elif denied / total_actions > 0.05:
        data["summary"]["compliance_status"] = "Monitoring"
    else:
        data["summary"]["compliance_status"] = "Compliant"

    agent_stats = []
    for agent in agents:
        agent_filter = and_(base_filter, AccountabilityLedger.agent_id == agent.id)
        a_count = (await db.execute(
            select(func.count(AccountabilityLedger.id)).where(agent_filter)
        )).scalar() or 0
        a_cost = (await db.execute(
            select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(agent_filter)
        )).scalar() or 0.0
        a_authorized = (await db.execute(
            select(func.count(AccountabilityLedger.id)).where(
                and_(agent_filter, AccountabilityLedger.authorization_result == "authorized")
            )
        )).scalar() or 0
        approval_rate = round((a_authorized / a_count * 100), 1) if a_count > 0 else 0.0
        scope_name = "Unassigned"
        agent_stats.append({
            "name": agent.name,
            "actions": a_count,
            "cost": round(float(a_cost), 4),
            "approval_rate": approval_rate,
            "risk_level": "Low" if approval_rate > 90 else "Medium" if approval_rate > 70 else "High",
            "scope": scope_name,
        })
    data["agent_stats"] = agent_stats

    if include_ledger:
        from governance_engine import verify_integrity

        ledger_query = (
            select(AccountabilityLedger)
            .where(base_filter)
            .order_by(desc(AccountabilityLedger.created_at))
            .limit(500)
        )
        ledger_entries = (await db.execute(ledger_query)).scalars().all()
        data["ledger_entries"] = ledger_entries

        tampered: list[str] = []
        for entry in ledger_entries:
            if not entry.integrity_hash:
                continue
            payload = {
                "id": entry.id,
                "agent_id": entry.agent_id,
                "action_type": entry.action_type,
                "action_detail": entry.action_detail or {},
                "authorization_result": entry.authorization_result,
                "cost_usd": entry.cost_usd,
                "created_at": entry.created_at,
                "integrity_hash": entry.integrity_hash,
            }
            if not verify_integrity(payload):
                tampered.append(entry.id)

        data["integrity"] = {
            "verified": len(ledger_entries) - len(tampered),
            "tampered_ids": tampered,
            "tampered_count": len(tampered),
            "total_checked": len(ledger_entries),
        }
    else:
        data["ledger_entries"] = []
        data["integrity"] = {"verified": 0, "tampered_ids": [], "tampered_count": 0, "total_checked": 0}

    if include_compliance:
        frameworks_result = await db.execute(
            select(ComplianceFramework).where(ComplianceFramework.user_id == user_id)
        )
        data["frameworks"] = frameworks_result.scalars().all()
    else:
        data["frameworks"] = []

    scopes_result = await db.execute(
        select(AuthorizationScope).where(AuthorizationScope.user_id == user_id)
    )
    data["scopes"] = scopes_result.scalars().all()

    return data


def _build_pdf(
    report_id: str,
    report_data: dict,
    report_type: str,
    date_start: Optional[str],
    date_end: Optional[str],
    user_email: str,
) -> bytes:
    """Build the complete PDF document and return bytes."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=LETTER,
        topMargin=0.75 * inch, bottomMargin=0.75 * inch,
        leftMargin=0.75 * inch, rightMargin=0.75 * inch,
        title="AI Governance Audit Report",
        author="Stryda AI Governance Platform",
    )

    styles = _build_styles()
    story = []
    now = datetime.now(timezone.utc)
    summary = report_data["summary"]

    story.append(Spacer(1, 1.5 * inch))
    story.append(Paragraph("[STRYDA]", styles["CoverTitle"]))
    story.append(Spacer(1, 0.3 * inch))
    story.append(Paragraph("AI Governance Audit Report", styles["CoverTitle"]))
    story.append(Spacer(1, 0.15 * inch))

    type_label = {"full": "Full Audit", "executive": "Executive Summary", "agent": "Agent Report"}.get(report_type, "Audit")
    story.append(Paragraph(type_label, styles["CoverSubtitle"]))
    story.append(Spacer(1, 0.4 * inch))

    date_range_str = "All time"
    if date_start and date_end:
        date_range_str = f"{date_start} to {date_end}"
    elif date_start:
        date_range_str = f"From {date_start}"
    elif date_end:
        date_range_str = f"Through {date_end}"

    cover_data = [
        ["Report ID:", report_id],
        ["Date Range:", date_range_str],
        ["Organization:", user_email.split("@")[-1].title() if "@" in user_email else "Stryda"],
        ["Generated:", now.strftime("%B %d, %Y at %H:%M UTC")],
        ["Classification:", "CONFIDENTIAL"],
    ]
    cover_table = Table(cover_data, colWidths=[1.8 * inch, 4 * inch])
    cover_table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (1, 0), (1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 10),
        ("TEXTCOLOR", (0, 0), (0, -1), BRAND_NAVY),
        ("TEXTCOLOR", (1, 0), (1, -1), colors.black),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("ALIGN", (0, 0), (-1, -1), "LEFT"),
    ]))
    story.append(cover_table)
    story.append(PageBreak())

    story.append(Paragraph("Executive Summary", styles["SectionHeader"]))
    story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
    story.append(Spacer(1, 0.15 * inch))

    exec_data = [
        ["Metric", "Value"],
        ["Total Actions", str(summary["total_actions"])],
        ["Authorized", str(summary["authorized"])],
        ["Escalated", str(summary["escalated"])],
        ["Denied", str(summary["denied"])],
        ["Total Cost (USD)", f"${summary['total_cost']:.4f}"],
        ["Active Agents", str(summary["active_agents"])],
        ["Governance Score", f"{summary['governance_score']}%"],
        ["Compliance Status", summary["compliance_status"]],
    ]
    exec_table = Table(exec_data, colWidths=[3 * inch, 3.5 * inch])
    exec_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), TABLE_HEADER_BG),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, 0), 9),
        ("FONTNAME", (0, 1), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (1, 1), (1, -1), "Helvetica"),
        ("FONTSIZE", (0, 1), (-1, -1), 9),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#d1d5db")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, TABLE_STRIPE_BG]),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(exec_table)

    if report_type == "executive":
        if report_data.get("frameworks"):
            story.append(Spacer(1, 0.3 * inch))
            story.append(Paragraph("Compliance Status", styles["SectionHeader"]))
            story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
            story.append(Spacer(1, 0.15 * inch))
            _add_compliance_section(story, report_data, styles)

        _add_integrity_section(story, report_id, styles, now)
        doc.build(story, onFirstPage=_add_page_number, onLaterPages=_add_page_number)
        return buf.getvalue()

    story.append(PageBreak())
    story.append(Paragraph("Per-Agent Breakdown", styles["SectionHeader"]))
    story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
    story.append(Spacer(1, 0.15 * inch))

    if report_data["agent_stats"]:
        agent_headers = ["Agent", "Actions", "Cost (USD)", "Approval %", "Risk", "Scope"]
        agent_rows = []
        for a in report_data["agent_stats"]:
            agent_rows.append([
                a["name"][:30],
                str(a["actions"]),
                f"${a['cost']:.4f}",
                f"{a['approval_rate']}%",
                a["risk_level"],
                a["scope"][:20],
            ])
        agent_table = _make_table(
            agent_headers, agent_rows,
            col_widths=[1.6 * inch, 0.8 * inch, 1 * inch, 0.9 * inch, 0.7 * inch, 1.2 * inch],
        )
        story.append(agent_table)
    else:
        story.append(Paragraph("No active agents found in the reporting period.", styles["BodyText2"]))

    if report_data["ledger_entries"]:
        story.append(PageBreak())
        story.append(Paragraph("Action Log", styles["SectionHeader"]))
        story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
        story.append(Spacer(1, 0.15 * inch))
        story.append(Paragraph(
            f"Showing {len(report_data['ledger_entries'])} most recent entries.",
            styles["BodyText2"],
        ))
        story.append(Spacer(1, 0.1 * inch))

        log_headers = ["Timestamp", "Agent", "Action", "Result", "Cost"]
        log_rows = []
        for entry in report_data["ledger_entries"]:
            ts = entry.created_at.strftime("%Y-%m-%d %H:%M") if entry.created_at else "-"
            log_rows.append([
                ts,
                (entry.agent_name or "")[:20],
                entry.action_type[:20],
                entry.authorization_result,
                f"${entry.cost_usd:.4f}",
            ])

        chunk_size = 40
        for i in range(0, len(log_rows), chunk_size):
            chunk = log_rows[i:i + chunk_size]
            log_table = _make_table(
                log_headers, chunk,
                col_widths=[1.3 * inch, 1.3 * inch, 1.3 * inch, 1 * inch, 0.9 * inch],
            )
            story.append(log_table)
            if i + chunk_size < len(log_rows):
                story.append(PageBreak())

    if report_data.get("frameworks"):
        story.append(PageBreak())
        story.append(Paragraph("Compliance Status", styles["SectionHeader"]))
        story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
        story.append(Spacer(1, 0.15 * inch))
        _add_compliance_section(story, report_data, styles)

    if report_data.get("scopes"):
        story.append(PageBreak())
        story.append(Paragraph("Authorization Scope Certificates", styles["SectionHeader"]))
        story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
        story.append(Spacer(1, 0.15 * inch))

        for scope in report_data["scopes"]:
            story.append(Paragraph(f"Scope: {scope.name}", styles["SubSection"]))

            rules_summary = []
            if scope.rules:
                for rule in (scope.rules if isinstance(scope.rules, list) else []):
                    action = rule.get("action_type", "unknown")
                    perm = rule.get("permission", "unknown")
                    rules_summary.append(f"{action} -> {perm}")

            scope_data = [
                ["Name:", scope.name],
                ["Description:", scope.description or "No description"],
                ["Rules:", "; ".join(rules_summary) if rules_summary else "No rules defined"],
                ["Cost Caps:", str(scope.cost_caps) if scope.cost_caps else "None"],
                ["Created:", scope.created_at.strftime("%Y-%m-%d %H:%M UTC") if scope.created_at else "-"],
            ]
            scope_table = Table(scope_data, colWidths=[1.5 * inch, 5 * inch])
            scope_table.setStyle(TableStyle([
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (1, 0), (1, -1), "Helvetica"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#e5e7eb")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]))
            story.append(scope_table)
            story.append(Spacer(1, 0.15 * inch))

    _add_integrity_section(story, report_id, styles, now)

    doc.build(story, onFirstPage=_add_page_number, onLaterPages=_add_page_number)
    return buf.getvalue()


def _add_compliance_section(story, report_data, styles):
    """Add compliance frameworks table to the story."""
    comp_headers = ["Framework", "Status", "Completed", "Total", "Completion %"]
    comp_rows = []
    for fw in report_data["frameworks"]:
        pct = round((fw.completed_requirements / fw.total_requirements * 100), 1) if fw.total_requirements > 0 else 0.0
        comp_rows.append([
            fw.name[:30],
            fw.status,
            str(fw.completed_requirements),
            str(fw.total_requirements),
            f"{pct}%",
        ])
    if comp_rows:
        comp_table = _make_table(
            comp_headers, comp_rows,
            col_widths=[2 * inch, 1.2 * inch, 1 * inch, 0.8 * inch, 1 * inch],
        )
        story.append(comp_table)
    else:
        story.append(Paragraph("No compliance frameworks configured.", styles["BodyText2"]))


def _add_integrity_section(story, report_id: str, styles, now: datetime):
    """Add integrity verification section to the final page."""
    story.append(PageBreak())
    story.append(Paragraph("Integrity Verification", styles["SectionHeader"]))
    story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
    story.append(Spacer(1, 0.15 * inch))

    story.append(Paragraph(
        "This report includes a cryptographic integrity hash that can be used to "
        "verify the report has not been tampered with after generation.",
        styles["BodyText2"],
    ))
    story.append(Spacer(1, 0.1 * inch))

    story.append(Paragraph(f"<b>Report ID:</b> {report_id}", styles["BodyText2"]))
    story.append(Paragraph(f"<b>Generated:</b> {now.strftime('%Y-%m-%dT%H:%M:%SZ')}", styles["BodyText2"]))
    story.append(Paragraph("<b>SHA-256 Hash:</b> [computed after PDF generation]", styles["BodyText2"]))
    story.append(Spacer(1, 0.15 * inch))

    story.append(Paragraph(
        "<b>QR Code:</b> [QR code placeholder — scan to verify report integrity]",
        styles["BodyText2"],
    ))
    story.append(Spacer(1, 0.1 * inch))

    verify_url = f"/api/governance/reports/verify/{report_id}"
    story.append(Paragraph(f"<b>Verification URL:</b> {verify_url}", styles["BodyText2"]))
    story.append(Spacer(1, 0.3 * inch))

    story.append(Paragraph(
        "This document was automatically generated by the Stryda AI Governance Platform. "
        "All data reflects the state of the system at the time of generation.",
        styles["FooterStyle"],
    ))


@reports_router.post("/generate")
async def generate_report(
    body: ReportRequest,
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Generate a PDF audit report and return it as a streaming download."""
    if body.report_type not in ("full", "executive", "agent"):
        raise HTTPException(status_code=400, detail="Invalid report_type. Must be full, executive, or agent.")

    if body.report_type == "agent" and not body.agent_id:
        raise HTTPException(status_code=400, detail="agent_id is required for agent reports.")

    date_start = body.date_range.get("start") if body.date_range else None
    date_end = body.date_range.get("end") if body.date_range else None

    report_id = new_id()

    try:
        report_data = await _fetch_report_data(
            user_id=user.id,
            db=db,
            date_start=date_start,
            date_end=date_end,
            agent_id=body.agent_id,
            include_ledger=body.include_ledger,
            include_compliance=body.include_compliance,
        )
    except Exception as e:
        logger.error("Failed to fetch report data: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to gather report data.")

    try:
        pdf_bytes = _build_pdf(
            report_id=report_id,
            report_data=report_data,
            report_type=body.report_type,
            date_start=date_start,
            date_end=date_end,
            user_email=user.email,
        )
    except Exception as e:
        logger.error("Failed to build PDF: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to generate PDF report.")

    integrity_hash = hashlib.sha256(pdf_bytes).hexdigest()

    summary = report_data["summary"]
    report_record = AuditReport(
        id=report_id,
        user_id=user.id,
        report_type=body.report_type,
        date_range_start=date_start,
        date_range_end=date_end,
        total_actions=summary["total_actions"],
        total_cost=summary["total_cost"],
        governance_score=summary["governance_score"],
        integrity_hash=integrity_hash,
        status="generated",
    )
    db.add(report_record)
    await db.commit()

    logger.info(
        "Generated %s audit report %s for user %s (%d actions, $%.4f cost)",
        body.report_type, report_id, user.email,
        summary["total_actions"], summary["total_cost"],
    )

    filename = f"stryda_audit_{report_id[:8]}_{datetime.now(timezone.utc).strftime('%Y%m%d')}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Report-ID": report_id,
            "X-Integrity-Hash": integrity_hash,
        },
    )


@reports_router.get("/verify/{report_id}")
async def verify_report(
    report_id: str,
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Verify a report exists for the calling tenant and return its metadata.

    Tenant isolation: this used to be unauthenticated and returned the
    report for any matching id, leaking total_actions / total_cost /
    governance_score / date ranges of other tenants' reports to anyone
    who could guess (or scrape) a report id. The route now requires auth
    and filters by user_id; external auditors verifying a report should
    use the SHA-256 in the X-Integrity-Hash response header at generation
    time, not this lookup.
    """
    if not _ID_RE.match((report_id or "").strip()):
        raise HTTPException(status_code=400, detail="Invalid report_id")

    result = await db.execute(
        select(AuditReport).where(
            AuditReport.id == report_id,
            AuditReport.user_id == user.id,
        )
    )
    report = result.scalar_one_or_none()

    if not report:
        raise HTTPException(
            status_code=404,
            detail="Report not found. The report ID may be invalid or the report may have expired.",
        )

    return {
        "report_id": report.id,
        "report_type": report.report_type,
        "date_range_start": report.date_range_start,
        "date_range_end": report.date_range_end,
        "total_actions": report.total_actions,
        "total_cost": report.total_cost,
        "governance_score": report.governance_score,
        "integrity_hash": report.integrity_hash,
        "status": report.status,
        "generated_at": report.created_at.isoformat() if report.created_at else None,
        "verified": True,
    }


@reports_router.get("")
async def list_reports(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """List all reports generated by the current user."""
    result = await db.execute(
        select(AuditReport)
        .where(AuditReport.user_id == user.id)
        .order_by(desc(AuditReport.created_at))
        .limit(100)
    )
    reports = result.scalars().all()

    return {
        "reports": [
            {
                "id": r.id,
                "report_type": r.report_type,
                "date_range_start": r.date_range_start,
                "date_range_end": r.date_range_end,
                "total_actions": r.total_actions,
                "total_cost": r.total_cost,
                "governance_score": r.governance_score,
                "integrity_hash": r.integrity_hash,
                "status": r.status,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in reports
        ],
        "total": len(reports),
    }


# ═══════════════════════════════════════════════════════════════════════
#  Section 3 — Governance dashboard aggregation
#  Mounted at /api/governance/dashboard  (formerly routes_governance_dashboard.py)
# ═══════════════════════════════════════════════════════════════════════

dashboard_router = APIRouter(prefix="/api/governance/dashboard", tags=["governance-dashboard"])


@dashboard_router.get("")
async def governance_dashboard(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Main governance dashboard — aggregated data across all governance systems."""
    now = datetime.now(timezone.utc)
    thirty_days_ago = now - timedelta(days=30)

    active_policies_result = await db.execute(
        select(func.count(GovernancePolicy.id)).where(
            GovernancePolicy.user_id == user.id,
            GovernancePolicy.status == "active",
        )
    )
    active_policies = active_policies_result.scalar() or 0

    violations_result = await db.execute(
        select(func.count(PolicyViolation.id)).where(
            PolicyViolation.user_id == user.id,
            PolicyViolation.created_at >= thirty_days_ago,
        )
    )
    total_violations = violations_result.scalar() or 0

    # Tenant isolation: Approval has no user_id of its own — it hangs off
    # WorkflowRun -> Workflow.user_id. Without the join the count leaked
    # pending approvals across every tenant on the platform.
    pending_approvals_result = await db.execute(
        select(func.count(Approval.id))
        .select_from(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Approval.status == "pending", Workflow.user_id == user.id)
    )
    pending_approvals = pending_approvals_result.scalar() or 0

    total_systems_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(AISystemRegistry.user_id == user.id)
    )
    total_ai_systems = total_systems_result.scalar() or 0

    high_risk_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(
            AISystemRegistry.user_id == user.id,
            AISystemRegistry.risk_level.in_(["high", "critical"]),
        )
    )
    high_risk_systems = high_risk_result.scalar() or 0

    frameworks_result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id)
    )
    frameworks = frameworks_result.scalars().all()
    compliance_summary = []
    for fw in frameworks:
        pct = round((fw.completed_requirements / fw.total_requirements * 100) if fw.total_requirements > 0 else 0, 1)
        compliance_summary.append({
            "framework_key": fw.framework_key,
            "name": fw.name,
            "completion_pct": pct,
            "status": fw.status,
        })

    recent_violations_result = await db.execute(
        select(PolicyViolation).where(
            PolicyViolation.user_id == user.id,
        ).order_by(desc(PolicyViolation.created_at)).limit(10)
    )
    recent_violations = []
    for v in recent_violations_result.scalars().all():
        recent_violations.append({
            "id": v.id,
            "policy_name": v.policy_name,
            "system_name": v.system_name,
            "action_taken": v.action_taken,
            "resolved": v.resolved,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        })

    account = await get_or_create_account_budget(db, user.id)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    spend_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
    )
    current_spend = float(spend_q.scalar() or 0.0)
    await db.commit()
    budget_utilization = {
        "monthly_budget": account.amount,
        "current_spend": round(current_spend, 4),
        "utilization_pct": round(
            (current_spend / account.amount * 100) if account.amount > 0 else 0, 1
        ),
    }

    risk_dist_result = await db.execute(
        select(RiskAssessment.risk_level, func.count(RiskAssessment.id)).where(
            RiskAssessment.user_id == user.id,
        ).group_by(RiskAssessment.risk_level)
    )
    risk_distribution = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for level, count in risk_dist_result.all():
        if level in risk_distribution:
            risk_distribution[level] = count

    governance_score = _compute_governance_score(
        active_policies=active_policies,
        total_systems=total_ai_systems,
        high_risk_systems=high_risk_systems,
        compliance_summary=compliance_summary,
        budget_utilization=budget_utilization,
        total_violations=total_violations,
    )

    # ── Sidebar badge counts ─────────────────────────────────────
    # Exposed for the left-nav "0"-badge pattern — small numbers so
    # the user sees at a glance which areas have activity vs which
    # are empty. All are honest zero-counts on a fresh account.
    active_scopes_result = await db.execute(
        select(func.count(AuthorizationScope.id)).where(
            AuthorizationScope.user_id == user.id,
        )
    )
    active_scopes = active_scopes_result.scalar() or 0

    pending_escalations_result = await db.execute(
        select(func.count(Escalation.id)).where(
            Escalation.user_id == user.id,
            Escalation.status == "pending",
        )
    )
    pending_escalations = pending_escalations_result.scalar() or 0

    # "Decisions" in the sidebar = total ledger rows for this user.
    # A 0 here means the agent hasn't made any tool calls yet.
    ledger_count_result = await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            AccountabilityLedger.user_id == user.id,
        )
    )
    ledger_count = ledger_count_result.scalar() or 0

    # "Risk" count = assessed systems. Not the raw risk-distribution
    # total (which only counts assessed systems anyway), but exposed
    # separately so the sidebar can render an honest 0.
    risk_assessed = sum(risk_distribution.values())

    return {
        "governance_score": governance_score,
        "active_policies": active_policies,
        "active_scopes": active_scopes,
        "pending_escalations": pending_escalations,
        "total_violations": total_violations,
        "pending_approvals": pending_approvals,
        "total_ai_systems": total_ai_systems,
        "agents_registered": total_ai_systems,
        "high_risk_systems": high_risk_systems,
        "ledger_count": ledger_count,
        "risk_assessed": risk_assessed,
        "compliance_summary": compliance_summary,
        "recent_violations": recent_violations,
        "budget_utilization": budget_utilization,
        "risk_distribution": risk_distribution,
    }


@dashboard_router.get("/score")
async def governance_score_detail(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Detailed governance score breakdown."""
    total_systems_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(AISystemRegistry.user_id == user.id)
    )
    total_systems = total_systems_result.scalar() or 0

    active_policies_result = await db.execute(
        select(func.count(GovernancePolicy.id)).where(
            GovernancePolicy.user_id == user.id,
            GovernancePolicy.status == "active",
        )
    )
    active_policies = active_policies_result.scalar() or 0
    policy_coverage = min(100, round((active_policies / max(total_systems, 1)) * 100, 1))

    # Tenant isolation: Approval has no user_id; join through
    # WorkflowRun -> Workflow.user_id. Without the filter we'd compute
    # responsiveness from other tenants' approvals.
    decided_result = await db.execute(
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(
            Approval.status.in_(["approved", "rejected"]),
            Approval.decided_at.isnot(None),
            Workflow.user_id == user.id,
        ).order_by(desc(Approval.decided_at)).limit(50)
    )
    decided = decided_result.scalars().all()
    if decided:
        response_times = []
        for a in decided:
            if a.decided_at and a.created_at:
                delta = (a.decided_at - a.created_at).total_seconds() / 60.0
                response_times.append(delta)
        avg_response_min = round(sum(response_times) / len(response_times), 1) if response_times else 0
        approval_responsiveness = max(0, min(100, round(100 - ((avg_response_min - 15) / 45 * 100), 1)))
    else:
        # No decided approvals = no signal. Returning 100 here invents a
        # "perfect responsiveness" that the user never earned. Per
        # CLAUDE.md seed-honesty rule #2, return None and let the UI
        # render "—" rather than fabricate a flattering number.
        avg_response_min = None
        approval_responsiveness = None

    # READ-ONLY budget lookup. Don't auto-create a default budget here —
    # that would let the user inherit "100% cost governance" before they
    # ever opted into budget tracking. Only score cost_governance when
    # the user has both (a) a budget row and (b) at least some spend
    # to evaluate against it. Anything else is no-signal → None.
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    account_q = await db.execute(
        select(Budget).where(Budget.user_id == user.id, Budget.scope == "account")
    )
    account = account_q.scalar_one_or_none()
    spend_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
    )
    current_spend = float(spend_q.scalar() or 0.0)
    if account is not None and account.amount > 0 and current_spend > 0:
        utilization = current_spend / account.amount
        cost_governance = max(0, min(100, round((1 - max(0, utilization - 0.5)) * 100, 1)))
    else:
        # No budget OR no spend = no signal. Old code auto-created a
        # default budget then rated zero spend as "100/100 cost gov" —
        # exact rule #2 fabrication.
        cost_governance = None

    with_guardrails_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(
            AISystemRegistry.user_id == user.id,
            AISystemRegistry.has_guardrails == True,
        )
    )
    with_guardrails = with_guardrails_result.scalar() or 0
    guardrail_coverage = round((with_guardrails / max(total_systems, 1)) * 100, 1)

    frameworks_result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id)
    )
    frameworks = frameworks_result.scalars().all()
    if frameworks:
        completion_pcts = [
            (fw.completed_requirements / fw.total_requirements * 100) if fw.total_requirements > 0 else 0
            for fw in frameworks
        ]
        compliance_progress = round(sum(completion_pcts) / len(completion_pcts), 1)
    else:
        compliance_progress = 0

    # Only signals the user actually has data for contribute to ``overall``.
    # When a dimension is None (no signal), it's skipped AND its weight is
    # removed from the denominator. If no dimension has signal, return None
    # — fabricating an "overall" out of zero inputs is the rule #2 trap
    # that produced the 100/100 on empty accounts CLAUDE.md flagged.
    weighted_components = []
    if active_policies > 0 or total_systems > 0:
        weighted_components.append((policy_coverage, 0.25))
    if approval_responsiveness is not None:
        weighted_components.append((approval_responsiveness, 0.15))
    if cost_governance is not None:
        weighted_components.append((cost_governance, 0.15))
    if total_systems > 0:
        weighted_components.append((guardrail_coverage, 0.25))
    if frameworks:
        weighted_components.append((compliance_progress, 0.20))

    if weighted_components:
        total_weight = sum(w for _, w in weighted_components)
        overall = round(sum(v * w for v, w in weighted_components) / total_weight, 1)
    else:
        overall = None

    return {
        "policy_coverage": policy_coverage if (active_policies > 0 or total_systems > 0) else None,
        "approval_responsiveness": approval_responsiveness,
        "cost_governance": cost_governance,
        "guardrail_coverage": guardrail_coverage if total_systems > 0 else None,
        "compliance_progress": compliance_progress if frameworks else None,
        "overall": overall,
        "details": {
            "avg_approval_response_min": avg_response_min,
            "total_systems": total_systems,
            "active_policies": active_policies,
            "systems_with_guardrails": with_guardrails,
            "frameworks_tracked": len(frameworks),
        },
    }


@dashboard_router.get("/timeline")
async def governance_timeline(
    days: int = 30,
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Governance events timeline combining violations, approvals, compliance updates, and risk changes."""
    if days < 1 or days > 365:
        raise HTTPException(400, "Days must be between 1 and 365")

    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    events = []

    violations_result = await db.execute(
        select(PolicyViolation).where(
            PolicyViolation.user_id == user.id,
            PolicyViolation.created_at >= cutoff,
        ).order_by(desc(PolicyViolation.created_at)).limit(100)
    )
    for v in violations_result.scalars().all():
        events.append({
            "type": "violation",
            "id": v.id,
            "title": f"Policy violation: {v.policy_name}",
            "description": f"System '{v.system_name or 'unknown'}' violated policy. Action: {v.action_taken or 'none'}",
            "severity": "high",
            "resolved": v.resolved,
            "timestamp": v.created_at.isoformat() if v.created_at else None,
        })

    # Tenant isolation: same reasoning as governance_score_detail —
    # Approval rows have no user_id; the timeline must filter through the
    # workflow chain so other tenants' approvals don't appear in this
    # tenant's governance event log.
    approvals_result = await db.execute(
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(
            Approval.status.in_(["approved", "rejected"]),
            Approval.decided_at.isnot(None),
            Approval.decided_at >= cutoff,
            Workflow.user_id == user.id,
        ).order_by(desc(Approval.decided_at)).limit(50)
    )
    for a in approvals_result.scalars().all():
        events.append({
            "type": "approval",
            "id": a.id,
            "title": f"Approval {a.status}: {a.reason}",
            "description": f"Decided by {a.decided_by or 'system'}",
            "severity": "low" if a.status == "approved" else "medium",
            "resolved": True,
            "timestamp": a.decided_at.isoformat() if a.decided_at else None,
        })

    risk_result = await db.execute(
        select(RiskAssessment).where(
            RiskAssessment.user_id == user.id,
            RiskAssessment.created_at >= cutoff,
        ).order_by(desc(RiskAssessment.created_at)).limit(50)
    )
    for r in risk_result.scalars().all():
        events.append({
            "type": "risk_assessment",
            "id": r.id,
            "title": f"Risk assessed: {r.system_name}",
            "description": f"Score: {r.risk_score}/100, Level: {r.risk_level}",
            "severity": r.risk_level if r.risk_level in ("high", "critical") else "low",
            "resolved": True,
            "timestamp": r.created_at.isoformat() if r.created_at else None,
        })

    events.sort(key=lambda e: e.get("timestamp") or "", reverse=True)

    return {
        "events": events[:100],
        "total": len(events),
        "period_days": days,
    }


def _compute_governance_score(
    active_policies: int,
    total_systems: int,
    high_risk_systems: int,
    compliance_summary: list,
    budget_utilization: dict,
    total_violations: int,
) -> int | None:
    """Compute an overall governance health score from 0-100.

    Returns ``None`` on an empty account — no registered systems, no active
    policies, no compliance frameworks, no real signal. A freshly-signed-up
    user read the old ``score = 50`` starting point plus bonuses as "80/100
    governance already" which was misleading; per MISSION.md a fresh
    account must render as fresh. The UI shows null as "—/100".
    """
    # Empty-state guard: a score of 0–100 is only honest if the user has
    # actually engaged at least one dimension the score is computed on.
    # CLAUDE.md seed-honesty rule #2 explicitly cites this function as a
    # past offender (50-baseline + bonuses produced 80 on a user with zero
    # policies, zero compliance frameworks, zero violations — fabrication).
    # Conditions for an honest score: at least one ACTIVE POLICY or at
    # least one COMPLIANCE FRAMEWORK (the two dimensions the user opts
    # into). System registration alone is not engagement — a user can
    # have an MCP client connected but no governance configured for it.
    has_governance_signal = active_policies > 0 or bool(compliance_summary)
    if not has_governance_signal:
        return None

    score = 50

    if active_policies > 0:
        score += 15
        if total_systems > 0 and active_policies >= total_systems:
            score += 5

    if total_systems > 0:
        high_risk_pct = high_risk_systems / total_systems
        score -= int(high_risk_pct * 15)

    if compliance_summary:
        avg_completion = sum(c["completion_pct"] for c in compliance_summary) / len(compliance_summary)
        score += int(avg_completion / 100 * 15)

    util_pct = budget_utilization.get("utilization_pct", 0)
    if util_pct <= 80:
        score += 10
    elif util_pct <= 100:
        score += 5

    if total_violations == 0:
        score += 5
    elif total_violations <= 5:
        score -= 5
    else:
        score -= min(15, total_violations)

    return max(0, min(100, score))


# ═══════════════════════════════════════════════════════════════════════
#  Section 4 — Statistical anomaly detection (AccountabilityLedger)
#  Mounted at /api/governance/anomalies  (formerly routes_anomaly.py)
# ═══════════════════════════════════════════════════════════════════════

anomalies_router = APIRouter(prefix="/api/governance/anomalies", tags=["governance-anomalies"])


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


async def _detect_cost_anomalies(db: AsyncSession, user_id: str, days: int) -> list[dict]:
    """Detect unusual cost spikes by comparing daily spend to historical average."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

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
        if z > 2.0:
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
        if pct > 15:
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


@anomalies_router.get("/scan")
async def run_anomaly_scan(
    days: int = Query(30, ge=7, le=365, description="Analysis window in days"),
    request: Request = None,
    user: User = Depends(get_current_user_or_api_key),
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
        await audit_helper_log(db, user.id, "anomaly_scan", "anomaly_detection", "", {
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


@anomalies_router.get("/summary")
async def anomaly_summary(
    days: int = Query(30, ge=7, le=365),
    user: User = Depends(get_current_user_or_api_key),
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
