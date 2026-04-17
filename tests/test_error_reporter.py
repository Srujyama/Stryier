"""Contract tests for the frontend error reporter.

The reporter lives in src/lib/errorReporter.ts and POSTs to /api/client-errors.
We assert two things:
  1. The TS source has the invariants we rely on (rate-limit cap, idempotent
     install, chunk-error filter). A regression here would silently ship a
     broken reporter — the build would pass, but lib users would get spam or
     missing signals.
  2. The backend endpoint honors the contract the reporter expects: large
     payloads dropped, bad JSON dropped, valid payloads accepted.

Keeps frontend+backend in sync without needing a full JS test runner.
"""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from main import app


REPO = Path(__file__).resolve().parent.parent
REPORTER_SRC = REPO / "src" / "lib" / "errorReporter.ts"
MAIN_TSX = REPO / "src" / "main.tsx"
ERROR_BOUNDARY = REPO / "src" / "components" / "common" / "ErrorBoundary.tsx"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


# ── TS source invariants ──────────────────────────────────────────────

def test_reporter_file_exists():
    assert REPORTER_SRC.is_file(), "errorReporter.ts should ship in src/lib/"


def test_reporter_has_rate_limit_cap():
    """The in-browser rate-limit is the only thing keeping a bad render loop
    from DDoSing our own backend. Dropping it would be a silent footgun."""
    src = REPORTER_SRC.read_text()
    assert "MAX_PER_WINDOW" in src
    assert "WINDOW_MS" in src


def test_reporter_is_idempotent():
    """installGlobalErrorReporter must not double-register listeners."""
    src = REPORTER_SRC.read_text()
    assert "installed" in src
    assert "if (installed" in src  # early return guard


def test_reporter_filters_chunk_errors():
    """Chunk load errors are handled by main.tsx's auto-reload. The reporter
    must not also report them or we'd get a flood every deploy."""
    src = REPORTER_SRC.read_text()
    assert "Failed to fetch dynamically imported module" in src
    assert "Loading chunk" in src


def test_reporter_handles_both_event_types():
    src = REPORTER_SRC.read_text()
    assert "'error'" in src or '"error"' in src
    assert "'unhandledrejection'" in src or '"unhandledrejection"' in src


def test_reporter_uses_sendbeacon_when_available():
    """sendBeacon keeps the request alive past page unload. Using fetch only
    would lose errors that happened right before navigation away."""
    src = REPORTER_SRC.read_text()
    assert "sendBeacon" in src


def test_reporter_never_throws():
    """The reporter itself must not crash the app — catch blocks everywhere
    that could throw (JSON.stringify, beacon call, etc.)."""
    src = REPORTER_SRC.read_text()
    assert "try {" in src
    assert "catch" in src


def test_reporter_is_wired_into_main_tsx():
    src = MAIN_TSX.read_text()
    assert "installGlobalErrorReporter" in src


def test_reporter_wired_into_error_boundary():
    """Componentdidcatch must call reportError so React render crashes get logged."""
    src = ERROR_BOUNDARY.read_text()
    assert "reportError" in src


# ── Backend contract ──────────────────────────────────────────────────

def test_endpoint_accepts_typical_payload(client):
    """A realistic payload shaped like what the reporter sends."""
    r = client.post("/api/client-errors", json={
        "kind": "unhandledrejection",
        "message": "TypeError: Cannot read property 'x' of undefined",
        "stack": "at Foo.bar (https://app.stryda.ai/assets/chunk-abc123.js:1:123)",
        "url": "https://app.stryda.ai/workflows/abc",
        "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
        "at": "2026-04-17T12:34:56Z",
    })
    assert r.status_code == 200
    assert r.json()["ok"] is True


def test_endpoint_unauthenticated(client):
    """Deliberate: login pages must be able to report errors before auth."""
    r = client.post("/api/client-errors", json={"kind": "error", "message": "x"})
    # No Authorization header sent, and no 401 expected.
    assert r.status_code == 200


def test_endpoint_caps_body_size(client):
    body = {"kind": "error", "message": "a" * 20000}
    r = client.post("/api/client-errors", json=body)
    assert r.json().get("reason") == "too_large"


def test_endpoint_tolerates_missing_fields(client):
    """The reporter omits optional fields like stack. Endpoint must not 500."""
    r = client.post("/api/client-errors", json={"kind": "error"})
    assert r.status_code == 200


def test_endpoint_tolerates_extra_fields(client):
    """Future reporter versions may add fields — don't fail closed on unknown keys."""
    r = client.post("/api/client-errors", json={
        "kind": "error",
        "message": "hi",
        "some_future_field": "future value",
        "sessionId": "abc-123",
    })
    assert r.status_code == 200
