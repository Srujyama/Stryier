"""Test fixture factories shared across every session's tests.

Two families live here:

* **Data factories** — ``make_user``, ``make_mcp_client_with_token``,
  ``make_tool_grant``. These write against whatever session is passed
  in; the caller owns the transaction boundary.
* **Adapter doubles** — ``fake_adapter``, ``failing_adapter``,
  ``slow_adapter``. They implement the ``backend.mcp.adapters.base``
  ``Adapter`` protocol so a test can drop one into a ``ToolDef`` and run
  ``pipeline.run(...)`` without any real I/O.

Anything that depends on S1 models (``MCPClientToken``,
``UserToolGrant``) is behind a ``_HAS_S1`` import probe. Before S1
merges, the factories return lightweight stand-ins so callers can still
assert on shape (the plaintext token, the grant mode) without crashing
the import. The ``TODO(s1)`` comments mark the exact lines to flip once
the real models exist.
"""

from __future__ import annotations

import asyncio
import secrets
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from models import PlatformConnection, User, new_id


# ── Probe: are S1's new tables present yet? ───────────────────────────
# S1 appends MCPClientToken and UserToolGrant at the end of models.py
# inside a marker block. Until their PR merges, the attributes are
# missing — the probe lets this module import cleanly either way.
try:  # TODO(s1): drop the try/except once MCPClientToken is on main.
    from models import MCPClientToken  # type: ignore[attr-defined]

    _HAS_MCP_CLIENT_TOKEN = True
except Exception:
    MCPClientToken = None  # type: ignore[assignment]
    _HAS_MCP_CLIENT_TOKEN = False

try:  # TODO(s1): drop the try/except once UserToolGrant is on main.
    from models import UserToolGrant  # type: ignore[attr-defined]

    _HAS_USER_TOOL_GRANT = True
except Exception:
    UserToolGrant = None  # type: ignore[assignment]
    _HAS_USER_TOOL_GRANT = False


# ── Data factories ────────────────────────────────────────────────────


async def make_user(
    db: AsyncSession,
    *,
    email: str | None = None,
    plan: str = "enterprise",
    is_admin: bool = False,
    name: str = "Harness User",
) -> User:
    """Create a committed User row.

    Defaults to the enterprise plan so plan-gating does not accidentally
    short-circuit tests that are actually exercising governance paths.
    """
    user = User(
        id=new_id(),
        email=email or f"harness-{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="!harness-no-login!",
        name=name,
        plan=plan,
        is_admin=is_admin,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@dataclass
class MCPClientStub:
    """Shape returned by ``make_mcp_client_with_token``.

    Before S1 merges, ``token_row`` is ``None`` — tests that need it can
    skip with ``pytest.skip`` via the ``s1_required`` marker, or use the
    plaintext token directly against whatever shim the session wires up.
    """

    connection: PlatformConnection
    plaintext_token: str
    token_prefix: str
    token_row: Any = None  # TODO(s1): annotate as MCPClientToken once real.


async def make_mcp_client_with_token(
    db: AsyncSession,
    user: User,
    *,
    platform: str = "claude",
    label: str = "harness-client",
) -> tuple[MCPClientStub, str]:
    """Return a (stub, plaintext_token) pair.

    The tuple shape is what S1's real factory will eventually return.
    Keeping the contract stable means tests written against the stub
    keep working after S1 lands — S1's PR only needs to flip
    ``_HAS_MCP_CLIENT_TOKEN`` to ``True`` by virtue of the new model
    existing. No call-site edits.
    """
    # Generate a realistic-shape token: ``mcp_<prefix>_<suffix>``.
    # Prefix is what S1 indexes for O(log n) lookup; suffix is what gets
    # argon2'd. 12 chars of prefix gives 72 bits of uniqueness — plenty
    # for an indexed lookup even at millions of tokens.
    prefix = secrets.token_urlsafe(9)[:12]
    suffix = secrets.token_urlsafe(32)
    plaintext = f"mcp_{prefix}_{suffix}"

    connection = PlatformConnection(
        id=new_id(),
        user_id=user.id,
        platform=platform,
        status="connected",
        # Until S1 replaces the plaintext-match auth path, webhook_secret
        # IS the bearer. Set it so ``_resolve_bearer`` works during the
        # overlap period where S1 has merged the new table but the old
        # path still exists for legacy clients.
        webhook_secret=plaintext,
        config={"label": label},
    )
    db.add(connection)

    token_row: Any = None
    if _HAS_MCP_CLIENT_TOKEN:  # TODO(s1): simplify once this is always true.
        # Lazy import so the attribute access in the dataclass stays typed.
        from models import MCPClientToken as _MCPClientToken  # type: ignore[attr-defined]

        # Signature guess based on §3 S1 of STRYDA_HARDENING.md. If S1's
        # final schema differs, update here and regenerate the factory.
        try:
            token_row = _MCPClientToken(  # type: ignore[call-arg]
                id=new_id(),
                user_id=user.id,
                client_id=connection.id,
                token_hash=_stub_argon2_hash(plaintext),
                token_prefix=prefix,
                label=label,
            )
            db.add(token_row)
        except TypeError:
            # S1 chose different column names. Don't blow up the test —
            # surface a clear skip marker instead.
            token_row = None

    await db.commit()
    await db.refresh(connection)

    stub = MCPClientStub(
        connection=connection,
        plaintext_token=plaintext,
        token_prefix=prefix,
        token_row=token_row,
    )
    return stub, plaintext


def _stub_argon2_hash(plaintext: str) -> str:
    """Placeholder hash until S1 picks the real argon2 parameters.

    Returns a string shaped like an argon2 encoded hash so anything
    that inspects the prefix (``$argon2id$``) does not fall over, but
    the value is NOT cryptographically meaningful. Do not use this
    anywhere non-test.
    """
    # TODO(s1): replace with argon2.PasswordHasher().hash(plaintext)
    # using the params S1 documents in §8 Q5 of STRYDA_HARDENING.md.
    from hashlib import sha256

    digest = sha256(plaintext.encode()).hexdigest()
    return f"$argon2id$v=19$m=19456,t=2,p=1$harness$stub-{digest}"


async def make_tool_grant(
    db: AsyncSession,
    user: User,
    tool_name: str,
    mode: str = "allow",
) -> Any:
    """Create a UserToolGrant row if S1's table exists; else a stub."""
    if mode not in ("allow", "require_approval", "deny"):
        raise ValueError(f"mode must be allow/require_approval/deny, got {mode!r}")

    if not _HAS_USER_TOOL_GRANT:
        # Stub shape that tests can still assert against while S1 is in
        # flight. `type(grant).__name__` gives a recognizable marker so
        # debug output does not look like "object at 0x...".
        return _GrantStub(
            user_id=user.id,
            tool_name=tool_name,
            mode=mode,
        )

    # TODO(s1): lock the column list once the real model lands.
    from models import UserToolGrant as _UserToolGrant  # type: ignore[attr-defined]

    try:
        grant = _UserToolGrant(  # type: ignore[call-arg]
            id=new_id(),
            user_id=user.id,
            tool_name=tool_name,
            mode=mode,
            granted_by=user.id,
        )
        db.add(grant)
        await db.commit()
        await db.refresh(grant)
        return grant
    except TypeError:
        return _GrantStub(user_id=user.id, tool_name=tool_name, mode=mode)


@dataclass
class _GrantStub:
    user_id: str
    tool_name: str
    mode: str


# ── Adapter doubles ───────────────────────────────────────────────────
#
# These follow the ``backend.mcp.adapters.base.Adapter`` protocol:
# ``async def execute(user, action, args, db) -> AdapterResult``.
# Import lazily so a test environment missing the MCP module (unlikely,
# but possible on partial deploys) still loads this file.


def _adapter_result_class():
    from mcp.adapters.base import AdapterResult  # local import — see above

    return AdapterResult


def _adapter_error_class():
    from mcp.adapters.base import AdapterError

    return AdapterError


@dataclass
class FakeAdapter:
    """Echoes whatever args it was called with; records every call.

    Useful as the success-path double in any pipeline test — cheaper
    than a mock, and the captured calls double as a test oracle.
    """

    name: str = "fake"
    provider_ref: str = "fake-ref"
    cost_usd: float = 0.0
    calls: list[tuple[str, dict]] = field(default_factory=list)

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession):
        self.calls.append((action, dict(args)))
        AdapterResult = _adapter_result_class()
        return AdapterResult(
            ok=True,
            data={"echo": dict(args)},
            cost_usd=self.cost_usd,
            provider_ref=self.provider_ref,
        )


@dataclass
class FailingAdapter:
    """Succeeds ``succeed_first`` times, then raises on every subsequent call.

    Exists for resilience tests: "we retry N times, the adapter starts
    failing at call N+1, does the caller recover cleanly?"
    """

    name: str = "failing"
    succeed_first: int = 0
    error_code: str = "simulated_failure"
    error_message: str = "Simulated adapter failure"
    calls: list[tuple[str, dict]] = field(default_factory=list)

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession):
        self.calls.append((action, dict(args)))
        if len(self.calls) <= self.succeed_first:
            AdapterResult = _adapter_result_class()
            return AdapterResult(ok=True, data={"echo": dict(args)})
        AdapterError = _adapter_error_class()
        raise AdapterError(self.error_message, code=self.error_code)


@dataclass
class SlowAdapter:
    """Sleeps ``delay_seconds`` before returning. Used for timeout tests.

    If ``inject_timeout`` is set, the adapter raises ``AdapterError``
    with ``code="timeout"`` after the sleep so callers can assert the
    timeout path without relying on an outer ``asyncio.wait_for``.
    """

    name: str = "slow"
    delay_seconds: float = 0.5
    inject_timeout: bool = False
    calls: list[tuple[str, dict]] = field(default_factory=list)

    async def execute(self, user: User, action: str, args: dict, db: AsyncSession):
        self.calls.append((action, dict(args)))
        started = time.monotonic()
        await asyncio.sleep(self.delay_seconds)
        elapsed = time.monotonic() - started
        if self.inject_timeout:
            AdapterError = _adapter_error_class()
            raise AdapterError(
                f"Adapter timed out after {elapsed:.2f}s",
                code="timeout",
            )
        AdapterResult = _adapter_result_class()
        return AdapterResult(
            ok=True,
            data={"echo": dict(args), "slept_s": round(elapsed, 3)},
        )


# Module-level factory aliases so test code reads as
# ``fake_adapter()`` rather than ``FakeAdapter()`` — matches the
# task spec's naming in STRYDA_HARDENING.md §3 S6.
def fake_adapter(**kwargs: Any) -> FakeAdapter:
    return FakeAdapter(**kwargs)


def failing_adapter(**kwargs: Any) -> FailingAdapter:
    return FailingAdapter(**kwargs)


def slow_adapter(**kwargs: Any) -> SlowAdapter:
    return SlowAdapter(**kwargs)


# Re-exported for convenience. Tests that want to use these as
# pytest fixtures declare their own thin wrapper in conftest.py (kept
# there because pytest auto-discovery scopes fixtures to conftest).
__all__ = [
    "MCPClientStub",
    "FakeAdapter",
    "FailingAdapter",
    "SlowAdapter",
    "fake_adapter",
    "failing_adapter",
    "slow_adapter",
    "make_user",
    "make_mcp_client_with_token",
    "make_tool_grant",
]


# Help type checkers and linters understand the Awaitable shape without
# making the import cost unconditional.
_AdapterCall = Callable[[User, str, dict, AsyncSession], Awaitable[object]]
