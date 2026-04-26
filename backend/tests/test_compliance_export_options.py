"""F4: regression test for /api/governance/compliance/export-options.

Found 2026-04-26 by the autonomous loop's frontend↔backend route audit:
src/pages/CompliancePage.tsx:232 was calling
``GET /api/governance/compliance/export-options`` and getting a bare
404, leaving the export-tab framework dropdown empty for every user.
CLAUDE.md rule #1 violation.

Endpoint added in routes_compliance.py — these tests pin its contract
so a future rename or removal of the endpoint trips a test before
it ships.
"""

from __future__ import annotations

import pytest


@pytest.mark.asyncio
async def test_export_options_returns_empty_frameworks_on_fresh_user(db_session):
    """A brand-new user has no compliance frameworks tracked. The
    endpoint must return ``{frameworks: []}`` — never 5xx, never a
    fabricated dropdown entry."""
    from models import User
    from routes_compliance import list_export_options

    u = User(id="export-empty", email="ee@e.co", hashed_password="x", name="EE")
    db_session.add(u)
    await db_session.commit()

    out = await list_export_options(user=u, db=db_session)
    assert out == {"frameworks": []}


@pytest.mark.asyncio
async def test_export_options_returns_user_frameworks_in_dropdown_shape(db_session):
    """A user with tracked frameworks gets each one as a dropdown
    option with the SPA's ExportFramework shape:
    {id, name, version, controls[]}."""
    from models import User, ComplianceFramework
    from routes_compliance import list_export_options

    u = User(id="export-with-fws", email="ewf@e.co", hashed_password="x", name="EWF")
    db_session.add(u)
    fw1 = ComplianceFramework(
        id="fw-1", user_id=u.id,
        framework_key="soc2_2017", name="SOC 2 (2017)",
        total_requirements=100, completed_requirements=10,
    )
    fw2 = ComplianceFramework(
        id="fw-2", user_id=u.id,
        framework_key="hipaa", name="HIPAA",
        total_requirements=50, completed_requirements=0,
    )
    db_session.add(fw1)
    db_session.add(fw2)
    await db_session.commit()

    out = await list_export_options(user=u, db=db_session)
    fws = out["frameworks"]
    assert len(fws) == 2

    # ExportFramework shape from src/pages/CompliancePage.tsx:202
    for fw in fws:
        assert set(fw.keys()) == {"id", "name", "version", "controls"}
        assert isinstance(fw["controls"], list)

    # Stable identifier (framework_key) flows through as id and version
    keys = sorted(fw["id"] for fw in fws)
    assert keys == ["hipaa", "soc2_2017"]


@pytest.mark.asyncio
async def test_export_options_isolates_other_users(db_session):
    """The endpoint must filter by user_id — no cross-tenant framework
    leakage in the export dropdown."""
    from models import User, ComplianceFramework
    from routes_compliance import list_export_options

    me = User(id="me", email="me@e.co", hashed_password="x", name="Me")
    other = User(id="other", email="o@e.co", hashed_password="x", name="Other")
    db_session.add(me)
    db_session.add(other)

    # Other user's framework — must NOT appear in my dropdown.
    other_fw = ComplianceFramework(
        id="o-fw", user_id=other.id,
        framework_key="iso27001", name="ISO 27001",
        total_requirements=200, completed_requirements=200,
    )
    db_session.add(other_fw)
    await db_session.commit()

    out = await list_export_options(user=me, db=db_session)
    assert out == {"frameworks": []}
