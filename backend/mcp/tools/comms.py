"""Communication tools — Slack + Gmail."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

from ..adapters.base import Adapter
from ..adapters.native import gmail_adapter, slack_adapter
from ..registry import ToolDef, register


async def _send_slack_message(user: User, args: dict, db: AsyncSession, adapter: Adapter) -> dict:
    result = await adapter.execute(user, "send_message", args, db)
    return {
        **result.data,
        "_provider_ref": result.provider_ref,
        "_cost_usd": result.cost_usd,
    }


async def _send_email(user: User, args: dict, db: AsyncSession, adapter: Adapter) -> dict:
    result = await adapter.execute(user, "send_email", args, db)
    return {
        **result.data,
        "_provider_ref": result.provider_ref,
        "_cost_usd": result.cost_usd,
    }


register(ToolDef(
    name="comms.send_slack_message",
    description="Post a message to a Slack channel or DM using the user's connected Slack workspace.",
    input_schema={
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "channel": {"type": "string", "description": "Channel name (e.g. '#general') or user ID."},
            "text": {"type": "string", "description": "Message text (Slack markdown supported)."},
        },
        "required": ["channel", "text"],
    },
    handler=_send_slack_message,
    adapter=slack_adapter,
    category="native",
    risk="low",
    action_type="email_send",  # Slack messages ride the same scope bucket as outbound comms
    tags=["communication", "slack"],
))


register(ToolDef(
    name="comms.send_email",
    description="Send an email via the user's connected Gmail account.",
    input_schema={
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "to": {
                "type": "string",
                "description": "Recipient email address.",
                "x-sensitive": True,
                "x-sensitive-kind": "email",
            },
            "subject": {"type": "string"},
            "body": {"type": "string", "description": "Plain text body."},
        },
        "required": ["to", "subject", "body"],
    },
    handler=_send_email,
    adapter=gmail_adapter,
    category="native",
    risk="medium",
    action_type="email_send",
    tags=["communication", "email", "gmail"],
))
