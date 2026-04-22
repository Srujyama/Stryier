"""Layer 4 — Coverage sweep.

Exercise every GET-able endpoint on the backend with a real authenticated
user and record: status code, response shape, latency. Any 5xx is a
critical finding. This is the "the whole app works" smoke test, not the
deep-governance test — but it catches regressions (missing fields, 500s on
empty-state, etc.) across the full surface.

For each POST/PUT/DELETE endpoint, we also do a minimal happy-path + an
input-validation smoke (empty body, malformed body) when we know the shape.

A small number of routes are skipped because they require state we don't
want to create in a smoke run (e.g., Stripe webhook, OAuth callbacks).
"""

from __future__ import annotations

import json
import time
import uuid
from typing import Any, Optional

from .harness import (
    Env, Report,
    http_json, section, subsection,
)


# ── GET sweep list (curated: everything safe to hit as an anon test user) ──

GET_ENDPOINTS: list[tuple[str, str]] = [
    ("health", "/api/health"),
    ("auth_me", "/api/auth/me"),
    ("auth_provider_keys", "/api/auth/provider-keys"),
    ("dashboard", "/api/dashboard"),
    ("audit", "/api/audit?limit=10"),
    ("audit_stats", "/api/audit/stats"),
    ("audit_anomalies", "/api/audit/anomalies"),
    ("audit_export", "/api/audit/export"),
    ("ledger", "/api/governance/ledger?limit=10"),
    ("ledger_stats", "/api/governance/ledger/stats"),
    ("ledger_verify", "/api/ledger/verify"),
    ("escalations", "/api/governance/escalations"),
    ("escalations_stats", "/api/governance/escalations/stats"),
    ("scopes", "/api/governance/scopes"),
    ("scope_templates", "/api/governance/scopes/templates"),
    ("policies", "/api/governance/policies"),
    ("policy_stats", "/api/governance/policies/stats"),
    ("policy_packs", "/api/governance/policy-packs"),
    ("compliance", "/api/governance/compliance"),
    ("compliance_stats", "/api/governance/compliance/stats"),
    ("risk", "/api/governance/risk"),
    ("risk_stats", "/api/governance/risk/stats"),
    ("risk_categories", "/api/governance/risk/categories"),
    ("registry", "/api/governance/registry"),
    ("registry_stats", "/api/governance/registry/stats"),
    ("discovery_summary", "/api/governance/discovery/summary"),
    ("evidence_collect", "/api/governance/evidence/collect"),
    ("integrations_catalog", "/api/integrations/catalog"),
    ("integrations_categories", "/api/integrations/categories"),
    ("integrations_connections", "/api/integrations/connections"),
    ("mcp_clients", "/api/mcp/clients"),
    ("memory", "/api/memory"),
    ("memory_stats", "/api/memory/stats"),
    ("memory_insights", "/api/memory/insights"),
    ("notifications", "/api/notifications"),
    ("notifications_unread", "/api/notifications/unread-count"),
    ("secrets", "/api/secrets"),
    ("files", "/api/files"),
    ("files_usage", "/api/files/usage"),
    ("files_folders", "/api/files/folders"),
    ("teams", "/api/teams"),
    ("budget", "/api/budget"),
    ("budget_spend", "/api/budget/spend"),
    ("budget_reservations", "/api/budget/reservations"),
    ("budget_analytics", "/api/budget/analytics"),
    ("callbacks", "/api/callbacks"),
    ("data_lake", "/api/governance/data-lake"),
    ("data_lake_stats", "/api/governance/data-lake/stats"),
    ("platform_connections", "/api/governance/connections"),
    ("slack_config", "/api/governance/slack/config"),
    ("webhook_status", "/api/governance/webhook/status"),
    ("webhook_test", "/api/governance/webhook/test"),
    ("attestations_jwks", "/api/.well-known/jwks.json"),
]

# Auth'd GETs listed above. These should 200 or at worst 404 for empty state.
# 5xx on any of them is a critical finding.

# Unauthenticated sanity checks — things like jwks should not need auth.
PUBLIC_GETS: list[tuple[str, str]] = [
    ("health_public", "/api/health"),
    ("jwks_public", "/api/.well-known/jwks.json"),
]

# POST happy-path creations that also act as cleanup-safe mutations.
WRITES: list[dict] = [
    {
        "name": "create_and_list_scope",
        "method": "POST",
        "path": "/api/governance/scopes",
        "body": {
            "name": f"coverage-{uuid.uuid4().hex[:6]}",
            "description": "coverage smoke",
            "is_default": False,
            "rules": [{"action_type": "crm_read", "permission": "auto_approve"}],
            "cost_caps": {"per_run": 1.0, "daily": 10.0, "monthly": 100.0},
        },
    },
    {
        "name": "create_policy",
        "method": "POST",
        "path": "/api/governance/policies",
        "body": {
            "name": f"coverage-policy-{uuid.uuid4().hex[:6]}",
            "description": "coverage smoke policy",
            "policy_type": "approval",
            "severity": "medium",
            "config": {},
            "status": "draft",
            "enforcement_action": "block",
            "scope": "all",
        },
    },
    {
        "name": "create_memory",
        "method": "POST",
        "path": "/api/memory",
        "body": {
            "content": "coverage smoke memory",
            "type": "fact",
            "tags": ["smoke"],
        },
    },
    {
        "name": "create_secret",
        "method": "POST",
        "path": "/api/secrets",
        "body": {
            "name": f"COVERAGE_SECRET_{uuid.uuid4().hex[:6].upper()}",
            "value": "shh",
            "description": "coverage smoke",
        },
    },
    {
        "name": "create_callback",
        "method": "POST",
        "path": "/api/callbacks",
        "body": {
            "url": "https://example.com/cb",
            "events": ["escalation.approved"],
        },
    },
]


def _run_get_sweep(env: Env, report: Report) -> None:
    subsection(f"4a. GET sweep — {len(GET_ENDPOINTS)} endpoints")
    user = env.primary
    rows: list[dict] = []
    broken: list[dict] = []
    server_errors: list[dict] = []

    for name, path in GET_ENDPOINTS:
        t0 = time.monotonic()
        s, body, _ = http_json("GET", f"{env.base_url}{path}", token=user.firebase_token, timeout=20)
        dt = int((time.monotonic() - t0) * 1000)
        row = {
            "name": name,
            "path": path,
            "status": s,
            "elapsed_ms": dt,
            "is_5xx": 500 <= s < 600,
            "is_4xx": 400 <= s < 500,
            "ok": 200 <= s < 300,
            "response_preview": (str(body)[:240]) if not isinstance(body, (dict, list)) else str(body)[:240],
        }
        rows.append(row)
        if row["is_5xx"]:
            server_errors.append(row)
        elif not row["ok"]:
            broken.append(row)

    report.coverage["get_sweep"] = {
        "total": len(rows),
        "ok": sum(1 for r in rows if r["ok"]),
        "4xx": sum(1 for r in rows if r["is_4xx"]),
        "5xx": len(server_errors),
        "rows": rows,
    }

    print(f"    ok={sum(1 for r in rows if r['ok'])}  4xx={sum(1 for r in rows if r['is_4xx'])}  5xx={len(server_errors)}")

    report.add("layer4", "get_sweep", "no_5xx_on_any_get",
               len(server_errors) == 0,
               detail=f"{len(server_errors)} endpoints returned 5xx",
               evidence={"500s": [{k: v for k, v in r.items() if k != 'response_preview'} | {'response': r['response_preview']} for r in server_errors]},
               severity_on_fail="critical")

    # 4xx other than 404/403 on a GET is a soft regression signal. 403 on
    # GETs is expected for feature-gated add-ons (Advanced Analytics,
    # Advanced Memory) when the test tenant is on the free tier.
    suspicious_4xx = [r for r in rows if r["is_4xx"] and r["status"] not in (404, 403)]
    gated_403 = [r for r in rows if r["status"] == 403]
    report.add("layer4", "get_sweep", "no_unexpected_4xx",
               len(suspicious_4xx) == 0,
               detail=f"{len(suspicious_4xx)} unexpected 4xx (excluding 403 add-on gates and 404)",
               evidence={"rows": suspicious_4xx[:10], "feature_gated_403s": len(gated_403)},
               severity_on_fail="warn")


def _run_public_gets(env: Env, report: Report) -> None:
    subsection(f"4b. Public GETs — {len(PUBLIC_GETS)} unauthenticated endpoints")
    for name, path in PUBLIC_GETS:
        s, body, _ = http_json("GET", f"{env.base_url}{path}", timeout=5)
        report.add("layer4", "public_gets", name,
                   s == 200,
                   detail=f"HTTP {s}",
                   evidence={"path": path, "status": s},
                   severity_on_fail="fail")


def _run_write_smokes(env: Env, report: Report) -> None:
    subsection(f"4c. Write smokes — {len(WRITES)} creation endpoints")
    user = env.primary
    for w in WRITES:
        t0 = time.monotonic()
        s, body, _ = http_json(w["method"], f"{env.base_url}{w['path']}",
                               token=user.firebase_token, json_body=w["body"], timeout=15)
        dt = int((time.monotonic() - t0) * 1000)
        ok = 200 <= s < 300
        report.add("layer4", "writes", w["name"],
                   ok,
                   detail=f"HTTP {s} ({dt}ms)",
                   evidence={"path": w["path"], "body_sent": w["body"],
                             "response": body if isinstance(body, dict) else str(body)[:400],
                             "status": s, "elapsed_ms": dt},
                   severity_on_fail="fail")


def _run_malformed_inputs(env: Env, report: Report) -> None:
    """Send garbage to the write endpoints we know exist; expect 400/422,
    never 500."""
    subsection("4d. Malformed-input resilience — never 5xx on bad input")
    user = env.primary
    cases = [
        {"name": "scope_empty_body", "method": "POST", "path": "/api/governance/scopes", "body": {}},
        {"name": "scope_bad_rules", "method": "POST", "path": "/api/governance/scopes",
         "body": {"name": "x", "rules": "not-a-list", "cost_caps": {}}},
        {"name": "policy_empty_body", "method": "POST", "path": "/api/governance/policies", "body": {}},
        {"name": "memory_no_content", "method": "POST", "path": "/api/memory", "body": {}},
        {"name": "secret_no_value", "method": "POST", "path": "/api/secrets", "body": {"name": "X"}},
        {"name": "mcp_bad_rpc", "method": "POST", "path": "/api/mcp",
         "body": {"not": "jsonrpc"}, "auth": "mcp"},
    ]
    for c in cases:
        if c.get("auth") == "mcp":
            s, body, _ = http_json(c["method"], f"{env.base_url}{c['path']}",
                                   mcp_bearer=user.mcp_bearer, json_body=c["body"], timeout=5)
        else:
            s, body, _ = http_json(c["method"], f"{env.base_url}{c['path']}",
                                   token=user.firebase_token, json_body=c["body"], timeout=5)
        no_5xx = not (500 <= s < 600)
        report.add("layer4", "malformed", c["name"],
                   no_5xx,
                   detail=f"HTTP {s}",
                   evidence={"path": c["path"], "body_sent": c["body"], "status": s,
                             "response": body if isinstance(body, dict) else str(body)[:200]},
                   severity_on_fail="critical")


def run_layer4(env: Env, report: Report) -> None:
    section("Layer 4 — Coverage sweep")
    _run_public_gets(env, report)
    _run_get_sweep(env, report)
    _run_write_smokes(env, report)
    _run_malformed_inputs(env, report)
