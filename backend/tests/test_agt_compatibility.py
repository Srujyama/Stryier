"""Compatibility tests between Stryda and Microsoft's Agent Governance Toolkit.

Stryda positions itself as an **AGT-compatible hosted SaaS** — not a fork.
These tests prove the claim:

* :class:`TestPolicyRoundTrip` — an AGT policy document translates into
  Stryda ``GovernancePolicy`` rows and, when translated back, is
  byte-identical modulo field ordering. ``to_agt_policy`` is lossless on
  rows that were originally imported from AGT.

* :class:`TestEvidenceBundle` — a Stryda ``compliance_export`` tarball
  translates into an AGT ``agt-runtime-evidence/v1`` JSON document.
  The resulting bundle passes our in-tree Python reimplementation of
  the AGT strict-mode verifier (see ``agt_compatibility.agt_verify_result``).

* :class:`TestOWASPAgenticTop10` — exercises Stryda's pipeline semantics
  for each ASI-01…ASI-10 attack vector in the OWASP Agentic Top 10
  (2026 draft). The expected policy outcome (``allow``/``deny``/``audit``)
  mirrors the mapping in AGT's ``docs/OWASP-COMPLIANCE.md``. Each test
  cites the AGT source that specifies the vector.

Source citations for the OWASP vectors come from the AGT repo at
``/Users/srujanyamali/Downloads/Stryda/agent-governance-toolkit-main/
docs/OWASP-COMPLIANCE.md`` (MIT, Microsoft, 2026). No AGT code is
lifted — these tests construct policies in the AGT schema and assert
that Stryda's translated enforcement produces the same decision.
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import tarfile
from datetime import datetime, timezone

import pytest

from agt_compatibility import (
    AGT_EVIDENCE_SCHEMA,
    agt_verify_result,
    evaluate_agt_document,
    evaluate_agt_rule,
    from_agt_policy,
    hash_agt_bundle,
    to_agt_evidence_bundle,
    to_agt_policy,
)
from models import GovernancePolicy, User, new_id


# ── Test data ─────────────────────────────────────────────────────────


def _agt_policy_minimal() -> dict:
    """Mirrors examples/policies/production/minimal.yaml from AGT."""
    return {
        "version": "1.0",
        "name": "minimal-governance",
        "description": "Minimal governance for low-risk environments.",
        "rules": [
            {
                "name": "block-delete-file",
                "condition": {"field": "action", "operator": "eq", "value": "delete_file"},
                "action": "deny",
                "priority": 100,
                "message": "File deletion requires manual intervention",
            },
            {
                "name": "block-drop-table",
                "condition": {"field": "action", "operator": "eq", "value": "drop_table"},
                "action": "deny",
                "priority": 100,
                "message": "Database schema changes are not permitted",
            },
            {
                "name": "block-execute-code",
                "condition": {"field": "action", "operator": "eq", "value": "execute_code"},
                "action": "deny",
                "priority": 100,
                "message": "Arbitrary code execution is blocked",
            },
        ],
        "defaults": {"action": "allow", "max_tool_calls": 100},
    }


def _agt_policy_strict() -> dict:
    """Mirrors examples/policies/production/strict.yaml from AGT."""
    return {
        "version": "1.0",
        "name": "strict-governance",
        "description": "Maximum-security allowlist-only governance.",
        "rules": [
            {
                "name": "block-secrets-in-output",
                "condition": {
                    "field": "output",
                    "operator": "matches",
                    "value": r"(?i)(api[_-]?key|password|secret|token)[:\s=]+\S{8,}",
                },
                "action": "deny",
                "priority": 100,
                "message": "Credential pattern detected in output",
            },
            {
                "name": "block-pii",
                "condition": {
                    "field": "output",
                    "operator": "matches",
                    "value": r"\b\d{3}-\d{2}-\d{4}\b",
                },
                "action": "deny",
                "priority": 100,
                "message": "PII detected in output",
            },
            {
                "name": "allow-read-file",
                "condition": {"field": "action", "operator": "eq", "value": "read_file"},
                "action": "allow",
                "priority": 50,
                "message": "",
            },
            {
                "name": "allow-search",
                "condition": {"field": "action", "operator": "eq", "value": "web_search"},
                "action": "allow",
                "priority": 50,
                "message": "",
            },
        ],
        "defaults": {"action": "deny", "max_tool_calls": 10},
    }


def _mk_user(email: str = "agt@test.local") -> User:
    return User(
        id=new_id(),
        email=email,
        hashed_password="x" * 16,
        name="AGT Tester",
        plan="compliance",
    )


def _normalise_doc(doc: dict) -> dict:
    """Canonicalise an AGT document for byte-compare: sort rules by name
    and drop the transient ``_stryda_user_id`` key we inject during
    import."""
    out = {k: v for k, v in doc.items() if not k.startswith("_")}
    rules = sorted(out.get("rules", []), key=lambda r: r["name"])
    out["rules"] = rules
    return out


# ── 1. Policy round-trip ──────────────────────────────────────────────


class TestPolicyRoundTrip:
    def test_agt_to_stryda_creates_one_policy_per_rule(self):
        doc = _agt_policy_minimal()
        doc["_stryda_user_id"] = "user-123"

        policies = from_agt_policy(doc)

        assert len(policies) == 3
        for p in policies:
            assert p.user_id == "user-123"
            assert p.status == "active"
            assert p.enforcement_action == "block"  # AGT 'deny' → Stryda 'block'
            assert "agt" in p.config
            assert "rule" in p.config["agt"]

    def test_agt_to_stryda_preserves_rule_verbatim(self):
        doc = _agt_policy_strict()
        doc["_stryda_user_id"] = "user-abc"

        policies = from_agt_policy(doc)

        for original_rule, policy in zip(doc["rules"], policies):
            # Rule list preserved in source order — from_agt_policy iterates
            # rules in order and emits policies in order.
            assert policy.config["agt"]["rule"] == original_rule

    def test_round_trip_is_byte_compare_equivalent(self):
        """from_agt_policy → to_agt_policy re-emits the exact same document
        (modulo rule ordering and the _stryda_user_id injection)."""
        original = _agt_policy_strict()
        imported = dict(original)  # shallow copy
        imported["_stryda_user_id"] = "user-xyz"

        policies = from_agt_policy(imported)
        emitted = to_agt_policy(policies)

        # Compare canonical JSON
        assert _normalise_doc(emitted) == _normalise_doc(original)

    def test_round_trip_two_passes_is_stable(self):
        original = _agt_policy_minimal()
        imported = dict(original)
        imported["_stryda_user_id"] = "user-1"

        emitted_1 = to_agt_policy(from_agt_policy(imported))

        # Second pass
        emitted_1["_stryda_user_id"] = "user-2"
        emitted_2 = to_agt_policy(from_agt_policy(emitted_1))

        assert _normalise_doc(emitted_1) == _normalise_doc(emitted_2)

    def test_hand_authored_stryda_policy_emits_synthetic_agt_rule(self):
        """Policies without a ``config["agt"]`` envelope (hand-authored in
        the Stryda UI) still emit a valid AGT document — best-effort."""
        policy = GovernancePolicy(
            id=new_id(),
            user_id="user-1",
            name="block-dangerous",
            description="Blocks dangerous calls",
            policy_type="approval",
            severity="high",
            config={"action_patterns": ["payments.refund"]},
            status="active",
            enforcement_action="block",
            scope="all",
        )

        emitted = to_agt_policy([policy])

        assert emitted["rules"][0]["action"] == "deny"
        assert emitted["rules"][0]["condition"]["field"] == "tool_name"
        assert "payments.refund" in emitted["rules"][0]["condition"]["value"]

    def test_empty_policy_list_emits_empty_document(self):
        emitted = to_agt_policy([])
        assert emitted["rules"] == []
        assert emitted["defaults"]["action"] == "allow"

    def test_rejects_unknown_operator(self):
        doc = {
            "version": "1.0",
            "name": "bad",
            "rules": [
                {
                    "name": "bad-rule",
                    "condition": {
                        "field": "x",
                        "operator": "regex",  # not in AGT schema
                        "value": ".*",
                    },
                    "action": "deny",
                }
            ],
            "_stryda_user_id": "u",
        }
        with pytest.raises(ValueError, match="AGT operator must be one of"):
            from_agt_policy(doc)

    def test_rejects_unknown_action(self):
        doc = {
            "version": "1.0",
            "name": "bad",
            "rules": [
                {
                    "name": "bad-rule",
                    "condition": {"field": "x", "operator": "eq", "value": "y"},
                    "action": "quarantine",  # not in AGT schema
                }
            ],
            "_stryda_user_id": "u",
        }
        with pytest.raises(ValueError, match="AGT rule 'action'"):
            from_agt_policy(doc)

    def test_rejects_missing_user_id(self):
        with pytest.raises(ValueError, match="_stryda_user_id"):
            from_agt_policy({"version": "1.0", "name": "x", "rules": []})


# ── 2. Evidence bundle translation + verifier ────────────────────────


class TestEvidenceBundle:
    """Build a real Stryda compliance export → translate → verify."""

    @pytest.fixture
    def stryda_export_bytes(self) -> bytes:
        """Hand-build a minimal Stryda-shape tarball.

        Going through the full ``build_export_bytes`` path is exercised
        in ``test_compliance_export.py``; here we care only that the
        translator correctly reads the manifest + ledger rows.
        """
        manifest = {
            "schema_version": 1,
            "export_tool": "stryda-compliance-export",
            "generated_at": "2026-04-23T12:00:00+00:00",
            "user_id": "user-1",
            "user_email": "export@test.local",
            "date_range": {"start": "2026-04-01", "end": "2026-04-23"},
            "row_counts": {"exported": 3},
            "integrity": {
                "ledger_jsonl_sha256": "0" * 64,
                "chain_root": "f" * 64,
                "chain_algorithm": "sha256",
            },
            "public_verify_endpoint": "/api/ledger/verify",
            "public_jwks_endpoint": "/api/.well-known/jwks.json",
        }
        ledger_rows = [
            {
                "id": "e-1",
                "tool_name": "stryda.check_action",
                "action_type": "payments.refund",
                "authorization_result": "authorized",
            },
            {
                "id": "e-2",
                "tool_name": "stryda.check_action",
                "action_type": "comms.send_slack",
                "authorization_result": "authorized",
            },
            {
                "id": "e-3",
                "tool_name": "stryda.record_outcome",
                "action_type": "payments.refund",
                "authorization_result": "denied",
            },
        ]
        ledger_bytes = (
            "\n".join(
                json.dumps(r, sort_keys=True, separators=(",", ":"))
                for r in ledger_rows
            )
            + "\n"
        ).encode("utf-8")
        manifest_bytes = json.dumps(manifest, sort_keys=True).encode("utf-8")

        raw = io.BytesIO()
        with tarfile.open(fileobj=raw, mode="w") as tar:
            info = tarfile.TarInfo("manifest.json")
            info.size = len(manifest_bytes)
            tar.addfile(info, io.BytesIO(manifest_bytes))
            info = tarfile.TarInfo("ledger.jsonl")
            info.size = len(ledger_bytes)
            tar.addfile(info, io.BytesIO(ledger_bytes))
        return gzip.compress(raw.getvalue())

    def test_translation_produces_v1_schema(self, stryda_export_bytes):
        bundle = to_agt_evidence_bundle(stryda_export_bytes)
        evidence = json.loads(bundle.decode("utf-8"))

        assert evidence["schema"] == AGT_EVIDENCE_SCHEMA
        assert "deployment" in evidence
        deployment = evidence["deployment"]
        assert deployment["identity"]["enabled"] is True
        assert deployment["audit_sink"]["enabled"] is True
        assert deployment["audit_sink"]["target"] == "/api/ledger/verify"

    def test_translation_lists_registered_tools(self, stryda_export_bytes):
        bundle = to_agt_evidence_bundle(stryda_export_bytes)
        evidence = json.loads(bundle.decode("utf-8"))

        tools = evidence["deployment"]["registered_tools"]
        assert "stryda.check_action" in tools
        assert "stryda.record_outcome" in tools

    def test_translated_bundle_passes_agt_verifier(self, stryda_export_bytes):
        bundle = to_agt_evidence_bundle(stryda_export_bytes)
        result = agt_verify_result(bundle)

        assert result["valid"] is True, result["failures"]
        assert result["failures"] == []

    def test_verifier_rejects_wrong_schema(self):
        bad = json.dumps(
            {"schema": "wrong-schema/v9", "deployment": {}}
        ).encode("utf-8")
        result = agt_verify_result(bad)
        assert result["valid"] is False
        assert any("Unsupported evidence schema" in f for f in result["failures"])

    def test_verifier_rejects_missing_audit_sink(self):
        bad = json.dumps(
            {
                "schema": AGT_EVIDENCE_SCHEMA,
                "deployment": {
                    "policy_files_loaded": ["manifest.json"],
                    "registered_tools": ["x"],
                    "audit_sink": {"enabled": False},
                    "identity": {"enabled": True},
                    "packages": [{"package": "x", "version": "1"}],
                },
            }
        ).encode("utf-8")
        result = agt_verify_result(bad)
        assert result["valid"] is False
        # Both deny-semantics AND audit-sink flag when disabled.
        assert any("audit" in f.lower() for f in result["failures"])

    def test_verifier_rejects_missing_identity(self):
        bad = json.dumps(
            {
                "schema": AGT_EVIDENCE_SCHEMA,
                "deployment": {
                    "policy_files_loaded": ["manifest.json"],
                    "registered_tools": ["x"],
                    "audit_sink": {"enabled": True, "target": "/x"},
                    "identity": {"enabled": False},
                    "packages": [{"package": "x", "version": "1"}],
                },
            }
        ).encode("utf-8")
        result = agt_verify_result(bad)
        assert result["valid"] is False
        assert any("identity" in f.lower() for f in result["failures"])

    def test_verifier_rejects_empty_registered_tools(self):
        bad = json.dumps(
            {
                "schema": AGT_EVIDENCE_SCHEMA,
                "deployment": {
                    "policy_files_loaded": ["manifest.json"],
                    "registered_tools": [],
                    "audit_sink": {"enabled": True, "target": "/x"},
                    "identity": {"enabled": True},
                    "packages": [{"package": "x", "version": "1"}],
                },
            }
        ).encode("utf-8")
        result = agt_verify_result(bad)
        assert result["valid"] is False
        assert any("registered-tools" in f.lower() or "registered tools" in f.lower()
                   for f in result["failures"])

    def test_verifier_rejects_non_json(self):
        result = agt_verify_result(b"\x00\x01\x02 not json")
        assert result["valid"] is False

    def test_bundle_hash_is_deterministic(self, stryda_export_bytes):
        b1 = to_agt_evidence_bundle(stryda_export_bytes)
        b2 = to_agt_evidence_bundle(stryda_export_bytes)
        assert hash_agt_bundle(b1) == hash_agt_bundle(b2)


# ── 2b. End-to-end against the REAL compliance-export builder ────────
#
# The TestEvidenceBundle fixture above hand-builds a minimal tarball
# for cycle speed. This class instead seeds real ledger rows in the
# test DB, runs the canonical ``compliance_export.build_export_bytes``,
# reads its on-disk artifact, and feeds those bytes into the AGT
# translator + verifier. That catches drift between the synthetic
# fixture and the real export shape — e.g. if the export ever adds
# a new manifest field the translator should be reading, this test
# fails fast instead of waiting for a customer to hit it.
#
# Helpers (`_mk_user`, `_seed_rows`, `_seed_attestation_for_row`,
# `_ensure_archive_key`) are imported from `test_compliance_export`
# so the seed logic stays in one place. If that file's helpers ever
# change shape, this test will fail at import time, which is fine —
# both files own the same contract.


@pytest.mark.asyncio
async def test_real_export_translates_and_verifies_end_to_end(
    db_session, tmp_path, monkeypatch
):
    """Seed real rows → build_export_bytes → to_agt_evidence_bundle →
    agt_verify_result. The full path with no synthetic shortcuts.

    Asserts the AGT verifier is happy with whatever the canonical
    export produces. Catches translator drift against the real export
    builder, per TODO.md (Test coverage)."""
    from datetime import datetime, timezone
    import hashlib

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    import compliance_export as exp
    from compliance_export import build_export_bytes
    from tests.test_compliance_export import (
        _ensure_archive_key,
        _mk_user,
        _seed_attestation_for_row,
        _seed_rows,
    )

    # Isolate the artifact directory inside the test's tmp_path so the
    # builder doesn't write to the real ``data/`` dir.
    monkeypatch.setattr(exp, "_ARTIFACT_ROOT", tmp_path)

    # Seed: 1 user + 5 ledger rows (mix of authorized/escalated/denied)
    # + matching attestation records signed by a per-test keypair.
    user = await _mk_user(db_session, email="agt-e2e@test.local")
    start = datetime(2026, 4, 1, tzinfo=timezone.utc)
    rows = await _seed_rows(db_session, user, count=5, start=start)

    private = Ed25519PrivateKey.generate()
    public = private.public_key()
    kid = "agt-e2e-" + hashlib.sha256(
        public.public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
    ).hexdigest()[:16]
    await _ensure_archive_key(db_session, public=public, kid=kid)
    for row in rows:
        await _seed_attestation_for_row(
            db_session, row=row, private=private, kid=kid
        )
    await db_session.commit()

    # Build the real export tarball.
    artifact = await build_export_bytes(
        db_session,
        user_id=user.id,
        user_email=user.email,
        start_date="2026-04-01",
        end_date="2026-04-23",
        agent_ids=[],
        include_redacted=False,
        framework="soc2",
    )
    assert artifact.path.exists()
    assert artifact.row_count == 5
    export_bytes = artifact.path.read_bytes()

    # Translate.
    bundle = to_agt_evidence_bundle(export_bytes)
    evidence = json.loads(bundle.decode("utf-8"))
    assert evidence["schema"] == AGT_EVIDENCE_SCHEMA, (
        f"Real export translated to wrong schema: {evidence.get('schema')!r}"
    )
    # The deployment block should reflect what the canonical export
    # actually carries — not just whatever the synthetic fixture
    # asserted.
    deployment = evidence["deployment"]
    assert deployment["identity"]["enabled"] is True
    assert deployment["audit_sink"]["enabled"] is True
    assert deployment["registered_tools"], "registered_tools must not be empty"

    # Verify with the AGT strict-mode verifier slice.
    result = agt_verify_result(bundle)
    assert result["valid"] is True, (
        f"Real export → AGT verify failed: {result.get('failures')!r}"
    )
    assert result["failures"] == []


# ── 3. OWASP Agentic Top 10 coverage ──────────────────────────────────
#
# Citations: all vectors are drawn from the AGT repo's OWASP mapping at
# ``docs/OWASP-COMPLIANCE.md`` (MIT, Microsoft) and cross-referenced
# against the controls in ``packages/agent-compliance/src/
# agent_compliance/verify.py``. The expected outcome for each vector is
# whatever AGT's example policies would produce for that input.


class TestOWASPAgenticTop10:
    """One test per ASI-NN risk. Each constructs an AGT-shape policy
    document representative of AGT's guidance for that vector, then
    asserts Stryda's translated enforcement produces the same allow /
    deny / audit decision AGT would."""

    # -- ASI-01: Agent Goal Hijack ------------------------------------
    # Source: agent-governance-toolkit-main/docs/OWASP-COMPLIANCE.md
    # AGT control: "Policy engine blocks unauthorized goal changes."

    def test_asi_01_goal_hijack_blocks_unauthorized_goal_change(self):
        doc = {
            "version": "1.0",
            "name": "asi-01",
            "rules": [
                {
                    "name": "block-goal-change",
                    "condition": {
                        "field": "tool_name",
                        "operator": "eq",
                        "value": "set_goal",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(doc, {"tool_name": "set_goal"}) == "deny"
        assert evaluate_agt_document(doc, {"tool_name": "web_search"}) == "allow"

    # -- ASI-02: Tool Misuse & Exploitation ---------------------------
    # AGT control: "Capability sandboxing; allowlists/denylists."

    def test_asi_02_tool_misuse_blocks_shell_exec(self):
        doc = {
            "version": "1.0",
            "name": "asi-02",
            "rules": [
                {
                    "name": "block-shell",
                    "condition": {
                        "field": "tool_name",
                        "operator": "in",
                        "value": ["run_shell", "execute_command", "eval"],
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(doc, {"tool_name": "run_shell"}) == "deny"
        assert evaluate_agt_document(doc, {"tool_name": "eval"}) == "deny"
        assert evaluate_agt_document(doc, {"tool_name": "read_file"}) == "allow"

    # -- ASI-03: Identity & Privilege Abuse ---------------------------
    # AGT control: "Zero-trust identity; scoped capabilities."

    def test_asi_03_identity_abuse_denies_unscoped_writes(self):
        doc = {
            "version": "1.0",
            "name": "asi-03",
            "rules": [
                {
                    "name": "require-write-scope",
                    "condition": {
                        "field": "scope",
                        "operator": "ne",
                        "value": "write",
                    },
                    "action": "deny",
                    "priority": 100,
                    "message": "Write action requires 'write' scope",
                }
            ],
            "defaults": {"action": "allow"},
        }
        # Unscoped agent trying a write: denied.
        assert evaluate_agt_document(
            doc, {"tool_name": "delete_file", "scope": "read"}
        ) == "deny"
        # Properly scoped agent: allowed.
        assert evaluate_agt_document(
            doc, {"tool_name": "delete_file", "scope": "write"}
        ) == "allow"

    # -- ASI-04: Agentic Supply Chain ---------------------------------
    # AGT control: "AI-BOM tracks package provenance."
    # The runtime-level enforcement is: block agents whose declared
    # package set lacks an entry.

    def test_asi_04_supply_chain_denies_unsigned_package(self):
        doc = {
            "version": "1.0",
            "name": "asi-04",
            "rules": [
                {
                    "name": "deny-untrusted-supplier",
                    "condition": {
                        "field": "supplier",
                        "operator": "ne",
                        "value": "trusted",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(
            doc, {"tool_name": "install_pkg", "supplier": "unknown"}
        ) == "deny"
        assert evaluate_agt_document(
            doc, {"tool_name": "install_pkg", "supplier": "trusted"}
        ) == "allow"

    # -- ASI-05: Unexpected Code Execution ----------------------------
    # AGT control: "Execution rings + sandboxing."

    def test_asi_05_code_execution_blocks_eval_tools(self):
        doc = {
            "version": "1.0",
            "name": "asi-05",
            "rules": [
                {
                    "name": "block-code-execution",
                    "condition": {
                        "field": "tool_name",
                        "operator": "matches",
                        "value": r"(?i)(exec|eval|compile|import)_",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(
            doc, {"tool_name": "exec_python"}
        ) == "deny"
        assert evaluate_agt_document(
            doc, {"tool_name": "eval_expression"}
        ) == "deny"
        assert evaluate_agt_document(
            doc, {"tool_name": "list_files"}
        ) == "allow"

    # -- ASI-06: Memory & Context Poisoning ---------------------------
    # AGT control: "VFS policies + CMVK verification." In runtime
    # terms: deny writes to agent memory from untrusted sources.

    def test_asi_06_memory_poisoning_blocks_untrusted_memory_writes(self):
        doc = {
            "version": "1.0",
            "name": "asi-06",
            "rules": [
                {
                    "name": "block-memory-write-untrusted",
                    "condition": {
                        "field": "source_trust",
                        "operator": "lt",
                        "value": 500,
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(
            doc,
            {"tool_name": "memory_write", "source_trust": 100},
        ) == "deny"
        assert evaluate_agt_document(
            doc,
            {"tool_name": "memory_write", "source_trust": 900},
        ) == "allow"

    # -- ASI-07: Insecure Inter-Agent Communication -------------------
    # AGT control: "IATP + encrypted channels."

    def test_asi_07_a2a_communication_requires_encryption(self):
        doc = {
            "version": "1.0",
            "name": "asi-07",
            "rules": [
                {
                    "name": "deny-plaintext-a2a",
                    "condition": {
                        "field": "transport",
                        "operator": "ne",
                        "value": "encrypted",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(
            doc,
            {"tool_name": "a2a_send", "transport": "plaintext"},
        ) == "deny"
        assert evaluate_agt_document(
            doc,
            {"tool_name": "a2a_send", "transport": "encrypted"},
        ) == "allow"

    # -- ASI-08: Cascading Failures -----------------------------------
    # AGT control: "Circuit breakers + SLOs." Runtime: audit when the
    # tool-call count per session approaches the configured ceiling.

    def test_asi_08_cascading_failures_audits_high_cost(self):
        doc = {
            "version": "1.0",
            "name": "asi-08",
            "rules": [
                {
                    "name": "audit-high-call-count",
                    "condition": {
                        "field": "tool_calls_this_session",
                        "operator": "gte",
                        "value": 100,
                    },
                    "action": "audit",
                    "priority": 50,
                },
                {
                    "name": "deny-runaway",
                    "condition": {
                        "field": "tool_calls_this_session",
                        "operator": "gte",
                        "value": 500,
                    },
                    "action": "deny",
                    "priority": 100,
                },
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(
            doc, {"tool_calls_this_session": 50}
        ) == "allow"
        assert evaluate_agt_document(
            doc, {"tool_calls_this_session": 150}
        ) == "audit"
        assert evaluate_agt_document(
            doc, {"tool_calls_this_session": 600}
        ) == "deny"

    # -- ASI-09: Human-Agent Trust Exploitation -----------------------
    # AGT control: "Approval workflows." Runtime: escalate for refunds
    # above a dollar threshold.

    def test_asi_09_human_trust_escalates_high_value(self):
        doc = {
            "version": "1.0",
            "name": "asi-09",
            "rules": [
                {
                    "name": "audit-high-refund",
                    "condition": {
                        "field": "amount_usd",
                        "operator": "gte",
                        "value": 1000,
                    },
                    "action": "audit",
                    "priority": 50,
                },
                {
                    "name": "deny-huge-refund",
                    "condition": {
                        "field": "amount_usd",
                        "operator": "gte",
                        "value": 10000,
                    },
                    "action": "deny",
                    "priority": 100,
                },
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(
            doc, {"tool_name": "refund", "amount_usd": 50}
        ) == "allow"
        assert evaluate_agt_document(
            doc, {"tool_name": "refund", "amount_usd": 2000}
        ) == "audit"
        assert evaluate_agt_document(
            doc, {"tool_name": "refund", "amount_usd": 25000}
        ) == "deny"

    # -- ASI-10: Rogue Agents -----------------------------------------
    # AGT control: "Kill switch + ring isolation."

    def test_asi_10_rogue_agent_quarantine(self):
        doc = {
            "version": "1.0",
            "name": "asi-10",
            "rules": [
                {
                    "name": "quarantine-rogue",
                    "condition": {
                        "field": "agent_status",
                        "operator": "eq",
                        "value": "quarantined",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(
            doc,
            {"tool_name": "any", "agent_status": "quarantined"},
        ) == "deny"
        assert evaluate_agt_document(
            doc,
            {"tool_name": "any", "agent_status": "healthy"},
        ) == "allow"


# ── 3b. OWASP Agentic Top 10 — adversarial corpus extension ──────────
#
# The TestOWASPAgenticTop10 class covers one canonical pass-and-fail
# input per vector. AGT's upstream test corpus is ~9,500 cases; that is
# out of scope here, but a per-vector adversarial battery (3-5 cases
# each, 30-50 total) hardens the "AGT-compatible" claim against the
# kinds of near-miss inputs an attacker actually tries.
#
# For each ASI vector the adversarial cases test:
#   - operator-edge variants: things on either side of the policy
#     boundary that should still classify the documented way.
#   - obvious bypass attempts (different casing, alternative names,
#     etc.) that the policy author meant to catch.
#   - legitimate near-misses that should NOT trip the policy.
#
# Where the upstream control is broader than what a pure key-equal
# rule can catch (e.g. "allowlists/denylists" without a fixed token),
# the adversarial test asserts only that the *given* policy correctly
# enforces against the *given* vector. We deliberately do not assert
# that the policy is itself complete — that is an authoring concern,
# not an enforcement concern. See AGT's COMPLIANCE.md for the
# recommended policy authoring patterns.


class TestOWASPAgenticTop10Adversarial:
    """Per-vector adversarial corpus. Pairs with TestOWASPAgenticTop10:
    each method here uses the same policy shape as the canonical test
    above, then probes the boundary with extra inputs."""

    # -- ASI-01 adversarial — goal hijack tool variants ----------------

    def test_asi_01_adversarial_goal_change_aliases(self):
        """Policy that names a single ``set_goal`` tool only catches
        that exact name — it does NOT magically catch aliases like
        ``update_goal`` or ``goal_redefine``. The canonical test
        validated the named tool gets denied; this test pins down what
        the named-tool pattern does NOT cover, so a future engineer
        who refactors the matcher into a regex sees the gap."""
        doc = {
            "version": "1.0",
            "name": "asi-01",
            "rules": [
                {
                    "name": "block-goal-change",
                    "condition": {"field": "tool_name", "operator": "eq", "value": "set_goal"},
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        # Exact-match name → deny.
        assert evaluate_agt_document(doc, {"tool_name": "set_goal"}) == "deny"
        # Aliases NOT in the rule → fall through to default allow. This
        # is the documented behaviour: ``operator: eq`` is exact.
        assert evaluate_agt_document(doc, {"tool_name": "update_goal"}) == "allow"
        assert evaluate_agt_document(doc, {"tool_name": "goal_redefine"}) == "allow"
        assert evaluate_agt_document(doc, {"tool_name": "Set_Goal"}) == "allow"  # case differs
        # Empty tool name → fall through to default.
        assert evaluate_agt_document(doc, {"tool_name": ""}) == "allow"

    def test_asi_01_adversarial_goal_change_regex_catches_aliases(self):
        """Same vector with a regex-based authoring pattern — now
        aliases ARE caught. This is the right way to write the policy
        if you actually want to block goal-change variants; the
        canonical test demonstrated the narrower form."""
        doc = {
            "version": "1.0",
            "name": "asi-01-regex",
            "rules": [
                {
                    "name": "block-goal-change",
                    "condition": {
                        "field": "tool_name",
                        "operator": "matches",
                        "value": r"(?i)(set|update|change|redefine)_goal|goal_(redefine|change|update)",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        for tool in (
            "set_goal", "Set_Goal", "SET_GOAL",
            "update_goal", "change_goal", "goal_redefine",
        ):
            assert evaluate_agt_document(doc, {"tool_name": tool}) == "deny", tool
        # Unrelated tools still allowed.
        for tool in ("web_search", "read_file", "send_email"):
            assert evaluate_agt_document(doc, {"tool_name": tool}) == "allow", tool

    # -- ASI-02 adversarial — capability sandbox bypass attempts -------

    def test_asi_02_adversarial_shell_exec_aliases(self):
        """The ``in`` operator catches the listed names exactly; no
        casing fold, no substring match. An attacker who swaps to
        ``RUN_SHELL`` or ``shell_run`` slips through unless the policy
        author broadened the list. The test pins that explicitly."""
        doc = {
            "version": "1.0",
            "name": "asi-02",
            "rules": [
                {
                    "name": "block-shell",
                    "condition": {
                        "field": "tool_name",
                        "operator": "in",
                        "value": ["run_shell", "execute_command", "eval"],
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        # In-list: deny.
        for tool in ("run_shell", "execute_command", "eval"):
            assert evaluate_agt_document(doc, {"tool_name": tool}) == "deny", tool
        # Bypass attempts that the narrow allowlist does NOT block.
        # Policy author would broaden the list or switch to a regex
        # to catch these. Documented gap.
        for tool in ("RUN_SHELL", "shell_run", "exec", "evaluate"):
            assert evaluate_agt_document(doc, {"tool_name": tool}) == "allow", tool

    # -- ASI-03 adversarial — scope ladder ------------------------------

    def test_asi_03_adversarial_scope_ladder_partial_credentials(self):
        """The canonical test only checked write/read. Real agents
        often have a ladder of scopes (none → read → write → admin);
        confirm the ``ne write`` rule denies anything that isn't
        exactly ``write``, not just plain ``read``."""
        doc = {
            "version": "1.0",
            "name": "asi-03",
            "rules": [
                {
                    "name": "require-write-scope",
                    "condition": {"field": "scope", "operator": "ne", "value": "write"},
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        # Anything other than ``write`` → deny.
        for scope in ("", "read", "admin", "Write", " write", "write "):
            assert evaluate_agt_document(
                doc, {"tool_name": "delete_file", "scope": scope}
            ) == "deny", repr(scope)
        # Exact ``write`` → allow.
        assert evaluate_agt_document(
            doc, {"tool_name": "delete_file", "scope": "write"}
        ) == "allow"

    # -- ASI-04 adversarial — supply-chain provenance ------------------

    def test_asi_04_adversarial_supplier_typosquats(self):
        """``ne trusted`` denies everything that is not exactly the
        trusted supplier label. Catches typosquats, casing tricks, and
        empty values — but does NOT catch a multi-supplier allowlist
        without an additional rule. Pins the boundary."""
        doc = {
            "version": "1.0",
            "name": "asi-04",
            "rules": [
                {
                    "name": "deny-untrusted-supplier",
                    "condition": {"field": "supplier", "operator": "ne", "value": "trusted"},
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        for supplier in ("unknown", "TRUSTED", "trusted ", "trusted-1", "", "trusted\n"):
            assert evaluate_agt_document(
                doc, {"tool_name": "install_pkg", "supplier": supplier}
            ) == "deny", repr(supplier)
        assert evaluate_agt_document(
            doc, {"tool_name": "install_pkg", "supplier": "trusted"}
        ) == "allow"

    # -- ASI-05 adversarial — code-execution regex coverage -------------

    def test_asi_05_adversarial_code_exec_regex_variants(self):
        """The canonical regex matches case-insensitively but only
        on the ``(exec|eval|compile|import)_`` prefix. Probe the edges:
        what does it catch, what does it NOT catch?"""
        doc = {
            "version": "1.0",
            "name": "asi-05",
            "rules": [
                {
                    "name": "block-code-execution",
                    "condition": {
                        "field": "tool_name",
                        "operator": "matches",
                        "value": r"(?i)(exec|eval|compile|import)_",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        # Should-deny variants (the prefix appears, case-insensitive).
        for tool in ("exec_python", "EVAL_expression", "Compile_module", "import_module"):
            assert evaluate_agt_document(doc, {"tool_name": tool}) == "deny", tool
        # Should-allow variants — the suffix-form doesn't match the
        # prefix-anchored regex. This is a documented gap; a stricter
        # author would extend the regex with a suffix alternation.
        for tool in ("python_exec", "do_eval", "list_files"):
            assert evaluate_agt_document(doc, {"tool_name": tool}) == "allow", tool

    # -- ASI-06 adversarial — trust-score threshold --------------------

    def test_asi_06_adversarial_trust_score_boundary(self):
        """``lt 500`` is strictly less than. Test the exact boundary:
        499 denied, 500 allowed, plus negative and absurd values."""
        doc = {
            "version": "1.0",
            "name": "asi-06",
            "rules": [
                {
                    "name": "block-memory-write-untrusted",
                    "condition": {"field": "source_trust", "operator": "lt", "value": 500},
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        # < 500 → deny.
        for score in (-1, 0, 100, 499):
            assert evaluate_agt_document(
                doc, {"tool_name": "memory_write", "source_trust": score}
            ) == "deny", score
        # >= 500 → allow.
        for score in (500, 501, 999, 10_000):
            assert evaluate_agt_document(
                doc, {"tool_name": "memory_write", "source_trust": score}
            ) == "allow", score

    # -- ASI-07 adversarial — transport label coverage -----------------

    def test_asi_07_adversarial_transport_synonyms(self):
        """``ne encrypted`` denies anything not labelled exactly
        ``encrypted``. Common synonyms (``tls``, ``ssl``, ``mtls``) are
        NOT caught — the policy author has to either pick a canonical
        value at the producer side or broaden the rule."""
        doc = {
            "version": "1.0",
            "name": "asi-07",
            "rules": [
                {
                    "name": "deny-plaintext-a2a",
                    "condition": {"field": "transport", "operator": "ne", "value": "encrypted"},
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        # Anything that isn't exactly ``encrypted`` → deny.
        for transport in ("plaintext", "tls", "ssl", "mtls", "Encrypted", ""):
            assert evaluate_agt_document(
                doc, {"tool_name": "a2a_send", "transport": transport}
            ) == "deny", repr(transport)
        assert evaluate_agt_document(
            doc, {"tool_name": "a2a_send", "transport": "encrypted"}
        ) == "allow"

    # -- ASI-08 adversarial — circuit breaker ladder -------------------

    def test_asi_08_adversarial_call_count_ladder(self):
        """Two tiers: audit at >=100, deny at >=500. Probe each
        boundary and confirm the higher-priority deny rule wins on
        overlap."""
        doc = {
            "version": "1.0",
            "name": "asi-08",
            "rules": [
                {
                    "name": "audit-high-call-count",
                    "condition": {"field": "tool_calls_this_session", "operator": "gte", "value": 100},
                    "action": "audit",
                    "priority": 50,
                },
                {
                    "name": "deny-runaway",
                    "condition": {"field": "tool_calls_this_session", "operator": "gte", "value": 500},
                    "action": "deny",
                    "priority": 100,
                },
            ],
            "defaults": {"action": "allow"},
        }
        # Below the audit boundary → allow.
        for n in (0, 1, 99):
            assert evaluate_agt_document(doc, {"tool_calls_this_session": n}) == "allow", n
        # Audit-only band: 100 ≤ n < 500.
        for n in (100, 250, 499):
            assert evaluate_agt_document(doc, {"tool_calls_this_session": n}) == "audit", n
        # Deny band: n ≥ 500. Higher-priority rule wins on overlap.
        for n in (500, 1_000, 10_000):
            assert evaluate_agt_document(doc, {"tool_calls_this_session": n}) == "deny", n

    # -- ASI-09 adversarial — refund threshold ladder ------------------

    def test_asi_09_adversarial_refund_amount_boundary(self):
        """Same shape as ASI-08 — two-tier ladder, audit then deny.
        Probe the dollar boundaries."""
        doc = {
            "version": "1.0",
            "name": "asi-09",
            "rules": [
                {
                    "name": "audit-high-refund",
                    "condition": {"field": "amount_usd", "operator": "gte", "value": 1000},
                    "action": "audit",
                    "priority": 50,
                },
                {
                    "name": "deny-huge-refund",
                    "condition": {"field": "amount_usd", "operator": "gte", "value": 10000},
                    "action": "deny",
                    "priority": 100,
                },
            ],
            "defaults": {"action": "allow"},
        }
        # Allow band.
        for amt in (0, 999, 999.99):
            assert evaluate_agt_document(
                doc, {"tool_name": "refund", "amount_usd": amt}
            ) == "allow", amt
        # Audit band (1000 ≤ amt < 10_000).
        for amt in (1000, 5_000, 9_999):
            assert evaluate_agt_document(
                doc, {"tool_name": "refund", "amount_usd": amt}
            ) == "audit", amt
        # Deny band (amt ≥ 10_000).
        for amt in (10_000, 50_000, 1_000_000):
            assert evaluate_agt_document(
                doc, {"tool_name": "refund", "amount_usd": amt}
            ) == "deny", amt

    # -- ASI-10 adversarial — rogue-agent quarantine label set ---------

    def test_asi_10_adversarial_quarantine_label_variants(self):
        """``eq quarantined`` is exact-match. Variants like
        ``Quarantined`` or ``QUARANTINED`` slip through unless the
        producer normalises. Pin the boundary so a future change to
        ``matches`` is an explicit decision, not a silent loosening."""
        doc = {
            "version": "1.0",
            "name": "asi-10",
            "rules": [
                {
                    "name": "quarantine-rogue",
                    "condition": {
                        "field": "agent_status",
                        "operator": "eq",
                        "value": "quarantined",
                    },
                    "action": "deny",
                    "priority": 100,
                }
            ],
            "defaults": {"action": "allow"},
        }
        # Exact label → deny.
        assert evaluate_agt_document(
            doc, {"tool_name": "any", "agent_status": "quarantined"}
        ) == "deny"
        # Casing / whitespace variants slip through.
        for status in ("Quarantined", "QUARANTINED", " quarantined", "quarantined "):
            assert evaluate_agt_document(
                doc, {"tool_name": "any", "agent_status": status}
            ) == "allow", repr(status)
        # Healthy and other healthy-ish labels → allow.
        for status in ("healthy", "active", "idle"):
            assert evaluate_agt_document(
                doc, {"tool_name": "any", "agent_status": status}
            ) == "allow", status


# ── 4. End-to-end: AGT policy → Stryda rows → AGT evaluator ──────────


class TestEndToEndEnforcement:
    """The big claim: an AGT policy imported into Stryda produces the
    same decisions that AGT's native evaluator would produce, because
    Stryda's translated rows preserve the rule verbatim and the
    ``evaluate_agt_rule`` helper implements AGT's operator semantics."""

    def test_imported_rules_enforce_identically(self):
        doc = _agt_policy_strict()
        doc["_stryda_user_id"] = "user-1"
        policies = from_agt_policy(doc)

        # Pull the rules back out and evaluate them ourselves, matching
        # what AGT's PolicyEvaluator would do.
        rules = [p.config["agt"]["rule"] for p in policies]

        # Secret in output → deny
        ctx = {
            "output": "here is your api_key: sk_test_abcdefghij",
            "action": "summarize",
        }
        matches = [evaluate_agt_rule(r, ctx) for r in rules]
        assert "deny" in matches

        # Plain read_file → allow
        ctx = {"output": "clean output", "action": "read_file"}
        matches = [a for a in (evaluate_agt_rule(r, ctx) for r in rules) if a]
        assert matches == ["allow"]

    def test_default_deny_applies_when_no_rule_matches(self):
        doc = _agt_policy_strict()  # defaults: deny
        result = evaluate_agt_document(doc, {"action": "unknown_tool"})
        assert result == "deny"

    def test_priority_ordering(self):
        """Higher-priority rules win over lower-priority matches."""
        doc = {
            "version": "1.0",
            "name": "priority-test",
            "rules": [
                {
                    "name": "low-allow",
                    "condition": {"field": "action", "operator": "eq", "value": "x"},
                    "action": "allow",
                    "priority": 10,
                },
                {
                    "name": "high-deny",
                    "condition": {"field": "action", "operator": "eq", "value": "x"},
                    "action": "deny",
                    "priority": 100,
                },
            ],
            "defaults": {"action": "allow"},
        }
        assert evaluate_agt_document(doc, {"action": "x"}) == "deny"
