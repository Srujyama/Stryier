"""Signed magic-link tokens for email Approve / Deny.

Used by the email channel (no interactive buttons over SMTP) to let a
recipient click "Approve" or "Deny" without logging into the SPA. The
token is an HMAC over ``escalation_id|action|channel_id|expires_at``
keyed on ``STRYDA_ESCALATION_MAGIC_SECRET`` (falls back to the app
secret when unset — the token window stays short so the fallback is
acceptable for dev).

Token shape
-----------
``<escalation_id>.<action>.<channel_id>.<expires_epoch>.<hex_hmac>``

Tokens are single-use by design: the inbound endpoint looks up the
``EscalationChannelMessage`` and refuses a second ``state="replied"``.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import time
from dataclasses import dataclass

DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60  # 7 days


def _secret() -> bytes:
    secret = (
        os.getenv("STRYDA_ESCALATION_MAGIC_SECRET")
        or os.getenv("APP_SECRET_KEY")
        or "dev-only-magic-secret-do-not-use-in-prod"
    )
    return secret.encode("utf-8")


@dataclass(frozen=True)
class MagicLinkPayload:
    escalation_id: str
    action: str  # "approve" | "deny"
    channel_id: str
    expires_at: int


def make_token(
    *,
    escalation_id: str,
    action: str,
    channel_id: str,
    ttl_seconds: int = DEFAULT_TTL_SECONDS,
) -> str:
    expires_at = int(time.time()) + ttl_seconds
    base = f"{escalation_id}.{action}.{channel_id}.{expires_at}"
    mac = hmac.new(_secret(), base.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{base}.{mac}"


def verify_token(token: str) -> MagicLinkPayload | None:
    """Return the payload on success, ``None`` on any invalidity.

    Explicit-None on failure so a tampered token surfaces as a 404 at
    the route level rather than leaking hints in error messages.
    """
    parts = (token or "").split(".")
    if len(parts) != 5:
        return None
    escalation_id, action, channel_id, expires_s, mac = parts
    if action not in ("approve", "deny"):
        return None
    try:
        expires_at = int(expires_s)
    except ValueError:
        return None
    if expires_at < int(time.time()):
        return None

    base = f"{escalation_id}.{action}.{channel_id}.{expires_at}"
    expected = hmac.new(_secret(), base.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, mac):
        return None
    return MagicLinkPayload(
        escalation_id=escalation_id,
        action=action,
        channel_id=channel_id,
        expires_at=expires_at,
    )
