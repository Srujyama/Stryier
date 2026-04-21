"""Communication tools — Slack + Gmail."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

from ..adapters.base import Adapter
from ..adapters.native import gmail_adapter, google_calendar_adapter, slack_adapter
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


async def _calendar_create_event(user: User, args: dict, db: AsyncSession, adapter: Adapter) -> dict:
    result = await adapter.execute(user, "create_event", args, db)
    return {
        **result.data,
        "_provider_ref": result.provider_ref,
        "_cost_usd": result.cost_usd,
    }


async def _calendar_list_events(user: User, args: dict, db: AsyncSession, adapter: Adapter) -> dict:
    result = await adapter.execute(user, "list_events", args, db)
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


# ── Google Calendar ─────────────────────────────────────────────────────────
# Governed alternative to the native Calendar node in Gumloop / Zapier /
# Make. Every call routes through the pipeline so approvals, budget caps,
# and PII policies still apply.

register(ToolDef(
    name="comms.calendar.create_event",
    description=(
        "Create a Google Calendar event. Use this instead of a native "
        "Google Calendar node in Gumloop/Zapier/Make so the action is "
        "governed by Stryda policies."
    ),
    input_schema={
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "calendar_id": {
                "type": "string",
                "description": "Calendar ID (default 'primary').",
                "default": "primary",
            },
            "summary": {"type": "string", "description": "Event title."},
            "description": {"type": "string"},
            "location": {"type": "string"},
            "start": {
                "type": "string",
                "description": "Start datetime in ISO 8601 (e.g. 2026-04-21T14:00:00-07:00).",
            },
            "end": {
                "type": "string",
                "description": "End datetime in ISO 8601.",
            },
            "time_zone": {
                "type": "string",
                "description": "IANA zone, e.g. America/Los_Angeles. Defaults to UTC.",
                "default": "UTC",
            },
            "attendees": {
                "type": "array",
                "items": {"type": "string", "x-sensitive": True, "x-sensitive-kind": "email"},
                "description": "Attendee emails.",
            },
        },
        "required": ["summary", "start", "end"],
    },
    handler=_calendar_create_event,
    adapter=google_calendar_adapter,
    category="native",
    risk="medium",
    action_type="calendar_write",
    tags=["communication", "calendar", "google", "scheduling"],
))


register(ToolDef(
    name="comms.calendar.list_events",
    description="List upcoming Google Calendar events. Read-only, safe to call without approval.",
    input_schema={
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "calendar_id": {"type": "string", "default": "primary"},
            "time_min": {
                "type": "string",
                "description": "ISO 8601 lower bound for event start.",
            },
            "time_max": {
                "type": "string",
                "description": "ISO 8601 upper bound for event start.",
            },
            "max_results": {"type": "integer", "minimum": 1, "maximum": 250, "default": 25},
        },
    },
    handler=_calendar_list_events,
    adapter=google_calendar_adapter,
    category="native",
    risk="low",
    action_type="calendar_read",
    side_effects="readonly",
    tags=["communication", "calendar", "google", "scheduling"],
))
