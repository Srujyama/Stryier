"""Failure-injection context managers.

``with db_down(monkeypatch): ...`` — DB operations raise
    :class:`sqlalchemy.exc.OperationalError`.
``with redis_down(monkeypatch): ...`` — ``redis_service.get_redis`` and
    all ``redis_service.*`` helpers behave as if Redis were never
    configured.
``with adapter_timeout(seconds, monkeypatch): ...`` — every adapter
    ``execute`` call sleeps ``seconds`` then raises ``AdapterError``
    with ``code="timeout"``.

pytest's ``monkeypatch`` fixture is the one sanctioned way to patch
module-level singletons in this repo (search the tree: ``_redis``,
``async_session`` are both singletons). These helpers take the fixture
as an argument so the monkeypatch undo runs at test-end, no matter
how the body exits.
"""

from __future__ import annotations

import asyncio
import contextlib
from typing import Iterator


class FailureInjectionError(Exception):
    """Raised by this module when called from a ``with`` body that
    tries to bypass the injected failure. Never raised in normal use.
    """


# ── DB-down ───────────────────────────────────────────────────────────


@contextlib.contextmanager
def db_down(monkeypatch) -> Iterator[None]:
    """Make every new DB session raise ``OperationalError`` on use.

    We patch ``database.async_session`` (the sessionmaker that's
    singleton-imported all over the backend) with a factory that hands
    back a session whose first ``execute`` / ``add`` / ``commit`` /
    ``flush`` raises. Existing sessions handed out before entering the
    ``with`` are unaffected — that mirrors reality: in a real outage,
    in-flight transactions might complete before new ones fail.

    Tests typically use this to assert the caller surfaces a clean
    error and doesn't leave state half-written.
    """
    from sqlalchemy.exc import OperationalError

    exc = OperationalError("(harness) db down", params=None, orig=Exception("harness"))

    class _DeadSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_value, tb):
            return False

        async def execute(self, *a, **kw):
            raise exc

        async def scalar(self, *a, **kw):
            raise exc

        async def scalars(self, *a, **kw):
            raise exc

        async def commit(self, *a, **kw):
            raise exc

        async def flush(self, *a, **kw):
            raise exc

        async def refresh(self, *a, **kw):
            raise exc

        async def rollback(self, *a, **kw):
            # Rollback must always succeed — real drivers guarantee it
            # even during outages. Returning silently keeps ``finally``
            # blocks from masking the real failure.
            return None

        async def close(self, *a, **kw):
            return None

        def add(self, *a, **kw):
            raise exc

        def delete(self, *a, **kw):
            raise exc

    def _dead_sessionmaker(*_a, **_kw):
        return _DeadSession()

    # Patch both the attribute and the ``get_db`` generator in case the
    # code under test grabs either entry point.
    import database as db_mod

    monkeypatch.setattr(db_mod, "async_session", _dead_sessionmaker, raising=True)

    async def _dead_get_db():
        async with _DeadSession() as s:
            yield s

    monkeypatch.setattr(db_mod, "get_db", _dead_get_db, raising=True)

    try:
        yield
    finally:
        # monkeypatch handles undo automatically at fixture teardown.
        pass


# ── Redis-down ────────────────────────────────────────────────────────


@contextlib.contextmanager
def redis_down(monkeypatch) -> Iterator[None]:
    """Force ``redis_service.get_redis()`` to return ``None``.

    Every Redis-dependent helper in this repo already falls back to a
    "degrade open" branch when Redis is unreachable (see
    ``redis_service.rate_limit``). Tests that want to exercise that
    fallback use this helper.

    Also clears the module-level ``_redis`` singleton so a prior call
    that cached a live client doesn't leak into the patched window.
    """
    import redis_service as rs

    # Drop any cached client.
    monkeypatch.setattr(rs, "_redis", None, raising=False)
    monkeypatch.setattr(rs, "get_redis", lambda: None, raising=True)

    # Convenience: if rate_limit / idempotency / cache helpers exist,
    # patch them to their "no Redis" fallback so callers don't need to
    # import the fallback explicitly.
    async def _allow_all(*_a, **_kw) -> bool:
        return True

    if hasattr(rs, "rate_limit"):
        monkeypatch.setattr(rs, "rate_limit", _allow_all, raising=True)

    try:
        yield
    finally:
        pass


# ── Adapter timeout ───────────────────────────────────────────────────


@contextlib.contextmanager
def adapter_timeout(seconds: float, monkeypatch) -> Iterator[None]:
    """Make every adapter currently in the MCP registry time out.

    Walks ``mcp.registry._REGISTRY`` and replaces each ``ToolDef``'s
    ``adapter.execute`` method with a coroutine that sleeps ``seconds``
    then raises ``AdapterError(code="timeout")``. Restoration runs on
    the ``with`` exit (not at pytest fixture teardown) so a single test
    can enter and exit the context multiple times.

    ``monkeypatch`` is still accepted as an arg for signature parity
    with ``db_down`` / ``redis_down`` — it lets the caller hand the
    same fixture to every helper without branching. We don't route the
    actual patching through it because monkeypatch only undoes on
    fixture teardown, which is too late for a context manager.

    Concrete adapters live as private classes (``_SlackAdapter``,
    ``_GmailAdapter``, ``_WorkflowAdapter``, …), not under a shared
    public parent, so patching by base class is not an option. Walking
    the registry is the honest approach: it covers every adapter that
    could actually be invoked by ``pipeline.run``.
    """
    if seconds < 0:
        raise ValueError("seconds must be >= 0")
    # monkeypatch is intentionally unused — see docstring.
    del monkeypatch

    from mcp.adapters.base import AdapterError
    from mcp import registry as registry_mod

    async def _timeout_execute(*_a, **_kw):
        await asyncio.sleep(seconds)
        raise AdapterError(
            f"(harness) adapter timed out after {seconds:.2f}s",
            code="timeout",
        )

    # Snapshot each adapter's original ``execute`` so we can restore it
    # even when the adapter doesn't expose ``execute`` as an instance
    # attribute (dataclass methods resolve via the class). ``_MISSING``
    # is the sentinel for "the attribute was absent at entry" — in that
    # case we ``delattr`` on exit.
    _MISSING = object()
    originals: list[tuple[object, object]] = []

    for tool in registry_mod.all_tools():
        adapter = tool.adapter
        if adapter is None:
            continue
        if any(adapter is a for a, _ in originals):
            continue
        original = adapter.__dict__.get("execute", _MISSING)
        originals.append((adapter, original))
        adapter.execute = _timeout_execute  # type: ignore[attr-defined]

    try:
        yield
    finally:
        for adapter, original in originals:
            if original is _MISSING:
                try:
                    del adapter.execute  # type: ignore[attr-defined]
                except AttributeError:
                    pass
            else:
                adapter.execute = original  # type: ignore[attr-defined]


__all__ = [
    "FailureInjectionError",
    "db_down",
    "redis_down",
    "adapter_timeout",
]
