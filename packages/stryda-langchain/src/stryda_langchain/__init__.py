"""stryda-langchain — governance adapters for LangChain agents.

Two public surfaces:

* :class:`StrydaToolWrapper` — wraps any ``BaseTool`` so that every
  invocation runs ``stryda.check_action`` first (and ``record_outcome``
  after). The agent sees a real tool; Stryda sees a real decision.

* :class:`StrydaCallback` — ``BaseCallbackHandler`` you attach to an
  ``AgentExecutor`` to govern every tool call in the agent's loop
  without rewriting the tool objects.

Both paths funnel through ``stryda-sdk``'s ``StrydaClient``, which hits
``/api/v1/check-action`` + ``/api/v1/record-outcome`` on the Stryda
control plane. The Stryda pipeline (``backend/mcp/pipeline.py``) is the
single source of truth for policy — nothing here bypasses it.

BYO-key stays BYO-key: Stryda authorizes, the host executes. The wrapped
tool still runs on the caller's credentials, on the caller's process.
"""

from __future__ import annotations

from .callback import AsyncStrydaCallback, StrydaCallback
from .toolwrapper import StrydaToolWrapper

__version__ = "0.1.0"

__all__ = [
    "StrydaToolWrapper",
    "StrydaCallback",
    "AsyncStrydaCallback",
    "__version__",
]
