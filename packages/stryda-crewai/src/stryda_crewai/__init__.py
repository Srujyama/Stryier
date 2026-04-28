"""stryda-crewai — governance adapter for CrewAI agents.

Public surface: :class:`StrydaCrewToolWrapper` — wrap any CrewAI
``BaseTool`` so every invocation runs through Stryda's
``check_action`` → execute → ``record_outcome`` handshake.

The wrapped tool keeps its name, description, and ``args_schema`` so
the LLM-side experience is identical. Stryda gates the call before it
runs; the host still executes the tool with its own credentials. BYO-key
stays BYO-key.

Two-package layering (do not collapse): ``stryda_sdk`` is the wire-level
SDK; ``stryda_crewai`` is a thin adapter that mounts that SDK on
CrewAI's ``BaseTool`` shape. Anything that isn't CrewAI-specific belongs
in ``stryda_sdk``.
"""

from __future__ import annotations

from .toolwrapper import StrydaCrewToolWrapper

__version__ = "0.1.0"

__all__ = [
    "StrydaCrewToolWrapper",
    "__version__",
]
