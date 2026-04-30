"""Slack Integration — send escalation notifications with interactive approve/reject buttons.

Uses Slack Block Kit for rich message formatting and interactive components.
Communicates via incoming webhooks for sending messages and receives
interactive payloads via the /api/governance/slack/interact endpoint.
"""

import json
import logging
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse

import httpx

from callback_client import CallbackUrlError, validate_callback_url

logger = logging.getLogger(__name__)


# Slack webhooks always live on hooks.slack.com. Slack response_urls live on
# hooks.slack.com too. Pinning to the vendor host blocks SSRF — even if a
# user's encrypted webhook decrypts to ``http://127.0.0.1`` (DB tampering)
# or an attacker injects a response_url with a private IP via a forged
# (but signed) interactive payload, we refuse to send.
_SLACK_HOSTS = {"hooks.slack.com"}


def _assert_slack_host(url: str) -> None:
    try:
        validate_callback_url(url)
    except CallbackUrlError as e:
        raise CallbackUrlError(f"slack url rejected: {e}")
    host = (urlparse(url).hostname or "").lower()
    if host not in _SLACK_HOSTS:
        raise CallbackUrlError(
            f"slack url host '{host}' is not hooks.slack.com"
        )


def _build_escalation_blocks(
    escalation_id: str,
    agent_name: str,
    action_type: str,
    action_detail: dict,
    reason: str,
    cost_usd: float,
) -> list[dict]:
    """Build Slack Block Kit blocks for an escalation notification."""

    # Extract useful details from action_detail
    to_field = action_detail.get("to", action_detail.get("recipient", ""))
    subject_field = action_detail.get("subject", action_detail.get("title", ""))

    detail_lines = []
    if to_field:
        detail_lines.append(f"*To:* {to_field}")
    if subject_field:
        detail_lines.append(f"*Subject:* {subject_field}")

    # Build additional context from remaining detail fields
    skip_keys = {"to", "recipient", "subject", "title"}
    for key, value in action_detail.items():
        if key not in skip_keys and value:
            display_val = str(value)[:100]
            detail_lines.append(f"*{key.replace('_', ' ').title()}:* {display_val}")

    blocks = [
        {
            "type": "header",
            "text": {
                "type": "plain_text",
                "text": f"Escalation: {agent_name}",
                "emoji": True,
            },
        },
        {
            "type": "section",
            "fields": [
                {"type": "mrkdwn", "text": f"*Action:*\n`{action_type}`"},
                {"type": "mrkdwn", "text": f"*Cost:*\n${cost_usd:.4f}"},
            ],
        },
    ]

    if detail_lines:
        blocks.append({
            "type": "section",
            "text": {
                "type": "mrkdwn",
                "text": "\n".join(detail_lines),
            },
        })

    blocks.append({
        "type": "section",
        "text": {
            "type": "mrkdwn",
            "text": f"*Reason:* {reason}",
        },
    })

    blocks.append({"type": "divider"})

    blocks.append({
        "type": "actions",
        "block_id": f"escalation_{escalation_id}",
        "elements": [
            {
                "type": "button",
                "text": {"type": "plain_text", "text": "Approve", "emoji": True},
                "style": "primary",
                "action_id": "escalation_approve",
                "value": escalation_id,
                "confirm": {
                    "title": {"type": "plain_text", "text": "Confirm Approval"},
                    "text": {"type": "mrkdwn", "text": f"Approve `{action_type}` by *{agent_name}*?"},
                    "confirm": {"type": "plain_text", "text": "Approve"},
                    "deny": {"type": "plain_text", "text": "Cancel"},
                },
            },
            {
                "type": "button",
                "text": {"type": "plain_text", "text": "Reject", "emoji": True},
                "style": "danger",
                "action_id": "escalation_reject",
                "value": escalation_id,
                "confirm": {
                    "title": {"type": "plain_text", "text": "Confirm Rejection"},
                    "text": {"type": "mrkdwn", "text": f"Reject `{action_type}` by *{agent_name}*?"},
                    "confirm": {"type": "plain_text", "text": "Reject"},
                    "deny": {"type": "plain_text", "text": "Cancel"},
                },
            },
        ],
    })

    blocks.append({
        "type": "context",
        "elements": [
            {
                "type": "mrkdwn",
                "text": f"Escalation ID: `{escalation_id}` | Stryda AI Governance",
            },
        ],
    })

    return blocks


def _build_decision_blocks(
    escalation_id: str,
    agent_name: str,
    action_type: str,
    decision: str,
    decided_by: str,
) -> list[dict]:
    """Build Slack Block Kit blocks for the updated message after a decision."""
    emoji = "white_check_mark" if decision == "approved" else "x"
    status_text = "APPROVED" if decision == "approved" else "REJECTED"
    color_word = "good" if decision == "approved" else "danger"

    return [
        {
            "type": "header",
            "text": {
                "type": "plain_text",
                "text": f"Escalation: {agent_name}",
                "emoji": True,
            },
        },
        {
            "type": "section",
            "text": {
                "type": "mrkdwn",
                "text": (
                    f":{emoji}: *{status_text}*\n"
                    f"Action `{action_type}` was {decision} by {decided_by}."
                ),
            },
        },
        {
            "type": "context",
            "elements": [
                {
                    "type": "mrkdwn",
                    "text": (
                        f"Escalation ID: `{escalation_id}` | "
                        f"Decided: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} | "
                        f"Stryda AI Governance"
                    ),
                },
            ],
        },
    ]


async def send_escalation_to_slack(
    escalation_id: str,
    agent_name: str,
    action_type: str,
    action_detail: dict,
    reason: str,
    cost_usd: float,
    webhook_url: str,
) -> bool:
    """Send an escalation notification to Slack via incoming webhook.

    Returns True if the message was sent successfully, False otherwise.
    """
    blocks = _build_escalation_blocks(
        escalation_id=escalation_id,
        agent_name=agent_name,
        action_type=action_type,
        action_detail=action_detail,
        reason=reason,
        cost_usd=cost_usd,
    )

    payload = {
        "text": f"Escalation: {agent_name} wants to {action_type} (${cost_usd:.4f})",
        "blocks": blocks,
    }

    try:
        _assert_slack_host(webhook_url)
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            response = await client.post(webhook_url, json=payload)

        if response.status_code == 200 and response.text == "ok":
            logger.info("Slack escalation sent for %s (agent=%s)", escalation_id, agent_name)
            return True
        else:
            logger.warning(
                "Slack webhook returned %d: %s",
                response.status_code, response.text[:200],
            )
            return False

    except CallbackUrlError as e:
        logger.error("Slack escalation %s blocked by ssrf check: %s", escalation_id, e)
        return False
    except httpx.TimeoutException:
        logger.error("Slack webhook timed out for escalation %s", escalation_id)
        return False
    except Exception as e:
        logger.error("Failed to send Slack escalation %s: %s", escalation_id, e)
        return False


async def update_slack_message(
    response_url: str,
    escalation_id: str,
    agent_name: str,
    action_type: str,
    decision: str,
    decided_by: str,
) -> bool:
    """Update the original Slack message to show the decision.

    Uses the response_url from the interactive payload to replace
    the original message with the decision result.

    Returns True if the update was successful.
    """
    blocks = _build_decision_blocks(
        escalation_id=escalation_id,
        agent_name=agent_name,
        action_type=action_type,
        decision=decision,
        decided_by=decided_by,
    )

    payload = {
        "replace_original": "true",
        "text": f"Escalation {decision}: {agent_name} / {action_type}",
        "blocks": blocks,
    }

    try:
        _assert_slack_host(response_url)
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            response = await client.post(response_url, json=payload)

        if response.status_code == 200:
            logger.info("Slack message updated for escalation %s (%s)", escalation_id, decision)
            return True
        else:
            logger.warning(
                "Failed to update Slack message: %d %s",
                response.status_code, response.text[:200],
            )
            return False

    except CallbackUrlError as e:
        logger.error("Slack response_url for %s blocked by ssrf check: %s", escalation_id, e)
        return False
    except Exception as e:
        logger.error("Error updating Slack message for %s: %s", escalation_id, e)
        return False


async def send_test_message(webhook_url: str) -> bool:
    """Send a test message to verify the Slack webhook is working.

    Returns True if the message was sent successfully.
    """
    blocks = [
        {
            "type": "header",
            "text": {
                "type": "plain_text",
                "text": "Stryda Connection Test",
                "emoji": True,
            },
        },
        {
            "type": "section",
            "text": {
                "type": "mrkdwn",
                "text": (
                    "Your Slack integration with *Stryda AI Governance* is working correctly.\n\n"
                    "You will receive escalation notifications here when AI agents "
                    "request approval for actions that exceed their authorization scope."
                ),
            },
        },
        {
            "type": "context",
            "elements": [
                {
                    "type": "mrkdwn",
                    "text": f"Test sent: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} | Stryda AI Governance",
                },
            ],
        },
    ]

    payload = {
        "text": "Stryda AI Governance: Connection test successful!",
        "blocks": blocks,
    }

    try:
        _assert_slack_host(webhook_url)
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            response = await client.post(webhook_url, json=payload)

        if response.status_code == 200 and response.text == "ok":
            logger.info("Slack test message sent successfully")
            return True
        else:
            logger.warning("Slack test failed: %d %s", response.status_code, response.text[:200])
            return False

    except CallbackUrlError as e:
        logger.error("Slack test blocked by ssrf check: %s", e)
        return False
    except httpx.TimeoutException:
        logger.error("Slack test webhook timed out")
        return False
    except Exception as e:
        logger.error("Slack test failed: %s", e)
        return False
