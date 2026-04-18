"""Structured JSON logging with request-scoped correlation IDs.

This module configures the root logger with a JSON formatter so every log line
is ingestable by Loki/Datadog/CloudWatch without shell-parsing. The
request-scoped fields (correlation ID, user ID, method, path) live in
``contextvars`` so async handlers and background tasks that await inside a
request inherit them automatically.

Call :func:`configure_logging` exactly once at process start (``main.py``
``lifespan``).
"""
from __future__ import annotations

import logging
import os
import sys
from contextvars import ContextVar
from typing import Any

try:
    from pythonjsonlogger import jsonlogger  # type: ignore
except Exception:  # pragma: no cover — fallback keeps the app bootable if the dep is missing
    jsonlogger = None  # noqa: N816 (lower-case sentinel is fine here)


# ── Request-scoped context ───────────────────────────────────────────────────
# These are read by the formatter for every log record. Middleware writes them;
# application code should only read. Using ``ContextVar`` (not thread-locals)
# so asyncio tasks spawned off a request still see the right values.

correlation_id_var: ContextVar[str] = ContextVar("correlation_id", default="")
user_id_var: ContextVar[str] = ContextVar("user_id", default="")
method_var: ContextVar[str] = ContextVar("method", default="")
path_var: ContextVar[str] = ContextVar("path", default="")


class _ContextFilter(logging.Filter):
    """Stamps every record with the current request-scoped fields.

    We do this in a Filter rather than the Formatter so *all* handlers (the
    JSON one, the in-memory ring buffer used by ``/api/logs``) can read the
    attributes off the record uniformly.
    """

    def filter(self, record: logging.LogRecord) -> bool:
        record.correlation_id = correlation_id_var.get() or "-"
        record.user_id = user_id_var.get() or "-"
        record.http_method = method_var.get() or "-"
        record.http_path = path_var.get() or "-"
        return True


def _build_json_formatter() -> logging.Formatter:
    """Return a JSON formatter, falling back to a key=value text formatter if
    ``python-json-logger`` is not installed yet (e.g. pre-pip-install CI step).
    """
    fmt_fields = "%(asctime)s %(levelname)s %(name)s %(message)s " \
                 "%(correlation_id)s %(user_id)s %(http_method)s %(http_path)s"

    if jsonlogger is not None:
        # ``rename_fields`` keeps output keys tidy (``timestamp``/``level`` vs.
        # pythonjsonlogger's defaults).
        return jsonlogger.JsonFormatter(
            fmt_fields,
            rename_fields={"asctime": "timestamp", "levelname": "level", "name": "logger"},
            timestamp=True,
        )

    return logging.Formatter(
        "%(asctime)s %(levelname)s %(name)s "
        "[cid=%(correlation_id)s uid=%(user_id)s %(http_method)s %(http_path)s] "
        "%(message)s"
    )


def configure_logging(level: int | str | None = None) -> None:
    """Install the JSON formatter on the root logger.

    Safe to call more than once — existing handlers are removed first so we
    don't end up with duplicate log lines after a reload.
    """
    resolved_level = level if level is not None else os.getenv("LOG_LEVEL", "INFO")
    if isinstance(resolved_level, str):
        resolved_level = logging.getLevelName(resolved_level.upper())
    if not isinstance(resolved_level, int):
        resolved_level = logging.INFO

    root = logging.getLogger()
    # Strip anything a previous call (or basicConfig) installed so we own stdout.
    for h in list(root.handlers):
        root.removeHandler(h)

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(_build_json_formatter())
    handler.addFilter(_ContextFilter())
    root.addHandler(handler)
    root.setLevel(resolved_level)

    # uvicorn spawns its own access logger. Hook it into our handler so every
    # line is JSON and so /api/logs can scoop them up too.
    for noisy in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        lg = logging.getLogger(noisy)
        lg.handlers = []
        lg.propagate = True
        lg.setLevel(resolved_level)


def bind_context(**fields: Any) -> dict[str, ContextVar]:
    """Set one or more request-scoped fields. Returns the tokens so the caller
    can ``reset`` them in a ``finally`` block (middleware does this)."""
    tokens: dict[str, Any] = {}
    mapping = {
        "correlation_id": correlation_id_var,
        "user_id": user_id_var,
        "method": method_var,
        "path": path_var,
    }
    for key, value in fields.items():
        var = mapping.get(key)
        if var is None:
            continue
        tokens[key] = var.set(str(value) if value is not None else "")
    return tokens


def reset_context(tokens: dict[str, Any]) -> None:
    mapping = {
        "correlation_id": correlation_id_var,
        "user_id": user_id_var,
        "method": method_var,
        "path": path_var,
    }
    for key, tok in tokens.items():
        var = mapping.get(key)
        if var is None:
            continue
        try:
            var.reset(tok)
        except ValueError:
            # Token already reset (e.g. nested middleware). Safe to ignore.
            pass


__all__ = [
    "configure_logging",
    "correlation_id_var",
    "user_id_var",
    "method_var",
    "path_var",
    "bind_context",
    "reset_context",
]
