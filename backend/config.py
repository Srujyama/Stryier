import logging
import os
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

# Detect production environment (AWS, Railway, Render, or explicit flag).
# AWS_EXECUTION_ENV / EC2_INSTANCE_ID are set automatically on ECS/Fargate
# and EC2 respectively; PRODUCTION=1 is the explicit override for any
# host that doesn't set one of the cloud sentinels.
IS_PRODUCTION = bool(
    os.getenv("AWS_EXECUTION_ENV")
    or os.getenv("EC2_INSTANCE_ID")
    or os.getenv("RAILWAY_ENVIRONMENT")
    or os.getenv("RENDER")
    or os.getenv("PRODUCTION")
)

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")

# Scope-import uses a dedicated Anthropic key isolated from the rest of
# the platform. The general ANTHROPIC_API_KEY (above) is for any code
# path that needs Claude; this one is specifically for the scope-import
# feature so usage + cost are attributable and the key can be rotated
# without disturbing other Claude-using flows.
#
# Resolution order:
#   1. STRYDA_SCOPE_IMPORT_API_KEY env var (production path, set in
#      AWS Secrets Manager).
#   2. STRYDA_SCOPE_IMPORT_API_KEY_FILE pointing at a file that contains
#      ONLY the key (local-dev convenience). Path is read; bytes are not
#      logged. The default points at the user's known dev location, but
#      the file must exist and be readable for the fallback to fire.
#   3. Empty — scope-import returns 503 instead of falling back to
#      ANTHROPIC_API_KEY. Don't conflate budgets across features.
#
# The key value is never logged, echoed, returned in any HTTP response,
# or written to disk. Never log the variable below.
def _read_scope_import_key() -> str:
    direct = os.getenv("STRYDA_SCOPE_IMPORT_API_KEY", "").strip()
    if direct:
        return direct
    # Local-dev fallback. Default location is the one documented for
    # the dev environment; an env var override exists for tests.
    key_file = os.getenv(
        "STRYDA_SCOPE_IMPORT_API_KEY_FILE",
        os.path.expanduser("~/Downloads/Stryda/SYTRAMAINKEY.txt"),
    )
    try:
        with open(key_file, "r", encoding="utf-8") as f:
            return f.read().strip()
    except (OSError, IOError):
        return ""


SCOPE_IMPORT_API_KEY = _read_scope_import_key()


# Scope-import OpenAI fallback key. Used when SCOPE_IMPORT_PROVIDER is
# set to "openai" — i.e. when Anthropic is unreachable (billing hold,
# rate limit, or any other reason). Same handling discipline as the
# Anthropic key: never logged, never echoed, only used by scope_import.
def _read_scope_import_openai_key() -> str:
    direct = os.getenv("STRYDA_SCOPE_IMPORT_OPENAI_API_KEY", "").strip()
    if direct:
        return direct
    key_file = os.getenv(
        "STRYDA_SCOPE_IMPORT_OPENAI_API_KEY_FILE",
        os.path.expanduser("~/Downloads/openai-key.txt"),
    )
    try:
        with open(key_file, "r", encoding="utf-8") as f:
            return f.read().strip()
    except (OSError, IOError):
        return ""


SCOPE_IMPORT_OPENAI_API_KEY = _read_scope_import_openai_key()


# Provider switch for scope-import. "anthropic" (default) uses Claude
# via SCOPE_IMPORT_API_KEY; "openai" uses GPT via
# SCOPE_IMPORT_OPENAI_API_KEY. Set via the SCOPE_IMPORT_PROVIDER env var.
# The switch exists because Anthropic billing holds new accounts behind
# a manual review queue that no API or console action can lift.
SCOPE_IMPORT_PROVIDER = os.getenv("SCOPE_IMPORT_PROVIDER", "anthropic").strip().lower()
if SCOPE_IMPORT_PROVIDER not in ("anthropic", "openai"):
    logger.warning(
        "SCOPE_IMPORT_PROVIDER=%r is not recognized; defaulting to 'anthropic'",
        SCOPE_IMPORT_PROVIDER,
    )
    SCOPE_IMPORT_PROVIDER = "anthropic"


# ── LLM Advisor (advisory-only governance signal) ──
#
# Stryda runs an OpenAI call alongside the deterministic decision when an
# escalation fires (Option A) or when a scope opts into LLM risk scoring
# (Option C). The output is *advisory* — it is recorded onto the ledger /
# escalation row but never changes the binding decision. The deterministic
# rule + signed attestation chain remains the source of truth.
#
# Why this is in here and not held as the customer's BYOK: the advisory
# call is Stryda's own reasoning about its own decision, parallel to how
# scope_import.py uses an LLM to author rules. The customer's tool-execution
# credentials (Stripe/Gmail/etc.) remain BYO-key per CLAUDE.md.
#
# Resolution order matches the scope-import precedent:
#   1. STRYDA_LLM_ADVISOR_OPENAI_API_KEY env var.
#   2. AWS Secrets Manager — secret name from
#      STRYDA_LLM_ADVISOR_SECRET_ID (default "stryda/llm_advisor/openai").
#      Only used in production (IS_PRODUCTION = True) to avoid an STS
#      round-trip on every dev boot.
#   3. STRYDA_LLM_ADVISOR_OPENAI_API_KEY_FILE pointing at a file.
#   4. Empty — the advisor module returns None and skips the call. The
#      binding decision is unaffected; only the optional reviewer-note /
#      risk-score columns stay blank.
#
# The key value is never logged, echoed, returned in any HTTP response,
# or written to disk. Never log the variable below.
def _read_llm_advisor_key_from_secrets_manager() -> str:
    """Pull the OpenAI advisor key from AWS Secrets Manager.

    Lazy-imports boto3 so dev environments that never set this don't pay
    the import cost. Returns "" on any failure so the caller falls
    through to the next source — failing closed (no advisory call) is
    the right behaviour; an outage in Secrets Manager must never break
    the binding-decision path.
    """
    if not IS_PRODUCTION:
        return ""
    secret_id = os.getenv("STRYDA_LLM_ADVISOR_SECRET_ID", "stryda/llm_advisor/openai")
    region = (
        os.getenv("STRYDA_LLM_ADVISOR_AWS_REGION")
        or os.getenv("AWS_REGION")
        or os.getenv("AWS_DEFAULT_REGION")
        or "us-west-1"
    )
    try:
        import boto3  # type: ignore[import-not-found]
        from botocore.exceptions import BotoCoreError, ClientError  # type: ignore[import-not-found]
    except ImportError:
        logger.warning(
            "boto3 not installed; cannot load STRYDA_LLM_ADVISOR key from Secrets Manager"
        )
        return ""
    try:
        client = boto3.client("secretsmanager", region_name=region)
        resp = client.get_secret_value(SecretId=secret_id)
    except (BotoCoreError, ClientError) as e:
        # Don't log the secret_id at error level — it's not sensitive but
        # don't pollute stderr either. Caller falls through to file/empty.
        logger.warning(
            "Secrets Manager read failed for LLM advisor key (%s); "
            "advisor will be disabled until the key is reachable",
            type(e).__name__,
        )
        return ""
    raw = resp.get("SecretString") or ""
    # Secrets Manager rows are conventionally JSON ({"OPENAI_API_KEY": "sk-..."})
    # but also accept a raw string for ops simplicity. Try JSON first.
    try:
        import json
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            for k in ("OPENAI_API_KEY", "openai_api_key", "api_key", "value"):
                v = parsed.get(k)
                if isinstance(v, str) and v.strip():
                    return v.strip()
            return ""  # JSON object with no recognized key — treat as missing
    except (ValueError, TypeError):
        pass
    return raw.strip()


def _read_llm_advisor_key() -> str:
    direct = os.getenv("STRYDA_LLM_ADVISOR_OPENAI_API_KEY", "").strip()
    if direct:
        return direct
    from_aws = _read_llm_advisor_key_from_secrets_manager()
    if from_aws:
        return from_aws
    key_file = os.getenv(
        "STRYDA_LLM_ADVISOR_OPENAI_API_KEY_FILE",
        os.path.expanduser("~/Downloads/openai-key.txt"),
    )
    try:
        with open(key_file, "r", encoding="utf-8") as f:
            return f.read().strip()
    except (OSError, IOError):
        return ""


LLM_ADVISOR_OPENAI_API_KEY = _read_llm_advisor_key()

# Model name + cost knobs for the advisor. gpt-4o-mini is the
# cost-effective default — ~$0.15 / 1M input, ~$0.60 / 1M output. A
# typical advisor call (~500 input + 100 output tokens) costs ~$0.0001.
LLM_ADVISOR_MODEL = os.getenv("STRYDA_LLM_ADVISOR_MODEL", "gpt-4o-mini").strip()

# Per-user rate limits — Stryda eats this cost, so abuse must be capped.
# Mirror the scope_import.py gate (5/hour, 20/day). Higher because the
# advisor fires once per *escalation*, not once per user click.
LLM_ADVISOR_HOURLY_LIMIT = int(os.getenv("STRYDA_LLM_ADVISOR_HOURLY_LIMIT", "50"))
LLM_ADVISOR_DAILY_LIMIT = int(os.getenv("STRYDA_LLM_ADVISOR_DAILY_LIMIT", "200"))

# Hard timeout on the OpenAI call. The advisor is a background task so a
# slow call doesn't block the agent's tool call, but we still want a cap
# so a hung request doesn't pile up forever in the asyncio event loop.
LLM_ADVISOR_TIMEOUT_SECONDS = float(
    os.getenv("STRYDA_LLM_ADVISOR_TIMEOUT_SECONDS", "8.0")
)

_jwt_secret = os.getenv("JWT_SECRET", "")
if not _jwt_secret and IS_PRODUCTION:
    raise RuntimeError("JWT_SECRET environment variable must be set in production")
if not _jwt_secret:
    logger.warning("JWT_SECRET not set — using random dev-only key (tokens will not survive restarts)")
JWT_SECRET = _jwt_secret or "dev-only-insecure-key-" + os.urandom(16).hex()
JWT_ALGORITHM = "HS256"
JWT_EXPIRATION_HOURS = 24

# Database URL. In containerized production the SQLite file MUST live on the
# mounted /data volume — otherwise writes land on the pod's ephemeral filesystem
# and vanish on restart. If DATABASE_URL isn't set but /data exists (see Dockerfile
# stage 2 which mkdirs /data), pick it up automatically. Dev falls through to ./stryda.db.
_default_db_url = "sqlite+aiosqlite:///./stryda.db"
if os.path.isdir("/data"):
    _default_db_url = "sqlite+aiosqlite:////data/stryda.db"
DATABASE_URL = os.getenv("DATABASE_URL", _default_db_url)

# Frontend URL — used for OAuth redirect URIs
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")

# CORS — restrict in production
ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:8000").split(",")

# Embed widget CORS — comma-separated allowlist of customer domains, or "*" to allow any origin
# Public embed endpoints serve chatbot widgets on customer websites, so we need permissive
# CORS — but we never accept credentials on /api/embed/*, so wildcard is safe from CSRF.
EMBED_ALLOWED_ORIGINS = [
    o.strip() for o in os.getenv("EMBED_ALLOWED_ORIGINS", "*").split(",") if o.strip()
]

# Encryption key for storing user API keys at rest (Fernet)
ENCRYPTION_KEY = os.getenv("ENCRYPTION_KEY", "")
if not ENCRYPTION_KEY and IS_PRODUCTION:
    raise RuntimeError("ENCRYPTION_KEY environment variable must be set in production")
# Optional previous Fernet key accepted for DECRYPTION ONLY during a rotation
# overlap. When set, encryption._fernet returns a MultiFernet([new, old]) so
# legacy ciphertexts written with the old key still decrypt while new writes
# always use the new key. Drop after the bulk re-encrypt migration completes.
ENCRYPTION_PREVIOUS_KEY = os.getenv("ENCRYPTION_PREVIOUS_KEY", "")


# SMTP for notifications (optional)
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "noreply@stryda.ai")

# Slack webhook for notifications (optional)
SLACK_WEBHOOK_URL = os.getenv("SLACK_WEBHOOK_URL", "")

# Rate limiting
RATE_LIMIT_PER_MINUTE = int(os.getenv("RATE_LIMIT_PER_MINUTE", "60"))

# ── Service integrations ──

# Resend (transactional emails)
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
RESEND_FROM_EMAIL = os.getenv("RESEND_FROM_EMAIL", "Stryda <noreply@stryda.ai>")

# Sentry (error tracking)
SENTRY_DSN = os.getenv("SENTRY_DSN", "")

# Upstash Redis (caching, rate limiting, queues)
UPSTASH_REDIS_URL = os.getenv("UPSTASH_REDIS_URL", "")
UPSTASH_REDIS_TOKEN = os.getenv("UPSTASH_REDIS_TOKEN", "")

# Pinecone vector-DB config removed 2026-04-22 — vector_service.py was the
# only reader (semantic memory search, a pre-pivot feature). See
# VISION_AUDIT.md Tier 2. Env vars on the deployment can be unset safely.

# PostHog (analytics)
POSTHOG_API_KEY = os.getenv("POSTHOG_API_KEY", "")
POSTHOG_HOST = os.getenv("POSTHOG_HOST", "https://us.i.posthog.com")


# ── Startup validation ──
# Vars that absolutely must be present in production. Missing any of these means
# the app would crash on its first real request — fail fast at boot instead.
_REQUIRED_IN_PROD = {
    "ANTHROPIC_API_KEY": ANTHROPIC_API_KEY,
    "JWT_SECRET": _jwt_secret,
    "ENCRYPTION_KEY": ENCRYPTION_KEY,
}

# Vars whose absence is survivable but worth warning about at boot.
_RECOMMENDED_IN_PROD = {
    "SENTRY_DSN": SENTRY_DSN,
    "SMTP_HOST": SMTP_HOST,
    "RESEND_API_KEY": RESEND_API_KEY,
    "ALLOWED_ORIGINS": ",".join(ALLOWED_ORIGINS),
}


def validate_config() -> None:
    """Validate required configuration at startup.

    In production: raise on any missing required key so the container crash-loops
    rather than silently booting and 500-ing later.
    In dev: log warnings but keep going — it is normal to run without every key set.
    """
    missing_required = [k for k, v in _REQUIRED_IN_PROD.items() if not v]
    missing_recommended = [k for k, v in _RECOMMENDED_IN_PROD.items() if not v]

    # Production hard-fail is opt-in via STRYDA_REQUIRE_PROD_ENV=1. Without
    # the flag we loud-log and keep booting — launch-week experience was
    # that raising here bricked the platform whenever ops hadn't added a
    # new required var yet. Flip the flag once EC2 env is fully provisioned.
    require_strict = os.getenv("STRYDA_REQUIRE_PROD_ENV", "").strip() in ("1", "true", "yes")
    if IS_PRODUCTION and missing_required and require_strict:
        raise RuntimeError(
            "Missing required environment variables in production: "
            + ", ".join(missing_required)
        )

    if missing_required:
        log_fn = logger.error if IS_PRODUCTION else logger.warning
        log_fn(
            "Missing env vars (%s mode): %s — set them to remove this message; "
            "set STRYDA_REQUIRE_PROD_ENV=1 to refuse boot on future misconfigs.",
            "production" if IS_PRODUCTION else "dev",
            ", ".join(missing_required),
        )
    if missing_recommended:
        logger.info(
            "Optional env vars not set: %s (features relying on these will be disabled)",
            ", ".join(missing_recommended),
        )
