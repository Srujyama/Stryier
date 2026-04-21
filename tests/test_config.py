"""Tests for backend/config.py — env var handling, database URL selection,
production detection, and validate_config() behavior."""
import importlib
import os
from pathlib import Path


def _reload_config(monkeypatch, env: dict[str, str] | None = None, *, prod: bool = False):
    """Reload config with a clean env and optionally force production mode.

    backend/config.py calls ``load_dotenv()`` at import time, which will re-read
    backend/.env on every reload. Neutering it keeps tests deterministic —
    otherwise a developer's local .env leaks into test state.
    """
    for k in (
        "PRODUCTION", "AWS_EXECUTION_ENV", "EC2_INSTANCE_ID", "FLY_APP_NAME",
        "RAILWAY_ENVIRONMENT", "RENDER", "ANTHROPIC_API_KEY", "OPENAI_API_KEY",
        "JWT_SECRET", "ENCRYPTION_KEY", "DATABASE_URL", "FRONTEND_URL",
        "ALLOWED_ORIGINS", "EMBED_ALLOWED_ORIGINS", "SENTRY_DSN", "SMTP_HOST",
        "RESEND_API_KEY", "RATE_LIMIT_PER_MINUTE", "SMTP_PORT",
    ):
        monkeypatch.delenv(k, raising=False)
    if env:
        for k, v in env.items():
            monkeypatch.setenv(k, v)
    if prod:
        monkeypatch.setenv("PRODUCTION", "1")

    # Stop config.py's load_dotenv() call from pulling in backend/.env.
    import dotenv
    monkeypatch.setattr(dotenv, "load_dotenv", lambda *a, **k: False)

    import config  # noqa
    return importlib.reload(config)


_PROD_SECRETS = {"JWT_SECRET": "test-secret", "ENCRYPTION_KEY": "test-enc-key"}


def test_is_production_detects_aws(monkeypatch):
    cfg = _reload_config(monkeypatch, env={
        "AWS_EXECUTION_ENV": "AWS_ECS_FARGATE", **_PROD_SECRETS,
    })
    assert cfg.IS_PRODUCTION is True


def test_is_production_detects_fly(monkeypatch):
    cfg = _reload_config(monkeypatch, env={"FLY_APP_NAME": "stryda", **_PROD_SECRETS})
    assert cfg.IS_PRODUCTION is True


def test_is_production_detects_explicit_flag(monkeypatch):
    cfg = _reload_config(monkeypatch, env=_PROD_SECRETS, prod=True)
    assert cfg.IS_PRODUCTION is True


def test_is_production_false_in_dev(monkeypatch):
    cfg = _reload_config(monkeypatch)
    assert cfg.IS_PRODUCTION is False


def test_jwt_secret_raises_in_prod_without_value(monkeypatch):
    """Loading config in prod without JWT_SECRET must raise at import time."""
    import pytest
    import dotenv
    monkeypatch.setattr(dotenv, "load_dotenv", lambda *a, **k: False)
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)
    monkeypatch.setenv("PRODUCTION", "1")
    import config
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        importlib.reload(config)


def test_encryption_key_raises_in_prod_without_value(monkeypatch):
    import pytest
    import dotenv
    monkeypatch.setattr(dotenv, "load_dotenv", lambda *a, **k: False)
    monkeypatch.setenv("PRODUCTION", "1")
    monkeypatch.setenv("JWT_SECRET", "present")
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)
    import config
    with pytest.raises(RuntimeError, match="ENCRYPTION_KEY"):
        importlib.reload(config)


def test_dev_uses_random_jwt_secret(monkeypatch):
    cfg = _reload_config(monkeypatch)
    assert cfg.JWT_SECRET.startswith("dev-only-insecure-key-")
    assert len(cfg.JWT_SECRET) > 30  # has random hex appended


def test_database_url_default_dev(monkeypatch):
    cfg = _reload_config(monkeypatch)
    # In dev (no /data dir in tests on macOS), falls back to ./stryda.db
    if Path("/data").is_dir():
        assert cfg.DATABASE_URL == "sqlite+aiosqlite:////data/stryda.db"
    else:
        assert cfg.DATABASE_URL == "sqlite+aiosqlite:///./stryda.db"


def test_database_url_explicit_override(monkeypatch):
    cfg = _reload_config(monkeypatch, env={
        "JWT_SECRET": "x", "ENCRYPTION_KEY": "y",
        "DATABASE_URL": "postgresql+asyncpg://user:pass@host/db",
    })
    assert cfg.DATABASE_URL == "postgresql+asyncpg://user:pass@host/db"


def test_allowed_origins_splits_comma(monkeypatch):
    cfg = _reload_config(monkeypatch, env={
        "ALLOWED_ORIGINS": "https://a.com,https://b.com,https://c.com",
    })
    assert "https://a.com" in cfg.ALLOWED_ORIGINS
    assert "https://b.com" in cfg.ALLOWED_ORIGINS
    assert "https://c.com" in cfg.ALLOWED_ORIGINS


def test_embed_allowed_origins_default_wildcard(monkeypatch):
    cfg = _reload_config(monkeypatch)
    assert cfg.EMBED_ALLOWED_ORIGINS == ["*"]


def test_embed_allowed_origins_allowlist(monkeypatch):
    cfg = _reload_config(monkeypatch, env={
        "EMBED_ALLOWED_ORIGINS": "https://customer1.com,https://customer2.com",
    })
    assert "*" not in cfg.EMBED_ALLOWED_ORIGINS
    assert "https://customer1.com" in cfg.EMBED_ALLOWED_ORIGINS
    assert "https://customer2.com" in cfg.EMBED_ALLOWED_ORIGINS


def test_embed_allowed_origins_strips_whitespace(monkeypatch):
    cfg = _reload_config(monkeypatch, env={
        "EMBED_ALLOWED_ORIGINS": "  https://a.com , https://b.com  ",
    })
    assert cfg.EMBED_ALLOWED_ORIGINS == ["https://a.com", "https://b.com"]


def test_validate_config_passes_in_dev(monkeypatch):
    cfg = _reload_config(monkeypatch)
    # Should not raise even with no optional keys
    cfg.validate_config()


def test_validate_config_raises_in_prod_without_required(monkeypatch):
    import pytest
    # Hard-fail on missing required env vars in prod is opt-in via
    # STRYDA_REQUIRE_PROD_ENV=1 (commit 4659c4d). Without the flag we
    # loud-log and keep booting. This test asserts the flagged path still
    # raises.
    monkeypatch.setenv("STRYDA_REQUIRE_PROD_ENV", "1")
    cfg = _reload_config(monkeypatch, env={
        "JWT_SECRET": "x", "ENCRYPTION_KEY": "y",
        "STRYDA_REQUIRE_PROD_ENV": "1",
    })
    cfg.IS_PRODUCTION = True
    cfg._REQUIRED_IN_PROD = {"ANTHROPIC_API_KEY": "", "JWT_SECRET": "x", "ENCRYPTION_KEY": "y"}
    with pytest.raises(RuntimeError, match="Missing required environment variables"):
        cfg.validate_config()


def test_validate_config_does_not_raise_in_prod_without_require_flag(monkeypatch, caplog):
    """Default prod posture — loud log but don't crash. See commit 4659c4d."""
    import logging
    cfg = _reload_config(monkeypatch, env={
        "JWT_SECRET": "x", "ENCRYPTION_KEY": "y",
    })
    cfg.IS_PRODUCTION = True
    cfg._REQUIRED_IN_PROD = {"ANTHROPIC_API_KEY": "", "JWT_SECRET": "x", "ENCRYPTION_KEY": "y"}
    with caplog.at_level(logging.ERROR, logger="config"):
        cfg.validate_config()  # should not raise
    assert any("Missing env vars" in r.message for r in caplog.records)


def test_validate_config_logs_warnings_in_dev(monkeypatch, caplog):
    """In dev, missing required keys should warn but not raise."""
    import logging
    cfg = _reload_config(monkeypatch)
    cfg.IS_PRODUCTION = False
    cfg._REQUIRED_IN_PROD = {"ANTHROPIC_API_KEY": "", "JWT_SECRET": "ok", "ENCRYPTION_KEY": "ok"}
    with caplog.at_level(logging.WARNING, logger="config"):
        cfg.validate_config()  # no raise
    # Should have logged something about missing vars
    assert any("ANTHROPIC_API_KEY" in r.message for r in caplog.records)


def test_rate_limit_env_var_default(monkeypatch):
    cfg = _reload_config(monkeypatch)
    assert cfg.RATE_LIMIT_PER_MINUTE == 60


def test_rate_limit_env_var_override(monkeypatch):
    cfg = _reload_config(monkeypatch, env={"RATE_LIMIT_PER_MINUTE": "200"})
    assert cfg.RATE_LIMIT_PER_MINUTE == 200


def test_smtp_port_is_int(monkeypatch):
    cfg = _reload_config(monkeypatch, env={"SMTP_PORT": "465"})
    assert cfg.SMTP_PORT == 465
    assert isinstance(cfg.SMTP_PORT, int)
