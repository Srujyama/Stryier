"""F8: regression test that pins MISSION.md's "single ledger writer" rule.

MISSION.md (and CLAUDE.md):
> All three layers share the same ledger. Every call goes through
> ``governance_engine.evaluate_action`` and writes an
> ``AccountabilityLedger`` row on the per-user hash chain. Do not add
> a governance surface that writes somewhere else.

Today this rule is violated by:
  * ``backend/routes_byok.py`` — writes a ledger row directly with a
    home-grown integrity_hash that has NO previous_hash linkage.
  * ``backend/routes_platform_connectors.py`` — writes a ledger row
    directly without setting integrity_hash AT ALL.

Both produce rows that will fail the chain-walker's previous_hash
check in ``backend/ledger_verify.py``. Any user who's used either
feature has a corrupted chain.

This test scans the codebase for every direct ``AccountabilityLedger(``
constructor call and asserts only the canonical writer
(``governance_engine.py``) is allowed. New violations trip the test
before they ship.

The actual fix for the existing violations requires a redesign
(routing BYOK + platform-import through the pipeline), which is too
big for one loop iteration — captured as F8.1 + F8.2 follow-up
tasks for the operator.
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
    "governance_engine.py",  # the canonical pipeline writer
    "models.py",             # the class definition itself
}

# Known-broken files captured today. Each has a follow-up task to
# route through the pipeline. While they exist, this set documents
# the technical debt; the test asserts NO NEW writers appear.
KNOWN_VIOLATIONS = {
    "routes_byok.py",
    "routes_platform_connectors.py",
}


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
    rows directly. Every governance-decision write must go through
    ``governance_engine.evaluate_action`` (called by ``mcp.pipeline.run``).

    KNOWN_VIOLATIONS are grandfathered until the operator schedules the
    fix — but no NEW violations may appear.
    """
    actual = _files_constructing_ledger_directly()
    expected = ALLOWED_WRITERS | KNOWN_VIOLATIONS

    new_violations = actual - expected
    assert not new_violations, (
        f"NEW ledger writer(s) detected outside the canonical pipeline: "
        f"{sorted(new_violations)}. MISSION.md prohibits this. "
        f"Route through ``governance_engine.evaluate_action`` instead. "
        f"If the writer is a one-shot legitimate exception, add it to "
        f"ALLOWED_WRITERS in this test with a comment explaining why."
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


def test_byok_ledger_writer_lacks_chain_linkage():
    """Pin the specific bug in routes_byok.py so the operator's
    eventual fix has a concrete acceptance criterion. Today the
    file's hash_input does NOT include previous_hash; once it does
    (or — preferred — once the writer is removed and BYOK calls go
    through the pipeline), this xfail can be flipped."""
    src = (BACKEND / "routes_byok.py").read_text()
    bad_pattern = re.compile(
        r"hash_input\s*=\s*f?[\"'][^\"']*\{entry\.id\}[^\"']*\{entry\.user_id\}[^\"']*"
    )
    chain_writer_block = src.split("def _record_ledger")[-1].split("def ")[0] if "_record_ledger" in src else src
    if bad_pattern.search(src) and "previous_hash" not in chain_writer_block:
        pytest.xfail(
            "routes_byok.py:_record_ledger still computes integrity_hash "
            "without previous_hash. F8 follow-up: route BYOK through the "
            "pipeline so the canonical chain writer handles it."
        )


def test_platform_connectors_ledger_writer_lacks_integrity_hash():
    """routes_platform_connectors.py:640 builds an AccountabilityLedger
    row with NO integrity_hash set at all. The chain walker treats
    NULL/empty integrity_hash as a chain break."""
    src = (BACKEND / "routes_platform_connectors.py").read_text()
    m = re.search(
        r"AccountabilityLedger\(([\s\S]{0,1500}?)\bdb\.add\(",
        src,
    )
    if m:
        block = m.group(1)
        if "integrity_hash" not in block:
            pytest.xfail(
                "routes_platform_connectors.py constructs AccountabilityLedger "
                "without setting integrity_hash. The row will break the user's "
                "hash chain. F8 follow-up: route platform-run import through "
                "the pipeline."
            )
