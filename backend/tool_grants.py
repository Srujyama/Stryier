"""Per-user MCP tool grant lookup + mutation.

The grant system layers on top of the governance engine:

* ``allow`` (the default when no row exists) — no extra gating. The
  governance engine still runs.
* ``require_approval`` — ``tools/list`` flags the tool so the UI can warn
  the user, and ``tools/call`` is forced through the escalation path even
  if the tool itself is marked safe.
* ``deny`` — the tool is hidden from ``tools/list`` entirely and any
  ``tools/call`` is rejected server-side before the pipeline runs.

Defense in depth: the pipeline's policy engine is the second line.
``_resolve_bearer`` gates the caller; this module gates the caller's
per-tool authority within the MCP surface.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable, Literal, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


GrantMode = Literal["allow", "require_approval", "deny"]
VALID_MODES: tuple[GrantMode, ...] = ("allow", "require_approval", "deny")

DEFAULT_MODE: GrantMode = "allow"


async def get_grant_mode(
    db: AsyncSession,
    user_id: str,
    tool_name: str,
) -> GrantMode:
    """Return the effective mode for ``(user_id, tool_name)``.

    Missing row → ``DEFAULT_MODE``. Unknown/bogus mode strings (shouldn't
    happen under normal writes, but the column is not an Enum) fall back to
    the safe default of ``require_approval`` — better to escalate than to
    silently allow on a corrupt row.
    """
    from models import UserToolGrant

    row = (await db.execute(
        select(UserToolGrant).where(
            UserToolGrant.user_id == user_id,
            UserToolGrant.tool_name == tool_name,
        )
    )).scalar_one_or_none()
    if row is None:
        return DEFAULT_MODE
    if row.mode in VALID_MODES:
        return row.mode  # type: ignore[return-value]
    return "require_approval"


async def get_grant_modes(
    db: AsyncSession,
    user_id: str,
    tool_names: Iterable[str],
) -> dict[str, GrantMode]:
    """Bulk variant used by ``tools/list``. One query instead of N."""
    from models import UserToolGrant

    names = list(tool_names)
    if not names:
        return {}
    rows = (await db.execute(
        select(UserToolGrant).where(
            UserToolGrant.user_id == user_id,
            UserToolGrant.tool_name.in_(names),
        )
    )).scalars().all()
    grants: dict[str, GrantMode] = {n: DEFAULT_MODE for n in names}
    for row in rows:
        grants[row.tool_name] = row.mode if row.mode in VALID_MODES else "require_approval"
    return grants


async def list_grants(db: AsyncSession, user_id: str) -> list[dict]:
    """Return all explicit grant rows for the UI."""
    from models import UserToolGrant

    rows = (await db.execute(
        select(UserToolGrant).where(UserToolGrant.user_id == user_id)
    )).scalars().all()
    return [
        {
            "id": r.id,
            "tool_name": r.tool_name,
            "mode": r.mode,
            "granted_at": r.granted_at.isoformat() if r.granted_at else None,
            "granted_by": r.granted_by or "",
        }
        for r in rows
    ]


async def set_grant(
    db: AsyncSession,
    user_id: str,
    tool_name: str,
    mode: GrantMode,
    granted_by: Optional[str] = None,
) -> dict:
    """Upsert a grant. Returns the stored row as a dict (same shape as
    :func:`list_grants`)."""
    from models import UserToolGrant, new_id

    if mode not in VALID_MODES:
        raise ValueError(f"mode must be one of {VALID_MODES!r}")

    row = (await db.execute(
        select(UserToolGrant).where(
            UserToolGrant.user_id == user_id,
            UserToolGrant.tool_name == tool_name,
        )
    )).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if row is None:
        row = UserToolGrant(
            id=new_id(),
            user_id=user_id,
            tool_name=tool_name,
            mode=mode,
            granted_at=now,
            granted_by=granted_by or "",
        )
        db.add(row)
    else:
        row.mode = mode
        row.granted_at = now
        if granted_by is not None:
            row.granted_by = granted_by

    return {
        "id": row.id,
        "tool_name": row.tool_name,
        "mode": row.mode,
        "granted_at": now.isoformat(),
        "granted_by": row.granted_by or "",
    }


async def delete_grant(db: AsyncSession, user_id: str, tool_name: str) -> bool:
    """Drop an explicit grant row — reverts the tool to the default mode.
    Returns True if a row was removed."""
    from models import UserToolGrant

    row = (await db.execute(
        select(UserToolGrant).where(
            UserToolGrant.user_id == user_id,
            UserToolGrant.tool_name == tool_name,
        )
    )).scalar_one_or_none()
    if row is None:
        return False
    await db.delete(row)
    return True
