"""Multi-platform escalation channel adapters.

Every adapter implements the interface in :mod:`channels.base`:

    send_escalation(channel, esc)           -> external_message_id
    verify_signature(request)               -> bool
    parse_interactive_reply(body)           -> InteractiveReply

``backend/routes_channels.py`` exposes the CRUD + test-send API.
``backend/routes_channel_webhooks.py`` is the public inbound surface
for interactive replies — one endpoint per kind. Every resume path
re-enters ``mcp/pipeline.py`` through the existing ``_replay_escalation``
helper so the "exactly one execution" guarantee holds regardless of
which channel approved.

Plan-gate
---------
``channels.limits.assert_plan_allows_new_channel`` enforces the ladder
(Starter: 1, email only; Governance: 5; Compliance: unlimited) before
``routes_channels.create_channel`` inserts a row. Exceeding the cap
returns HTTP 402 Payment Required (not 403) so the frontend can
surface an "Upgrade" CTA.
"""

from channels.base import (
    ChannelAdapter,
    InteractiveReply,
    UnauthorizedApproverError,
    get_adapter,
    register_adapter,
)

# Adapter modules register themselves on import; importing them here
# ensures every adapter is live for any caller that imports channels.
from channels import (  # noqa: F401
    discord,
    email,
    slack,
    sms,
    telegram,
    webhook,
    whatsapp,
)

__all__ = [
    "ChannelAdapter",
    "InteractiveReply",
    "UnauthorizedApproverError",
    "get_adapter",
    "register_adapter",
]
