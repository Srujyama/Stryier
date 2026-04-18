"""Plan-based quota enforcement.

Separates *quotas* (how many of X your plan lets you own/run) from *budgets*
(how many dollars your policy lets you spend). Budgets live in
``budget_service``; this module only cares about countable resource limits
sourced from ``models.PLAN_LIMITS`` at ``models.py:898``.

Consumers:

* Routes that create resources (workflows, agents, chatbots, …) should call
  :func:`check_quota` before the insert and :func:`increment_usage` after a
  successful commit.
* Long-running loops (cron scheduler, task executor) should call
  :func:`emit_warning_if_threshold` to surface an 80% warning early.

Routes are **not** refactored in this pass — adoption markers go in as
``# TODO(session-4-followup):`` comments so reviewers can find them.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from exceptions import QuotaExceededError
from models import PLAN_LIMITS, User, Workflow, WorkflowRun

logger = logging.getLogger(__name__)

# Map action slugs -> the PLAN_LIMITS key they consume, plus a resolver that
# returns the *current* count for the user. Keep this dict narrow: only
# countable quotas belong here. Boolean feature flags (``semantic_search``)
# live in add-on gating, not quotas.
_WARN_THRESHOLD = 0.8


@dataclass(slots=True)
class QuotaStatus:
    action: str
    plan: str
    limit: int
    used: int
    remaining: int
    percent: float  # 0.0 – 1.0 (or above, when over limit)

    @property
    def over_limit(self) -> bool:
        return self.limit > 0 and self.used >= self.limit

    @property
    def near_limit(self) -> bool:
        return self.limit > 0 and self.percent >= _WARN_THRESHOLD


def _effective_plan(user: User) -> str:
    plan = (getattr(user, "plan", None) or "free").lower()
    return plan if plan in PLAN_LIMITS else "free"


def _limit_for(user: User, action: str) -> int:
    """Look up the plan limit for an action. Returns -1 when unlimited or unknown."""
    limits = PLAN_LIMITS.get(_effective_plan(user), PLAN_LIMITS["free"])
    value = limits.get(action)
    if value is None:
        # No mapped quota for this action → treat as unlimited. Callers that
        # need strictness should pre-validate the action name.
        return -1
    if isinstance(value, bool):
        # Booleans are feature flags, not quotas. Return -1 so numeric
        # comparisons don't accidentally gate on them.
        return -1
    try:
        return int(value)
    except (TypeError, ValueError):
        return -1


async def _current_usage(db: AsyncSession, user: User, action: str) -> int:
    """Return the *current* count of resources the user owns for ``action``.

    Counts are read straight from the source of truth (the relevant table)
    instead of being cached in a counter row. A dedicated counter table is a
    follow-up optimisation; for plan sizes measured in single-digit hundreds
    this query is cheap and cannot drift from reality.
    """
    user_id = user.id
    try:
        if action == "workflows":
            q = select(func.count()).select_from(Workflow).where(Workflow.user_id == user_id)
            return int((await db.execute(q)).scalar() or 0)
        if action == "tasks_per_month":
            month_start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
            q = (
                select(func.count())
                .select_from(WorkflowRun)
                .join(Workflow, Workflow.id == WorkflowRun.workflow_id)
                .where(Workflow.user_id == user_id, WorkflowRun.started_at >= month_start)
            )
            return int((await db.execute(q)).scalar() or 0)

        # Other resources (chatbots, agents, tables, forms, memory_entries, …)
        # share the same "count rows the user owns" shape. We resolve the
        # table lazily to avoid a circular import explosion — every one of
        # these models lives in ``models`` but importing the full set up-front
        # noticeably slows cold starts.
        table_map = {
            "chatbots": ("Chatbot", "user_id"),
            "agents": ("Agent", "user_id"),
            "tables": ("UserTable", "user_id"),
            "forms": ("Form", "user_id"),
            "memory_entries": ("Memory", "user_id"),
            "team_members": ("TeamMember", "team_id"),  # proxy — caller should prefer Team.member_count when available
        }
        spec = table_map.get(action)
        if spec is None:
            return 0
        model_name, user_field = spec
        try:
            from importlib import import_module

            models_mod = import_module("models")
            model = getattr(models_mod, model_name, None)
        except Exception:
            model = None
        if model is None:
            # Model not defined (yet?) — treat as unlimited rather than blocking.
            return 0
        column = getattr(model, user_field, None)
        if column is None:
            return 0
        q = select(func.count()).select_from(model).where(column == user_id)
        return int((await db.execute(q)).scalar() or 0)
    except Exception:
        logger.exception("quota usage query failed for action=%s user=%s", action, user_id)
        # Fail-open on read errors — blocking legitimate writes because of a
        # quota *query* failure is worse than briefly under-counting.
        return 0


async def check_quota(
    db: AsyncSession,
    user: User,
    action: str,
    *,
    raise_on_exceed: bool = True,
) -> QuotaStatus:
    """Resolve current quota status for ``user`` × ``action``.

    Returns the :class:`QuotaStatus` regardless of outcome. When
    ``raise_on_exceed`` is true (the default) and the user has no headroom
    left, raise :class:`QuotaExceededError` so the FastAPI handler can convert
    it to a 429.
    """
    limit = _limit_for(user, action)
    used = await _current_usage(db, user, action)
    remaining = -1 if limit < 0 else max(0, limit - used)
    percent = (used / limit) if limit > 0 else 0.0
    status = QuotaStatus(
        action=action,
        plan=_effective_plan(user),
        limit=limit,
        used=used,
        remaining=remaining,
        percent=percent,
    )
    if raise_on_exceed and status.over_limit:
        raise QuotaExceededError(
            f"Plan quota exceeded for '{action}'",
            action=action,
            details={
                "plan": status.plan,
                "limit": status.limit,
                "used": status.used,
            },
        )
    return status


async def increment_usage(
    db: AsyncSession,
    user: User,
    action: str,
    amount: int = 1,
) -> QuotaStatus:
    """Re-read the usage after a caller persisted a new resource.

    We intentionally re-query rather than maintaining a counter column: the
    authoritative row already exists in the resource table, so a counter row
    can only drift. ``amount`` is accepted for API symmetry (and for the day
    we introduce a counter cache) but is currently unused.
    """
    del amount  # retained for future counter-cache implementation
    return await check_quota(db, user, action, raise_on_exceed=False)


async def emit_warning_if_threshold(
    db: AsyncSession,
    user: User,
    action: str,
    *,
    notifier: Optional[callable] = None,  # type: ignore[valid-type]
) -> Optional[QuotaStatus]:
    """Log (and optionally notify) when usage crosses the 80% mark.

    ``notifier`` is an async callable ``(user, status) -> None`` that sends
    the warning through the preferred channel (email/Slack/in-app). Left
    ``None`` by default so this module has no transitive dependency on the
    notifications stack — routes that want notifications pass one in.
    """
    status = await check_quota(db, user, action, raise_on_exceed=False)
    if not status.near_limit:
        return None
    logger.warning(
        "quota_threshold user=%s action=%s plan=%s used=%s/%s (%.0f%%)",
        user.id, action, status.plan, status.used, status.limit, status.percent * 100,
    )
    if notifier is not None:
        try:
            await notifier(user, status)  # type: ignore[misc]
        except Exception:
            logger.exception("quota notifier failed for user=%s action=%s", user.id, action)
    return status


__all__ = [
    "QuotaStatus",
    "check_quota",
    "increment_usage",
    "emit_warning_if_threshold",
]
