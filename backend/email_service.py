"""Email service — send emails via Resend API and render templates."""

import logging
import os
import re
import httpx

logger = logging.getLogger(__name__)

RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
RESEND_FROM_EMAIL = os.getenv("RESEND_FROM_EMAIL", "Stryda <noreply@stryda.ai>")

# Default HTML shell used by render_and_send() when callers pass plain title/body.
_DEFAULT_HTML_SHELL = """
<div style="font-family: -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
    <h2 style="color: #3b82f6; margin-bottom: 16px;">{subject}</h2>
    <p style="color: #52525b; line-height: 1.7; font-size: 15px;">{body}</p>
    <p style="margin-top: 24px;">
        <a href="https://stryda.ai/dashboard" style="background: #3b82f6; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 500;">
            Open Stryda
        </a>
    </p>
    <p style="margin-top: 32px; font-size: 12px; color: #9ca3af;">Stryda - AI Governance Platform</p>
</div>
"""


def render_template(template_body: str, variables: dict[str, str]) -> str:
    """Replace {{variable}} placeholders in a template string with provided values.

    Unknown placeholders are left as-is so they can be spotted during preview.
    """
    def _replace(match: re.Match) -> str:
        key = match.group(1).strip()
        return str(variables.get(key, match.group(0)))

    return re.sub(r"\{\{(\s*\w+\s*)\}\}", _replace, template_body)


async def send_email_resend(
    to: list[str],
    subject: str,
    html: str,
    from_email: str | None = None,
    text: str | None = None,
    cc: list[str] | None = None,
    bcc: list[str] | None = None,
    reply_to: str | None = None,
) -> dict:
    """Send an email via the Resend API.

    Returns:
        {"id": "<resend-message-id>"} on success.
        {"error": "<message>"} on failure or if no API key is configured.
    """
    api_key = RESEND_API_KEY
    if not api_key:
        logger.warning("RESEND_API_KEY not set — email will be queued but not sent")
        return {"error": "RESEND_API_KEY not configured"}

    payload: dict = {
        "from": from_email or RESEND_FROM_EMAIL,
        "to": to,
        "subject": subject,
        "html": html,
    }
    if text:
        payload["text"] = text
    if cc:
        payload["cc"] = cc
    if bcc:
        payload["bcc"] = bcc
    if reply_to:
        payload["reply_to"] = reply_to

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                "https://api.resend.com/emails",
                json=payload,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
            )
            data = resp.json()
            if resp.status_code in (200, 201):
                logger.info(f"Email sent via Resend: {data.get('id', 'unknown')}")
                return {"id": data.get("id", "")}
            else:
                error_msg = data.get("message", str(data))
                logger.error(f"Resend API error ({resp.status_code}): {error_msg}")
                return {"error": error_msg}
    except Exception as e:
        logger.error(f"Failed to send email via Resend: {e}", exc_info=True)
        return {"error": str(e)}


async def render_and_send(
    to: str | list[str],
    subject: str,
    body: str,
    *,
    html: str | None = None,
    variables: dict[str, str] | None = None,
    subject_prefix: str = "[Stryda] ",
) -> dict:
    """Render a template and send via Resend in one call.

    If ``html`` is provided, it is rendered with ``variables`` via ``render_template``.
    Otherwise a default notification HTML shell is wrapped around ``subject`` + ``body``.
    ``body`` is always passed as the plain-text alternative.
    """
    recipients = [to] if isinstance(to, str) else list(to)
    if variables:
        subject = render_template(subject, variables)
        body = render_template(body, variables)
        if html:
            html = render_template(html, variables)

    if not html:
        html = _DEFAULT_HTML_SHELL.format(subject=subject, body=body)

    return await send_email_resend(
        to=recipients,
        subject=f"{subject_prefix}{subject}",
        html=html,
        text=body,
    )
