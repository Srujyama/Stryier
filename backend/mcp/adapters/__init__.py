"""Adapter layer — defines the adapter protocol used by the pipeline.

As of the 2026-04-20 governance-plane pivot (see
docs/session1-contract.md) Stryda no longer proxies calls to provider
APIs. Agents execute actions on their own host and ask Stryda for
authorization decisions instead. Only the ``Adapter`` /
``AdapterResult`` / ``AdapterError`` types remain as internal plumbing
so the pipeline keeps a uniform shape.
"""

from .base import Adapter, AdapterError, AdapterResult  # noqa: F401
