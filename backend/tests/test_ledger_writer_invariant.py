"""F8 invariant: only the canonical writer constructs AccountabilityLedger.

MISSION.md (and CLAUDE.md):
> All three layers share the same ledger. Every call goes through
> ``governance_engine.evaluate_action`` and writes an
> ``AccountabilityLedger`` row on the per-user hash chain. Do not add
> a governance surface that writes somewhere else.

Originally (2026-04-26) this rule was violated by:
  * ``backend/routes_byok.py`` — wrote a ledger row directly with a
    home-grown integrity_hash that had NO previous_hash linkage.
  * ``backend/routes_platform_connectors.py`` — wrote a ledger row
    directly without setting integrity_hash AT ALL.

Both produced rows that failed the chain-walker's previous_hash check
in ``backend/ledger_verify.py``. Any user who used either feature had a
corrupted chain.

**Fix shipped 2026-04-26 (option A from
``docs/loop-question-2026-04-26-ledger-writers.md``)**: both writers
now route through ``governance_engine.append_observation``, the
single non-pipeline-but-still-canonical chain writer.

This test scans the codebase for direct ``AccountabilityLedger(``
constructor calls and asserts only the canonical writer is allowed.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest


REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND = REPO_ROOT
SRC_FILES = list(BACKEND.rglob("*.py"))


# Files that ARE allowed to construct AccountabilityLedger rows directly.
# Every other file scanned by this test that calls
# ``AccountabilityLedger(`` is a MISSION violation.
ALLOWED_WRITERS = {
    "governance_engine.py",  # canonical pipeline + append_observation writer
    "models.py",             # the class definition itself
}

# Known-broken files. Empty after the F8 fix landed 2026-04-26 — both
# original violators (routes_byok.py + routes_platform_connectors.py)
# now call governance_engine.append_observation. If a new bypass writer
# appears, the main test fails immediately.
KNOWN_VIOLATIONS: set[str] = set()


def _files_constructing_ledger_directly() -> set[str]:
    """Return basenames of every file that calls ``AccountabilityLedger(``
    AS A CONSTRUCTOR (not just docstring/comment mentions like
    "AccountabilityLedger (agent actions)").

    Detection: the open paren is immediately followed by either a
    newline + indentation (constructor with kwargs on next line) or an
    ``id=`` / ``user_id=`` keyword arg. Both patterns are unique to
    actual constructor calls — docstrings won't match.
    """
    pattern = re.compile(
        r"\bAccountabilityLedger\(\s*\n\s*[a-z_][a-z_0-9]*\s*="
        r"|"
        r"\bAccountabilityLedger\(\s*[a-z_][a-z_0-9]*\s*=",
        re.IGNORECASE,
    )
    hits = set()
    for f in SRC_FILES:
        s = str(f)
        if "/tests/" in s or "/__pycache__/" in s or "/alembic/versions/" in s:
            continue
        try:
            text = f.read_text(encoding="utf-8")
        except Exception:
            continue
        if pattern.search(text):
            hits.add(f.name)
    return hits


def test_only_canonical_writer_constructs_ledger_rows():
    """No file outside ALLOWED_WRITERS may construct AccountabilityLedger
    rows directly. Every governance-decision write goes through
    ``governance_engine.evaluate_action`` (called by ``mcp.pipeline.run``).
    Every observation-only write goes through
    ``governance_engine.append_observation``."""
    actual = _files_constructing_ledger_directly()
    expected = ALLOWED_WRITERS | KNOWN_VIOLATIONS

    new_violations = actual - expected
    assert not new_violations, (
        f"NEW ledger writer(s) detected outside the canonical pipeline: "
        f"{sorted(new_violations)}. MISSION.md prohibits this. "
        f"Route through ``governance_engine.evaluate_action`` (decisions) "
        f"or ``governance_engine.append_observation`` (already-realized "
        f"outcomes) instead."
    )

    # If a known violation is fixed (no longer in the set of writers),
    # the test should NUDGE the operator to also drop it from
    # KNOWN_VIOLATIONS so the grandfather list stays honest.
    fixed = KNOWN_VIOLATIONS - actual
    if fixed:
        pytest.fail(
            f"Known-violation file(s) {sorted(fixed)} no longer construct "
            f"AccountabilityLedger directly — drop them from KNOWN_VIOLATIONS "
            f"in this test so a future regression actually trips the suite."
        )


def test_byok_writer_routes_through_append_observation():
    """F8 fix landed: routes_byok.py no longer constructs
    AccountabilityLedger directly. Pin the fix so any future regression
    that re-introduces the bypass writer trips the suite."""
    src = (BACKEND / "routes_byok.py").read_text()
    assert "append_observation" in src, (
        "routes_byok.py must call governance_engine.append_observation "
        "to record BYOK ledger rows on the canonical chain."
    )
    bad_pattern = re.compile(
        r"hash_input\s*=\s*f?[\"'][^\"']*\{entry\.id\}[^\"']*\{entry\.user_id\}[^\"']*"
    )
    assert not bad_pattern.search(src), (
        "Detected the F8 bug pattern (hash_input without previous_hash) "
        "back in routes_byok.py. Use append_observation instead."
    )


def test_platform_connectors_writer_routes_through_append_observation():
    """F8 fix landed: routes_platform_connectors.py no longer constructs
    AccountabilityLedger directly. Pin the fix so a future regression
    that re-introduces the unhashed direct write trips the suite."""
    src = (BACKEND / "routes_platform_connectors.py").read_text()
    assert "append_observation" in src, (
        "routes_platform_connectors.py must call "
        "governance_engine.append_observation when importing platform "
        "runs onto the canonical chain."
    )
