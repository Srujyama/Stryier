import logging
import os
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

# Detect production environment (AWS, Fly.io, Railway, Render, or explicit flag)
IS_PRODUCTION = bool(
    os.getenv("AWS_EXECUTION_ENV")
    or os.getenv("EC2_INSTANCE_ID")
    or os.getenv("FLY_APP_NAME")
    or os.getenv("RAILWAY_ENVIRONMENT")
    or os.getenv("RENDER")
    or os.getenv("PRODUCTION")
)

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")

_jwt_secret = os.getenv("JWT_SECRET", "")
if not _jwt_secret and IS_PRODUCTION:
    raise RuntimeError("JWT_SECRET environment variable must be set in production")
if not _jwt_secret:
    logger.warning("JWT_SECRET not set — using random dev-only key (tokens will not survive restarts)")
JWT_SECRET = _jwt_secret or "dev-only-insecure-key-" + os.urandom(16).hex()
JWT_ALGORITHM = "HS256"
JWT_EXPIRATION_HOURS = 24

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./stryda.db")

# Frontend URL — used for OAuth redirect URIs
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")

# CORS — restrict in production
ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:8000").split(",")

# Encryption key for storing user API keys at rest (Fernet)
ENCRYPTION_KEY = os.getenv("ENCRYPTION_KEY", "")
if not ENCRYPTION_KEY and IS_PRODUCTION:
    logger.warning("ENCRYPTION_KEY not set in production — BYOK features will use insecure dev key")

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

# Pinecone (vector DB for semantic memory search)
PINECONE_API_KEY = os.getenv("PINECONE_API_KEY", "")
PINECONE_INDEX = os.getenv("PINECONE_INDEX", "stryda-memory")
PINECONE_ENVIRONMENT = os.getenv("PINECONE_ENVIRONMENT", "")

# PostHog (analytics)
POSTHOG_API_KEY = os.getenv("POSTHOG_API_KEY", "")
POSTHOG_HOST = os.getenv("POSTHOG_HOST", "https://us.i.posthog.com")
