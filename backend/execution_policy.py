"""Execution policy enforcement for workflow governance.

Provides rate limiting, retry policies, and execution timeouts.
"""

import asyncio
import logging
import time
from collections import defaultdict
from fastapi import HTTPException

from redis_service import get_redis

logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────────────────────
# Rate Limiting
# ─────────────────────────────────────────────────────────────────────────────
#
# Prefer Redis for a real cluster-wide counter. The in-memory bucket is kept
# as a last-resort fallback for local development (no Redis configured) and
# for when Upstash is temporarily unreachable — in multi-worker production
# deployments without Redis the limit will be effectively ``limit × workers``,
# which is called out loudly in the admin dashboard.

# {workflow_id: [timestamp, timestamp, ...]}
_rate_limit_buckets: dict[str, list[float]] = defaultdict(list)


def _local_check(wf_id: str, limit: int) -> bool:
    """Fallback in-process sliding window. Returns True if allowed."""
    now = time.monotonic()
    window_start = now - 60.0
    bucket = _rate_limit_buckets[wf_id]
    bucket[:] = [ts for ts in bucket if ts > window_start]
    if len(bucket) >= limit:
        return False
    bucket.append(now)
    return True


async def enforce_rate_limit(workflow) -> None:
    """Check if the workflow has exceeded its per-minute rate limit.

    Raises HTTP 429 if the limit is exceeded. This is an async function
    because the Redis path is async; existing callers that ``await`` it are
    unchanged, the old synchronous path was safe to promote.
    """
    limit = getattr(workflow, "rate_limit_per_minute", 0)
    if not limit or limit <= 0:
        return

    wf_id = workflow.id

    allowed = True
    if get_redis() is not None:
        try:
            # Use the shared sliding-window counter — survives restarts and
            # distributes across workers/instances.
            from redis_service import rate_limit as redis_rate_limit
            allowed = await redis_rate_limit(f"wf:{wf_id}", limit=limit, window=60)
        except Exception:
            logger.warning(
                "Redis rate-limit check failed for workflow %s — falling back to in-process",
                wf_id, exc_info=True,
            )
            allowed = _local_check(wf_id, limit)
    else:
        allowed = _local_check(wf_id, limit)

    if not allowed:
        logger.warning("Rate limit exceeded for workflow %s (limit=%d/min)", wf_id, limit)
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded: {limit} executions per minute. Try again shortly.",
        )


# ─────────────────────────────────────────────────────────────────────────────
# Retry Policy
# ─────────────────────────────────────────────────────────────────────────────

async def apply_retry_policy(func, retry_policy: dict):
    """Execute an async callable with retry logic.

    Args:
        func: An async callable (no arguments) to execute.
        retry_policy: Dict with keys:
            - max_retries (int): Maximum number of retry attempts (default 0).
            - backoff_type (str): "exponential" or "linear" (default "exponential").
            - initial_delay_ms (int): Initial delay in milliseconds (default 1000).

    Returns:
        The return value of func on success.

    Raises:
        The last exception if all retries are exhausted.
    """
    max_retries = retry_policy.get("max_retries", 0)
    backoff_type = retry_policy.get("backoff_type", "exponential")
    initial_delay_ms = retry_policy.get("initial_delay_ms", 1000)

    last_exception = None
    for attempt in range(max_retries + 1):
        try:
            return await func()
        except Exception as e:
            last_exception = e
            if attempt >= max_retries:
                break
            # Calculate delay
            if backoff_type == "linear":
                delay_ms = initial_delay_ms * (attempt + 1)
            else:  # exponential
                delay_ms = initial_delay_ms * (2 ** attempt)
            # Cap at 30 seconds
            delay_s = min(delay_ms / 1000.0, 30.0)
            logger.info(
                f"Retry {attempt + 1}/{max_retries} after {delay_s:.1f}s "
                f"(error: {e})"
            )
            await asyncio.sleep(delay_s)

    raise last_exception


# ─────────────────────────────────────────────────────────────────────────────
# Execution Timeout
# ─────────────────────────────────────────────────────────────────────────────

async def apply_timeout(func, timeout_seconds: int):
    """Wrap an async callable with a timeout.

    Args:
        func: An async callable (no arguments) to execute.
        timeout_seconds: Maximum seconds to wait. 0 or negative means no timeout.

    Returns:
        The return value of func on success.

    Raises:
        HTTPException 408 if the timeout is exceeded.
    """
    if timeout_seconds <= 0:
        return await func()

    try:
        return await asyncio.wait_for(func(), timeout=timeout_seconds)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=408,
            detail=f"Workflow execution timed out after {timeout_seconds} seconds.",
        )
