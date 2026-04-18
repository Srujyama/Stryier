"""Compatibility shim — canonical dispatcher is ``notification_service``.

Kept because ``engine.py`` and ``routes_teams.py`` still import
``from notifications import create_notification``. New code should import
directly from ``notification_service``.
"""

from notification_service import create_notification

__all__ = ["create_notification"]
