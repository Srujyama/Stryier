"""Shared pytest fixtures.

Adds the backend/ directory to sys.path so test files can `import config`,
`import rate_limit`, etc. the same way the FastAPI app does. Doing this once
in conftest.py keeps every test file from repeating the same boilerplate.
"""
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))
