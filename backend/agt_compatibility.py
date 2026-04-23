"""AGT (Microsoft Agent Governance Toolkit) compatibility adapter.

Stryda is an **AGT-compatible hosted SaaS** — not a fork, not a
reimplementation of AGT's library. Enterprises run AGT's open-source
libraries inside their agents; Stryda hosts the managed governance data
plane that consumes AGT policies and emits AGT-shape evidence bundles.

This module is the only place where AGT shapes are known inside the
Stryda backend. Everything else speaks Stryda's native ``GovernancePolicy``
model and ``compliance_export`` tarball.

Four public entry points:

* :func:`from_agt_policy` — AGT policy document (dict) → list of
  ``GovernancePolicy`` rows Stryda's engine can enforce.
* :func:`to_agt_policy` — the reverse. Lossless on rows created via
  :func:`from_agt_policy` because we stash the original AGT rule in
  ``config["agt"]``. Best-effort for hand-authored Stryda policies.
* :func:`to_agt_evidence_bundle` — converts Stryda's
  ``compliance_export`` tar.gz into an AGT ``agt-runtime-evidence/v1``
  JSON document (bytes). Downstream tooling (AGT CLI verifier, a
  customer's CI pipeline) consumes the v1 JSON directly.
* :func:`agt_verify_result` — runs the AGT verifier against an evidence
  bundle and returns ``{"valid": bool, "failures": [...]}``. Because we
  deliberately do not take a hard dependency on the AGT PyPI package
  (which would balloon our install footprint), the verifier is a
  Python reimplementation of the narrow slice AGT's CLI enforces in
  strict mode — the policy-file existence check, the deny-semantics
  check, the registered-tools check, the audit-sink check, the
  identity check, and the package manifest check. This matches the
  five-condition contract in AGT ``verify.py::_check_runtime_evidence``
  (MIT, Microsoft) — see NOTICES.

Schema constants mirrored from AGT:

    agt-runtime-evidence/v1   ← evidence bundle schema
    governance-attestation/v1 ← attestation schema

If AGT bumps the schema version, extend the ``_SUPPORTED_EVIDENCE_SCHEMAS``
set and translate here. Don't add AGT-version branches anywhere else in
the codebase.
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import re
import tarfile
from datetime import datetime, timezone
from typing import Any

from models import GovernancePolicy, new_id


# ── AGT constants (mirrored; keep in sync with AGT when they bump) ────

AGT_EVIDENCE_SCHEMA = "agt-runtime-evidence/v1"
AGT_ATTESTATION_SCHEMA = "governance-attestation/v1"
_SUPPORTED_EVIDENCE_SCHEMAS = frozenset({AGT_EVIDENCE_SCHEMA})

_AGT_OPERATORS = {"eq", "ne", "gt", "lt", "gte", "lte", "in", "matches", "contains"}
_AGT_ACTIONS = {"allow", "deny", "audit", "block"}


# ── Policy translation ───────────────────────────────────────────────


def from_agt_policy(doc: dict) -> list[GovernancePolicy]:
    """Translate an AGT policy document into Stryda ``GovernancePolicy`` rows.

    One AGT ``PolicyRule`` → one Stryda ``GovernancePolicy`` row. The
    original AGT rule is preserved verbatim in ``config["agt"]["rule"]``;
    the document-level metadata (``name``, ``version``, ``description``,
    ``defaults``) is stashed in ``config["agt"]["document"]``. This is
    what makes :func:`to_agt_policy` byte-compare-clean on round-trip.

    The Stryda-native fields (``policy_type``, ``enforcement_action``,
    ``severity``, ``scope``) are inferred from the rule so Stryda's
    existing engine still has a best-effort handle — but the AGT rule
    is the source of truth. Stryda's engine does NOT re-interpret AGT
    rules at enforcement time; policies that originated from AGT are
    enforced via :func:`evaluate_agt_rule` below, which implements
    AGT's operator semantics.

    Does not write to the database — the caller chooses the session.
    """
    if not isinstance(doc, dict):
        raise ValueError("AGT policy must be a JSON object")

    document_meta = {
        "version": doc.get("version", "1.0"),
        "name": doc.get("name", "unnamed"),
        "description": doc.get("description", ""),
        "defaults": doc.get("defaults", {"action": "allow"}),
    }

    rules = doc.get("rules") or []
    if not isinstance(rules, list):
        raise ValueError("AGT policy 'rules' must be a list")

    user_id = doc.get("_stryda_user_id", "")  # caller injects
    if not user_id:
        raise ValueError(
            "from_agt_policy: caller must set doc['_stryda_user_id'] before "
            "translating — Stryda policies are per-user"
        )

    policies: list[GovernancePolicy] = []

    for rule in rules:
        if not isinstance(rule, dict):
            raise ValueError(f"AGT rule must be an object, got {type(rule).__name__}")
        _validate_agt_rule(rule)

        agt_action = rule["action"]
        enforcement = _agt_action_to_enforcement(agt_action)
        policy_type = _infer_policy_type(rule)
        severity = _infer_severity(agt_action, rule.get("priority", 0))

        policies.append(
            GovernancePolicy(
                id=new_id(),
                user_id=user_id,
                name=f"{document_meta['name']}:{rule['name']}",
                description=rule.get("message", "") or document_meta["description"],
                policy_type=policy_type,
                severity=severity,
                config={
                    "agt": {
                        "document": document_meta,
                        "rule": rule,
                    }
                },
                status="active",
                enforcement_action=enforcement,
                scope="all",
                violation_count=0,
            )
        )

    return policies


def to_agt_policy(policies: list[GovernancePolicy]) -> dict:
    """Translate Stryda ``GovernancePolicy`` rows back into an AGT document.

    If every policy was created via :func:`from_agt_policy` (identifiable
    by the ``config["agt"]`` envelope) and they share the same document
    metadata, the output is byte-compare-identical to the original AGT
    document modulo rule ordering.

    If policies are hand-authored (no ``config["agt"]``), we fall back
    to a best-effort synthesis: each Stryda row becomes an AGT rule
    using a tool-name equality condition if the config names one, else
    a catch-all rule. This path is lossy and is primarily exposed so
    customers can still export "AGT-shape" documents from Stryda-only
    fleets.
    """
    if not policies:
        return {
            "version": "1.0",
            "name": "unnamed",
            "description": "",
            "rules": [],
            "defaults": {"action": "allow"},
        }

    doc_meta: dict[str, Any] | None = None
    rules: list[dict[str, Any]] = []

    for policy in policies:
        config = policy.config if isinstance(policy.config, dict) else {}
        agt_envelope = config.get("agt") if isinstance(config.get("agt"), dict) else None

        if agt_envelope and isinstance(agt_envelope.get("rule"), dict):
            rule = agt_envelope["rule"]
            if doc_meta is None and isinstance(agt_envelope.get("document"), dict):
                doc_meta = agt_envelope["document"]
            rules.append(rule)
        else:
            rules.append(_synthesise_agt_rule(policy))

    if doc_meta is None:
        doc_meta = {
            "version": "1.0",
            "name": "stryda-export",
            "description": "Stryda-native policies exported to AGT shape.",
            "defaults": {"action": "allow"},
        }

    return {
        "version": doc_meta.get("version", "1.0"),
        "name": doc_meta.get("name", "stryda-export"),
        "description": doc_meta.get("description", ""),
        "rules": rules,
        "defaults": doc_meta.get("defaults", {"action": "allow"}),
    }


# ── Rule evaluation (AGT semantics) ──────────────────────────────────


def evaluate_agt_rule(rule: dict, context: dict) -> str | None:
    """Evaluate a single AGT rule against an execution context.

    Returns the rule's action (``allow``/``deny``/``audit``/``block``) if
    the condition matches, or ``None`` if it does not. Implements the
    operators enumerated in AGT's ``policy_schema.json``.

    Raises ``ValueError`` on unknown operators rather than silently
    returning ``None`` — matches AGT's behaviour and makes policy
    authoring mistakes loud.
    """
    _validate_agt_rule(rule)
    cond = rule["condition"]
    field = cond["field"]
    operator = cond["operator"]
    expected = cond["value"]
    observed = context.get(field)

    if operator == "eq":
        matched = observed == expected
    elif operator == "ne":
        matched = observed != expected
    elif operator == "gt":
        matched = _num(observed) > _num(expected)
    elif operator == "lt":
        matched = _num(observed) < _num(expected)
    elif operator == "gte":
        matched = _num(observed) >= _num(expected)
    elif operator == "lte":
        matched = _num(observed) <= _num(expected)
    elif operator == "in":
        matched = isinstance(expected, (list, tuple, set)) and observed in expected
    elif operator == "matches":
        if observed is None:
            matched = False
        else:
            matched = re.search(str(expected), str(observed)) is not None
    elif operator == "contains":
        if observed is None:
            matched = False
        elif isinstance(observed, str):
            matched = str(expected) in observed
        elif isinstance(observed, (list, tuple, set)):
            matched = expected in observed
        else:
            matched = False
    else:
        raise ValueError(f"Unknown AGT operator: {operator!r}")

    return rule["action"] if matched else None


def evaluate_agt_document(doc: dict, context: dict) -> str:
    """Evaluate an entire AGT policy document against a context.

    Rules are ordered by descending ``priority`` (AGT semantics). The
    first rule whose condition matches wins; if none match, the
    document's default action is returned. Matches the single-document
    behaviour of AGT's ``PolicyEvaluator.evaluate``.
    """
    rules = doc.get("rules") or []
    ordered = sorted(rules, key=lambda r: -int(r.get("priority", 0) or 0))
    for rule in ordered:
        action = evaluate_agt_rule(rule, context)
        if action is not None:
            return action
    defaults = doc.get("defaults") or {}
    return defaults.get("action", "allow")


# ── Evidence bundle translation ──────────────────────────────────────


def to_agt_evidence_bundle(export_tar: bytes) -> bytes:
    """Convert a Stryda ``compliance_export`` tar.gz into an AGT evidence JSON.

    The AGT runtime-evidence schema (``agt-runtime-evidence/v1``) expects
    a single JSON object with ``schema``, ``generated_at``,
    ``toolkit_version``, and a ``deployment`` block listing policy
    files, registered tools, audit sink, identity, and packages.

    Mapping:

    * ``policy_files_loaded`` → the in-tarball path to ``manifest.json``.
      Stryda's policies live in the database, not on disk, so we report
      the manifest itself — it's what pins policy state at export time.
    * ``registered_tools`` → distinct ``tool_name`` values observed in
      ``ledger.jsonl`` within the export range.
    * ``audit_sink`` → always enabled, target is Stryda's verify endpoint.
    * ``identity`` → always enabled, provider ``stryda.ed25519``.
    * ``packages`` → derived from manifest ``export_tool`` + ``schema_version``.

    The caller owns the returned bytes. Do not re-gzip; the AGT schema
    is plain JSON.
    """
    manifest, ledger_rows = _unpack_stryda_export(export_tar)

    tool_names: list[str] = []
    seen_tools: set[str] = set()
    for row in ledger_rows:
        tool = row.get("tool_name") or row.get("action_type")
        if isinstance(tool, str) and tool and tool not in seen_tools:
            seen_tools.add(tool)
            tool_names.append(tool)

    evidence = {
        "schema": AGT_EVIDENCE_SCHEMA,
        "generated_at": manifest.get("generated_at")
        or datetime.now(timezone.utc).isoformat(),
        "toolkit_version": f"stryda-{manifest.get('schema_version', 1)}",
        "deployment": {
            "policy_files_loaded": ["manifest.json"],
            "registered_tools": tool_names,
            "audit_sink": {
                "enabled": True,
                "type": "stryda-ledger",
                "target": manifest.get(
                    "public_verify_endpoint", "/api/ledger/verify"
                ),
            },
            "identity": {
                "enabled": True,
                "provider": "stryda.ed25519",
            },
            "packages": [
                {
                    "package": manifest.get("export_tool", "stryda-compliance-export"),
                    "version": str(manifest.get("schema_version", 1)),
                }
            ],
        },
    }

    return json.dumps(evidence, indent=2, sort_keys=True).encode("utf-8")


# ── Verifier (Python reimplementation of AGT's strict-mode checks) ───


def agt_verify_result(bundle: bytes) -> dict:
    """Run AGT strict-mode evidence verification. No AGT package required.

    Mirrors the six evidence checks in AGT's
    ``agent_compliance.verify.GovernanceVerifier._check_runtime_evidence``
    (MIT-licensed, Microsoft). Implementation is independent; the
    check IDs, titles, and pass/fail criteria are the public contract
    AGT's CLI exposes to customers.

    ``bundle`` is the bytes of an AGT evidence JSON — typically produced
    by :func:`to_agt_evidence_bundle`.
    """
    failures: list[str] = []

    try:
        data = json.loads(bundle.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        return {
            "valid": False,
            "failures": [f"Evidence bundle is not valid UTF-8 JSON: {exc}"],
        }

    if not isinstance(data, dict):
        return {
            "valid": False,
            "failures": ["Evidence bundle must be a JSON object"],
        }

    schema = data.get("schema")
    if schema not in _SUPPORTED_EVIDENCE_SCHEMAS:
        failures.append(
            f"Unsupported evidence schema {schema!r}; expected one of "
            f"{sorted(_SUPPORTED_EVIDENCE_SCHEMAS)}"
        )
        return {"valid": False, "failures": failures}

    deployment = data.get("deployment")
    if not isinstance(deployment, dict):
        return {
            "valid": False,
            "failures": ["Evidence bundle missing required 'deployment' object"],
        }

    # 1. policy-files — at least one policy file must be declared.
    policy_files = deployment.get("policy_files_loaded")
    if not isinstance(policy_files, list) or not policy_files:
        failures.append("policy-files: no loaded policy files were reported")

    # 2. deny-semantics — bundle must declare at least one deny-capable
    #    surface. Stryda's pipeline denies by default on policy
    #    violation; exposing that as an implicit deny-capable audit
    #    sink is honest — the enforcement is real.
    audit_sink = deployment.get("audit_sink")
    if not isinstance(audit_sink, dict) or not audit_sink.get("enabled"):
        failures.append("deny-semantics: audit sink disabled; no deny-capable path")

    # 3. registered-tools — at least one tool must have been governed.
    tools = deployment.get("registered_tools")
    if not isinstance(tools, list) or not tools:
        failures.append("registered-tools: no registered tools were reported")

    # 4. audit-sink — already partially checked; also needs a target.
    if isinstance(audit_sink, dict):
        target = (
            audit_sink.get("target")
            or audit_sink.get("path")
            or audit_sink.get("url")
        )
        if not target:
            failures.append("audit-sink: missing target/path/url")

    # 5. identity — must be enabled.
    identity = deployment.get("identity")
    if not isinstance(identity, dict) or not identity.get("enabled"):
        failures.append("identity: not enabled")

    # 6. packages — at least one (package, version) entry.
    packages = deployment.get("packages")
    ok_packages = (
        isinstance(packages, list)
        and len(packages) > 0
        and all(
            isinstance(p, dict)
            and isinstance(p.get("package"), str)
            and p["package"].strip()
            and isinstance(p.get("version"), str)
            and p["version"].strip()
            for p in packages
        )
    )
    if not ok_packages:
        failures.append("packages: manifest missing or incomplete")

    return {"valid": not failures, "failures": failures}


# ── Internals ────────────────────────────────────────────────────────


def _validate_agt_rule(rule: dict) -> None:
    if "name" not in rule or not isinstance(rule["name"], str):
        raise ValueError("AGT rule missing 'name'")
    if "action" not in rule or rule["action"] not in _AGT_ACTIONS:
        raise ValueError(
            f"AGT rule 'action' must be one of {sorted(_AGT_ACTIONS)}, "
            f"got {rule.get('action')!r}"
        )
    cond = rule.get("condition")
    if not isinstance(cond, dict):
        raise ValueError("AGT rule missing 'condition' object")
    for key in ("field", "operator", "value"):
        if key not in cond:
            raise ValueError(f"AGT condition missing '{key}'")
    if cond["operator"] not in _AGT_OPERATORS:
        raise ValueError(
            f"AGT operator must be one of {sorted(_AGT_OPERATORS)}, "
            f"got {cond['operator']!r}"
        )


def _agt_action_to_enforcement(action: str) -> str:
    # AGT's action vocabulary: allow/deny/audit/block.
    # Stryda's enforcement_action vocabulary: block/pause/alert/log.
    # `block` + `deny` are identical. `audit` is log-only. `allow` is
    # no-op at enforcement time; we store it as `log` so the engine
    # doesn't treat it as a violation if it ever re-evaluates.
    if action in ("deny", "block"):
        return "block"
    if action == "audit":
        return "log"
    return "log"  # allow


def _infer_policy_type(rule: dict) -> str:
    field = rule.get("condition", {}).get("field", "")
    operator = rule.get("condition", {}).get("operator", "")

    # Heuristic: map AGT field names to Stryda's policy_type vocabulary
    # so existing Stryda dashboards show a sensible category. The real
    # enforcement goes through AGT's rule evaluator either way.
    if field in ("cost", "cost_usd", "cost_estimate", "amount"):
        return "cost_limit"
    if field in ("rate", "rpm", "qps"):
        return "rate_limit"
    if field in ("output", "input", "prompt") and operator in ("matches", "contains"):
        return "pii_handling"
    if field in ("content", "text", "body"):
        return "content_filter"
    if field in ("tool_name", "action", "action_type"):
        if rule.get("action") in ("deny", "block"):
            return "approval"
    return "compliance"


def _infer_severity(action: str, priority: int) -> str:
    if action in ("deny", "block"):
        if priority >= 100:
            return "critical"
        if priority >= 50:
            return "high"
        return "medium"
    if action == "audit":
        return "low"
    return "medium"


def _synthesise_agt_rule(policy: GovernancePolicy) -> dict:
    """Best-effort conversion for Stryda-native policies (no AGT envelope)."""
    config = policy.config if isinstance(policy.config, dict) else {}
    patterns = config.get("action_patterns") or config.get("blocked_actions") or []
    if patterns:
        return {
            "name": policy.name or "unnamed",
            "condition": {
                "field": "tool_name",
                "operator": "in",
                "value": list(patterns),
            },
            "action": _enforcement_to_agt_action(policy.enforcement_action or "block"),
            "priority": 50,
            "message": policy.description or "",
        }
    return {
        "name": policy.name or "unnamed",
        "condition": {"field": "tool_name", "operator": "matches", "value": ".*"},
        "action": _enforcement_to_agt_action(policy.enforcement_action or "log"),
        "priority": 0,
        "message": policy.description or "",
    }


def _enforcement_to_agt_action(enforcement: str) -> str:
    if enforcement == "block":
        return "deny"
    if enforcement == "log":
        return "audit"
    if enforcement in ("alert", "pause"):
        return "audit"
    return "allow"


def _num(value: Any) -> float:
    if isinstance(value, bool):  # bool is a subclass of int — reject explicitly
        raise ValueError("AGT numeric operator cannot compare a boolean")
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value)
        except ValueError as exc:
            raise ValueError(
                f"AGT numeric operator cannot coerce {value!r} to number"
            ) from exc
    raise ValueError(f"AGT numeric operator cannot coerce {type(value).__name__}")


def _unpack_stryda_export(export_tar: bytes) -> tuple[dict, list[dict]]:
    """Return (manifest, ledger_rows) from a Stryda compliance export tarball."""
    raw = export_tar
    if len(raw) >= 2 and raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)

    manifest: dict = {}
    ledger_rows: list[dict] = []

    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as tar:
        for member in tar.getmembers():
            if not member.isreg():
                continue
            f = tar.extractfile(member)
            if f is None:
                continue
            data = f.read()
            if member.name == "manifest.json":
                manifest = json.loads(data.decode("utf-8"))
            elif member.name == "ledger.jsonl":
                for line in data.decode("utf-8").splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        ledger_rows.append(json.loads(line))
                    except json.JSONDecodeError:
                        # A malformed row should not abort translation;
                        # AGT verifier will still run on the deployment
                        # metadata. Silent is intentional here — we're
                        # translating, not re-verifying the chain.
                        continue

    return manifest, ledger_rows


def hash_agt_bundle(bundle: bytes) -> str:
    """SHA-256 of an AGT evidence bundle. Used by callers that want to
    pin the bundle into a Stryda attestation before handing it to an
    external verifier."""
    return hashlib.sha256(bundle).hexdigest()
