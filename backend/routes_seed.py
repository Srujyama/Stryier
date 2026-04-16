"""Seed Data API — populate initial governance data for new accounts.

When a user signs up and lands on the dashboard for the first time, this
endpoint creates sample data so the UI is populated and interactive rather
than showing empty states. All seed data is clearly labeled so users can
identify and delete it when they connect real platforms.

Seed data includes:
- A default authorization scope with sensible rules
- Sample discovered agents with realistic activity
- Sample ledger entries (authorized, escalated, denied)
- Pending escalations for the approval queue
- All 6 compliance frameworks initialized
"""

import logging
import hashlib
import json
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, and_, func
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User,
    AuthorizationScope,
    AccountabilityLedger,
    Escalation,
    PlatformConnection,
    DiscoveredAgent,
    ComplianceFramework,
    ComplianceRequirement,
    new_id,
)
from auth import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance", tags=["governance-seed"])


# ── Compliance framework definitions (imported from routes_compliance) ──

FRAMEWORK_KEYS = [
    "eu_ai_act", "nist_ai_rmf", "iso_42001",
    "colorado_sb24_205", "soc2", "gdpr",
]


def _compute_integrity_hash(entry: dict) -> str:
    """Compute SHA-256 integrity hash for a ledger entry."""
    canonical = json.dumps(
        {
            "id": entry["id"],
            "agent_id": entry["agent_id"],
            "action_type": entry["action_type"],
            "action_detail": entry["action_detail"],
            "authorization_result": entry["authorization_result"],
            "cost_usd": entry["cost_usd"],
            "created_at": str(entry["created_at"]),
        },
        sort_keys=True,
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


def _compute_input_hash(action_detail: dict) -> str:
    return hashlib.sha256(
        json.dumps(action_detail, sort_keys=True, default=str).encode()
    ).hexdigest()


# ── Seed definitions ──

SAMPLE_AGENTS = [
    {
        "external_id": "sample_zap_001",
        "name": "Lead Qualifier Bot",
        "description": "[Sample] Qualifies inbound leads from CRM and enriches contact data",
        "platform": "zapier",
        "status": "active",
        "action_count": 47,
        "cost_total": 3.42,
        "risk_level": "low",
        "metadata": {
            "trigger": "New lead in HubSpot",
            "actions": ["Enrich with Clearbit", "Score lead", "Update CRM"],
            "sample_data": True,
        },
    },
    {
        "external_id": "sample_scenario_002",
        "name": "Customer Support Agent",
        "description": "[Sample] Reads support tickets and drafts responses using AI",
        "platform": "make",
        "status": "active",
        "action_count": 23,
        "cost_total": 1.89,
        "risk_level": "medium",
        "metadata": {
            "trigger": "New Zendesk ticket",
            "actions": ["Classify ticket", "Draft response", "Send to queue"],
            "sample_data": True,
        },
    },
    {
        "external_id": "sample_workflow_003",
        "name": "Invoice Processor",
        "description": "[Sample] Extracts invoice data and creates accounting entries",
        "platform": "n8n",
        "status": "paused",
        "action_count": 12,
        "cost_total": 0.95,
        "risk_level": "high",
        "metadata": {
            "trigger": "Email attachment received",
            "actions": ["Extract PDF data", "Validate amounts", "Create journal entry"],
            "sample_data": True,
        },
    },
]

SAMPLE_LEDGER_ENTRIES = [
    # 5 authorized actions
    {
        "agent_name": "Lead Qualifier Bot",
        "action_type": "crm_read",
        "action_detail": {"operation": "get_contact", "contact_id": "sample-001", "source": "HubSpot"},
        "authorization_result": "authorized",
        "authorization_reason": "Action approved by scope rule",
        "cost_usd": 0.02,
        "minutes_ago": 15,
    },
    {
        "agent_name": "Lead Qualifier Bot",
        "action_type": "api_call",
        "action_detail": {"operation": "enrich_contact", "provider": "Clearbit", "sample_data": True},
        "authorization_result": "authorized",
        "authorization_reason": "Action approved by scope rule",
        "cost_usd": 0.15,
        "minutes_ago": 14,
    },
    {
        "agent_name": "Lead Qualifier Bot",
        "action_type": "crm_write",
        "action_detail": {"operation": "update_lead_score", "score": 85, "sample_data": True},
        "authorization_result": "authorized",
        "authorization_reason": "Action approved by scope rule",
        "cost_usd": 0.03,
        "minutes_ago": 13,
    },
    {
        "agent_name": "Customer Support Agent",
        "action_type": "email_read",
        "action_detail": {"operation": "read_ticket", "ticket_id": "SAMPLE-1234", "sample_data": True},
        "authorization_result": "authorized",
        "authorization_reason": "Action approved by scope rule",
        "cost_usd": 0.01,
        "minutes_ago": 45,
    },
    {
        "agent_name": "Customer Support Agent",
        "action_type": "api_call",
        "action_detail": {"operation": "classify_ticket", "model": "claude-haiku", "sample_data": True},
        "authorization_result": "authorized",
        "authorization_reason": "Action approved by scope rule",
        "cost_usd": 0.08,
        "minutes_ago": 44,
    },
    # 2 escalated actions (1 pending, 1 approved)
    {
        "agent_name": "Customer Support Agent",
        "action_type": "email_send",
        "action_detail": {
            "operation": "send_reply",
            "to": "customer@example.com",
            "subject": "Re: Order #SAMPLE-5678",
            "sample_data": True,
        },
        "authorization_result": "escalated",
        "authorization_reason": "Action 'email_send' requires human approval per scope rule",
        "cost_usd": 0.05,
        "minutes_ago": 42,
        "escalation_status": "pending",
    },
    {
        "agent_name": "Invoice Processor",
        "action_type": "payment_create",
        "action_detail": {
            "operation": "create_journal_entry",
            "amount": 1250.00,
            "vendor": "Sample Vendor Inc.",
            "sample_data": True,
        },
        "authorization_result": "escalated",
        "authorization_reason": "Action 'payment_create' requires human approval per scope rule",
        "cost_usd": 0.12,
        "minutes_ago": 120,
        "escalation_status": "approved",
        "decided_by": "admin@company.com",
    },
    # 1 denied action
    {
        "agent_name": "Lead Qualifier Bot",
        "action_type": "delete_contact",
        "action_detail": {
            "operation": "delete_duplicate",
            "contact_id": "sample-dup-099",
            "reason": "Duplicate detected",
            "sample_data": True,
        },
        "authorization_result": "denied",
        "authorization_reason": "Action 'delete_contact' is denied by scope rule",
        "cost_usd": 0.0,
        "minutes_ago": 30,
    },
]


@router.post("/seed")
async def seed_governance_data(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Seed initial governance data for a new account.

    Creates sample agents, ledger entries, escalations, and compliance
    frameworks so the dashboard has data to display. All sample data is
    labeled with [Sample] prefix or sample_data=True in metadata.

    Idempotent: skips seeding if sample data already exists.
    """
    now = datetime.now(timezone.utc)

    # ── Check if already seeded ──
    existing_check = await db.execute(
        select(func.count(DiscoveredAgent.id)).where(
            and_(
                DiscoveredAgent.user_id == user.id,
                DiscoveredAgent.external_id.like("sample_%"),
            )
        )
    )
    if (existing_check.scalar() or 0) > 0:
        return {
            "seeded": False,
            "message": "Sample data already exists. Delete sample agents to re-seed.",
        }

    # ── 1. Create or find default scope ──
    scope_result = await db.execute(
        select(AuthorizationScope).where(
            and_(
                AuthorizationScope.user_id == user.id,
                AuthorizationScope.is_default == True,
            )
        )
    )
    scope = scope_result.scalar_one_or_none()

    if not scope:
        scope = AuthorizationScope(
            id=new_id(),
            user_id=user.id,
            name="Standard Scope",
            description="Balanced default: CRM reads auto-approved, email sends require approval, deletes denied",
            is_default=True,
            rules=[
                {"action_type": "crm_read", "permission": "auto_approve"},
                {"action_type": "crm_write", "permission": "auto_approve", "cost_limit": 2.0},
                {"action_type": "email_read", "permission": "auto_approve"},
                {"action_type": "email_send", "permission": "require_approval"},
                {"action_type": "delete_*", "permission": "deny"},
                {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 5.0},
                {"action_type": "payment_*", "permission": "require_approval"},
                {"action_type": "data_export", "permission": "require_approval"},
            ],
            cost_caps={"per_run": 5.0, "daily": 25.0, "monthly": 500.0},
        )
        db.add(scope)
        await db.flush()

    # ── 2. Create sample platform connections ──
    platform_connections = {}
    for platform in ["zapier", "make", "n8n", "gumloop", "elevenlabs"]:
        conn_id = new_id()
        conn = PlatformConnection(
            id=conn_id,
            user_id=user.id,
            platform=platform,
            status="connected",
            webhook_url=f"https://stryda.ai/api/governance/webhook/ingest?connection={conn_id}",
            webhook_secret=f"whsec_sample_{platform}",
            scope_id=scope.id,
            config={"sample_data": True},
            last_sync_at=now - timedelta(hours=1),
        )
        db.add(conn)
        platform_connections[platform] = conn

    await db.flush()

    # ── 3. Create sample discovered agents ──
    agent_ids = {}
    for agent_def in SAMPLE_AGENTS:
        agent_id = new_id()
        conn = platform_connections[agent_def["platform"]]
        agent = DiscoveredAgent(
            id=agent_id,
            user_id=user.id,
            connection_id=conn.id,
            platform=agent_def["platform"],
            external_id=agent_def["external_id"],
            name=agent_def["name"],
            description=agent_def["description"],
            status=agent_def["status"],
            scope_id=scope.id,
            action_count=agent_def["action_count"],
            last_action_at=now - timedelta(minutes=15),
            cost_total=agent_def["cost_total"],
            risk_level=agent_def["risk_level"],
            metadata_=agent_def["metadata"],
        )
        db.add(agent)
        agent_ids[agent_def["name"]] = agent_id

    # Update discovered_agents count on connections
    for platform, conn in platform_connections.items():
        count = sum(1 for a in SAMPLE_AGENTS if a["platform"] == platform)
        conn.discovered_agents = count

    await db.flush()

    # ── 4. Create sample ledger entries and escalations ──
    escalation_count = 0
    for entry_def in SAMPLE_LEDGER_ENTRIES:
        entry_id = new_id()
        agent_id = agent_ids.get(entry_def["agent_name"], new_id())
        created_at = now - timedelta(minutes=entry_def["minutes_ago"])

        entry_dict = {
            "id": entry_id,
            "agent_id": agent_id,
            "action_type": entry_def["action_type"],
            "action_detail": entry_def["action_detail"],
            "authorization_result": entry_def["authorization_result"],
            "cost_usd": entry_def["cost_usd"],
            "created_at": created_at,
        }
        integrity_hash = _compute_integrity_hash(entry_dict)
        input_hash = _compute_input_hash(entry_def["action_detail"])

        ledger_entry = AccountabilityLedger(
            id=entry_id,
            user_id=user.id,
            agent_id=agent_id,
            agent_name=entry_def["agent_name"],
            action_type=entry_def["action_type"],
            action_detail=entry_def["action_detail"],
            authorization_result=entry_def["authorization_result"],
            authorization_reason=entry_def["authorization_reason"],
            scope_id=scope.id,
            cost_usd=entry_def["cost_usd"],
            duration_ms=12,
            input_hash=input_hash,
            integrity_hash=integrity_hash,
            source_platform="sample",
            created_at=created_at,
        )
        db.add(ledger_entry)

        # Create escalation if escalated
        if entry_def["authorization_result"] == "escalated":
            esc_status = entry_def.get("escalation_status", "pending")
            decided_by = entry_def.get("decided_by")
            decided_at = (created_at + timedelta(minutes=5)) if decided_by else None

            escalation = Escalation(
                id=new_id(),
                user_id=user.id,
                ledger_entry_id=entry_id,
                agent_id=agent_id,
                agent_name=entry_def["agent_name"],
                action_type=entry_def["action_type"],
                action_detail=entry_def["action_detail"],
                reason=entry_def["authorization_reason"],
                status=esc_status,
                decided_by=decided_by,
                decided_at=decided_at,
                decision_notes="[Sample] Approved for processing" if decided_by else "",
                expires_at=created_at + timedelta(hours=24),
                created_at=created_at,
            )
            db.add(escalation)
            escalation_count += 1

    # ── 5. Initialize compliance frameworks ──
    # Import framework definitions from the compliance module
    frameworks_created = 0
    try:
        from routes_compliance import FRAMEWORK_DEFINITIONS

        for key, defn in FRAMEWORK_DEFINITIONS.items():
            # Check if framework already exists
            existing = await db.execute(
                select(ComplianceFramework).where(
                    and_(
                        ComplianceFramework.user_id == user.id,
                        ComplianceFramework.framework_key == key,
                    )
                )
            )
            if existing.scalar_one_or_none():
                continue

            framework = ComplianceFramework(
                id=new_id(),
                user_id=user.id,
                framework_key=key,
                name=defn["name"],
                total_requirements=len(defn["requirements"]),
                completed_requirements=0,
                status="not_started",
            )
            db.add(framework)
            await db.flush()

            for req_def in defn["requirements"]:
                req = ComplianceRequirement(
                    id=new_id(),
                    user_id=user.id,
                    framework_id=framework.id,
                    framework_key=key,
                    section=req_def["section"],
                    requirement_text=req_def["text"],
                    status="not_met",
                    category=req_def.get("category", "general"),
                )
                db.add(req)

            frameworks_created += 1
    except ImportError:
        logger.warning("Could not import FRAMEWORK_DEFINITIONS from routes_compliance")

    await db.commit()

    # ── Compute summary stats ──
    total_actions = sum(a["action_count"] for a in SAMPLE_AGENTS)
    total_cost = sum(a["cost_total"] for a in SAMPLE_AGENTS)
    active_agents = sum(1 for a in SAMPLE_AGENTS if a["status"] == "active")
    pending_escalations = sum(
        1 for e in SAMPLE_LEDGER_ENTRIES
        if e.get("escalation_status") == "pending"
    )

    logger.info(
        "Seed data created for user %s: %d agents, %d ledger entries, "
        "%d escalations, %d frameworks",
        user.id,
        len(SAMPLE_AGENTS),
        len(SAMPLE_LEDGER_ENTRIES),
        escalation_count,
        frameworks_created,
    )

    return {
        "seeded": True,
        "summary": {
            "agents_created": len(SAMPLE_AGENTS),
            "active_agents": active_agents,
            "connections_created": len(platform_connections),
            "ledger_entries": len(SAMPLE_LEDGER_ENTRIES),
            "escalations": escalation_count,
            "pending_escalations": pending_escalations,
            "frameworks_initialized": frameworks_created,
            "default_scope": scope.name,
            "total_actions": total_actions,
            "total_cost_usd": total_cost,
        },
        "note": (
            "Sample data has been created. All sample items are labeled with "
            "[Sample] prefix or have sample_data=True in metadata. "
            "Connect a real platform to start governing actual AI actions."
        ),
    }
