"""Tool packages — importing this registers every namespaced tool.

Governance plane (2026-04-20): the registry holds exactly two tools,
``stryda.check_action`` and ``stryda.record_outcome``, both registered
by the ``governance`` module below. No middleware tools. See
``docs/session1-contract.md`` for the architectural decision record.
"""

from . import governance  # noqa: F401 — registers stryda.check_action + stryda.record_outcome
