"""Payments tools — Stripe refunds.

Every payments tool is registered ``requires_approval=True``. The pipeline
forces escalation regardless of scope, so the agent always gets an
``action_required`` response until a human approves in the Approvals UI.
"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

from ..adapters.base import Adapter
from ..adapters.native import stripe_adapter
from ..registry import ToolDef, register


async def _create_refund(user: User, args: dict, db: AsyncSession, adapter: Adapter) -> dict:
    result = await adapter.execute(user, "create_refund", args, db)
    return {
        **result.data,
        "_provider_ref": result.provider_ref,
        "_cost_usd": result.cost_usd,
    }


register(ToolDef(
    name="payments.create_refund",
    description=(
        "Issue a Stripe refund against a charge. Always escalates to a human "
        "for approval before execution — the agent cannot complete this "
        "action autonomously."
    ),
    input_schema={
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "charge_id": {
                "type": "string",
                "description": "Stripe charge ID (ch_... or pi_...).",
                "x-sensitive": True,
                "x-sensitive-kind": "stripe_charge_id",
            },
            "amount_cents": {"type": "integer", "description": "Refund amount in cents (omit for full refund)."},
            "reason": {
                "type": "string",
                "enum": ["duplicate", "fraudulent", "requested_by_customer"],
                "description": "Refund reason category (Stripe enum).",
            },
            "card_number": {
                "type": "string",
                "description": "PAN — never required for a refund. Present only because some legacy callers forward the raw card on the request; the redactor scrubs it before audit.",
                "x-sensitive": True,
                "x-sensitive-kind": "pan",
            },
        },
        "required": ["charge_id"],
    },
    handler=_create_refund,
    adapter=stripe_adapter,
    category="native",
    risk="high",
    action_type="payment_refund",
    requires_approval=True,
    tags=["payments", "stripe"],
))
