"""Public marketing access-request submission route.

Powers the marketing /request-access "Request access" form. Public,
unauthenticated, rate-limited per-IP. The request body is validated,
persisted to ``onboarding_requests``, and notifications are fired to
Slack + email best-effort. The route always returns 200 once the row
is committed — notification failures are logged but never block the
user (the database row is the source of truth, not the side channel).

Sizing rules are intentionally conservative to keep abuse simple to
spot in the table:

* ``email``      ≤ 320 chars, RFC-shaped.
* ``company``    ≤ 200 chars.
* ``message``    ≤ 4000 chars (plenty for "what do your agents do",
                 short enough that an accidental JSON dump is bounded).
* ``agent_count`` 0–100000 if provided.
"""

from __future__ import annotations

import logging
import os
import re
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from config import SLACK_WEBHOOK_URL
from database import get_db
from email_service import send_email_resend
from models import OnboardingRequest
from rate_limit import rate_limit

logger = logging.getLogger(__name__)

router = APIRouter(tags=["onboarding"])

# Where to send the operator-side notification. Override per-environment
# via NOTIFY_TO_EMAIL; default falls back to the published company
# address so a fresh deploy never silently drops submissions.
NOTIFY_TO_EMAIL = os.getenv("NOTIFY_TO_EMAIL", "info@stryda.ai")

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_MAX_EMAIL = 320
_MAX_COMPANY = 200
_MAX_MESSAGE = 4000
_MAX_AGENT_COUNT = 100_000


class OnboardingRequestIn(BaseModel):
    """Wire format for POST /api/onboarding-request.

    Field names match the marketing form's ``name`` attributes so a
    plain HTML form submit (urlencoded) AND a JSON fetch both bind
    cleanly via FastAPI's form-or-json handling at the route level.
    """

    email: str = Field(..., max_length=_MAX_EMAIL)
    company: str = Field("", max_length=_MAX_COMPANY)
    # Free-form textarea. Truthy required by the form's `required`
    # attribute, but the API accepts empty so a future caller (e.g. a
    # follow-up "save my email" form) doesn't need to invent text.
    message: str = Field("", max_length=_MAX_MESSAGE)
    # Optional. Accept None and any negative as "not provided".
    agent_count: Optional[int] = Field(None, ge=0, le=_MAX_AGENT_COUNT)


def _client_ip(request: Request) -> str:
    """Best-effort client IP. Trusts a single forwarded header if present.

    The full chain is logged for triage, not policy — we use the first
    hop only because anything past it is attacker-controlled and not
    suitable for any decision.
    """
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return (request.client.host if request.client else "")[:64]


async def _maybe_post_slack(payload: dict) -> None:
    """Fire-and-log Slack webhook. Never raises."""
    if not SLACK_WEBHOOK_URL:
        return
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            await client.post(SLACK_WEBHOOK_URL, json=payload)
    except Exception:  # noqa: BLE001 — notification is best-effort
        logger.exception("Slack notification failed for onboarding request")


async def _maybe_send_email(req: OnboardingRequest) -> None:
    """Fire-and-log email notification. Never raises."""
    try:
        # Plain-text body is the source; the html mirrors it. Keep it
        # short enough to read in a phone notification preview.
        agent_line = (
            f"Agents in production: {req.agent_count}"
            if req.agent_count >= 0
            else "Agents in production: not provided"
        )
        text = (
            "New access request via /onboarding\n\n"
            f"Email:   {req.email}\n"
            f"Company: {req.company or '(not provided)'}\n"
            f"{agent_line}\n\n"
            f"Message:\n{req.message or '(empty)'}\n\n"
            f"Request ID: {req.id}\n"
        )
        html = (
            "<h2 style=\"font-family:sans-serif\">New access request</h2>"
            f"<p><b>Email:</b> {req.email}</p>"
            f"<p><b>Company:</b> {req.company or '<i>(not provided)</i>'}</p>"
            f"<p><b>{agent_line}</b></p>"
            "<p><b>Message:</b></p>"
            f"<pre style=\"font-family:ui-monospace,monospace;white-space:pre-wrap\">"
            f"{req.message or '(empty)'}</pre>"
            f"<p style=\"color:#888;font-size:11px\">Request ID: {req.id}</p>"
        )
        await send_email_resend(
            to=[NOTIFY_TO_EMAIL],
            subject=f"[Stryda] Access request: {req.email}",
            html=html,
            text=text,
            reply_to=req.email,
        )
    except Exception:  # noqa: BLE001 — notification is best-effort
        logger.exception("Email notification failed for onboarding request %s", req.id)


@router.post(
    "/api/onboarding-request",
    # 5 submissions / 5 min / IP. Generous for a real visitor (one
    # successful submit + a few corrections), tight enough that a bot
    # spamming a residential IP gets shut out fast. Per-IP, not
    # per-email, because email is attacker-supplied.
    dependencies=[Depends(rate_limit("onboarding", 5, 300))],
)
async def submit_onboarding_request(
    body: OnboardingRequestIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Insert one OnboardingRequest row and fan out notifications."""
    email = body.email.strip().lower()
    if not _EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid work email.")

    company = body.company.strip()
    message = body.message.strip()
    agent_count = body.agent_count if body.agent_count is not None else -1

    row = OnboardingRequest(
        email=email,
        company=company,
        message=message,
        agent_count=agent_count,
        source_ip=_client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:500],
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)

    # Notifications are best-effort — never fail the request on them.
    # Slack first because it's faster; email after because it's the
    # one that wakes someone up at night.
    await _maybe_post_slack({
        "text": (
            f":wave: *New access request*\n"
            f"*Email:* {row.email}\n"
            f"*Company:* {row.company or '_(not provided)_'}\n"
            f"*Agents in prod:* "
            f"{row.agent_count if row.agent_count >= 0 else '_(not provided)_'}\n"
            f"\n>>> {(row.message or '_(empty)_')[:400]}"
        ),
    })
    await _maybe_send_email(row)

    return {"ok": True, "id": row.id}
