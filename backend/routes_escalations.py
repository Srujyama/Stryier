"""Escalation Management — review, approve, and reject escalated agent actions.

When the governance engine escalates an action (requires human approval),
it creates an Escalation record. These endpoints let users manage those
pending escalations.
"""

import logging
from datetime import datetime, timezone
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select, func, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, Escalation, AccountabilityLedger, new_id
from auth import get_current_user_or_api_key as get_current_user

logger = logging.getLogger(__name__)


async def _send_escalation_callback(
    escalation: Escalation,
    decision: str,
    note: str,
):
    """POST the escalation decision to a callback URL if one exists.

    Checks escalation.action_detail for a 'callback_url' key.
    Logs success/failure to the audit trail (logger).
    """
    action_detail = escalation.action_detail or {}
    callback_url = action_detail.get("callback_url")
    if not callback_url:
        return

    payload = {
        "decision": decision,
        "escalation_id": escalation.id,
        "action_id": escalation.ledger_entry_id,
        "note": note,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(callback_url, json=payload)
        logger.info(
            "Escalation callback sent: escalation=%s url=%s status=%d",
            escalation.id, callback_url, response.status_code,
        )
    except Exception as exc:
        logger.error(
            "Escalation callback failed: escalation=%s url=%s error=%s",
            escalation.id, callback_url, str(exc),
        )

router = APIRouter(prefix="/api/governance/escalations", tags=["governance-escalations"])


# ── Schemas ──


class EscalationDecision(BaseModel):
    notes: str = ""


# ── Helpers ──


def _escalation_to_dict(e: Escalation) -> dict:
    return {
        "id": e.id,
        "user_id": e.user_id,
        "ledger_entry_id": e.ledger_entry_id,
        "agent_id": e.agent_id,
        "agent_name": e.agent_name,
        "action_type": e.action_type,
        "action_detail": e.action_detail or {},
        "reason": e.reason,
        "status": e.status,
        "decided_by": e.decided_by,
        "decided_at": e.decided_at.isoformat() if e.decided_at else None,
        "decision_notes": e.decision_notes,
        "notification_sent": e.notification_sent,
        "notification_channels": e.notification_channels or [],
        "required_approvals": e.required_approvals or 1,
        "current_approvals": e.current_approvals or 0,
        "approval_chain": e.approval_chain or [],
        "expires_at": e.expires_at.isoformat() if e.expires_at else None,
        "created_at": e.created_at.isoformat() if e.created_at else None,
    }


# ── Endpoints ──


@router.get("")
async def list_escalations(
    status: Optional[str] = Query(None, description="Filter by status: pending, approved, rejected, expired"),
    agent_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List escalations for the current user, optionally filtered by status."""
    query = select(Escalation).where(Escalation.user_id == user.id)

    if status:
        if status not in ("pending", "partially_approved", "approved", "rejected", "expired"):
            raise HTTPException(400, "Invalid status filter")
        query = query.where(Escalation.status == status)
    if agent_id:
        query = query.where(Escalation.agent_id == agent_id)

    query = query.order_by(desc(Escalation.created_at)).offset(offset).limit(limit)

    result = await db.execute(query)
    escalations = result.scalars().all()

    # Get total count
    count_query = select(func.count(Escalation.id)).where(Escalation.user_id == user.id)
    if status:
        count_query = count_query.where(Escalation.status == status)
    if agent_id:
        count_query = count_query.where(Escalation.agent_id == agent_id)
    total = (await db.execute(count_query)).scalar() or 0

    return {
        "escalations": [_escalation_to_dict(e) for e in escalations],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/stats")
async def escalation_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get escalation statistics for the current user."""
    base = Escalation.user_id == user.id

    # Count by status
    status_counts = {}
    for s in ("pending", "partially_approved", "approved", "rejected", "expired"):
        result = await db.execute(
            select(func.count(Escalation.id)).where(and_(base, Escalation.status == s))
        )
        status_counts[s] = result.scalar() or 0

    total = sum(status_counts.values())

    # Average resolution time (for decided escalations)
    decided = await db.execute(
        select(Escalation).where(
            and_(base, Escalation.decided_at.isnot(None))
        ).order_by(desc(Escalation.decided_at)).limit(100)
    )
    decided_list = decided.scalars().all()
    avg_resolution_ms = 0
    if decided_list:
        deltas = []
        for e in decided_list:
            if e.decided_at and e.created_at:
                delta = (e.decided_at - e.created_at).total_seconds() * 1000
                deltas.append(delta)
        if deltas:
            avg_resolution_ms = int(sum(deltas) / len(deltas))

    return {
        "total": total,
        "by_status": status_counts,
        "avg_resolution_ms": avg_resolution_ms,
    }


@router.get("/{escalation_id}")
async def get_escalation(
    escalation_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single escalation by ID."""
    result = await db.execute(
        select(Escalation).where(
            and_(Escalation.id == escalation_id, Escalation.user_id == user.id)
        )
    )
    escalation = result.scalar_one_or_none()
    if not escalation:
        raise HTTPException(status_code=404, detail="Escalation not found")

    # Also fetch the related ledger entry
    ledger_entry = None
    if escalation.ledger_entry_id:
        ledger_result = await db.execute(
            select(AccountabilityLedger).where(
                AccountabilityLedger.id == escalation.ledger_entry_id
            )
        )
        le = ledger_result.scalar_one_or_none()
        if le:
            ledger_entry = {
                "id": le.id,
                "action_type": le.action_type,
                "action_detail": le.action_detail or {},
                "authorization_result": le.authorization_result,
                "cost_usd": le.cost_usd,
                "model_used": le.model_used,
                "source_platform": le.source_platform,
                "created_at": le.created_at.isoformat() if le.created_at else None,
            }

    return {
        "escalation": _escalation_to_dict(escalation),
        "ledger_entry": ledger_entry,
    }


@router.post("/{escalation_id}/approve")
async def approve_escalation(
    escalation_id: str,
    body: EscalationDecision = EscalationDecision(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Approve an escalated action.

    Supports multi-approver flows (Compliance plan): each unique approver
    adds to the approval chain. The escalation is only fully approved once
    current_approvals >= required_approvals.
    """
    result = await db.execute(
        select(Escalation).where(
            and_(Escalation.id == escalation_id, Escalation.user_id == user.id)
        )
    )
    escalation = result.scalar_one_or_none()
    if not escalation:
        raise HTTPException(status_code=404, detail="Escalation not found")

    if escalation.status not in ("pending", "partially_approved"):
        raise HTTPException(
            status_code=400,
            detail=f"Escalation is already {escalation.status}, cannot approve",
        )

    required = escalation.required_approvals or 1
    chain = list(escalation.approval_chain or [])

    # Prevent the same person from approving twice
    already_approved_emails = {entry.get("email") for entry in chain}
    if user.email in already_approved_emails:
        raise HTTPException(
            status_code=400,
            detail="You have already approved this escalation. A different approver is required.",
        )

    # Add this approver to the chain
    chain.append({
        "email": user.email,
        "decided_at": datetime.now(timezone.utc).isoformat(),
        "notes": body.notes,
    })
    escalation.approval_chain = chain
    escalation.current_approvals = len(chain)

    if len(chain) >= required:
        # Fully approved — all required approvers have signed off
        escalation.status = "approved"
        escalation.decided_by = user.email  # last approver
        escalation.decided_at = datetime.now(timezone.utc)
        escalation.decision_notes = body.notes

        # Update the related ledger entry
        if escalation.ledger_entry_id:
            ledger_result = await db.execute(
                select(AccountabilityLedger).where(
                    AccountabilityLedger.id == escalation.ledger_entry_id
                )
            )
            ledger_entry = ledger_result.scalar_one_or_none()
            if ledger_entry:
                ledger_entry.human_reviewer = ", ".join(e.get("email", "") for e in chain)

        logger.info(
            "Escalation fully approved: %s (agent=%s, action=%s) by %d approvers",
            escalation_id, escalation.agent_id[:8], escalation.action_type, len(chain),
        )

        await db.commit()
        await _send_escalation_callback(escalation, "approved", body.notes)
    else:
        # Partially approved — still waiting for more approvers
        escalation.status = "partially_approved"
        await db.commit()

        logger.info(
            "Escalation partially approved: %s (%d/%d) by %s",
            escalation_id, len(chain), required, user.email,
        )

    return {"escalation": _escalation_to_dict(escalation)}


@router.post("/{escalation_id}/reject")
async def reject_escalation(
    escalation_id: str,
    body: EscalationDecision = EscalationDecision(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Reject an escalated action. Any single rejection immediately rejects the escalation."""
    result = await db.execute(
        select(Escalation).where(
            and_(Escalation.id == escalation_id, Escalation.user_id == user.id)
        )
    )
    escalation = result.scalar_one_or_none()
    if not escalation:
        raise HTTPException(status_code=404, detail="Escalation not found")

    if escalation.status not in ("pending", "partially_approved"):
        raise HTTPException(
            status_code=400,
            detail=f"Escalation is already {escalation.status}, cannot reject",
        )

    escalation.status = "rejected"
    escalation.decided_by = user.email
    escalation.decided_at = datetime.now(timezone.utc)
    escalation.decision_notes = body.notes

    # Update the related ledger entry
    if escalation.ledger_entry_id:
        ledger_result = await db.execute(
            select(AccountabilityLedger).where(
                AccountabilityLedger.id == escalation.ledger_entry_id
            )
        )
        ledger_entry = ledger_result.scalar_one_or_none()
        if ledger_entry:
            ledger_entry.human_reviewer = user.email

    await db.commit()

    logger.info(
        "Escalation rejected: %s (agent=%s, action=%s) by %s",
        escalation_id, escalation.agent_id[:8], escalation.action_type, user.email,
    )

    # Send callback if configured
    await _send_escalation_callback(escalation, "rejected", body.notes)

    return {"escalation": _escalation_to_dict(escalation)}
