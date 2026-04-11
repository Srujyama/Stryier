"""Email service — send emails via Resend API and render templates."""

import logging
import os
import re
import httpx

logger = logging.getLogger(__name__)

RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
RESEND_FROM_EMAIL = os.getenv("RESEND_FROM_EMAIL", "Stryda <noreply@stryda.ai>")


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
