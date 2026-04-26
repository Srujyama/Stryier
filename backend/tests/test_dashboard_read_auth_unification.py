"""F2: dashboard read endpoints accept MCP tokens (one-pipeline-three-transports).

Per MISSION.md, MCP tokens are first-class auth for the user's own
data. Before this change, /api/dashboard, /api/budget*, /api/byok/usage,
/api/audit*, /api/logs all used Depends(get_current_user) which is
Firebase-only — agents using their MCP token got 401 on the same
data they could write to via /api/mcp.

Tier A (READ-only GETs) is now unified to get_current_user_or_api_key.
Tier B (POST/PUT/PATCH/DELETE — mutating) is intentionally NOT
extended; MCP tokens cannot mutate billing config or BYOK keys via
HTTP routes. That's a deliberate scope boundary, codified here as a
regression test.
"""

from __future__ import annotations

import pytest


# ── Tier A: read endpoints must accept MCP tokens ───────────────────────


def _read_endpoints():
    """The exact list of GETs that should accept MCP tokens after F2.

    Paths are the FULL routed path (router prefix + path), since
    FastAPI stores them that way on ``router.routes[*].path``.
    """
    return [
        ("routes_dashboard", "router", "/api/dashboard"),
        ("routes_budget", "router", "/api/budget"),
        ("routes_budget", "router", "/api/budget/budgets"),
        ("routes_budget", "router", "/api/budget/spend"),
        ("routes_budget", "router", "/api/budget/reservations"),
        ("routes_budget", "router", "/api/budget/logs"),
        ("routes_budget", "router", "/api/budget/analytics"),
        ("routes_budget", "router", "/api/budget/export"),
        ("routes_byok", "router", "/api/byok/usage"),
        ("routes_audit", "router", "/api/audit"),
        ("routes_audit", "router", "/api/audit/stats"),
        ("routes_audit", "router", "/api/audit/anomalies"),
        ("routes_audit", "router", "/api/audit/compliance-report"),
    ]


def test_tier_a_read_routes_use_dual_auth_dependency():
    """Every Tier A read route must depend on
    ``get_current_user_or_api_key``, not ``get_current_user``. This
    catches a regression where someone reverts a route back to
    Firebase-only auth without realizing it locks out MCP-token
    callers."""
    import importlib
    from fastapi.dependencies.utils import get_dependant

    expected_dep_name = "get_current_user_or_api_key"

    failures = []
    for module_name, attr, path in _read_endpoints():
        mod = importlib.import_module(module_name)
        router = getattr(mod, attr)
        # Find the route by path + method=GET
        route_match = None
        for r in router.routes:
            if getattr(r, "path", None) == path and "GET" in getattr(r, "methods", set()):
                route_match = r
                break
        if route_match is None:
            failures.append(f"{module_name}{path}: route not found in router")
            continue

        # Walk the dependant tree for a User dependency.
        dependant = get_dependant(path=path, call=route_match.endpoint)
        names = []
        for sub in dependant.dependencies:
            if sub.call is not None:
                names.append(getattr(sub.call, "__name__", str(sub.call)))
        if expected_dep_name not in names:
            failures.append(
                f"{module_name} GET {path}: expected dep {expected_dep_name!r}, "
                f"got {names}"
            )

    assert not failures, "Tier A auth-unification regressions:\n  " + "\n  ".join(failures)


def test_main_api_logs_uses_dual_auth_dependency():
    """``/api/logs`` is mounted at app-level (not via a router), so it
    needs its own check."""
    from fastapi.dependencies.utils import get_dependant
    import main

    route_match = None
    for r in main.app.routes:
        if getattr(r, "path", None) == "/api/logs" and "GET" in getattr(r, "methods", set()):
            route_match = r
            break
    assert route_match is not None, "/api/logs route not found"

    dependant = get_dependant(path="/api/logs", call=route_match.endpoint)
    names = [getattr(s.call, "__name__", str(s.call)) for s in dependant.dependencies if s.call is not None]
    assert "get_current_user_or_api_key" in names, \
        f"/api/logs lost its dual-auth dependency: {names}"


# ── Tier B: write endpoints must STILL be Firebase-only ─────────────────


def _write_endpoints():
    """Mutating endpoints that must stay Firebase-only — extending MCP
    token auth to these would let an agent change the user's billing
    or revoke its own keys, which is not a desired capability today."""
    return [
        ("routes_budget", "router", "PUT", "/api/budget"),
        ("routes_budget", "router", "POST", "/api/budget/budgets"),
        ("routes_budget", "router", "PATCH", "/api/budget/budgets/{budget_id}"),
        ("routes_budget", "router", "DELETE", "/api/budget/budgets/{budget_id}"),
        ("routes_budget", "router", "POST", "/api/budget/pause"),
        ("routes_budget", "router", "POST", "/api/budget/resume"),
        ("routes_byok", "router", "POST", "/api/byok/chat"),
        ("routes_byok", "router", "POST", "/api/byok/validate"),
    ]


def test_tier_b_write_routes_still_firebase_only():
    """The MCP-token expansion is read-only by design. If someone
    accidentally extends it to a mutating route, this test catches
    it before deploy."""
    import importlib
    from fastapi.dependencies.utils import get_dependant

    breaches = []
    for module_name, attr, method, path in _write_endpoints():
        mod = importlib.import_module(module_name)
        router = getattr(mod, attr)
        route_match = None
        for r in router.routes:
            if getattr(r, "path", None) == path and method in getattr(r, "methods", set()):
                route_match = r
                break
        if route_match is None:
            # Route may have been removed legitimately; not a breach.
            continue
        dependant = get_dependant(path=path, call=route_match.endpoint)
        names = [getattr(s.call, "__name__", str(s.call)) for s in dependant.dependencies if s.call is not None]
        if "get_current_user_or_api_key" in names:
            breaches.append(f"{module_name} {method} {path}: now accepts MCP tokens (deliberate scope breach)")

    assert not breaches, (
        "Tier B (write) routes accidentally extended to MCP-token auth:\n  "
        + "\n  ".join(breaches)
        + "\n\nThis is a real product decision, not a refactor — STOP and ask "
          "whether agents should be able to change billing / revoke keys via HTTP."
    )
