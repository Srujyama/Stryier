"""Pin the correct contract for /api/governance/compliance/export-options.

The endpoint at routes_compliance.py:838 returns the CATALOG of
available compliance frameworks via
``compliance_frameworks.list_available_frameworks()`` — this is what
the SPA's export-tab dropdown needs (the user picks which framework
to export, even if they don't yet track any).

An earlier loop iteration (F4) added a duplicate handler that returned
ONLY user-tracked frameworks. That shadowed the correct one and would
have left the dropdown empty for fresh users. Reverted in F5; this
test pins the correct shape so a future re-introduction of the wrong
handler trips immediately.
"""

from __future__ import annotations

import pytest


def test_export_options_handler_returns_catalog_not_user_tracked():
    """The endpoint must enumerate the global framework catalog, not
    the per-user ComplianceFramework rows. A fresh user must see all
    available options in the export dropdown."""
    import asyncio
    from routes_compliance import export_options
    from compliance_frameworks import list_available_frameworks

    out = asyncio.get_event_loop().run_until_complete(export_options())
    assert "frameworks" in out
    catalog = list_available_frameworks()
    assert out["frameworks"] == catalog, (
        "endpoint returned a different shape than the catalog — "
        "the SPA's export dropdown depends on getting the full catalog, "
        "not the user's tracked rows."
    )


def test_export_options_catalog_has_expected_shape():
    """Each catalog entry has id/name/version/controls — the
    SPA's ExportFramework interface."""
    from compliance_frameworks import list_available_frameworks

    catalog = list_available_frameworks()
    assert len(catalog) > 0, "catalog must have at least one framework"
    for entry in catalog:
        assert set(entry.keys()) == {"id", "name", "version", "controls"}
        assert isinstance(entry["controls"], list)


def test_only_one_export_options_route_registered():
    """Two @router.get('/export-options') decorators in the same router
    means the SECOND one wins silently. Catch any future duplicate
    registration so the dropdown can't be silently shadowed."""
    import routes_compliance

    matches = [
        r for r in routes_compliance.router.routes
        if getattr(r, "path", "") == "/api/governance/compliance/export-options"
        and "GET" in getattr(r, "methods", set())
    ]
    assert len(matches) == 1, (
        f"expected exactly one /export-options handler, found {len(matches)}. "
        "Duplicate registrations silently shadow the earlier-defined one."
    )
