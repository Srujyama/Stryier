"""Shadow AI Discovery — detect unregistered or ungoverned AI usage.

Scans audit logs, API key usage, integration credentials, workflow configurations,
and ledger entries to find AI systems that are active but not registered in the
AI governance registry or lacking authorization scopes.
"""

import logging
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select, func, and_
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User, Agent, Workflow, Integration, AuditLog,
    AccountabilityLedger, UserProviderKey, AuthorizationScope, new_id,
)
from auth import get_current_user_or_api_key as get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/discovery", tags=["governance-discovery"])

# AI-related integration app IDs
AI_INTEGRATION_IDS = {
    "openai", "anthropic", "google_ai", "cohere", "huggingface",
    "replicate", "stability_ai", "midjourney", "mistral", "perplexity",
    "deepseek", "groq",
}

# AI-related keywords in workflow node configs
AI_KEYWORDS = {
    "ai", "llm", "gpt", "claude", "gemini", "openai", "anthropic",
    "completion", "chat", "embedding", "generate", "prompt",
    "machine learning", "ml", "model", "inference",
}


async def _scan_unregistered_agents(db: AsyncSession, user_id: str, days: int) -> list[dict]:
    """Find agent IDs in the ledger that don't exist in the agent registry."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    # Get all unique agent IDs from ledger
    ledger_agents = (await db.execute(
        select(AccountabilityLedger.agent_id, AccountabilityLedger.agent_name).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        ).distinct()
    )).all()

    # Get all registered agent IDs
    registered = set()
    result = await db.execute(
        select(Agent.id).where(Agent.user_id == user_id)
    )
    for row in result.scalars().all():
        registered.add(row)

    findings = []
    for agent_id, agent_name in ledger_agents:
        if agent_id and agent_id not in registered:
            # Count how many actions this unregistered agent took
            action_count = (await db.execute(
                select(func.count(AccountabilityLedger.id)).where(
                    AccountabilityLedger.user_id == user_id,
                    AccountabilityLedger.agent_id == agent_id,
                    AccountabilityLedger.created_at >= since,
                )
            )).scalar() or 0

            findings.append({
                "type": "unregistered_agent",
                "severity": "high",
                "agent_id": agent_id,
                "agent_name": agent_name or "Unknown",
                "action_count": action_count,
                "description": f"Agent '{agent_name or agent_id}' has {action_count} actions in the ledger but is not in the AI registry",
                "recommendation": "Register this agent in the AI Registry and assign an authorization scope",
            })

    return findings


async def _scan_ungoverned_agents(db: AsyncSession, user_id: str) -> list[dict]:
    """Find registered agents that lack authorization scopes."""
    agents = (await db.execute(
        select(Agent).where(Agent.user_id == user_id)
    )).scalars().all()

    findings = []
    for agent in agents:
        issues = []
        scopes_list = agent.permission_scopes or []
        if not scopes_list:
            issues.append("no authorization scope assigned")
        else:
            # Check if any referenced scope actually exists
            for scope_ref in scopes_list[:5]:  # Check up to 5
                if isinstance(scope_ref, str) and len(scope_ref) == 36:
                    scope = (await db.execute(
                        select(AuthorizationScope).where(AuthorizationScope.id == scope_ref)
                    )).scalar_one_or_none()
                    if not scope:
                        issues.append(f"referenced scope '{scope_ref[:8]}...' does not exist")

        if issues:
            findings.append({
                "type": "ungoverned_agent",
                "severity": "medium",
                "agent_id": agent.id,
                "agent_name": agent.name,
                "issues": issues,
                "description": f"Agent '{agent.name}' is registered but has governance gaps: {', '.join(issues)}",
                "recommendation": "Create and assign an authorization scope with appropriate permissions and cost caps",
            })

    return findings


async def _scan_ai_integrations(db: AsyncSession, user_id: str) -> list[dict]:
    """Find connected AI service integrations that may indicate ungoverned AI usage."""
    integrations = (await db.execute(
        select(Integration).where(Integration.user_id == user_id)
    )).scalars().all()

    findings = []
    for integ in integrations:
        provider = integ.provider or ""
        if provider.lower() in AI_INTEGRATION_IDS:
            findings.append({
                "type": "ai_integration",
                "severity": "low",
                "integration_id": integ.id,
                "provider": provider,
                "description": f"AI service '{provider}' is connected — verify it's governed by an authorization scope",
                "recommendation": "Ensure workflows using this integration are registered and governed",
            })

    return findings


async def _scan_byok_keys(db: AsyncSession, user_id: str) -> list[dict]:
    """Find user-provided API keys for AI providers that may be used outside governance."""
    keys = (await db.execute(
        select(UserProviderKey).where(UserProviderKey.user_id == user_id)
    )).scalars().all()

    findings = []
    for key in keys:
        provider = key.provider or ""
        if provider.lower() in {"openai", "anthropic", "google", "mistral", "cohere", "groq", "deepseek"}:
            findings.append({
                "type": "byok_key",
                "severity": "info",
                "provider": provider,
                "description": f"BYOK key for '{provider}' is stored — API calls using this key are tracked in the ledger",
                "recommendation": "Ensure all BYOK API calls route through Stryda's governance layer",
            })

    return findings


async def _scan_ai_workflows(db: AsyncSession, user_id: str) -> list[dict]:
    """Find workflows with AI nodes that might not be governed."""
    workflows = (await db.execute(
        select(Workflow).where(Workflow.user_id == user_id, Workflow.is_active == True)
    )).scalars().all()

    findings = []
    for wf in workflows:
        nodes = wf.nodes or []
        ai_nodes = []
        for node in nodes:
            node_type = node.get("type", "").lower() if isinstance(node, dict) else ""
            node_data = node.get("data", {}) if isinstance(node, dict) else {}
            node_label = node_data.get("label", "") if isinstance(node_data, dict) else ""

            # Check if node is AI-related
            is_ai = node_type in ("ai", "llm", "code") or any(
                kw in node_label.lower() or kw in node_type
                for kw in AI_KEYWORDS
            )
            if is_ai:
                ai_nodes.append({
                    "node_id": node.get("id", ""),
                    "type": node_type,
                    "label": node_label,
                })

        if ai_nodes:
            findings.append({
                "type": "ai_workflow",
                "severity": "info",
                "workflow_id": wf.id,
                "workflow_name": wf.name,
                "ai_node_count": len(ai_nodes),
                "ai_nodes": ai_nodes[:5],  # Limit to 5 for response size
                "description": f"Workflow '{wf.name}' has {len(ai_nodes)} AI-related node(s)",
                "recommendation": "Verify these AI nodes operate within authorized scopes",
            })

    return findings


# ── Endpoints ──


@router.get("/scan")
async def run_discovery_scan(
    days: int = Query(30, ge=1, le=365, description="Look-back period in days"),
    request: Request = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Run a full shadow AI discovery scan.

    Scans multiple data sources to find unregistered, ungoverned, or
    potentially risky AI usage within the organization.
    """
    all_findings = []

    scanners = [
        ("unregistered_agents", _scan_unregistered_agents(db, user.id, days)),
        ("ungoverned_agents", _scan_ungoverned_agents(db, user.id)),
        ("ai_integrations", _scan_ai_integrations(db, user.id)),
        ("byok_keys", _scan_byok_keys(db, user.id)),
        ("ai_workflows", _scan_ai_workflows(db, user.id)),
    ]

    for scan_name, coro in scanners:
        try:
            findings = await coro
            all_findings.extend(findings)
        except Exception as e:
            logger.warning(f"Discovery scanner '{scan_name}' failed: {e}")

    # Categorize by severity
    by_severity = {"high": 0, "medium": 0, "low": 0, "info": 0}
    for f in all_findings:
        sev = f.get("severity", "info")
        by_severity[sev] = by_severity.get(sev, 0) + 1

    # Categorize by type
    by_type = {}
    for f in all_findings:
        t = f.get("type", "unknown")
        by_type[t] = by_type.get(t, 0) + 1

    if request:
        await audit_log(db, user.id, "shadow_ai_scan", "discovery", "", {
            "findings_count": len(all_findings),
            "by_severity": by_severity,
        }, request)

    return {
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "period_days": days,
        "total_findings": len(all_findings),
        "by_severity": by_severity,
        "by_type": by_type,
        "findings": all_findings,
    }


@router.get("/summary")
async def discovery_summary(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Quick summary of AI governance coverage without a full scan."""
    total_agents = (await db.execute(
        select(func.count(Agent.id)).where(Agent.user_id == user.id)
    )).scalar() or 0

    # Count agents that have permission_scopes configured
    all_agents = (await db.execute(
        select(Agent).where(Agent.user_id == user.id)
    )).scalars().all()
    governed_agents = sum(1 for a in all_agents if a.permission_scopes)

    active_workflows = (await db.execute(
        select(func.count(Workflow.id)).where(
            Workflow.user_id == user.id,
            Workflow.is_active == True,
        )
    )).scalar() or 0

    ai_integrations = (await db.execute(
        select(func.count(Integration.id)).where(Integration.user_id == user.id)
    )).scalar() or 0

    return {
        "total_agents": total_agents,
        "governed_agents": governed_agents,
        "ungoverned_agents": total_agents - governed_agents,
        "governance_coverage_pct": round((governed_agents / total_agents * 100) if total_agents > 0 else 0, 1),
        "active_workflows": active_workflows,
        "connected_integrations": ai_integrations,
    }
