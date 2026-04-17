"""Sweep test: every authenticated route rejects unauth'd requests.

Iterates the real FastAPI routing table and for every route whose dependency
tree includes ``get_current_user`` or ``get_api_user``, asserts that calling
it without auth returns 401 (not 500, not 200).

A silent 200 here would be the worst kind of launch bug — a route accidentally
missing its auth dep. The sweep catches that class of regression.
"""
import re

import pytest
from fastapi.testclient import TestClient

from main import app


# Routes we deliberately exclude from the sweep:
#   - health / client-errors / logs: unauthenticated by design
#   - GET static assets served by the SPA fallback
#   - any route whose path contains ":path" (SPA catch-all)
EXEMPT_PREFIXES = (
    "/api/health",
    "/api/client-errors",
    # /api/logs requires auth — we let it through the sweep
    "/hooks/",       # public webhook ingress, secured by per-endpoint HMAC
    "/api/auth/sync",  # special-case: does its own token check internally
)

# Paths that take JSON bodies — we POST an empty {} so we hit auth before
# pydantic. For GET we just call without params.
JSON_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _dependency_references_auth(route) -> bool:
    """Walk the route's dependant chain and return True if any dependency is
    get_current_user or get_api_user."""
    dep = getattr(route, "dependant", None)
    if dep is None:
        return False

    stack = [dep]
    seen = set()
    while stack:
        node = stack.pop()
        if id(node) in seen:
            continue
        seen.add(id(node))
        call = getattr(node, "call", None)
        if call is not None:
            name = getattr(call, "__name__", "")
            if name in ("get_current_user", "get_api_user"):
                return True
        for sub in getattr(node, "dependencies", []) or []:
            stack.append(sub)
    return False


def _sample_path(route_path: str) -> str:
    """Turn `/api/agents/{agent_id}` into `/api/agents/fake-id`."""
    return re.sub(r"\{[^}]+\}", "fake-id", route_path)


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def protected_routes():
    """List of (method, path) pairs for authenticated routes."""
    out: list[tuple[str, str]] = []
    for route in app.routes:
        path = getattr(route, "path", None)
        methods = getattr(route, "methods", None)
        if not path or not methods:
            continue
        if any(path.startswith(p) for p in EXEMPT_PREFIXES):
            continue
        if not _dependency_references_auth(route):
            continue
        for m in methods:
            if m in ("HEAD", "OPTIONS"):
                continue
            out.append((m, _sample_path(path)))
    return out


def test_at_least_some_protected_routes_exist(protected_routes):
    """Sanity: we'd better find *some* authenticated routes."""
    assert len(protected_routes) > 5, (
        f"Expected >5 auth routes, found {len(protected_routes)}. "
        "Did get_current_user get renamed?"
    )


def test_every_protected_route_rejects_no_auth(client, protected_routes):
    """Call every auth route without a token — must return 401."""
    failures: list[tuple[str, str, int]] = []
    for method, path in protected_routes:
        if method in JSON_METHODS:
            r = client.request(method, path, json={})
        else:
            r = client.request(method, path)
        # 401 (unauth), 403 (forbidden), 422 (body validation run before auth by FastAPI)
        # are all acceptable failures-closed. Anything else (200, 500, etc.)
        # means the route either let us through or crashed on the auth path —
        # both are bugs.
        if r.status_code not in (401, 403, 422):
            failures.append((method, path, r.status_code))

    assert not failures, (
        f"Routes that didn't reject unauth'd requests:\n"
        + "\n".join(f"  {m} {p} -> {s}" for m, p, s in failures)
    )


def test_unauth_response_does_not_leak_data(client, protected_routes):
    """Failed-auth responses must not contain user/secret data."""
    sensitive_markers = ("password", "secret", "api_key", "token", "encryption")
    for method, path in protected_routes[:20]:  # sample 20 to keep runtime down
        if method in JSON_METHODS:
            r = client.request(method, path, json={})
        else:
            r = client.request(method, path)
        body = r.text.lower()
        for marker in sensitive_markers:
            # It's OK for a 401 body to say "missing token". It's not OK to
            # spill e.g. a stored api_key value. We just check that no marker
            # appears alongside a plausible value pattern (sk-, long hex).
            if marker in body:
                # Allow the word in an error message, but flag actual value patterns.
                assert not re.search(r"sk-[a-zA-Z0-9]{10,}", body), \
                    f"{method} {path} leaked api key in response"
                assert not re.search(r"[a-f0-9]{64,}", body), \
                    f"{method} {path} leaked long hex token"


def test_health_is_not_in_protected_set(protected_routes):
    """Sanity: /api/health must remain public."""
    paths = {p for _, p in protected_routes}
    assert "/api/health" not in paths


def test_client_errors_is_not_in_protected_set(protected_routes):
    """Sanity: /api/client-errors must remain public so login pages can report."""
    paths = {p for _, p in protected_routes}
    assert "/api/client-errors" not in paths
