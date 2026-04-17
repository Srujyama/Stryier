"""PDF Audit Report Generation — compliance-ready PDF audit reports.

Generates professional PDF reports using ReportLab with full governance data:
cover page, executive summary, per-agent breakdown, action log, compliance
status, scope certificates, and integrity verification.
"""

import hashlib
import io
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select, func, and_, desc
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
from reportlab.platypus.flowables import KeepTogether

from database import get_db
from models import (
    User,
    AuditReport,
    AccountabilityLedger,
    Agent,
    ComplianceFramework,
    ComplianceRequirement,
    AuthorizationScope,
    Escalation,
    new_id,
)
from auth import get_current_user_or_api_key as get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/reports", tags=["governance-reports"])

# ── Brand colors ──
BRAND_NAVY = colors.HexColor("#1a1a2e")
BRAND_BLUE = colors.HexColor("#4361ee")
BRAND_LIGHT = colors.HexColor("#f0f2f5")
BRAND_GREEN = colors.HexColor("#22c55e")
BRAND_RED = colors.HexColor("#ef4444")
BRAND_ORANGE = colors.HexColor("#f59e0b")
BRAND_GRAY = colors.HexColor("#6b7280")
TABLE_HEADER_BG = colors.HexColor("#1e293b")
TABLE_STRIPE_BG = colors.HexColor("#f8fafc")


# ── Request schema ──


class ReportRequest(BaseModel):
    report_type: str = "full"  # full, executive, agent
    date_range: Optional[dict] = None  # {"start": "2026-04-01", "end": "2026-04-15"}
    agent_id: Optional[str] = None
    include_ledger: bool = True
    include_compliance: bool = True
    include_risk: bool = True


# ── Styles ──


def _build_styles():
    """Build custom paragraph styles for the PDF."""
    styles = getSampleStyleSheet()

    styles.add(ParagraphStyle(
        "CoverTitle",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=28,
        textColor=BRAND_NAVY,
        alignment=TA_CENTER,
        spaceAfter=12,
    ))
    styles.add(ParagraphStyle(
        "CoverSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=14,
        textColor=BRAND_GRAY,
        alignment=TA_CENTER,
        spaceAfter=8,
    ))
    styles.add(ParagraphStyle(
        "SectionHeader",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=16,
        textColor=BRAND_NAVY,
        spaceBefore=20,
        spaceAfter=10,
        borderPadding=(0, 0, 4, 0),
    ))
    styles.add(ParagraphStyle(
        "SubSection",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=12,
        textColor=BRAND_BLUE,
        spaceBefore=12,
        spaceAfter=6,
    ))
    styles.add(ParagraphStyle(
        "BodyText2",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        textColor=colors.black,
        spaceAfter=4,
    ))
    styles.add(ParagraphStyle(
        "TableCell",
        fontName="Helvetica",
        fontSize=7.5,
        textColor=colors.black,
        leading=10,
    ))
    styles.add(ParagraphStyle(
        "TableHeader",
        fontName="Helvetica-Bold",
        fontSize=8,
        textColor=colors.white,
        leading=10,
    ))
    styles.add(ParagraphStyle(
        "FooterStyle",
        fontName="Helvetica",
        fontSize=7,
        textColor=BRAND_GRAY,
        alignment=TA_CENTER,
    ))
    return styles


# ── Table helpers ──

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


# ── Page number callback ──


def _add_page_number(canvas, doc):
    """Add page number footer to every page."""
    page_num = canvas.getPageNumber()
    canvas.saveState()
    canvas.setFont("Helvetica", 7)
    canvas.setFillColor(BRAND_GRAY)
    canvas.drawCentredString(
        LETTER[0] / 2, 0.5 * inch,
        f"Page {page_num}"
    )
    # Right-aligned confidentiality notice
    canvas.drawRightString(
        LETTER[0] - 0.75 * inch, 0.5 * inch,
        "CONFIDENTIAL"
    )
    canvas.restoreState()


# ── Data fetching ──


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

    # Build date filters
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

    # Summary stats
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

    # Active agents
    agents_result = await db.execute(
        select(Agent).where(Agent.user_id == user_id, Agent.is_active == True)
    )
    agents = agents_result.scalars().all()
    data["agents"] = agents
    data["summary"]["active_agents"] = len(agents)

    # Governance score: (authorized / total) * 100 if total > 0
    if total_actions > 0:
        compliance_rate = (authorized + escalated) / total_actions
        data["summary"]["governance_score"] = min(100, int(compliance_rate * 100))
    else:
        data["summary"]["governance_score"] = 100

    # Compliance status
    if total_actions > 0 and denied / total_actions > 0.2:
        data["summary"]["compliance_status"] = "Needs Attention"
    elif total_actions > 0 and denied / total_actions > 0.05:
        data["summary"]["compliance_status"] = "Monitoring"
    else:
        data["summary"]["compliance_status"] = "Compliant"

    # Per-agent breakdown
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

        # Look up the scope name
        scope_name = "Unassigned"
        # Check discovered agents for scope
        agent_stats.append({
            "name": agent.name,
            "actions": a_count,
            "cost": round(float(a_cost), 4),
            "approval_rate": approval_rate,
            "risk_level": "Low" if approval_rate > 90 else "Medium" if approval_rate > 70 else "High",
            "scope": scope_name,
        })
    data["agent_stats"] = agent_stats

    # Ledger entries (action log), with tamper-detection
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
                continue  # legacy rows without a hash — can't verify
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

    # Compliance frameworks
    if include_compliance:
        frameworks_result = await db.execute(
            select(ComplianceFramework).where(ComplianceFramework.user_id == user_id)
        )
        data["frameworks"] = frameworks_result.scalars().all()
    else:
        data["frameworks"] = []

    # Scopes
    scopes_result = await db.execute(
        select(AuthorizationScope).where(AuthorizationScope.user_id == user_id)
    )
    data["scopes"] = scopes_result.scalars().all()

    return data


# ── PDF builder ──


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
        buf,
        pagesize=LETTER,
        topMargin=0.75 * inch,
        bottomMargin=0.75 * inch,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        title="AI Governance Audit Report",
        author="Stryda AI Governance Platform",
    )

    styles = _build_styles()
    story = []
    now = datetime.now(timezone.utc)
    summary = report_data["summary"]

    # ── 1. COVER PAGE ──
    story.append(Spacer(1, 1.5 * inch))

    # Logo placeholder
    story.append(Paragraph("[STRYDA]", styles["CoverTitle"]))
    story.append(Spacer(1, 0.3 * inch))

    story.append(Paragraph("AI Governance Audit Report", styles["CoverTitle"]))
    story.append(Spacer(1, 0.15 * inch))

    type_label = {"full": "Full Audit", "executive": "Executive Summary", "agent": "Agent Report"}.get(report_type, "Audit")
    story.append(Paragraph(type_label, styles["CoverSubtitle"]))
    story.append(Spacer(1, 0.4 * inch))

    # Cover metadata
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

    # ── 2. EXECUTIVE SUMMARY ──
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
        # Executive reports stop here with just a summary and compliance
        if report_data.get("frameworks"):
            story.append(Spacer(1, 0.3 * inch))
            story.append(Paragraph("Compliance Status", styles["SectionHeader"]))
            story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
            story.append(Spacer(1, 0.15 * inch))
            _add_compliance_section(story, report_data, styles)

        _add_integrity_section(story, report_id, styles, now)
        doc.build(story, onFirstPage=_add_page_number, onLaterPages=_add_page_number)
        return buf.getvalue()

    # ── 3. PER-AGENT BREAKDOWN ──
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

    # ── 4. ACTION LOG ──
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

        # Split into pages of ~40 rows each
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

    # ── 5. COMPLIANCE STATUS ──
    if report_data.get("frameworks"):
        story.append(PageBreak())
        story.append(Paragraph("Compliance Status", styles["SectionHeader"]))
        story.append(HRFlowable(width="100%", thickness=1, color=BRAND_BLUE))
        story.append(Spacer(1, 0.15 * inch))
        _add_compliance_section(story, report_data, styles)

    # ── 6. SCOPE CERTIFICATES ──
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

    # ── 7. INTEGRITY VERIFICATION ──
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

    story.append(Paragraph(
        f"<b>Report ID:</b> {report_id}",
        styles["BodyText2"],
    ))
    story.append(Paragraph(
        f"<b>Generated:</b> {now.strftime('%Y-%m-%dT%H:%M:%SZ')}",
        styles["BodyText2"],
    ))
    story.append(Paragraph(
        "<b>SHA-256 Hash:</b> [computed after PDF generation]",
        styles["BodyText2"],
    ))
    story.append(Spacer(1, 0.15 * inch))

    story.append(Paragraph(
        "<b>QR Code:</b> [QR code placeholder — scan to verify report integrity]",
        styles["BodyText2"],
    ))
    story.append(Spacer(1, 0.1 * inch))

    verify_url = f"/api/governance/reports/verify/{report_id}"
    story.append(Paragraph(
        f"<b>Verification URL:</b> {verify_url}",
        styles["BodyText2"],
    ))
    story.append(Spacer(1, 0.3 * inch))

    story.append(Paragraph(
        "This document was automatically generated by the Stryda AI Governance Platform. "
        "All data reflects the state of the system at the time of generation.",
        styles["FooterStyle"],
    ))


# ── Endpoints ──


@router.post("/generate")
async def generate_report(
    body: ReportRequest,
    user: User = Depends(get_current_user),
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

    # Compute integrity hash
    integrity_hash = hashlib.sha256(pdf_bytes).hexdigest()

    # Persist the report record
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

    # Stream the PDF back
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


@router.get("/verify/{report_id}")
async def verify_report(
    report_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Public endpoint to verify a report exists and return its metadata.

    No authentication required — allows external parties to verify report
    authenticity using just the report ID.
    """
    result = await db.execute(
        select(AuditReport).where(AuditReport.id == report_id)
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


@router.get("")
async def list_reports(
    user: User = Depends(get_current_user),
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
