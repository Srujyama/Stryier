"""Namespaced MCP tool registry.

Tools are registered with ``@register(...)`` and discovered via ``definitions()``
for the MCP ``tools/list`` call. Actual execution is driven by
``pipeline.run()``; the registry only owns metadata + the callable.

Each tool declares:

* ``name``            — namespaced (``comms.send_slack_message``). Namespaces
  are organizational only; there is still one MCP server.
* ``description``     — one-line human description surfaced to the MCP client.
* ``input_schema``    — JSON Schema for the arguments, used both for
  client-side form rendering and server-side validation.
* ``category``        — "native" | "workflow" (informational; drives audit).
* ``risk``            — "low" | "medium" | "high". Maps to the action_type
  tier that the governance engine evaluates.
* ``action_type``     — stable policy key (e.g. ``email_send``) matched by
  authorization scopes.
* ``adapter``         — the ``Adapter`` instance that executes the call.
* ``handler``         — async callable ``(user, args, db, adapter) -> dict``.

Keep this file free of business logic — it is pure metadata + dispatch.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

from .adapters.base import Adapter


Handler = Callable[[User, dict, AsyncSession, "Adapter"], Awaitable[dict]]


@dataclass
class ToolDef:
    name: str
    description: str
    input_schema: dict
    handler: Handler
    adapter: Adapter
    category: str = "native"       # "native" | "workflow"
    risk: str = "medium"           # "low" | "medium" | "high"
    action_type: str = "api_call"  # matched by authorization scopes
    requires_approval: bool = False
    # "readonly" | "write". Write-side tools require an idempotency_key on
    # every MCP tools/call. Default is "write" so omitting the field fails
    # closed — you have to explicitly say a tool is safe to replay without a
    # key.
    side_effects: str = "write"
    tags: list[str] = field(default_factory=list)
    # Backwards-compat aliases — additional names that resolve to this tool
    # in get(). Used to migrate from dotted names ("stryda.check_action")
    # to underscored names ("stryda_check_action") without breaking any
    # caller that still references the old name. The aliases are NOT
    # surfaced in tools/list; only ``name`` appears there.
    aliases: list[str] = field(default_factory=list)


_REGISTRY: dict[str, ToolDef] = {}
_ALIASES: dict[str, str] = {}  # alias_name -> canonical name


# Anthropic's MCP spec requires tool names to match ^[a-zA-Z0-9_-]{1,64}$.
# Claude Desktop enforces this strictly on tools/list and refuses to load
# any server that returns a non-matching name. The previous "must be
# namespaced with a dot" rule directly contradicted this — fixed
# 2026-04-28 after a Claude Desktop user hit the validation error.
_VALID_NAME = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")


def register(tool: ToolDef) -> ToolDef:
    """Register a tool. Duplicate names raise — registration happens once at
    import time so a collision is a real bug, not user input."""
    if tool.name in _REGISTRY:
        raise ValueError(f"Duplicate MCP tool name: {tool.name}")
    if not _VALID_NAME.match(tool.name):
        raise ValueError(
            f"Tool name '{tool.name}' must match ^[a-zA-Z0-9_-]{{1,64}}$ "
            f"(Anthropic MCP spec). No dots; use underscores."
        )
    _REGISTRY[tool.name] = tool
    for alias in tool.aliases:
        if alias in _REGISTRY or alias in _ALIASES:
            raise ValueError(f"Tool alias '{alias}' collides with existing name")
        _ALIASES[alias] = tool.name
    return tool


def get(name: str) -> Optional[ToolDef]:
    """Resolve a tool by canonical name OR by alias. Aliases are present so
    legacy code paths and customer agents still calling the old dotted
    names ('stryda.check_action') resolve to the new canonical
    ('stryda_check_action') without having to rewrite call sites."""
    if name in _REGISTRY:
        return _REGISTRY[name]
    canonical = _ALIASES.get(name)
    return _REGISTRY.get(canonical) if canonical else None


def all_tools() -> list[ToolDef]:
    return list(_REGISTRY.values())


def definitions() -> list[dict]:
    """Payload for the MCP ``tools/list`` response."""
    return [
        {
            "name": t.name,
            "description": t.description,
            "inputSchema": t.input_schema,
            # MCP spec doesn't require these but clients surface them nicely:
            "_stryda": {
                "category": t.category,
                "risk": t.risk,
                "action_type": t.action_type,
                "requires_approval": t.requires_approval,
                "tags": t.tags,
            },
        }
        for t in _REGISTRY.values()
    ]


def clear_for_tests() -> None:
    """Test-only: drop the registry so a module can rebuild it."""
    _REGISTRY.clear()
