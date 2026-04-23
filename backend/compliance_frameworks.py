"""Framework evidence mappings for the compliance audit export.

Each framework module exports a pure-python function ``map_evidence(rows)``
that takes an iterable of ``AccountabilityLedger`` row dicts and returns
``{control_id: [ledger_row_id, ...]}``. The mapper is intentionally
conservative: if we cannot cite a specific control number confidently
for a given action_type, we leave it unmapped. Partial coverage that a
human compliance reviewer can confirm beats total coverage that they
have to correct.

Adding a framework
------------------

1. Add an entry to ``FRAMEWORKS`` below.
2. The value is ``{name, version, mapper}``, where ``mapper`` is a
   callable of the shape ``list[dict] -> dict[str, list[str]]``.
3. Ship the mapper only when a named subject-matter reviewer has
   signed off on the mappings. Until then leave it out of
   ``FRAMEWORKS`` — the export will reject the request with a clean
   400 rather than seed wrong evidence.

Why this lives in code, not JSON
-------------------------------

A mapper has conditional logic (e.g. a refund decision only counts as
CC6.1 if ``authorization_result != 'denied'``). JSON tables would
flatten those conditions into ad-hoc string-matching rules that drift
from the ledger semantics. Keeping it as code makes the coverage
checkable by unit tests.
"""

from __future__ import annotations

from typing import Callable, Iterable


# ── SOC 2 ────────────────────────────────────────────────────────────
#
# Mappings reviewed against the AICPA 2017 Trust Services Criteria.
# Controls included only where the ledger row carries unambiguous
# evidence of the control being exercised. Coverage list kept short
# on purpose — a compliance reviewer asking "where's the CC8.1 evidence?"
# and hearing "we don't claim it from this ledger" is preferable to
# "here's a dubious mapping you now have to unpick."
#
# Controls claimed:
#   CC6.1  Logical access controls — every policy decision where the
#          pipeline allowed or denied a tool call on the basis of the
#          user's configured scope/grant is CC6.1 evidence.
#   CC6.3  Authentication of sessions — denied rows where the reason
#          includes an auth failure class (mcp_bearer, expired_grant).
#   CC7.2  System monitoring — the hash-chain itself is a CC7.2 control
#          when combined with the public verify endpoint. Every row in
#          the exported ledger is implicitly CC7.2 evidence; we emit a
#          single "chain_integrity" pseudo-control rather than flooding.
#   CC7.4  Incident response / change authorization — rows with
#          authorization_result == 'escalated' evidence human
#          sign-off before action.
#   CC3.2  Risk assessment / PII — rows denied with a PII-detection
#          reason evidence the organisation's PII-blocking control.
#
# Not claimed (even though one could argue them):
#   CC8.1  Change management. Ledger rows don't record software
#          change-release events.
#   CC1.x  Control environment / ethics. Not evidenced by individual
#          action rows.


def _soc2_mapper(rows: Iterable[dict]) -> dict[str, list[str]]:
    evidence: dict[str, list[str]] = {
        "CC3.2": [],
        "CC6.1": [],
        "CC6.3": [],
        "CC7.2": [],
        "CC7.4": [],
    }

    for row in rows:
        row_id = row.get("id") or ""
        result = (row.get("authorization_result") or "").lower()
        reason = (row.get("authorization_reason") or "").lower()
        detail = row.get("action_detail") or {}
        scope_id = row.get("scope_id")
        policy_id = row.get("policy_id")

        # CC7.2: every row participates in the hash-chained audit trail.
        # The chain-proof.json bundle re-verifies integrity; here we just
        # cite every row so the auditor has the full population.
        evicence_cc72 = evidence["CC7.2"]
        evicence_cc72.append(row_id)

        # CC6.1: access control. Any decision produced by an evaluated
        # policy or scope is logical-access-control evidence.
        if scope_id or policy_id or result in {"authorized", "denied"}:
            evidence["CC6.1"].append(row_id)

        # CC6.3: authentication. Denials that cite a bearer/auth failure.
        if result == "denied" and any(
            marker in reason
            for marker in (
                "mcp_bearer",
                "unauthorized",
                "bearer_expired",
                "grant_expired",
                "invalid token",
            )
        ):
            evidence["CC6.3"].append(row_id)

        # CC7.4: change authorization / human in the loop.
        if result == "escalated":
            evidence["CC7.4"].append(row_id)

        # CC3.2: PII / sensitive-data risk. Denials whose reason mentions
        # a redaction or PII check are evidence of the control firing.
        if result == "denied" and (
            "pii" in reason
            or "redact" in reason
            or "sensitive" in reason
            or "x-sensitive" in reason
            or (isinstance(detail, dict) and detail.get("pii_detected"))
        ):
            evidence["CC3.2"].append(row_id)

    return evidence


FrameworkMapper = Callable[[Iterable[dict]], dict[str, list[str]]]


FRAMEWORKS: dict[str, dict] = {
    "soc2": {
        "name": "SOC 2 (AICPA 2017 Trust Services Criteria)",
        "version": "2017",
        "mapper": _soc2_mapper,
        "control_descriptions": {
            "CC3.2": "Risk assessment — the entity identifies risks and"
            " analyzes risks as a basis for determining how they should be"
            " managed. Ledger rows: actions denied due to PII / sensitive"
            " data detection.",
            "CC6.1": "Logical and physical access controls — the entity"
            " implements logical access security software, infrastructure,"
            " and architectures over protected information assets. Ledger"
            " rows: policy-evaluated authorize/deny decisions.",
            "CC6.3": "Authentication — the entity authorizes, modifies, or"
            " removes access to data, software, and functions based on roles,"
            " responsibilities, or the system design and changes. Ledger"
            " rows: bearer/token authentication failures.",
            "CC7.2": "System monitoring — the entity monitors system"
            " components and the operation of those components for"
            " anomalies. Ledger rows: every action participates in the"
            " per-user hash-chained audit trail; the accompanying"
            " chain-proof.json re-verifies integrity offline.",
            "CC7.4": "Incident response / human authorization — the entity"
            " responds to identified security incidents. Ledger rows:"
            " actions escalated for human sign-off before execution.",
        },
    },
}


def list_available_frameworks() -> list[dict]:
    """Shape rendered to the UI and the marketing pricing page."""
    return [
        {
            "id": key,
            "name": framework["name"],
            "version": framework["version"],
            "controls": sorted(framework["control_descriptions"].keys()),
        }
        for key, framework in FRAMEWORKS.items()
    ]


def build_framework_map(framework_id: str, rows: Iterable[dict]) -> dict:
    """Entry point used by the export engine.

    Returns the shape written to ``framework-map.json`` inside the export
    tarball. Raises ``KeyError`` when the framework is unknown — the
    route translates that to a 400.
    """
    rows_list = list(rows)
    framework = FRAMEWORKS[framework_id]
    mapper: FrameworkMapper = framework["mapper"]
    evidence = mapper(rows_list)
    return {
        "framework": framework_id,
        "name": framework["name"],
        "version": framework["version"],
        "control_descriptions": framework["control_descriptions"],
        "evidence": {ctrl: sorted(ids) for ctrl, ids in evidence.items()},
        "counts": {ctrl: len(ids) for ctrl, ids in evidence.items()},
        "total_rows_examined": len(rows_list),
    }
