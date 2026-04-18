"""Stryda MCP control plane.

This package is the single source of truth for the hosted MCP server:

* ``registry`` — namespaced tool catalog (``comms.*``, ``payments.*`` …).
* ``pipeline`` — the validate → policy → approval → adapter → audit path that
  every tool call goes through.
* ``policy``  — thin wrapper that defers to the existing governance engine.
* ``audit``   — structured per-call logging to ``AuditLog`` + server logs.
* ``adapters`` — ``NativeAdapter`` (OAuth-backed SaaS) and ``WorkflowAdapter``
  (Zapier / n8n / Make).
* ``tools``    — per-namespace tool implementations that call adapters.

The surface that the transport layer (``backend/mcp_server.py``) consumes is
intentionally small:

>>> from mcp import registry, pipeline
>>> registry.definitions()                 # for tools/list
>>> await pipeline.run(name, args, ctx)    # for tools/call
"""

from . import adapters, audit, pipeline, policy, registry, tools  # noqa: F401
