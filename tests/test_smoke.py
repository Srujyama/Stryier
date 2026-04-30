"""Smoke tests — run under pytest in CI.

These tests don't require a live backend or Firebase token; they exercise
import paths and config validation so a broken deployment fails CI rather
than production.
"""
import os
import sys
from pathlib import Path

# Make backend/ importable the same way main.py does.
BACKEND = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND))


def test_config_imports_without_production_flag():
    """config.py should import cleanly in dev with no env vars set."""
    # Ensure we're not accidentally in production mode
    for key in ("PRODUCTION", "AWS_EXECUTION_ENV", "EC2_INSTANCE_ID",
                "RAILWAY_ENVIRONMENT", "RENDER"):
        os.environ.pop(key, None)

    import importlib
    import config
    importlib.reload(config)

    assert config.IS_PRODUCTION is False
    assert config.JWT_ALGORITHM == "HS256"
    assert hasattr(config, "validate_config")


def test_validate_config_passes_in_dev():
    """validate_config() should not raise in dev even with missing optional keys."""
    import config
    # Should not raise
    config.validate_config()


def test_validate_config_raises_in_prod_with_missing_keys(monkeypatch):
    """In production mode, missing required keys must raise."""
    monkeypatch.setenv("PRODUCTION", "1")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)

    import importlib
    import config
    # Reloading while required keys are missing will hit the top-level raise
    # for JWT_SECRET/ENCRYPTION_KEY — that's the expected fail-fast behavior.
    try:
        importlib.reload(config)
    except RuntimeError as e:
        assert "must be set in production" in str(e) \
            or "Missing required environment variables" in str(e)
        return
    # If import succeeded (secrets were set via other path), validate_config
    # must still raise for the missing ones.
    try:
        config.validate_config()
    except RuntimeError as e:
        assert "Missing required environment variables" in str(e)
        return
    raise AssertionError("Expected RuntimeError for missing prod env vars")


def test_main_imports():
    """main.py should import without side effects crashing."""
    # Delete cached config module so it picks up a clean env.
    for key in ("PRODUCTION", "AWS_EXECUTION_ENV", "EC2_INSTANCE_ID"):
        os.environ.pop(key, None)
    sys.modules.pop("config", None)
    sys.modules.pop("main", None)
    # main.py starts a FastAPI app but doesn't call lifespan on import.
    import main  # noqa: F401
    assert main.app is not None
