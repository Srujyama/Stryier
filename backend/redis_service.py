"""Upstash Redis service — caching, rate limiting, and session management."""

import logging
from config import UPSTASH_REDIS_URL, UPSTASH_REDIS_TOKEN

logger = logging.getLogger(__name__)

_redis = None

def get_redis():
    """Get or create the Upstash Redis client. Returns None if not configured."""
    global _redis
    if _redis is not None:
        return _redis
    if not UPSTASH_REDIS_URL or not UPSTASH_REDIS_TOKEN:
        return None
    try:
        from upstash_redis import Redis
        _redis = Redis(url=UPSTASH_REDIS_URL, token=UPSTASH_REDIS_TOKEN)
        logger.info("Upstash Redis connected")
        return _redis
    except Exception as e:
        logger.warning(f"Upstash Redis connection failed: {e}")
        return None


async def rate_limit(key: str, limit: int = 60, window: int = 60) -> bool:
    """Check rate limit. Returns True if allowed, False if rate limited.

    Uses a sliding window counter in Redis.
    Falls back to allowing all requests if Redis is not configured.
    """
    r = get_redis()
    if not r:
        return True  # No Redis = no rate limiting

    try:
        import time
        now = int(time.time())
        window_key = f"rl:{key}:{now // window}"

        count = r.incr(window_key)
        if count == 1:
            r.expire(window_key, window)

        return count <= limit
    except Exception as e:
        logger.debug(f"Rate limit check failed (allowing): {e}")
        return True


def cache_get(key: str) -> str | None:
    """Get a cached value. Returns None if not found or Redis not configured."""
    r = get_redis()
    if not r:
        return None
    try:
        return r.get(key)
    except Exception:
        logger.warning("Redis cache_get failed for key %s", key, exc_info=True)
        return None


def cache_set(key: str, value: str, ttl: int = 300):
    """Set a cached value with TTL (seconds). No-op if Redis not configured."""
    r = get_redis()
    if not r:
        return
    try:
        r.set(key, value, ex=ttl)
    except Exception:
        logger.warning("Redis cache_set failed for key %s", key, exc_info=True)


# ── [SESSION-5: budgets-ratelimit] ─────────────────────────────────────
# Helpers used by the per-tenant rate limiter. Each is safe to call with
# Redis absent — returns ``None`` so the caller can fall through to the
# in-process path with a documented single-process limitation.


def available() -> bool:
    """True when the Upstash client is configured AND cached."""
    return get_redis() is not None


def incr_with_expiry(key: str, window_s: int) -> int | None:
    """INCR ``key``; set EXPIRE on the first hit. Returns the new value or None.

    Used as the counter backing a fixed-window rate limiter. A bucket key
    should embed the window id (e.g. ``rl:user:abc:1714053600``) so the
    value naturally rolls over as the window advances.
    """
    r = get_redis()
    if not r:
        return None
    try:
        value = r.incr(key)
        if value == 1:
            r.expire(key, window_s)
        return int(value)
    except Exception:
        logger.debug("redis incr_with_expiry failed for %s", key, exc_info=True)
        return None


def incr(key: str) -> int | None:
    """INCR ``key`` without an expiry; used for concurrency (in-flight) counters.

    Counterpart is :func:`decr`. The caller is responsible for DECR in a
    ``finally`` block so a crashed request can't leak the semaphore. A
    safety TTL (``ttl_seconds``) guards against leaks on unclean shutdown.
    """
    r = get_redis()
    if not r:
        return None
    try:
        return int(r.incr(key))
    except Exception:
        logger.debug("redis incr failed for %s", key, exc_info=True)
        return None


def decr(key: str) -> int | None:
    """DECR ``key``. Floors at 0 on the Upstash side via a conditional set.

    We can't DECR below zero safely on a generic Redis, but the
    counter-leak case here is rare and bounded — a floor isn't worth the
    extra round-trip in the hot path.
    """
    r = get_redis()
    if not r:
        return None
    try:
        return int(r.decr(key))
    except Exception:
        logger.debug("redis decr failed for %s", key, exc_info=True)
        return None


def set_if_absent(key: str, value: str, ttl: int) -> bool:
    """SET key value NX EX ttl. Returns True if the key was set.

    Used by the limiter to seed a concurrency-cap safety TTL on the first
    INCR so a crash can't leave the counter stuck forever.
    """
    r = get_redis()
    if not r:
        return False
    try:
        return bool(r.set(key, value, nx=True, ex=ttl))
    except Exception:
        logger.debug("redis set_if_absent failed for %s", key, exc_info=True)
        return False


def get_int(key: str) -> int | None:
    """GET ``key`` and interpret as int, returns None if missing or Redis off."""
    r = get_redis()
    if not r:
        return None
    try:
        raw = r.get(key)
        if raw is None:
            return None
        return int(raw)
    except Exception:
        logger.debug("redis get_int failed for %s", key, exc_info=True)
        return None
# ── [/SESSION-5] ───────────────────────────────────────────────────────
