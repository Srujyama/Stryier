"""Adapter layer — executes tool calls against a backend (native SaaS or
workflow platform). Import side-effect registers default adapter instances."""

from .base import Adapter, AdapterError, AdapterResult  # noqa: F401
from . import native  # noqa: F401  — registers native adapters
from . import workflow  # noqa: F401  — registers workflow adapters
