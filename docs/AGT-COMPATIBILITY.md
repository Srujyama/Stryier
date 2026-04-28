# AGT compatibility — auditor's guide

This document describes how Stryda evidence translates to and from Microsoft's open-source Agent Governance Toolkit (AGT) and how a third-party reviewer can verify a Stryda compliance export with off-the-shelf AGT tooling.

If you're a procurement or compliance reviewer evaluating Stryda for a regulated AI agent deployment, this is the document you want. If you're a Stryda engineer extending the translation, the source of truth is `backend/agt_compatibility.py` plus its test suite at `backend/tests/test_agt_compatibility.py`.

---

## Background

Microsoft's [Agent Governance Toolkit](https://github.com/microsoft/agent-governance-toolkit) (AGT) is an MIT-licensed reference implementation for governing AI agent tool calls. It defines:

- **`agt-runtime-evidence/v1`** — a JSON document format for runtime evidence (which agent ran which tool with which arguments and what the policy decision was).
- **`governance-attestation/v1`** — an attestation document format that asserts "the policy engine was present and functioning at verification time."
- A strict-mode verifier with six checks: policy-file existence, deny-semantics, registered-tools, audit-sink, identity, and package-manifest.

AGT is a library that customers run inside their agent runtime. It is **not** a hosted service.

---

## What "AGT-compatible" means here

Stryda is an **AGT-compatible hosted SaaS, not a fork**. We do not include the AGT library in our runtime; we don't depend on `agent-governance-toolkit` on PyPI. Instead, we publish a translator that consumes AGT-shaped inputs and emits AGT-shaped outputs, plus a narrow re-implementation of the strict-mode verifier slice that customers run in CI.

The single source of truth for AGT-shape translation is `backend/agt_compatibility.py`. **No AGT-format handling lives anywhere else in the codebase.**

If AGT bumps a schema version, exactly one file changes (`agt_compatibility.py`). Schema constants are mirrored from AGT by value:

```python
AGT_EVIDENCE_SCHEMA = "agt-runtime-evidence/v1"
AGT_ATTESTATION_SCHEMA = "governance-attestation/v1"
```

---

## What you, the auditor, can do

### 1. Translate a Stryda policy into AGT shape

Given a `GovernancePolicy` row (the JSON output of `/api/governance/policies/{id}`), call `to_agt_policy()` to get the AGT policy document. The translation is lossless on rows that were originally created via `from_agt_policy` (we stash the original AGT rule in `config["agt"]`); best-effort for hand-authored Stryda policies.

```python
from agt_compatibility import to_agt_policy

stryda_policy = {
    "id": "pol_abc",
    "policy_type": "approval",
    "config": {
        "agt": {
            "rule": "deny if amount_cents > 100000",
            "scope": "payments.*",
        }
    },
    # ...
}
agt_policy = to_agt_policy(stryda_policy)
```

### 2. Translate a Stryda compliance export into an AGT evidence bundle

Stryda's `/api/governance/compliance/export` produces a signed tar.gz with all the audit rows for a time range. Pass that tarball into `to_agt_evidence_bundle()` to get an AGT v1 JSON document you can feed to the AGT CLI:

```python
from agt_compatibility import to_agt_evidence_bundle

with open("stryda-export-2026-04.tar.gz", "rb") as f:
    agt_bundle_bytes = to_agt_evidence_bundle(f.read())

# Hand the bytes to the AGT CLI:
#   agt verify --evidence agt-bundle.json --strict
with open("agt-bundle.json", "wb") as f:
    f.write(agt_bundle_bytes)
```

### 3. Run the strict-mode verifier offline

Customers can run our verifier slice without installing AGT. It's distributed as a pure-shell + Python wrapper at `tools/agt-verify.sh`:

```bash
./tools/agt-verify.sh --evidence agt-bundle.json --strict
```

This runs the same six-condition contract that AGT's `verify.py::_check_runtime_evidence` runs in strict mode. The implementation is in `backend/agt_compatibility.py::agt_verify_result`. It's deliberately a re-implementation, not a fork — see [`CLAUDE.md` → "AGT compatibility"](../CLAUDE.md) for why.

The six checks:

| Check | What it asserts |
|-------|-----------------|
| Policy file existence | The export references the policy file, and the policy file is in the bundle. |
| Deny-semantics | Every `denied` decision in the evidence has a matching policy rule that produced it. |
| Registered tools | Every tool the agent invoked is declared in the agent's manifest. |
| Audit-sink | The evidence includes a per-row hash chain that walks unbroken end-to-end. |
| Identity | Every row carries a stable principal identifier (Stryda: `user_id` + `agent_id`). |
| Package manifest | The evidence bundle is internally consistent (claimed row count matches actual count). |

A clean run:

```
✓ policy file exists (1 policy, 12 rules)
✓ deny semantics consistent (3 denies, all explained)
✓ registered tools present (5 tools, all manifested)
✓ audit sink chain unbroken (124 rows)
✓ identity present on every row
✓ package manifest consistent
```

A failed run names the row(s) that broke the contract:

```
✗ deny semantics: row 47 denied with reason="amount cap" but no rule of that name exists
```

---

## Test coverage

Every change to `backend/agt_compatibility.py` must pass these tests before it lands:

- **Round-trip translation** — `from_agt_policy(to_agt_policy(p))` is the identity for any policy created via `from_agt_policy`.
- **Evidence bundle translation** — synthetic 3-row Stryda export → AGT bundle → verifier returns `valid: True`.
- **Strict-mode verification** — every one of the six checks is exercised at least once in pass and fail modes.
- **OWASP Agentic Top 10 vectors** — one test per ASI ID (ASI-01..ASI-10), each verifying a representative policy stops the documented attack pattern.

Source: `backend/tests/test_agt_compatibility.py`. Run with:

```bash
pytest backend/tests/test_agt_compatibility.py -v
```

---

## What this does NOT cover

This is the part regulated reviewers usually want to know.

- **Stryda's Ed25519 attestation chain.** Stryda's per-row attestations are EdDSA JWTs over our own claim shape, not AGT's `governance-attestation/v1`. The two answer different questions: AGT's attestation says "the policy engine was present at verify time"; Stryda's says "this specific tool call was authorized by this specific policy rule, and here's the cryptographic proof." We do not currently emit AGT-shape attestations alongside the Stryda ones — that's a tracked TODO. Either path will work for compliance, but if your reviewer specifically wants the AGT shape, flag it; the work is small but design-pending.

- **Continuous AGT-version compatibility.** When AGT bumps a schema version, we update `_SUPPORTED_EVIDENCE_SCHEMAS` and re-run the test suite, but there's a window where a brand-new AGT version is unsupported. We watch the AGT repo for releases; subscribe-to-watch is on the engineering roadmap.

- **AGT's full library surface.** We translate the schemas the verifier reads. We do not re-implement AGT's broader API (policy authoring helpers, runtime middleware, etc.) — customers who want those should run AGT themselves; Stryda's hosted service is parallel to that, not a replacement.

---

## Boundaries

CLAUDE.md → "AGT compatibility" lists the do-not-do rules that govern any change in this area. The most important ones for an auditor's purposes:

1. **No AGT fork.** AGT source files are never copied into this repo; `agent-governance-toolkit` is not in `backend/requirements.txt`.
2. **Single entry point.** `backend/agt_compatibility.py` is the only place AGT-shape translation happens. No other file imports AGT-format constants.
3. **NOTICES carries third-party attribution.** Per AGT's MIT license, we include the upstream copyright notice in `NOTICES` at the repo root.

If you find AGT-format handling in any other file, that's a guardrail violation — open an issue.

---

## Reference

| Subject | Where |
|---------|-------|
| Translator implementation | `backend/agt_compatibility.py` |
| Test contract | `backend/tests/test_agt_compatibility.py` |
| CI verifier wrapper | `tools/agt-verify.sh` |
| Upstream AGT | <https://github.com/microsoft/agent-governance-toolkit> |
| OWASP Agentic Top 10 reference | `docs/OWASP-COMPLIANCE.md` |
| Marketing comparison | <https://stryda.ai/agt-compatibility> |
| Boundary rules | `CLAUDE.md` → "AGT compatibility" |
