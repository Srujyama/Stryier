"""PostHog analytics — server-side event tracking."""

import logging
from config import POSTHOG_API_KEY, POSTHOG_HOST

logger = logging.getLogger(__name__)

_posthog = None


def _get_client():
    global _posthog
    if _posthog is not None:
        return _posthog
    if not POSTHOG_API_KEY:
        return None
    try:
        import posthog
        posthog.project_api_key = POSTHOG_API_KEY
        posthog.host = POSTHOG_HOST
        _posthog = posthog
        return _posthog
    except Exception as e:
        logger.debug(f"PostHog init failed: {e}")
        return None


def track(user_id: str, event: str, properties: dict | None = None):
    """Track a server-side event. Non-blocking, non-fatal."""
    ph = _get_client()
    if not ph:
        return
    try:
        ph.capture(distinct_id=user_id, event=event, properties=properties or {})
    except Exception:
        pass


def identify(user_id: str, properties: dict | None = None):
    """Identify a user with properties. Non-blocking, non-fatal."""
    ph = _get_client()
    if not ph:
        return
    try:
        ph.identify(distinct_id=user_id, properties=properties or {})
    except Exception:
        pass
