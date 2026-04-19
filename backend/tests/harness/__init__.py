"""Cross-session test harness for Stryda hardening Phase 2.

Modules here are consumed by S1–S5's own test files and by S6's
``test_phase2_smoke.py``. Nothing imports from S1–S5's in-flight code —
harness factories stub the pieces that do not exist yet (MCP client
tokens, tool grants) so the harness can be merged first without
blocking.

Public surface:

* :mod:`backend.tests.harness.fixtures` — factories for users, MCP
  clients + plaintext tokens, tool grants, and adapter doubles.
* :mod:`backend.tests.harness.adversarial` — SSRF URL lists, oversized
  payload generator, malformed JSON-RPC batches, race helpers.
* :mod:`backend.tests.harness.failure_injection` — async context
  managers that simulate DB / Redis / adapter outages.
* :mod:`backend.tests.harness.load` — a ``httpx.AsyncClient`` load
  driver that writes a p50/p95/p99 report. Also runnable with
  ``python -m backend.tests.harness.load``.

Keep this package dependency-light: it is imported by tests across
every session, and a transitive import failure here cascades into every
suite.
"""

from __future__ import annotations

__all__ = [
    "fixtures",
    "adversarial",
    "failure_injection",
    "load",
]
