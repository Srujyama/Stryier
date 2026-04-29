"""Auth module — verifies Firebase ID tokens and resolves local User records.

Uses firebase-admin SDK for cryptographic signature verification in production.
Falls back to lightweight JWT decoding if firebase-admin is not installed
(local development only — blocked in production).
"""

import json
import base64
import hashlib
import hmac
import logging
import os
import secrets
import time
from fastapi import Depends, HTTPException, status, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User

logger = logging.getLogger(__name__)

FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "stryda-f9569")

# Single source of truth for "are we running in production?" — config.py already
# checks AWS_EXECUTION_ENV / EC2_INSTANCE_ID / FLY_APP_NAME / RAILWAY / RENDER /
# PRODUCTION. Duplicating that list here meant prod detection drifted between
# files and firebase-admin was silently booting with anonymous credentials on
# AWS Fargate (AWS_EXECUTION_ENV was missing from the local check).
from config import IS_PRODUCTION as _is_production

# Try to use firebase-admin for real token verification.
# On Fly.io (or any non-GCP host) we must supply a service account credential
# OR use the certificate-fetch approach which only needs the project ID.
# If GOOGLE_APPLICATION_CREDENTIALS is set, firebase-admin uses it automatically.
# Otherwise we initialize with just the project ID — token signature verification
# still works (it fetches Google's public certs via HTTPS), but check_revoked
# will NOT work without ADC (it needs the Auth REST API with service account auth).
_firebase_app = None
_HAS_FIREBASE_ADMIN = False
_has_service_account = bool(os.getenv("GOOGLE_APPLICATION_CREDENTIALS"))

try:
    import firebase_admin
    from firebase_admin import credentials as fb_credentials, auth as firebase_auth
    import google.auth.credentials as _google_auth_credentials

    # When no service account is configured, firebase-admin's default
    # ApplicationDefault credential lazily calls google.auth.default() the
    # first time the Auth client is built — which raises
    # DefaultCredentialsError on any host without ADC (e.g. our EC2 box).
    # Supply an anonymous credential so init/verify never touches ADC;
    # verify_id_token only needs Google's public x509 certs over HTTPS.
    class _AnonymousFirebaseCredential(fb_credentials.Base):
        def get_credential(self):
            return _google_auth_credentials.AnonymousCredentials()

    if not firebase_admin._apps:
        # If a service account JSON path or JSON string is available, use it
        sa_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "")
        sa_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "")

        if sa_json:
            # Parse JSON directly instead of writing to a tempfile —
            # tempfile leaked the service account to disk and was never cleaned up.
            try:
                cred = fb_credentials.Certificate(json.loads(sa_json))
            except json.JSONDecodeError as e:
                raise RuntimeError(f"FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON: {e}")
            _firebase_app = firebase_admin.initialize_app(cred)
            _has_service_account = True
        elif sa_path:
            cred = fb_credentials.Certificate(sa_path)
            _firebase_app = firebase_admin.initialize_app(cred)
            _has_service_account = True
        else:
            # No service account. In production this is a revocation bypass
            # since check_revoked can't reach the Auth REST API without SA
            # creds; a leaked/revoked token stays valid until natural expiry.
            # We log LOUD but do not refuse to boot — bricking the whole
            # platform on an ops-config gap is the wrong trade-off. Set
            # STRYDA_REQUIRE_FIREBASE_SA=1 to flip this back to a hard fail
            # once the SA is in place on the deploy target.
            require_sa = os.getenv("STRYDA_REQUIRE_FIREBASE_SA", "").strip() in ("1", "true", "yes")
            if _is_production and require_sa:
                raise RuntimeError(
                    "Firebase service account is required in production. Set "
                    "FIREBASE_SERVICE_ACCOUNT_JSON (JSON string) or "
                    "GOOGLE_APPLICATION_CREDENTIALS (path) so check_revoked "
                    "can validate revoked/disabled tokens."
                )
            # Production without SA: signature verification via Google's
            # public x509 certs still works over HTTPS; only check_revoked
            # is unavailable. Dev path is identical.
            _firebase_app = firebase_admin.initialize_app(
                credential=_AnonymousFirebaseCredential(),
                options={"projectId": FIREBASE_PROJECT_ID},
            )
            if _is_production:
                logger.error(
                    "firebase-admin initialized WITHOUT service account in "
                    "PRODUCTION — revoked/disabled tokens will remain valid "
                    "until natural expiry. Set FIREBASE_SERVICE_ACCOUNT_JSON "
                    "to close this window; set STRYDA_REQUIRE_FIREBASE_SA=1 "
                    "to refuse boot on future misconfigs."
                )
            else:
                logger.warning(
                    "firebase-admin initialized without service account "
                    "(dev) — check_revoked disabled."
                )
    else:
        _firebase_app = firebase_admin.get_app()

    _HAS_FIREBASE_ADMIN = True
except ImportError:
    if _is_production:
        raise RuntimeError(
            "firebase-admin is required in production for secure token verification. "
            "Install it with: pip install firebase-admin"
        )
    logger.warning(
        "firebase-admin not installed — using insecure JWT decode for development only."
    )


def verify_firebase_token_sync(token: str) -> dict:
    """Verify a Firebase ID token and extract claims.

    When firebase-admin is installed, uses its cryptographic signature check
    via Google's public certs. check_revoked is only enabled when a service
    account is configured. In dev without firebase-admin we fall back to a
    structural JWT decode that validates audience and expiry.

    Error messages are deliberately generic so the bearer is never echoed
    back to the caller in a 401 body. The detailed underlying error is
    logged server-side at WARNING for ops debugging.
    """
    if _HAS_FIREBASE_ADMIN:
        try:
            verified = firebase_auth.verify_id_token(
                token, check_revoked=_has_service_account
            )
        except Exception as e:
            # Never reflect the token (or anything derived from it) back to
            # the caller. The original error message from firebase-admin
            # includes the input bearer in its repr — that leaks the
            # credential into log aggregators, error trackers, and any
            # proxy that records 4xx response bodies.
            logger.warning("firebase token verification failed: %s", e)
            raise ValueError("Invalid authentication credentials")
        return {
            "uid": verified.get("uid", ""),
            "email": verified.get("email"),
            "name": verified.get("name", ""),
            "is_anonymous": verified.get("firebase", {}).get("sign_in_provider") == "anonymous"
            or not verified.get("email"),
        }

    if _is_production:
        # firebase-admin not installed — signature verification unavailable.
        raise ValueError(
            "Cryptographic token verification is unavailable in production."
        )

    # ── Dev fallback: structural JWT decode only ──
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Invalid authentication credentials")
        payload = parts[1] + "=" * (4 - len(parts[1]) % 4)
        decoded = json.loads(base64.urlsafe_b64decode(payload))
    except ValueError:
        raise
    except Exception as e:
        logger.warning("dev-fallback token decode failed: %s", e)
        raise ValueError("Invalid authentication credentials")

    if decoded.get("aud") != FIREBASE_PROJECT_ID:
        raise ValueError("Invalid authentication credentials")
    exp = decoded.get("exp", 0)
    if exp and exp < time.time():
        raise ValueError("Token expired")

    return {
        "uid": decoded.get("user_id") or decoded.get("sub", ""),
        "email": decoded.get("email"),
        "name": decoded.get("name", ""),
        "is_anonymous": decoded.get("provider_id") == "anonymous" or not decoded.get("email"),
    }


def get_token_from_request(request: Request) -> str:
    """Extract Bearer token from Authorization header."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Authorization header")
    return auth_header[7:]


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    """Verify Firebase token and return the local User record."""
    token = get_token_from_request(request)

    try:
        claims = verify_firebase_token_sync(token)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e))

    uid = claims["uid"]
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No user ID in token")

    result = await db.execute(select(User).where(User.id == uid))
    user = result.scalar_one_or_none()

    if not user:
        from datetime import datetime as dt_cls, timezone as tz_mod, timedelta
        is_anon = claims.get("is_anonymous", False)
        # Anonymous users get a synthetic per-UID email. We use the FULL uid
        # (not a truncated prefix) — a previous version used uid[:8] which gave
        # a birthday-collision probability of ~50% at only ~77K anonymous
        # users, and the email collision path below would then return the
        # first user's record to the second user (account takeover).
        email = claims.get("email") or f"anon-{uid}@stryda.app"
        # Account-takeover guard: if a user with this email already exists but
        # is bound to a DIFFERENT Firebase UID, REFUSE the login. Returning the
        # existing user's record to a fresh UID let an attacker who could mint
        # any Firebase token for an email (multiple providers, anon prefix
        # collision, etc.) hijack the original account. Email uniqueness is
        # enforced by the DB; we just have to refuse to fall back to it here.
        existing_by_email = await db.execute(select(User).where(User.email == email))
        existing_email_user = existing_by_email.scalar_one_or_none()
        if existing_email_user and existing_email_user.id != uid:
            logger.warning(
                "Auth blocked: token uid=%s tried to claim email=%s already bound to uid=%s",
                uid, email, existing_email_user.id,
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email already linked to a different account",
            )
        try:
            user = User(
                id=uid,
                email=email,
                hashed_password="firebase-managed",
                name=claims.get("name") or "User",
                trial_ends_at=None if is_anon else (dt_cls.now(tz_mod.utc) + timedelta(days=14)),
            )
            db.add(user)
            await db.commit()
            await db.refresh(user)
        except Exception:
            await db.rollback()
            # Race: another concurrent request just created this user. Re-read
            # by UID — and ONLY by UID. Falling back to email here was the
            # account-takeover bug; we will not silently hand the caller a
            # different account just because the insert failed.
            result2 = await db.execute(select(User).where(User.id == uid))
            user = result2.scalar_one_or_none()
            if not user:
                raise HTTPException(status_code=500, detail="Failed to create user")

        # Track signup in PostHog — analytics is best-effort; don't block signup
        # on a telemetry hiccup, but do surface it so outages are visible in logs.
        try:
            from analytics import track, identify
            identify(user.id, {"email": user.email, "name": user.name, "is_guest": is_anon})
            track(user.id, "user_signed_up", {"is_guest": is_anon, "email": user.email})
        except Exception:
            logger.warning("PostHog signup tracking failed", exc_info=True)

        # Seed per-user default scopes and policy templates so the Scopes /
        # Policies sidebar pages aren't empty for a brand-new user. Idempotent
        # and best-effort — never blocks signup.
        try:
            from user_defaults import ensure_user_defaults
            await ensure_user_defaults(db, user)
        except Exception:
            logger.warning("User defaults seed failed for %s", user.id, exc_info=True)

    return user


async def get_optional_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Try to get user from token, return None if no auth header."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None
    try:
        return await get_current_user(request, db)
    except HTTPException:
        return None


def generate_api_key() -> tuple[str, str]:
    """Generate an API key pair: (raw_key, key_hash).
    
    Returns the raw key to show to the user once, and the hash to store in DB.
    """
    raw = f"stryda_live_{secrets.token_urlsafe(32)}"
    key_hash = hashlib.sha256(raw.encode()).hexdigest()
    return raw, key_hash


def verify_api_key(raw_key: str, key_hash: str) -> bool:
    """Verify a raw API key against its stored hash."""
    return hmac.compare_digest(
        hashlib.sha256(raw_key.encode()).hexdigest(),
        key_hash,
    )


async def get_user_from_api_key(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Authenticate via API key (stryda_live_...) in Authorization header."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer stryda_live_"):
        return None

    raw_key = auth_header[7:]
    # Hash once and look up by indexed hash column — O(1) instead of scanning
    # every row. verify_api_key's compare_digest still prevents timing attacks
    # on the lookup itself because SHA-256 hash of the raw key is deterministic.
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()

    from models import PlatformApiKey
    from datetime import datetime, timezone

    result = await db.execute(
        select(PlatformApiKey).where(PlatformApiKey.key_hash == key_hash)
    )
    api_key = result.scalar_one_or_none()
    if api_key is None:
        return None

    api_key.last_used_at = datetime.now(timezone.utc)
    await db.commit()

    user_result = await db.execute(select(User).where(User.id == api_key.user_id))
    return user_result.scalar_one_or_none()


async def get_user_from_mcp_token(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Authenticate via MCP client token (``stryda_<body>``, NOT
    ``stryda_live_<body>``).

    MCP tokens authenticate the JSON-RPC transport at /api/mcp via
    ``mcp_auth.resolve_token`` (Argon2id-hashed, prefix-indexed). Adding
    them as a third auth path here lets the same token also reach the
    dashboard HTTP routes (/api/governance/ledger, /api/governance/ledger/
    {id}/attestation, etc.) — without this, an MCP-only customer cannot
    read their own ledger via HTTP at all (PLAN follow-up after the
    2026-04-25 production smoke test surfaced the gap).

    Discrimination from the SDK key path is by prefix: SDK keys are
    ``stryda_live_*`` (handled in ``get_user_from_api_key``); everything
    else with a ``stryda_`` prefix routes here.
    """
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer stryda_"):
        return None
    # Don't double-handle SDK keys — those have their own dedicated path
    # with hashed-equality lookup, not Argon2id.
    if auth_header.startswith("Bearer stryda_live_"):
        return None

    plaintext = auth_header[7:]

    # Local import — same pattern as the SDK key path. Avoids pulling
    # the MCP auth module into auth.py at module-load time.
    from mcp_auth import resolve_token

    try:
        token_row = await resolve_token(db, plaintext)
    except Exception:  # noqa: BLE001 — never 500 on a malformed bearer
        logger.warning("mcp_auth.resolve_token raised; treating as missing")
        return None

    if token_row is None:
        return None

    user_result = await db.execute(select(User).where(User.id == token_row.user_id))
    return user_result.scalar_one_or_none()


async def get_current_user_or_api_key(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    """Authenticate via Firebase token OR SDK API key OR MCP client token.

    Order of attempts (most-specific prefix first to avoid false routing):

      1. SDK API key (``Bearer stryda_live_*``) — hashed-equality lookup
         against ``PlatformApiKey``.
      2. MCP client token (``Bearer stryda_<body>`` excluding the
         ``live_`` infix) — Argon2id verify against ``MCPClientToken``,
         resolves to the owning user.
      3. Firebase ID token — anything else.
    """
    # 1. SDK API key
    user = await get_user_from_api_key(request, db)
    if user:
        return user
    # 2. MCP client token
    user = await get_user_from_mcp_token(request, db)
    if user:
        return user
    # 3. Firebase token
    return await get_current_user(request, db)
