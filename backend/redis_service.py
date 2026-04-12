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
