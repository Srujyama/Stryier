"""CRM tools — HubSpot."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

from ..adapters.base import Adapter
from ..adapters.native import hubspot_adapter
from ..registry import ToolDef, register


async def _create_contact(user: User, args: dict, db: AsyncSession, adapter: Adapter) -> dict:
    result = await adapter.execute(user, "create_contact", args, db)
    return {
        **result.data,
        "_provider_ref": result.provider_ref,
        "_cost_usd": result.cost_usd,
    }


register(ToolDef(
    name="crm.create_contact",
    description="Create a new contact in HubSpot with email and optional profile fields.",
    input_schema={
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "email": {
                "type": "string",
                "description": "Contact email (required).",
                "x-sensitive": True,
                "x-sensitive-kind": "email",
            },
            "firstname": {"type": "string"},
            "lastname": {"type": "string"},
            "phone": {
                "type": "string",
                "x-sensitive": True,
                "x-sensitive-kind": "phone",
            },
            "company": {"type": "string"},
        },
        "required": ["email"],
    },
    handler=_create_contact,
    adapter=hubspot_adapter,
    category="native",
    risk="low",
    action_type="crm_write",
    tags=["crm", "hubspot"],
))
