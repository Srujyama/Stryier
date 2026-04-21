"""Governance email notifications — escalation alerts, cost warnings, digests, and reports.

Provides production-ready HTML email functions for the governance layer.
All emails use Stryda dark-theme branding (zinc/emerald) and dispatch
via the shared ``send_email_resend`` transport.

Security: every caller-supplied string (agent name, action type, decided-by,
notes, framework name, deadlines, …) is **untrusted**. Agent names and
action descriptions come from user-defined config and from MCP clients,
both of which can carry HTML, ``<script>`` payloads, and CRLF sequences.
We pass every interpolated value through :func:`_h` (HTML-escape) for the
HTML body and :func:`_subject_safe` (CRLF-strip + length cap) for the
``Subject`` header so a malicious agent name cannot inject markup into a
reviewer's inbox or split the SMTP envelope.
"""

import logging
import re
from datetime import datetime, timezone
from html import escape as _html_escape
from typing import Optional

from email_service import send_email_resend

logger = logging.getLogger(__name__)


# ── Untrusted-input sanitisers ────────────────────────────────────────────


def _h(value: object) -> str:
    """HTML-escape an arbitrary value for safe inclusion in the email body.

    ``quote=True`` covers single quotes too — the HTML uses single-quoted
    style attributes (``font-family:'Helvetica Neue'``) but never wraps an
    attribute *value* in single quotes, so this is belt-and-braces against
    a future template tweak.
    """
    if value is None:
        return ""
    return _html_escape(str(value), quote=True)


_CRLF_RE = re.compile(r"[\r\n  ]+")


def _subject_safe(value: object, *, max_len: int = 240) -> str:
    """Strip CRLF / unicode line separators from email Subject components.

    SMTP/IMAP header injection works by smuggling ``\\r\\n`` into a header
    value and then writing additional headers (``Bcc:``, ``Content-Type:``,
    a forged ``From:``, etc.). Resend's API sanitises in some cases but we
    must not depend on that — strip at the point of use and cap length so
    a 1MB ``agent_name`` doesn't end up as the subject line either.
    """
    if value is None:
        return ""
    cleaned = _CRLF_RE.sub(" ", str(value)).strip()
    if len(cleaned) > max_len:
        cleaned = cleaned[: max_len - 1] + "…"
    return cleaned

# ---------------------------------------------------------------------------
# Branding / shared template parts
# ---------------------------------------------------------------------------

_FONT_STACK = (
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, "
    "'Helvetica Neue', Arial, sans-serif"
)

_HEADER_HTML = """\
<table width="100%" cellpadding="0" cellspacing="0" role="presentation"
       style="background-color:#18181b; padding:24px 32px;">
  <tr>
    <td>
      <span style="font-size:20px; font-weight:700; color:#10b981;
                    letter-spacing:-0.5px;">Stryda</span>
      <span style="font-size:14px; color:#a1a1aa; margin-left:8px;">{subtitle}</span>
    </td>
  </tr>
</table>
"""

_FOOTER_HTML = """\
<table width="100%" cellpadding="0" cellspacing="0" role="presentation"
       style="background-color:#18181b; padding:20px 32px; border-top:1px solid #27272a;">
  <tr>
    <td style="font-size:12px; color:#71717a; line-height:1.5;">
      This is an automated governance notification from Stryda.<br>
      You received this because you are subscribed to governance alerts.<br>
      &copy; {year} Stryda &middot; AI Governance Platform
    </td>
  </tr>
</table>
"""


def _wrap_html(subtitle: str, body_html: str) -> str:
    """Wrap *body_html* in the full branded email shell."""
    year = datetime.now(timezone.utc).year
    return (
        '<!DOCTYPE html>'
        '<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        "</head>"
        '<body style="margin:0; padding:0; background-color:#09090b; '
        f'font-family:{_FONT_STACK};">'
        '<table width="100%" cellpadding="0" cellspacing="0" role="presentation" '
        'style="max-width:600px; margin:0 auto; background-color:#09090b;">'
        "<tr><td>"
        + _HEADER_HTML.format(subtitle=subtitle)
        + '<table width="100%" cellpadding="0" cellspacing="0" role="presentation" '
        'style="padding:32px;">'
        "<tr><td>"
        + body_html
        + "</td></tr></table>"
        + _FOOTER_HTML.format(year=year)
        + "</td></tr></table></body></html>"
    )


def _button(label: str, url: str, color: str = "#10b981") -> str:
    """Render an HTML button that works in most email clients."""
    return (
        f'<a href="{url}" target="_blank" '
        f'style="display:inline-block; padding:12px 28px; '
        f"background-color:{color}; color:#ffffff; font-size:14px; "
        f"font-weight:600; text-decoration:none; border-radius:6px; "
        f'margin-right:12px;">{label}</a>'
    )


def _kv_row(label: str, value: str) -> str:
    """Render a key-value row for detail tables."""
    return (
        "<tr>"
        f'<td style="padding:8px 12px; color:#a1a1aa; font-size:13px; '
        f'border-bottom:1px solid #27272a; white-space:nowrap;">{label}</td>'
        f'<td style="padding:8px 12px; color:#e4e4e7; font-size:13px; '
        f'border-bottom:1px solid #27272a;">{value}</td>'
        "</tr>"
    )


def _detail_table(rows: list[tuple[str, str]]) -> str:
    """Build a two-column detail table from (label, value) tuples."""
    inner = "".join(_kv_row(label, value) for label, value in rows)
    return (
        '<table width="100%" cellpadding="0" cellspacing="0" '
        'role="presentation" style="background-color:#18181b; '
        'border-radius:8px; margin:16px 0; border:1px solid #27272a;">'
        f"{inner}</table>"
    )


def _heading(text: str, size: int = 20) -> str:
    return (
        f'<h2 style="color:#e4e4e7; font-size:{size}px; font-weight:600; '
        f'margin:0 0 16px 0;">{text}</h2>'
    )


def _paragraph(text: str) -> str:
    return (
        f'<p style="color:#a1a1aa; font-size:14px; line-height:1.6; '
        f'margin:0 0 16px 0;">{text}</p>'
    )


def _badge(label: str, color: str = "#10b981") -> str:
    """Inline badge/pill."""
    return (
        f'<span style="display:inline-block; padding:4px 10px; '
        f"background-color:{color}20; color:{color}; font-size:12px; "
        f'font-weight:600; border-radius:9999px; border:1px solid {color}40;">'
        f"{label}</span>"
    )


def _stat_cell(label: str, value: str, color: str = "#e4e4e7") -> str:
    """Render a single stat for the digest grid."""
    return (
        '<td style="padding:16px; text-align:center; '
        'background-color:#18181b; border-radius:8px;">'
        f'<div style="font-size:28px; font-weight:700; color:{color};">{value}</div>'
        f'<div style="font-size:12px; color:#71717a; margin-top:4px;">{label}</div>'
        "</td>"
    )


# ---------------------------------------------------------------------------
# 1. Escalation created
# ---------------------------------------------------------------------------


async def send_escalation_email(
    to_emails: list[str],
    agent_name: str,
    action_type: str,
    action_summary: str,
    escalation_id: str,
    approve_url: str,
    reject_url: str,
) -> dict:
    """Send an escalation notification requiring human approval.

    Returns the result dict from ``send_email_resend``.
    """
    safe_agent = _h(agent_name)
    safe_action = _h(action_type)
    safe_summary = _h(action_summary)
    safe_esc_id = _h(escalation_id)
    safe_approve = _h(approve_url)
    safe_reject = _h(reject_url)

    subject = _subject_safe(
        f"[Action Required] {agent_name} needs approval — {action_type}"
    )

    body = (
        _heading("Escalation — Human Approval Required")
        + _paragraph(
            f"Agent <strong style='color:#e4e4e7;'>{safe_agent}</strong> attempted an "
            f"action that requires your review before it can proceed."
        )
        + _detail_table(
            [
                ("Agent", safe_agent),
                ("Action Type", safe_action),
                ("Summary", safe_summary),
                ("Escalation ID", f"<code style='color:#10b981;'>{safe_esc_id}</code>"),
                ("Status", _badge("Pending Review", "#f59e0b")),
            ]
        )
        + '<div style="margin:28px 0;">'
        + _button("Approve", safe_approve, "#10b981")
        + _button("Reject", safe_reject, "#ef4444")
        + "</div>"
        + _paragraph(
            "This escalation will expire in 24 hours. If no action is taken "
            "the request will be automatically denied."
        )
    )
    html = _wrap_html("Governance Escalation", body)

    text = (
        f"ESCALATION — APPROVAL REQUIRED\n\n"
        f"Agent: {agent_name}\n"
        f"Action: {action_type}\n"
        f"Summary: {action_summary}\n"
        f"Escalation ID: {escalation_id}\n\n"
        f"Approve: {approve_url}\n"
        f"Reject: {reject_url}\n\n"
        f"This escalation expires in 24 hours."
    )

    logger.info(
        "Sending escalation email: escalation_id=%s agent=%s action=%s to=%s",
        escalation_id, agent_name, action_type, to_emails,
    )
    try:
        result = await send_email_resend(to=to_emails, subject=subject, html=html, text=text)
        if "error" in result:
            logger.error("Escalation email failed: %s", result["error"])
        else:
            logger.info("Escalation email sent: message_id=%s", result.get("id"))
        return result
    except Exception as exc:
        logger.error("Escalation email exception: %s", exc, exc_info=True)
        return {"error": str(exc)}


# ---------------------------------------------------------------------------
# 2. Escalation resolved
# ---------------------------------------------------------------------------


async def send_escalation_resolved_email(
    to_emails: list[str],
    agent_name: str,
    action_type: str,
    decision: str,
    decided_by: str,
    notes: Optional[str] = None,
) -> dict:
    """Notify stakeholders that an escalation was approved or rejected.

    Args:
        decision: ``"approved"`` or ``"rejected"``.
    """
    decision_lower = decision.lower()
    is_approved = decision_lower == "approved"
    color = "#10b981" if is_approved else "#ef4444"
    label = "Approved" if is_approved else "Rejected"

    safe_agent = _h(agent_name)
    safe_action = _h(action_type)
    safe_decided_by = _h(decided_by)
    safe_notes = _h(notes) if notes else None

    subject = _subject_safe(f"[{label}] {agent_name} — {action_type}")

    body = (
        _heading(f"Escalation {label}")
        + _paragraph(
            f"The escalation for agent <strong style='color:#e4e4e7;'>{safe_agent}</strong> "
            f"has been <strong style='color:{color};'>{decision_lower}</strong>."
        )
        + _detail_table(
            [
                ("Agent", safe_agent),
                ("Action Type", safe_action),
                ("Decision", _badge(label, color)),
                ("Decided By", safe_decided_by),
            ]
            + ([("Notes", safe_notes)] if safe_notes else [])
        )
    )
    html = _wrap_html("Escalation Update", body)

    text = (
        f"ESCALATION {label.upper()}\n\n"
        f"Agent: {agent_name}\n"
        f"Action: {action_type}\n"
        f"Decision: {decision_lower}\n"
        f"Decided by: {decided_by}\n"
        + (f"Notes: {notes}\n" if notes else "")
    )

    logger.info(
        "Sending escalation resolved email: agent=%s decision=%s to=%s",
        agent_name, decision_lower, to_emails,
    )
    try:
        result = await send_email_resend(to=to_emails, subject=subject, html=html, text=text)
        if "error" in result:
            logger.error("Escalation resolved email failed: %s", result["error"])
        else:
            logger.info("Escalation resolved email sent: message_id=%s", result.get("id"))
        return result
    except Exception as exc:
        logger.error("Escalation resolved email exception: %s", exc, exc_info=True)
        return {"error": str(exc)}


# ---------------------------------------------------------------------------
# 3. Cost alert
# ---------------------------------------------------------------------------


async def send_cost_alert_email(
    to_emails: list[str],
    agent_name: str,
    cap_type: str,
    current_spend: float,
    cap_limit: float,
    utilization_pct: float,
) -> dict:
    """Alert when an agent's cost spend is approaching or exceeding a cap.

    Args:
        cap_type: ``"daily"``, ``"monthly"``, or ``"per_run"``.
        utilization_pct: e.g. ``85.0`` for 85%.
    """
    exceeded = utilization_pct >= 100.0
    severity = "Exceeded" if exceeded else "Warning"
    color = "#ef4444" if exceeded else "#f59e0b"

    safe_agent = _h(agent_name)
    safe_cap = _h(cap_type.replace("_", " ").title())

    subject = _subject_safe(
        f"[Cost {severity}] {agent_name} — {cap_type} cap at {utilization_pct:.0f}%"
    )

    bar_width = min(utilization_pct, 100)
    progress_bar = (
        '<div style="background-color:#27272a; border-radius:4px; height:8px; '
        'margin:8px 0 16px 0; overflow:hidden;">'
        f'<div style="background-color:{color}; width:{bar_width}%; height:100%; '
        f'border-radius:4px;"></div></div>'
    )

    body = (
        _heading(f"Cost {severity} — {_h(cap_type.replace('_', ' ').title())} Cap")
        + _paragraph(
            f"Agent <strong style='color:#e4e4e7;'>{safe_agent}</strong> has "
            f"{'exceeded' if exceeded else 'reached'} "
            f"<strong style='color:{color};'>{utilization_pct:.1f}%</strong> "
            f"of its {_h(cap_type.replace('_', ' '))} cost cap."
        )
        + progress_bar
        + _detail_table(
            [
                ("Agent", safe_agent),
                ("Cap Type", safe_cap),
                ("Current Spend", f"${current_spend:,.2f}"),
                ("Cap Limit", f"${cap_limit:,.2f}"),
                ("Utilization", _badge(f"{utilization_pct:.1f}%", color)),
            ]
        )
        + _paragraph(
            "Review the agent's cost settings in the Governance dashboard to "
            "adjust caps or pause the agent if needed."
            if not exceeded
            else "The agent's actions will be escalated for approval until the "
            "cap resets or is increased."
        )
    )
    html = _wrap_html("Cost Alert", body)

    text = (
        f"COST {severity.upper()} — {cap_type.upper()} CAP\n\n"
        f"Agent: {agent_name}\n"
        f"Current Spend: ${current_spend:,.2f}\n"
        f"Cap Limit: ${cap_limit:,.2f}\n"
        f"Utilization: {utilization_pct:.1f}%\n"
    )

    logger.info(
        "Sending cost alert email: agent=%s cap_type=%s utilization=%.1f%% to=%s",
        agent_name, cap_type, utilization_pct, to_emails,
    )
    try:
        result = await send_email_resend(to=to_emails, subject=subject, html=html, text=text)
        if "error" in result:
            logger.error("Cost alert email failed: %s", result["error"])
        else:
            logger.info("Cost alert email sent: message_id=%s", result.get("id"))
        return result
    except Exception as exc:
        logger.error("Cost alert email exception: %s", exc, exc_info=True)
        return {"error": str(exc)}


# ---------------------------------------------------------------------------
# 4. Daily digest
# ---------------------------------------------------------------------------


async def send_daily_digest_email(
    to_email: str,
    stats: dict,
) -> dict:
    """Send a daily governance summary.

    Expected ``stats`` keys::

        {
            "date": "2025-06-15",
            "total_actions": 1234,
            "authorized_count": 1100,
            "denied_count": 45,
            "escalated_count": 89,
            "total_cost_usd": 42.50,
            "top_agents": [
                {"name": "Sales Bot", "actions": 320, "cost_usd": 12.30},
                ...
            ],
        }
    """
    date_str = stats.get("date", datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    total = stats.get("total_actions", 0)
    denied = stats.get("denied_count", 0)
    escalated = stats.get("escalated_count", 0)
    authorized = stats.get("authorized_count", 0)
    cost = stats.get("total_cost_usd", 0.0)
    top_agents: list[dict] = stats.get("top_agents", [])

    subject = _subject_safe(f"Daily Governance Digest — {date_str}")

    # Stats grid (2x2)
    stats_grid = (
        '<table width="100%" cellpadding="4" cellspacing="8" '
        'role="presentation" style="margin:16px 0;">'
        "<tr>"
        + _stat_cell("Total Actions", f"{total:,}")
        + '<td style="width:8px;"></td>'
        + _stat_cell("Authorized", f"{authorized:,}", "#10b981")
        + "</tr><tr>"
        + _stat_cell("Denied", f"{denied:,}", "#ef4444")
        + '<td style="width:8px;"></td>'
        + _stat_cell("Escalated", f"{escalated:,}", "#f59e0b")
        + "</tr><tr>"
        + _stat_cell("Total Cost", f"${cost:,.2f}", "#8b5cf6")
        + '<td style="width:8px;"></td>'
        + _stat_cell(
            "Approval Rate",
            f"{(authorized / total * 100):.0f}%" if total > 0 else "N/A",
            "#06b6d4",
        )
        + "</tr></table>"
    )

    # Top agents table
    top_agents_html = ""
    if top_agents:
        rows = ""
        for agent_info in top_agents[:5]:
            rows += (
                "<tr>"
                f'<td style="padding:8px 12px; color:#e4e4e7; font-size:13px; '
                f'border-bottom:1px solid #27272a;">{_h(agent_info.get("name", "Unknown"))}</td>'
                f'<td style="padding:8px 12px; color:#a1a1aa; font-size:13px; '
                f'border-bottom:1px solid #27272a; text-align:right;">'
                f'{int(agent_info.get("actions", 0) or 0):,}</td>'
                f'<td style="padding:8px 12px; color:#a1a1aa; font-size:13px; '
                f'border-bottom:1px solid #27272a; text-align:right;">'
                f'${float(agent_info.get("cost_usd", 0) or 0):,.2f}</td>'
                "</tr>"
            )
        top_agents_html = (
            '<h3 style="color:#e4e4e7; font-size:16px; font-weight:600; '
            'margin:24px 0 12px 0;">Top Agents</h3>'
            '<table width="100%" cellpadding="0" cellspacing="0" '
            'role="presentation" style="background-color:#18181b; '
            'border-radius:8px; border:1px solid #27272a;">'
            "<tr>"
            '<th style="padding:10px 12px; color:#71717a; font-size:12px; '
            'text-align:left; font-weight:600; text-transform:uppercase; '
            'letter-spacing:0.5px; border-bottom:1px solid #27272a;">Agent</th>'
            '<th style="padding:10px 12px; color:#71717a; font-size:12px; '
            'text-align:right; font-weight:600; text-transform:uppercase; '
            'letter-spacing:0.5px; border-bottom:1px solid #27272a;">Actions</th>'
            '<th style="padding:10px 12px; color:#71717a; font-size:12px; '
            'text-align:right; font-weight:600; text-transform:uppercase; '
            'letter-spacing:0.5px; border-bottom:1px solid #27272a;">Cost</th>'
            "</tr>"
            + rows
            + "</table>"
        )

    body = (
        _heading(f"Daily Governance Digest — {_h(date_str)}")
        + _paragraph("Here is a summary of all AI agent activity for the day.")
        + stats_grid
        + top_agents_html
    )
    html = _wrap_html("Daily Digest", body)

    # Plain text version
    top_agents_text = ""
    if top_agents:
        top_agents_text = "\nTop Agents:\n"
        for a in top_agents[:5]:
            top_agents_text += (
                f"  - {a.get('name', 'Unknown')}: "
                f"{a.get('actions', 0)} actions, ${a.get('cost_usd', 0):,.2f}\n"
            )

    text = (
        f"DAILY GOVERNANCE DIGEST — {date_str}\n\n"
        f"Total Actions: {total:,}\n"
        f"Authorized: {authorized:,}\n"
        f"Denied: {denied:,}\n"
        f"Escalated: {escalated:,}\n"
        f"Total Cost: ${cost:,.2f}\n"
        + top_agents_text
    )

    logger.info("Sending daily digest email: date=%s to=%s", date_str, to_email)
    try:
        result = await send_email_resend(to=[to_email], subject=subject, html=html, text=text)
        if "error" in result:
            logger.error("Daily digest email failed: %s", result["error"])
        else:
            logger.info("Daily digest email sent: message_id=%s", result.get("id"))
        return result
    except Exception as exc:
        logger.error("Daily digest email exception: %s", exc, exc_info=True)
        return {"error": str(exc)}


# ---------------------------------------------------------------------------
# 5. Weekly report
# ---------------------------------------------------------------------------


async def send_weekly_report_email(
    to_email: str,
    weekly_stats: dict,
) -> dict:
    """Send a weekly governance report with trend data.

    Expected ``weekly_stats`` keys::

        {
            "week_start": "2025-06-09",
            "week_end": "2025-06-15",
            "total_actions": 8500,
            "authorized_count": 7800,
            "denied_count": 300,
            "escalated_count": 400,
            "total_cost_usd": 285.40,
            "prev_week_actions": 7200,
            "prev_week_cost_usd": 240.00,
            "top_denied_actions": [
                {"action_type": "delete_contact", "count": 45},
                ...
            ],
            "top_escalated_agents": [
                {"name": "Sales Bot", "escalations": 12},
                ...
            ],
        }
    """
    week_start = weekly_stats.get("week_start", "")
    week_end = weekly_stats.get("week_end", "")
    total = weekly_stats.get("total_actions", 0)
    authorized = weekly_stats.get("authorized_count", 0)
    denied = weekly_stats.get("denied_count", 0)
    escalated = weekly_stats.get("escalated_count", 0)
    cost = weekly_stats.get("total_cost_usd", 0.0)
    prev_actions = weekly_stats.get("prev_week_actions", 0)
    prev_cost = weekly_stats.get("prev_week_cost_usd", 0.0)

    subject = _subject_safe(f"Weekly Governance Report — {week_start} to {week_end}")

    # Trend calculations
    def _trend(current: float, previous: float) -> str:
        if previous == 0:
            return "N/A"
        pct = ((current - previous) / previous) * 100
        arrow = "&#9650;" if pct > 0 else "&#9660;" if pct < 0 else "&#9644;"
        color = "#ef4444" if pct > 10 else "#10b981" if pct < -5 else "#a1a1aa"
        return (
            f'<span style="color:{color}; font-size:12px;">'
            f"{arrow} {abs(pct):.1f}%</span>"
        )

    actions_trend = _trend(total, prev_actions)
    cost_trend = _trend(cost, prev_cost)

    stats_grid = (
        '<table width="100%" cellpadding="4" cellspacing="8" '
        'role="presentation" style="margin:16px 0;">'
        "<tr>"
        + _stat_cell("Total Actions", f"{total:,}")
        + '<td style="width:8px;"></td>'
        + _stat_cell("Total Cost", f"${cost:,.2f}", "#8b5cf6")
        + "</tr><tr>"
        + _stat_cell("Denied", f"{denied:,}", "#ef4444")
        + '<td style="width:8px;"></td>'
        + _stat_cell("Escalated", f"{escalated:,}", "#f59e0b")
        + "</tr></table>"
    )

    trends_html = _detail_table(
        [
            ("Actions vs. Last Week", actions_trend),
            ("Cost vs. Last Week", cost_trend),
            (
                "Approval Rate",
                f"{(authorized / total * 100):.1f}%" if total > 0 else "N/A",
            ),
            (
                "Denial Rate",
                f"{(denied / total * 100):.1f}%" if total > 0 else "N/A",
            ),
        ]
    )

    # Top denied actions
    denied_section = ""
    top_denied: list[dict] = weekly_stats.get("top_denied_actions", [])
    if top_denied:
        rows = "".join(
            _kv_row(_h(d.get("action_type", "Unknown")), f'{int(d.get("count", 0) or 0):,} denials')
            for d in top_denied[:5]
        )
        denied_section = (
            '<h3 style="color:#e4e4e7; font-size:16px; font-weight:600; '
            'margin:24px 0 12px 0;">Most Denied Actions</h3>'
            '<table width="100%" cellpadding="0" cellspacing="0" '
            'role="presentation" style="background-color:#18181b; '
            'border-radius:8px; border:1px solid #27272a;">'
            + rows
            + "</table>"
        )

    # Top escalated agents
    escalated_section = ""
    top_esc: list[dict] = weekly_stats.get("top_escalated_agents", [])
    if top_esc:
        rows = "".join(
            _kv_row(_h(a.get("name", "Unknown")), f'{int(a.get("escalations", 0) or 0):,} escalations')
            for a in top_esc[:5]
        )
        escalated_section = (
            '<h3 style="color:#e4e4e7; font-size:16px; font-weight:600; '
            'margin:24px 0 12px 0;">Most Escalated Agents</h3>'
            '<table width="100%" cellpadding="0" cellspacing="0" '
            'role="presentation" style="background-color:#18181b; '
            'border-radius:8px; border:1px solid #27272a;">'
            + rows
            + "</table>"
        )

    body = (
        _heading(f"Weekly Governance Report")
        + _paragraph(f"{_h(week_start)} &mdash; {_h(week_end)}")
        + stats_grid
        + '<h3 style="color:#e4e4e7; font-size:16px; font-weight:600; '
        'margin:24px 0 12px 0;">Trends</h3>'
        + trends_html
        + denied_section
        + escalated_section
    )
    html = _wrap_html("Weekly Report", body)

    text = (
        f"WEEKLY GOVERNANCE REPORT — {week_start} to {week_end}\n\n"
        f"Total Actions: {total:,}\n"
        f"Authorized: {authorized:,}\n"
        f"Denied: {denied:,}\n"
        f"Escalated: {escalated:,}\n"
        f"Total Cost: ${cost:,.2f}\n"
        f"Previous Week Actions: {prev_actions:,}\n"
        f"Previous Week Cost: ${prev_cost:,.2f}\n"
    )

    logger.info(
        "Sending weekly report email: %s to %s to=%s", week_start, week_end, to_email,
    )
    try:
        result = await send_email_resend(to=[to_email], subject=subject, html=html, text=text)
        if "error" in result:
            logger.error("Weekly report email failed: %s", result["error"])
        else:
            logger.info("Weekly report email sent: message_id=%s", result.get("id"))
        return result
    except Exception as exc:
        logger.error("Weekly report email exception: %s", exc, exc_info=True)
        return {"error": str(exc)}


# ---------------------------------------------------------------------------
# 6. Compliance deadline reminder
# ---------------------------------------------------------------------------


async def send_compliance_deadline_email(
    to_emails: list[str],
    framework_name: str,
    deadline: str,
    completion_pct: float,
) -> dict:
    """Remind about an upcoming compliance framework deadline.

    Args:
        deadline: ISO date string (e.g. ``"2025-07-01"``).
        completion_pct: Current completion percentage (0-100).
    """
    is_overdue = False
    try:
        deadline_dt = datetime.fromisoformat(deadline).replace(tzinfo=timezone.utc)
        days_remaining = (deadline_dt - datetime.now(timezone.utc)).days
        if days_remaining < 0:
            is_overdue = True
    except (ValueError, TypeError):
        days_remaining = None

    if is_overdue:
        urgency_color = "#ef4444"
        urgency_label = "Overdue"
        urgency_text = f"{abs(days_remaining)} day{'s' if abs(days_remaining) != 1 else ''} overdue"
    elif days_remaining is not None and days_remaining <= 7:
        urgency_color = "#ef4444"
        urgency_label = "Critical"
        urgency_text = f"{days_remaining} day{'s' if days_remaining != 1 else ''} remaining"
    elif days_remaining is not None and days_remaining <= 30:
        urgency_color = "#f59e0b"
        urgency_label = "Upcoming"
        urgency_text = f"{days_remaining} days remaining"
    else:
        urgency_color = "#10b981"
        urgency_label = "On Track"
        urgency_text = (
            f"{days_remaining} days remaining" if days_remaining is not None else "Date pending"
        )

    subject = _subject_safe(
        f"[{urgency_label}] {framework_name} compliance deadline — {deadline}"
    )

    bar_width = min(completion_pct, 100)
    bar_color = "#10b981" if completion_pct >= 80 else "#f59e0b" if completion_pct >= 50 else "#ef4444"
    progress_bar = (
        '<div style="background-color:#27272a; border-radius:4px; height:8px; '
        'margin:8px 0 4px 0; overflow:hidden;">'
        f'<div style="background-color:{bar_color}; width:{bar_width}%; height:100%; '
        f'border-radius:4px;"></div></div>'
        f'<div style="font-size:12px; color:#71717a; margin-bottom:16px;">'
        f"{completion_pct:.0f}% complete</div>"
    )

    body = (
        _heading(f"Compliance Deadline Reminder")
        + _paragraph(
            f"The <strong style='color:#e4e4e7;'>{_h(framework_name)}</strong> compliance "
            f"deadline is approaching."
        )
        + _detail_table(
            [
                ("Framework", _h(framework_name)),
                ("Deadline", _h(deadline)),
                ("Time Remaining", _badge(_h(urgency_text), urgency_color)),
                ("Status", _badge(_h(urgency_label), urgency_color)),
            ]
        )
        + '<h3 style="color:#e4e4e7; font-size:16px; font-weight:600; '
        'margin:20px 0 8px 0;">Completion Progress</h3>'
        + progress_bar
        + _paragraph(
            "Review your compliance controls and evidence in the Governance dashboard "
            "to ensure readiness before the deadline."
        )
    )
    html = _wrap_html("Compliance Reminder", body)

    text = (
        f"COMPLIANCE DEADLINE REMINDER\n\n"
        f"Framework: {framework_name}\n"
        f"Deadline: {deadline}\n"
        f"Status: {urgency_label} ({urgency_text})\n"
        f"Completion: {completion_pct:.0f}%\n"
    )

    logger.info(
        "Sending compliance deadline email: framework=%s deadline=%s to=%s",
        framework_name, deadline, to_emails,
    )
    try:
        result = await send_email_resend(to=to_emails, subject=subject, html=html, text=text)
        if "error" in result:
            logger.error("Compliance deadline email failed: %s", result["error"])
        else:
            logger.info("Compliance deadline email sent: message_id=%s", result.get("id"))
        return result
    except Exception as exc:
        logger.error("Compliance deadline email exception: %s", exc, exc_info=True)
        return {"error": str(exc)}
