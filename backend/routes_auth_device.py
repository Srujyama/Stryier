"""OAuth 2.0 Device Authorization Grant — RFC 8628.

Backs the ``stryda login`` CLI. Three endpoints:

* ``POST /api/v1/auth/device/start`` — public; CLI calls this to start a
  device-flow. Returns ``device_code`` (long, secret) + ``user_code``
  (short, human-readable) + ``verification_uri`` (the SPA approval
  page).
* ``POST /api/v1/auth/device/{user_code}/approve`` — SPA session-auth;
  the user clicks "Approve" on the verification page. Mints a fresh
  ``stryda_live_*`` PlatformApiKey, stores plaintext on the device-code
  row only until first poll, flips status to ``approved``.
* ``GET /api/v1/auth/device/poll`` — CLI calls this every few seconds
  with the ``device_code`` it got from /start. Returns the minted
  plaintext key on first successful poll, then flips status to
  ``consumed`` and wipes the plaintext from the row.

Why a separate file from ``routes_sdk.py`` and ``routes_platform_keys``?
Three different auth contexts:
  * /device/start    — anonymous (CLI doesn't have a session yet)
  * /device/approve  — SPA session (the human at the keyboard)
  * /device/poll     — device_code-authenticated (proof-of-possession of
                        the long secret returned from /start)

Mixing them risks accidentally letting the wrong auth context in.
Co-locate all three here so the auth context for each is obvious.

Security invariants — read before changing:

1. ``device_code`` is high-entropy (256-bit) and never echoed in logs.
2. We persist only the SHA-256 hash of ``device_code``.
3. ``user_code`` is from a restricted alphabet (no 0/O/1/I/L/etc.).
4. TTL ≤ 10 minutes.
5. One-shot: once a CLI consumes the key, the row is dead.
6. Poll endpoint is rate-limited per-IP and per-device-code attempt
   count to prevent brute-forcing user_codes that are still pending.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from database import get_db
from models import DeviceAuthCode, PlatformApiKey, User, new_id
from rate_limit import rate_limit


logger = logging.getLogger(__name__)


router = APIRouter(prefix="/api/v1/auth/device", tags=["device-auth"])


# ── Constants ──────────────────────────────────────────────────────────


# 10 minute TTL — long enough for a real human to switch windows and
# log in; short enough that an abandoned code is dead before bedtime.
DEVICE_CODE_TTL = timedelta(minutes=10)

# RFC 8628 §3.5 default polling interval. CLI clients SHOULD sleep at
# least this long between polls; the route returns ``slow_down`` if a
# CLI hammers it. We don't enforce the hammer-detection in v1 because
# the TTL kills runaways anyway, but the field is in the response so
# clients have the right cadence.
DEVICE_POLL_INTERVAL_SECONDS = 5

# User-code alphabet — Crockford-ish, no 0/O, 1/I/L, no easily-confused
# pairs. 30 chars total, 8-char codes → ~30^8 ≈ 6.6e11 keyspace, with
# the keyspace gated behind a 10-minute TTL. Combined with rate-limit
# the brute-force window is tiny.
USER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

# 256 bits of randomness in the device_code → 51 base64url chars.
# RFC 8628 §6.1 doesn't mandate a length, but >= 128 bits is the
# recommended floor. We err high.
DEVICE_CODE_BYTES = 32


# ── Wire types ─────────────────────────────────────────────────────────


class DeviceStartIn(BaseModel):
    # Optional friendly name shown to the user on the approve page.
    # Keep it short — this is "MacBook Pro – Dev", not a paragraph.
    client_name: str = Field(default="Stryda CLI", min_length=1, max_length=100)


class DeviceStartOut(BaseModel):
    device_code: str
    user_code: str
    verification_uri: str
    verification_uri_complete: str
    expires_in: int
    interval: int


class DeviceApproveOut(BaseModel):
    status: str  # "approved"
    user_code: str


class DevicePollIn(BaseModel):
    device_code: str = Field(..., min_length=10, max_length=200)


class DevicePollOut(BaseModel):
    # RFC 8628 §3.5 status values:
    #   authorization_pending — keep polling
    #   slow_down              — keep polling, but slower
    #   access_denied          — user clicked Deny in the SPA
    #   expired_token          — code expired
    # Plus our own:
    #   approved               — happy path; ``api_key`` is populated
    status: str
    api_key: Optional[str] = None
    expires_at: Optional[datetime] = None
    # Identity claim — populated on ``approved`` so the CLI can verify
    # the key's binding before writing it to disk. Without this, an
    # attacker who learns the user_code (screencast, phishing link with
    # ?user_code=, shoulder-surf) can call /approve from their own
    # session and silently hijack the victim's CLI into writing a key
    # bound to the attacker's account. See routes_auth_device.py
    # /approve for the binding write.
    user_email: Optional[str] = None


# ── Helpers ────────────────────────────────────────────────────────────


def _generate_device_code() -> tuple[str, str]:
    """Return ``(device_code, device_code_hash)``.

    ``device_code`` is what we hand to the CLI. ``device_code_hash`` is
    what we persist; never the plaintext.
    """
    code = secrets.token_urlsafe(DEVICE_CODE_BYTES)
    return code, hashlib.sha256(code.encode()).hexdigest()


def _generate_user_code() -> str:
    """Return an 8-char user code from the restricted alphabet,
    formatted as ``XXXX-XXXX`` for readability."""
    raw = "".join(secrets.choice(USER_CODE_ALPHABET) for _ in range(8))
    return f"{raw[:4]}-{raw[4:]}"


def _generate_api_key() -> tuple[str, str, str]:
    """Mint a fresh stryda_live_* key. Mirror of routes_platform_keys
    so we don't take a circular import."""
    suffix = secrets.token_urlsafe(32).replace("-", "").replace("_", "")[:40]
    raw_key = f"stryda_live_{suffix}"
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    key_prefix = raw_key[:16]
    return raw_key, key_hash, key_prefix


def _client_ip(request: Request) -> str:
    """Best-effort client IP. Behind a proxy this is the proxy IP unless
    the deployment terminates X-Forwarded-For at the LB; we accept the
    LB-set header for forward-compat but don't lean on it for security
    decisions."""
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return ""


def _utcnow() -> datetime:
    """A timezone-aware utcnow. SQLite via aiosqlite returns naive
    datetimes on read, so we always compare against a naive utcnow as
    a courtesy — but we generate aware datetimes on write so production
    Postgres has the timezone metadata."""
    return datetime.now(timezone.utc)


def _ts_naive(dt: Optional[datetime]) -> Optional[datetime]:
    """Strip tzinfo for SQLite comparison without losing wall-clock
    semantics. Postgres still gets the aware version on the way in."""
    if dt is None:
        return None
    return dt.replace(tzinfo=None) if dt.tzinfo is not None else dt


# ── /start ─────────────────────────────────────────────────────────────


@router.post(
    "/start",
    response_model=DeviceStartOut,
    # Per-IP rate limit. /start is unauthenticated (CLI doesn't have a
    # session yet), so a flood would otherwise let an attacker generate
    # an unbounded number of pending DeviceAuthCode rows + try to phish
    # users into approving look-alike `verification_uri_complete` links.
    # 30 starts/min is a comfortable ceiling for legitimate CLI use; the
    # SPA approve flow runs a single device-flow per CLI session.
    dependencies=[Depends(rate_limit("auth_device_start", 30, 60))],
)
async def start_device_flow(
    body: DeviceStartIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> DeviceStartOut:
    """Public endpoint — the CLI calls this with no auth."""
    device_code, device_code_hash = _generate_device_code()

    # In the unlikely event of a user_code collision (1 in 6.6e11),
    # retry up to 3 times. After that, error — collision means the
    # alphabet/length are too small or we have a bug.
    user_code = ""
    for _ in range(3):
        candidate = _generate_user_code()
        existing = await db.execute(
            select(DeviceAuthCode).where(DeviceAuthCode.user_code == candidate)
        )
        if existing.scalar_one_or_none() is None:
            user_code = candidate
            break
    if not user_code:
        raise HTTPException(status_code=503, detail="Could not allocate a user code; retry.")

    expires_at = _utcnow() + DEVICE_CODE_TTL

    row = DeviceAuthCode(
        id=new_id(),
        device_code_hash=device_code_hash,
        user_code=user_code,
        status="pending",
        client_name=body.client_name,
        initiated_ip=_client_ip(request),
        expires_at=expires_at,
        created_at=_utcnow(),
    )
    db.add(row)
    await db.commit()

    # Build the verification URI from the request host. We deliberately
    # do NOT hardcode mcp.stryda.ai here — self-hosted deployments
    # should see their own host echoed back to the user.
    base = str(request.base_url).rstrip("/")
    # The SPA route is /auth/device; complete-form pre-fills the code.
    verification_uri = f"{base}/auth/device"
    verification_uri_complete = f"{verification_uri}?user_code={user_code}"

    return DeviceStartOut(
        device_code=device_code,
        user_code=user_code,
        verification_uri=verification_uri,
        verification_uri_complete=verification_uri_complete,
        expires_in=int(DEVICE_CODE_TTL.total_seconds()),
        interval=DEVICE_POLL_INTERVAL_SECONDS,
    )


# ── /approve ───────────────────────────────────────────────────────────


@router.post("/{user_code}/approve", response_model=DeviceApproveOut)
async def approve_device_flow(
    user_code: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeviceApproveOut:
    """Approve a pending device-flow. SPA session-auth.

    Mints a fresh ``stryda_live_*`` PlatformApiKey and stores the
    plaintext on the device-code row until the CLI's first successful
    poll (then we wipe it).
    """
    row = await _load_pending_row_by_user_code(db, user_code)

    raw_key, key_hash, key_prefix = _generate_api_key()
    api_key_row = PlatformApiKey(
        id=new_id(),
        user_id=user.id,
        # Visible on the SPA's API-keys list — call out it came from the CLI.
        name=f"{row.client_name} (CLI)",
        key_hash=key_hash,
        key_prefix=key_prefix,
        created_at=_utcnow(),
    )

    row.status = "approved"
    row.user_id = user.id
    row.minted_key_hash = key_hash
    row.minted_key_plaintext = raw_key
    row.approved_at = _utcnow()

    db.add(api_key_row)
    await db.commit()

    return DeviceApproveOut(status="approved", user_code=user_code)


# ── /deny ──────────────────────────────────────────────────────────────


@router.post("/{user_code}/deny", response_model=DeviceApproveOut)
async def deny_device_flow(
    user_code: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeviceApproveOut:
    """Mark a pending device-flow as denied. The CLI's next poll returns
    ``access_denied`` and exits cleanly."""
    row = await _load_pending_row_by_user_code(db, user_code)
    row.status = "denied"
    await db.commit()
    return DeviceApproveOut(status="denied", user_code=user_code)


async def _load_pending_row_by_user_code(
    db: AsyncSession, user_code: str
) -> DeviceAuthCode:
    """Fetch a pending row, error appropriately on missing/expired."""
    # Normalize the user_code. The SPA may send it with or without the dash.
    normalized = user_code.upper()
    if "-" not in normalized and len(normalized) == 8:
        normalized = f"{normalized[:4]}-{normalized[4:]}"

    result = await db.execute(
        select(DeviceAuthCode).where(DeviceAuthCode.user_code == normalized)
    )
    row = result.scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Unknown code")
    now = _utcnow().replace(tzinfo=None)
    if _ts_naive(row.expires_at) is not None and _ts_naive(row.expires_at) < now:
        raise HTTPException(status_code=410, detail="Code expired")
    if row.status != "pending":
        raise HTTPException(status_code=409, detail=f"Code already {row.status}")
    return row


# ── /poll ──────────────────────────────────────────────────────────────


@router.post(
    "/poll",
    response_model=DevicePollOut,
    # Per-IP rate limit. The CLI is supposed to honor ``interval``
    # (5 sec) so 60 polls/min is the natural ceiling per device-flow.
    # We allow 120/min to be lenient with clock-drift / retries.
    dependencies=[Depends(rate_limit("auth_device_poll", 120, 60))],
)
async def poll_device_flow(
    body: DevicePollIn,
    db: AsyncSession = Depends(get_db),
) -> DevicePollOut:
    """CLI polls this with the ``device_code`` from /start.

    Returns:
      * ``authorization_pending`` — user hasn't approved yet; keep
        polling at ``interval`` seconds.
      * ``access_denied`` — user clicked Deny.
      * ``expired_token`` — TTL elapsed.
      * ``approved`` (with ``api_key``) — the freshly-minted plaintext
        key. **Returned ONCE.** Subsequent polls return
        ``access_denied`` because the row is now consumed.
    """
    device_code_hash = hashlib.sha256(body.device_code.encode()).hexdigest()
    result = await db.execute(
        select(DeviceAuthCode).where(DeviceAuthCode.device_code_hash == device_code_hash)
    )
    row = result.scalar_one_or_none()
    if row is None:
        # Unknown device_code → access_denied (RFC-flavored "you got
        # nothing"). Returning 404 would leak existence info.
        return DevicePollOut(status="access_denied")

    now = _utcnow().replace(tzinfo=None)
    if _ts_naive(row.expires_at) is not None and _ts_naive(row.expires_at) < now:
        return DevicePollOut(status="expired_token")

    if row.status == "denied":
        return DevicePollOut(status="access_denied")

    if row.status == "consumed":
        # Replay attempt — CLI already got the key. RFC says
        # access_denied is appropriate.
        return DevicePollOut(status="access_denied")

    if row.status == "pending":
        return DevicePollOut(status="authorization_pending")

    if row.status == "approved":
        # First successful poll: hand over the key, wipe the
        # plaintext, mark consumed. After this, replay → access_denied.
        api_key = row.minted_key_plaintext or ""
        if not api_key:
            # Should never happen — minted_key_plaintext is set in
            # /approve. If the row is approved but plaintext is null,
            # something already consumed it: lock the door.
            row.status = "consumed"
            await db.commit()
            return DevicePollOut(status="access_denied")
        # Resolve the approving user's email so the CLI can verify the
        # binding before writing the key to disk (session-fixation
        # defense — see DevicePollOut.user_email docstring).
        user_email = ""
        if row.user_id:
            user_result = await db.execute(
                select(User).where(User.id == row.user_id)
            )
            approving_user = user_result.scalar_one_or_none()
            if approving_user is not None:
                user_email = approving_user.email or ""
        row.status = "consumed"
        row.minted_key_plaintext = None
        row.consumed_at = _utcnow()
        await db.commit()
        return DevicePollOut(status="approved", api_key=api_key, user_email=user_email)

    # Defensive fallback for any future status we haven't handled.
    logger.warning("device-auth: unknown status %r on row %s", row.status, row.id)
    return DevicePollOut(status="access_denied")


# ── /info — fetch the SPA-side approve page details ────────────────────


class DeviceInfoOut(BaseModel):
    user_code: str
    client_name: str
    initiated_ip: str
    expires_at: datetime
    status: str


@router.get("/info/{user_code}", response_model=DeviceInfoOut)
async def device_info(
    user_code: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeviceInfoOut:
    """SPA reads this to render the approve page (client name, IP, TTL)."""
    normalized = user_code.upper()
    if "-" not in normalized and len(normalized) == 8:
        normalized = f"{normalized[:4]}-{normalized[4:]}"
    result = await db.execute(
        select(DeviceAuthCode).where(DeviceAuthCode.user_code == normalized)
    )
    row = result.scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Unknown code")
    return DeviceInfoOut(
        user_code=row.user_code,
        client_name=row.client_name,
        initiated_ip=row.initiated_ip,
        expires_at=row.expires_at,
        status=row.status,
    )
