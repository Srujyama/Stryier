"""Legacy credential-brokering surface — NOT part of the MCP governance plane.

Kept only for the workflow retrofit path at /connections/setup. The
MCP-native flow never touches these modules. Do not import from here
into anything under backend/mcp/.

Credential validators — probe each platform's API to confirm a user-supplied
token actually works before we store it.

Each validator returns a ``ValidationResult`` so the connect handler can reject
bogus credentials with a clear message instead of silently accepting them.

All validators are best-effort defensive: network timeouts, 5xx from the
upstream, or malformed responses are treated as non-fatal warnings (the
connection proceeds with a warning) rather than hard rejections, so a
transient outage at Zapier doesn't block a legitimate user. Only explicit
401/403 responses (or clearly-missing credentials) cause rejection.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

VALIDATE_TIMEOUT = 10.0


@dataclass
class ValidationResult:
    ok: bool
    # Non-empty if the provider said the credential is wrong. Surfaces as the
    # 400 error body in the connect handler.
    error: str = ""
    # Informational metadata harvested from the validation call (account
    # email, workspace id, etc.) — stored on the connection config for later
    # debugging. Never contains the token itself.
    metadata: dict | None = None
    # True if we couldn't reach the provider at all. The connect handler
    # stores the credential but marks the connection degraded so the user
    # knows discovery may fail.
    provider_unreachable: bool = False


# ── Zapier ──────────────────────────────────────────────────────────────────


async def validate_zapier(access_token: str, config: dict) -> ValidationResult:
    """Probe the Zapier REST API v2 with the supplied token.

    Zapier personal API keys are issued at zapier.com/app/developer/api-keys
    (not an OAuth token — it's a bearer the user pastes in). We validate by
    listing one Zap.
    """
    if not access_token:
        return ValidationResult(
            ok=False,
            error="Zapier API key is required. Create one at zapier.com/app/developer/api-keys and paste it here.",
        )
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                "https://api.zapier.com/v2/zaps",
                headers={"Authorization": f"Bearer {access_token}"},
                params={"limit": 1},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Zapier validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)

    if resp.status_code in (401, 403):
        return ValidationResult(
            ok=False,
            error="Zapier rejected the API key. Double-check it at zapier.com/app/developer/api-keys.",
        )
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(
            ok=False,
            error=f"Zapier returned {resp.status_code}. Is this the correct key type? Use a personal API key, not an OAuth token.",
        )
    return ValidationResult(ok=True, metadata={"zapier_reachable": True})


# ── Make ────────────────────────────────────────────────────────────────────


async def validate_make(access_token: str, config: dict) -> ValidationResult:
    """Probe the Make API with a zone-scoped URL.

    Make uses ``Authorization: Token <token>`` (NOT Bearer), per
    developers.make.com. Zone is us1 / eu1 / eu2 — users paste this along
    with the token.
    """
    if not access_token:
        return ValidationResult(
            ok=False,
            error="Make API token is required. Create one in Make under Profile → API.",
        )
    zone = (config or {}).get("zone") or "us1"
    if zone not in ("us1", "us2", "eu1", "eu2"):
        return ValidationResult(
            ok=False,
            error=f"Unknown Make zone '{zone}'. Use us1, us2, eu1, or eu2 (it's in your Make dashboard URL).",
        )
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                f"https://{zone}.make.com/api/v2/users/me",
                headers={"Authorization": f"Token {access_token}"},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Make validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)

    if resp.status_code in (401, 403):
        return ValidationResult(
            ok=False,
            error=f"Make rejected the API token on zone {zone}. Check the token and that the zone matches your account.",
        )
    if resp.status_code == 404:
        # /users/me may not exist on every zone; try /scenarios as a softer
        # probe before giving up.
        try:
            async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
                fallback = await client.get(
                    f"https://{zone}.make.com/api/v2/scenarios",
                    headers={"Authorization": f"Token {access_token}"},
                    params={"pg[limit]": 1},
                )
            if fallback.status_code in (401, 403):
                return ValidationResult(
                    ok=False,
                    error=f"Make rejected the API token on zone {zone}.",
                )
            if fallback.status_code >= 500:
                return ValidationResult(ok=True, provider_unreachable=True)
            if fallback.status_code >= 400:
                return ValidationResult(
                    ok=False,
                    error=f"Make returned {fallback.status_code} on zone {zone}. Check the zone.",
                )
            return ValidationResult(ok=True, metadata={"zone": zone})
        except (httpx.TimeoutException, httpx.TransportError):
            return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(
            ok=False,
            error=f"Make returned {resp.status_code} on zone {zone}.",
        )

    account_meta: dict = {"zone": zone}
    try:
        data = resp.json()
        user = data.get("user") if isinstance(data, dict) else None
        if isinstance(user, dict):
            account_meta["email"] = user.get("email")
            account_meta["user_id"] = user.get("id")
    except ValueError:
        pass
    return ValidationResult(ok=True, metadata=account_meta)


# ── n8n ─────────────────────────────────────────────────────────────────────


async def validate_n8n(access_token: str, config: dict) -> ValidationResult:
    """Probe an n8n instance (self-hosted or Cloud).

    n8n uses ``X-N8N-API-KEY`` and requires the caller to know the instance's
    base URL — there's no central n8n.io API. We list one workflow to prove
    the key + URL pair.
    """
    if not access_token:
        return ValidationResult(
            ok=False,
            error="n8n API key is required. Create one in n8n under Settings → n8n API.",
        )
    base_url = ((config or {}).get("base_url") or (config or {}).get("instance_url") or "").rstrip("/")
    if not base_url:
        return ValidationResult(
            ok=False,
            error="n8n instance URL is required (e.g. https://acme.app.n8n.cloud or http://n8n.internal:5678).",
        )
    if not (base_url.startswith("http://") or base_url.startswith("https://")):
        return ValidationResult(
            ok=False,
            error="n8n instance URL must start with http:// or https://.",
        )
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                f"{base_url}/api/v1/workflows",
                headers={"X-N8N-API-KEY": access_token},
                params={"limit": 1},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("n8n validation unreachable at %s: %s", base_url, e)
        return ValidationResult(
            ok=False,
            error=f"Could not reach n8n at {base_url}. Check the URL is correct and reachable from the internet.",
        )

    if resp.status_code in (401, 403):
        return ValidationResult(
            ok=False,
            error=f"n8n at {base_url} rejected the API key.",
        )
    if resp.status_code == 404:
        return ValidationResult(
            ok=False,
            error=f"n8n at {base_url} returned 404 on /api/v1/workflows. The public API may be disabled in this instance's settings.",
        )
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True, metadata={"base_url": base_url})
    if resp.status_code >= 400:
        return ValidationResult(
            ok=False,
            error=f"n8n at {base_url} returned {resp.status_code}.",
        )
    return ValidationResult(ok=True, metadata={"base_url": base_url})


# ── ElevenLabs ──────────────────────────────────────────────────────────────


async def validate_elevenlabs(access_token: str, config: dict) -> ValidationResult:
    """Probe ElevenLabs with ``xi-api-key`` header.

    Validation hits GET /v1/user which returns subscription + seat info.
    """
    if not access_token:
        return ValidationResult(
            ok=False,
            error="ElevenLabs API key is required. Create one at elevenlabs.io → Profile → API Keys.",
        )
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                "https://api.elevenlabs.io/v1/user",
                headers={"xi-api-key": access_token},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("ElevenLabs validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)

    if resp.status_code in (401, 403):
        return ValidationResult(
            ok=False,
            error="ElevenLabs rejected the API key.",
        )
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(
            ok=False,
            error=f"ElevenLabs returned {resp.status_code}.",
        )

    meta: dict = {}
    try:
        data = resp.json()
        if isinstance(data, dict):
            meta["user_id"] = data.get("user_id")
            sub = data.get("subscription")
            if isinstance(sub, dict):
                meta["tier"] = sub.get("tier")
    except ValueError:
        pass
    return ValidationResult(ok=True, metadata=meta)


# ── Gumloop ─────────────────────────────────────────────────────────────────


async def validate_gumloop(access_token: str, config: dict) -> ValidationResult:
    """Probe Gumloop with ``Authorization: Bearer <key>``.

    Gumloop's docs don't document a pure "whoami" endpoint. We use the
    saved-items list as the probe — it's the lightest GET that proves auth.
    """
    if not access_token:
        return ValidationResult(
            ok=False,
            error="Gumloop API key is required. Create one at gumloop.com/settings/profile/credentials (Pro plan and above).",
        )
    base_url = ((config or {}).get("base_url") or "https://api.gumloop.com").rstrip("/")
    # Normalize to include /api/v1 if missing — Gumloop's REST root.
    if not base_url.endswith("/api/v1"):
        base_url = f"{base_url}/api/v1"

    probe_paths = ("/list_saved_items", "/list_flows")
    last_error_status: Optional[int] = None
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            for path in probe_paths:
                resp = await client.get(
                    f"{base_url}{path}",
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                if resp.status_code in (401, 403):
                    return ValidationResult(
                        ok=False,
                        error="Gumloop rejected the API key.",
                    )
                if resp.status_code < 400:
                    return ValidationResult(ok=True, metadata={"base_url": base_url})
                last_error_status = resp.status_code
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Gumloop validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True, metadata={"base_url": base_url})

    # All probe endpoints returned an error — Gumloop's API surface shifts, so
    # we treat this as degraded (accept the key, warn the user) instead of
    # rejecting a possibly-valid token because Gumloop renamed the endpoint.
    return ValidationResult(
        ok=True,
        provider_unreachable=True,
        metadata={"base_url": base_url, "probe_status": last_error_status},
    )


# ── OpenAI ──────────────────────────────────────────────────────────────────


async def validate_openai(access_token: str, config: dict) -> ValidationResult:
    """GET /v1/models — cheapest auth-verify call, and confirms the key has at
    least model-list scope (which every real key does)."""
    if not access_token:
        return ValidationResult(ok=False, error="OpenAI API key is required.")
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                "https://api.openai.com/v1/models",
                headers={"Authorization": f"Bearer {access_token}"},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("OpenAI validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code in (401, 403):
        return ValidationResult(ok=False, error="OpenAI rejected the API key. Verify it at platform.openai.com/api-keys.")
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(ok=False, error=f"OpenAI returned {resp.status_code}.")
    return ValidationResult(ok=True)


# ── Anthropic ───────────────────────────────────────────────────────────────


async def validate_anthropic(access_token: str, config: dict) -> ValidationResult:
    """GET /v1/models requires the x-api-key header and anthropic-version."""
    if not access_token:
        return ValidationResult(ok=False, error="Anthropic API key is required.")
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                "https://api.anthropic.com/v1/models",
                headers={"x-api-key": access_token, "anthropic-version": "2023-06-01"},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Anthropic validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code in (401, 403):
        return ValidationResult(ok=False, error="Anthropic rejected the API key. Verify it at console.anthropic.com/settings/keys.")
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(ok=False, error=f"Anthropic returned {resp.status_code}.")
    return ValidationResult(ok=True)


# ── Stripe ──────────────────────────────────────────────────────────────────


async def validate_stripe(access_token: str, config: dict) -> ValidationResult:
    """Stripe uses HTTP Basic with the secret key as the username. /v1/account
    is a free, idempotent read that also tells us if it's test or live mode."""
    if not access_token:
        return ValidationResult(ok=False, error="Stripe secret key is required.")
    if not (access_token.startswith("sk_test_") or access_token.startswith("sk_live_") or access_token.startswith("rk_")):
        return ValidationResult(ok=False, error="This doesn't look like a Stripe secret key (should start with sk_test_ or sk_live_).")
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                "https://api.stripe.com/v1/account",
                auth=(access_token, ""),
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Stripe validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code in (401, 403):
        return ValidationResult(ok=False, error="Stripe rejected the key. Use a secret key from dashboard.stripe.com/apikeys.")
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(ok=False, error=f"Stripe returned {resp.status_code}.")
    meta: dict = {"mode": "live" if access_token.startswith("sk_live_") else "test"}
    try:
        data = resp.json()
        if isinstance(data, dict):
            meta["account_id"] = data.get("id")
            meta["country"] = data.get("country")
    except ValueError:
        pass
    return ValidationResult(ok=True, metadata=meta)


# ── SendGrid ────────────────────────────────────────────────────────────────


async def validate_sendgrid(access_token: str, config: dict) -> ValidationResult:
    """GET /v3/scopes proves the key is valid and shows what permissions it has."""
    if not access_token:
        return ValidationResult(ok=False, error="SendGrid API key is required.")
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                "https://api.sendgrid.com/v3/scopes",
                headers={"Authorization": f"Bearer {access_token}"},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("SendGrid validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code in (401, 403):
        return ValidationResult(ok=False, error="SendGrid rejected the API key. Verify it at app.sendgrid.com/settings/api_keys.")
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(ok=False, error=f"SendGrid returned {resp.status_code}.")
    return ValidationResult(ok=True)


# ── Twilio ──────────────────────────────────────────────────────────────────


async def validate_twilio(access_token: str, config: dict) -> ValidationResult:
    """Twilio uses Basic auth with AccountSID:AuthToken. We expect the user to
    paste ``AC.../AUTH`` (SID and auth token separated by a slash)."""
    if not access_token:
        return ValidationResult(ok=False, error="Twilio credentials are required (paste as AccountSID/AuthToken).")
    if "/" not in access_token:
        return ValidationResult(ok=False, error="Twilio requires both Account SID and Auth Token. Paste as 'ACxxx/your_auth_token'.")
    sid, _, token = access_token.partition("/")
    if not sid.startswith("AC") or not token:
        return ValidationResult(ok=False, error="Expected 'ACxxx/auth_token' — Account SID starts with AC.")
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.get(
                f"https://api.twilio.com/2010-04-01/Accounts/{sid}.json",
                auth=(sid, token),
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Twilio validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code in (401, 403):
        return ValidationResult(ok=False, error="Twilio rejected the credentials. Check your Account SID and Auth Token at console.twilio.com.")
    if resp.status_code == 404:
        return ValidationResult(ok=False, error=f"Twilio could not find account {sid}. Check the Account SID.")
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(ok=False, error=f"Twilio returned {resp.status_code}.")
    return ValidationResult(ok=True, metadata={"account_sid": sid})


# ── Monday.com ──────────────────────────────────────────────────────────────


async def validate_monday(access_token: str, config: dict) -> ValidationResult:
    """GraphQL `query { me { id } }` is monday.com's cheapest auth probe."""
    if not access_token:
        return ValidationResult(ok=False, error="Monday.com API token is required.")
    try:
        async with httpx.AsyncClient(timeout=VALIDATE_TIMEOUT) as client:
            resp = await client.post(
                "https://api.monday.com/v2",
                headers={"Authorization": access_token, "Content-Type": "application/json"},
                json={"query": "{ me { id name } }"},
            )
    except (httpx.TimeoutException, httpx.TransportError) as e:
        logger.warning("Monday validation unreachable: %s", e)
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code in (401, 403):
        return ValidationResult(ok=False, error="Monday.com rejected the token. Get one from monday.com → your avatar → Administration → API.")
    if resp.status_code >= 500:
        return ValidationResult(ok=True, provider_unreachable=True)
    if resp.status_code >= 400:
        return ValidationResult(ok=False, error=f"Monday.com returned {resp.status_code}.")
    try:
        data = resp.json()
        if isinstance(data, dict) and data.get("errors"):
            return ValidationResult(ok=False, error=f"Monday.com rejected the token: {data['errors'][0].get('message', 'unknown error')}.")
    except ValueError:
        pass
    return ValidationResult(ok=True)


# ── Dispatcher ──────────────────────────────────────────────────────────────


_VALIDATORS = {
    "zapier": validate_zapier,
    "make": validate_make,
    "n8n": validate_n8n,
    "elevenlabs": validate_elevenlabs,
    "gumloop": validate_gumloop,
    # API-key integrations from the public catalog:
    "openai_app": validate_openai,
    "anthropic_app": validate_anthropic,
    "stripe": validate_stripe,
    "sendgrid": validate_sendgrid,
    "twilio": validate_twilio,
    "monday_com": validate_monday,
}


async def validate_credentials(
    platform: str, access_token: str | None, config: dict | None,
) -> ValidationResult:
    """Dispatch to the platform-specific validator.

    Unknown platforms and Claude (which has no external credential to
    validate) short-circuit to ok.
    """
    fn = _VALIDATORS.get(platform)
    if fn is None:
        return ValidationResult(ok=True)
    return await fn(access_token or "", config or {})
