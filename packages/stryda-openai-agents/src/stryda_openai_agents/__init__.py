"""stryda-openai-agents — governance adapter for OpenAI Agents SDK.

Public surface: :func:`govern` — takes a ``FunctionTool`` and returns a
new ``FunctionTool`` with Stryda's check_action → execute → record_outcome
pipeline wrapped around the original ``on_invoke_tool``.

The new tool keeps the same ``name``, ``description``, and
``params_json_schema`` so the LLM sees an identical tool. Stryda gates
the call before it runs; the host still executes the underlying function
with its own credentials. BYO-key stays BYO-key.

Why a function (``govern``) instead of a wrapper class? OpenAI Agents'
``FunctionTool`` is a frozen-ish dataclass with private fields the SDK
uses internally (``_is_agent_tool``, ``_tool_origin``, etc.). Subclassing
fights the dataclass machinery. Constructing a new ``FunctionTool`` whose
``on_invoke_tool`` proxies through Stryda is cleaner and survives SDK
upgrades better.
"""

from __future__ import annotations

from .wrapper import govern

__version__ = "0.1.0"

__all__ = [
    "govern",
    "__version__",
]
