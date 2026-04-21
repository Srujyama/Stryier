"""Stryda MCP control plane.

This package is the single source of truth for the hosted MCP server.
After the 2026-04-20 governance-plane pivot (see
``docs/session1-contract.md``) the registry holds exactly two tools —
``stryda.check_action`` and ``stryda.record_outcome``. There are no SaaS
middleware adapters; agents execute their own actions and consult Stryda
for authorize / record decisions.

* ``registry`` — namespaced tool catalog (``stryda.*``).
* ``pipeline`` — the validate → policy → approval → adapter → audit path
  every tool call still flows through.
* ``policy``  — thin wrapper that defers to the existing governance engine.
* ``audit``   — structured per-call logging to ``AuditLog`` + server logs.
* ``adapters`` — adapter protocol only; no concrete SaaS adapters remain.
* ``tools``    — governance plane tool implementations.

The surface that the transport layer (``backend/mcp_server.py``) consumes is
intentionally small:

>>> from mcp import registry, pipeline
>>> registry.definitions()                 # for tools/list
>>> await pipeline.run(name, args, ctx)    # for tools/call
"""

from . import adapters, audit, pipeline, policy, registry, tools  # noqa: F401
