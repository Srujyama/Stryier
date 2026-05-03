"""Escalation Management — review, approve, and reject escalated agent actions.

When the governance engine escalates an action (requires human approval),
it creates an Escalation record. These endpoints let users manage those
pending escalations.
"""

import logging
from datetime import datetime, timezone
from typing import Optional  # noqa: F401 — used by _replay_escalation return type

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, func, and_, desc, update
from sqlalchemy.ext.asyncio import AsyncSession

from callback_client import CallbackUrlError, validate_callback_url
from database import get_db
from models import User, Escalation, AccountabilityLedger, new_id
from auth import get_current_user_or_api_key as get_current_user

logger = logging.getLogger(__name__)


# Hard cap on free-form decision notes. Escalation context_data is
# attacker-influenced (it carries the original tool call args), so the
# notes column must not be a vector for unbounded payloads either.
MAX_DECISION_NOTES_LENGTH = 5000


async def _send_escalation_callback(
    escalation: Escalation,
    decision: str,
    note: str,
):
    """POST the escalation decision to a callback URL if one exists.

    Checks escalation.action_detail for a 'callback_url' key.
    Logs success/failure to the audit trail (logger).

    SSRF defense: the callback URL is validated through
    :func:`callback_client.validate_callback_url` before issuing the request.
    The escalation row's ``action_detail`` is sourced from the original tool
    call (caller-controlled), so an unvalidated POST would let an attacker
    redirect the decision payload to ``http://169.254.169.254`` /
    ``http://localhost:8108/...`` and exfiltrate internal endpoints.
    """
    action_detail = escalation.action_detail or {}
    callback_url = action_detail.get("callback_url")
    if not callback_url:
        return

    try:
        callback_url = validate_callback_url(callback_url)
    except CallbackUrlError as exc:
        logger.warning(
            "Escalation callback URL rejected (SSRF guard): escalation=%s reason=%s",
            escalation.id, exc,
        )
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
    notes: str = Field(default="", max_length=MAX_DECISION_NOTES_LENGTH)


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
        # Surface a redacted view of the parked spec so the UI can show
        # "Approving will run payments.create_refund(charge=…, amount=…)".
        # We deliberately drop ``meta`` and any field whose key includes
        # secret-ish substrings; full-fidelity redaction is S4's job.
        "execution_spec": _safe_execution_spec(e.execution_state or {}),
        # 2026-04-30 — LLM-advisor reviewer note (Option A). Lives on
        # execution_state by design so we don't need an Alembic migration
        # for the preview. Surfaced as a top-level field for the dashboard
        # card. ``None`` when the advisor was disabled / rate-limited /
        # the OpenAI call failed — UI must handle that as "no LLM signal."
        "llm_advisor": _extract_llm_advisor(e.execution_state or {}),
    }


def _extract_llm_advisor(state: dict) -> Optional[dict]:
    raw = state.get("llm_advisor") if isinstance(state, dict) else None
    if not isinstance(raw, dict):
        return None
    # Defensive: only return the keys the UI knows about; future fields
    # land via a versioned schema, not silent dict expansion.
    return {
        "text": str(raw.get("text") or ""),
        "risk": str(raw.get("risk") or "medium"),
        "model": str(raw.get("model") or ""),
        "kind": str(raw.get("kind") or "reviewer_note"),
    }


_SECRET_KEY_HINTS = ("token", "secret", "password", "authorization", "api_key", "apikey")


def _safe_execution_spec(spec: dict) -> dict:
    """Surface the call spec to the UI minus obvious secrets.

    Returns ``{}`` for a missing or unrecognized spec. Real per-field
    redaction lives in S4's ``backend/redaction.py``; this is a coarse
    fallback so the UI never echoes a raw bearer header back to a reviewer
    before S4 lands.
    """
    if not isinstance(spec, dict) or not spec.get("tool_name"):
        return {}
    args = spec.get("args") or {}
    safe_args: dict = {}
    if isinstance(args, dict):
        for k, v in args.items():
            lk = str(k).lower()
            if any(hint in lk for hint in _SECRET_KEY_HINTS):
                safe_args[k] = "[REDACTED]"
            else:
                safe_args[k] = v
    return {
        "tool_name": spec.get("tool_name"),
        "args": safe_args,
        "has_idempotency_key": bool(spec.get("idempotency_key")),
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
    adds to the approval chain. Once ``current_approvals >= required_approvals``,
    the escalation flips to ``approved`` AND we replay the original tool call
    through the MCP pipeline using the spec stashed on
    ``Escalation.execution_state``. This is what makes refunds, emails, etc
    actually execute after a human signs off — previously we only flipped
    status and called a webhook.

    The replay re-enters ``mcp.pipeline.run`` with the trusted
    ``resuming_from_escalation`` marker (set via
    :func:`idempotency.mark_resuming`) so policy auto-approves once and the
    idempotency row transitions ``pending_approval → running → succeeded``
    atomically. Two approvers racing the same escalation produce one
    execution.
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

    if not user.email:
        # Defensive — User.email is unique+not-null at the schema level, but
        # we surface a clean 400 instead of letting None compare-equal to
        # another None and slip the duplicate-approver check.
        raise HTTPException(
            status_code=400,
            detail="Approver account is missing an email address",
        )

    required = escalation.required_approvals or 1
    prior_status = escalation.status
    chain = list(escalation.approval_chain or [])

    # Prevent the same person from approving twice (in-memory check; the
    # atomic UPDATE below is what stops two concurrent requests from BOTH
    # being recorded as the n-th approver).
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
    new_count = len(chain)

    if new_count < required:
        # ── Partially approved — atomic CAS so two concurrent partial
        # approvals from different approvers don't both write the same
        # current_approvals value (which would let two distinct approvers
        # both end up as the "n-1th" approver and skip the final flip).
        cas_result = await db.execute(
            update(Escalation)
            .where(
                Escalation.id == escalation_id,
                Escalation.user_id == user.id,
                Escalation.status == prior_status,
                Escalation.current_approvals == new_count - 1,
            )
            .values(
                approval_chain=chain,
                current_approvals=new_count,
                status="partially_approved",
            )
        )
        await db.commit()
        if cas_result.rowcount == 0:
            # Someone else's approval landed first — the row is now in a
            # different state. Re-read and return 409 so the client retries.
            await db.refresh(escalation)
            raise HTTPException(
                status_code=409,
                detail=(
                    "Concurrent approval was recorded first; refresh the "
                    "escalation and try again if more approvers are needed."
                ),
            )

        await db.refresh(escalation)
        logger.info(
            "Escalation partially approved: %s (%d/%d) by %s",
            escalation_id, new_count, required, user.email,
        )
        return {"escalation": _escalation_to_dict(escalation)}

    # ── Final approval — flip + replay ──
    # Atomic compare-and-swap on (status, current_approvals): only one
    # caller wins the transition to ``approved``. The loser sees rowcount=0
    # and we surface a 409 instead of triggering a second replay (which the
    # pipeline would dedupe via idempotency, but better to fail closed at
    # the route level so the audit log only records one winning approver).
    decision_time = datetime.now(timezone.utc)
    cas_result = await db.execute(
        update(Escalation)
        .where(
            Escalation.id == escalation_id,
            Escalation.user_id == user.id,
            Escalation.status == prior_status,
            Escalation.current_approvals == new_count - 1,
        )
        .values(
            approval_chain=chain,
            current_approvals=new_count,
            status="approved",
            decided_by=user.email,
            decided_at=decision_time,
            decision_notes=body.notes,
        )
    )
    if cas_result.rowcount == 0:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Concurrent approval was recorded first; the escalation is already resolved.",
        )

    # Refresh into the ORM so downstream helpers (callback, _replay) see
    # the committed values rather than stale in-memory fields.
    await db.refresh(escalation)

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

    replay_result = await _replay_escalation(db, escalation, user)
    await _send_escalation_callback(escalation, "approved", body.notes)

    response = {"escalation": _escalation_to_dict(escalation)}
    if replay_result is not None:
        response["replay"] = replay_result
    return response


async def _replay_escalation(
    db: AsyncSession, escalation: Escalation, user: User
) -> Optional[dict]:
    """Re-enter the MCP pipeline with the original tool call spec.

    Returns the structured pipeline result (same payload the MCP client
    would have received originally) or ``None`` when there is no spec to
    replay (e.g. legacy escalations that pre-date this code path). Failures
    here do NOT roll back the approval — the human said yes; if the adapter
    blew up, the operator can retry from the idempotency row, and the
    failure is recorded on it.
    """
    spec = escalation.execution_state or {}
    if not spec or not spec.get("tool_name"):
        # Legacy escalation — nothing to replay. The caller can re-issue the
        # original MCP tools/call now that policy will not re-escalate.
        logger.info(
            "Escalation %s has no execution_state — caller must retry the call manually",
            escalation.id,
        )
        return None

    # Lazy imports — keep this route module light at import time and avoid
    # circular dependencies with mcp_server's CallContext + the engine.
    import idempotency as idem
    from mcp.pipeline import CallContext, ToolCallError, run as pipeline_run

    ctx = CallContext(
        user=user,
        client_id=str(spec.get("client_id") or ""),
        db=db,
        source=str(spec.get("source") or "mcp"),
        idempotency_key=spec.get("idempotency_key"),
        meta=dict(spec.get("meta") or {}),
    )
    # Trust marker: set ONLY here, server-side. The pipeline (and policy)
    # treat it as proof that this re-entry is replaying an approved call,
    # not a fresh client request.
    idem.mark_resuming(ctx, escalation.id)

    try:
        return await pipeline_run(str(spec["tool_name"]), dict(spec.get("args") or {}), ctx)
    except ToolCallError as e:
        logger.warning(
            "Escalation replay surfaced ToolCallError: escalation=%s code=%d msg=%s",
            escalation.id, e.code, e.message,
        )
        return {
            "ok": False,
            "status": "error",
            "code": e.code,
            "reason": e.message,
        }
    except Exception:  # noqa: BLE001 — last-resort barrier
        logger.exception("Escalation replay failed unexpectedly: %s", escalation.id)
        return {
            "ok": False,
            "status": "error",
            "reason": "Internal error during escalation replay; see server logs.",
        }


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

    if not user.email:
        raise HTTPException(
            status_code=400,
            detail="Approver account is missing an email address",
        )

    prior_status = escalation.status
    decision_time = datetime.now(timezone.utc)

    # Atomic CAS so a concurrent approve→reject race resolves to a single
    # outcome. The loser gets a 409 instead of overwriting a finalized row.
    cas_result = await db.execute(
        update(Escalation)
        .where(
            Escalation.id == escalation_id,
            Escalation.user_id == user.id,
            Escalation.status == prior_status,
        )
        .values(
            status="rejected",
            decided_by=user.email,
            decided_at=decision_time,
            decision_notes=body.notes,
        )
    )
    if cas_result.rowcount == 0:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Concurrent decision was recorded first; the escalation is already resolved.",
        )
    await db.refresh(escalation)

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

    # Mark the parked idempotency row as failed so a retry on the same key
    # surfaces the rejection rather than re-entering the pipeline. We touch
    # the ORM directly here (rather than going through pipeline.run) because
    # there is no execution to run — this is purely a state transition.
    from models import IdempotentExecution

    parked = (await db.execute(
        select(IdempotentExecution).where(
            IdempotentExecution.escalation_id == escalation.id,
            IdempotentExecution.status == "pending_approval",
        )
    )).scalar_one_or_none()
    if parked is not None:
        parked.status = "failed"
        parked.completed_at = datetime.now(timezone.utc)
        parked.result_json = {
            "ok": False,
            "status": "rejected",
            "reason": f"Rejected by {user.email}: {body.notes}".strip(),
            "tool": parked.tool_name,
            "escalation_id": escalation.id,
        }

    await db.commit()

    # Operational audit row for the human denial — the ledger already has
    # the original escalated decision, but the rejection itself needs its
    # own AuditLog entry so the /audit UI and exports can render "who
    # said no, when, and why".
    try:
        from mcp import audit as audit_mod

        spec = escalation.execution_state or {}
        tool_name = str(spec.get("tool_name") or escalation.action_type or "unknown")
        client_id = str(spec.get("client_id") or "")
        safe_spec = _safe_execution_spec(spec) if isinstance(spec, dict) else {}
        await audit_mod.record(
            db=None,
            rec=audit_mod.ToolCallRecord(
                user_id=user.id,
                client_id=client_id,
                tool_name=tool_name,
                input=safe_spec.get("args") or {},
                decision="denied_by_human",
                outcome="rejected",
                latency_ms=0,
                error=f"rejected by {user.email}",
                extra={
                    "escalation_id": escalation.id,
                    "reviewer": user.email,
                    "reason": body.notes or "",
                },
            ),
        )
    except Exception:  # noqa: BLE001 — audit is best-effort, never break the request
        logger.exception("Failed to record rejection audit row for escalation %s", escalation.id)

    logger.info(
        "Escalation rejected: %s (agent=%s, action=%s) by %s",
        escalation_id, escalation.agent_id[:8], escalation.action_type, user.email,
    )

    # Send callback if configured
    await _send_escalation_callback(escalation, "rejected", body.notes)

    return {"escalation": _escalation_to_dict(escalation)}
