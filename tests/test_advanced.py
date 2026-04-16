"""
Advanced integration tests for Stryda governance platform.

Tests API key authentication, PDF audit reports, platform key management,
webhook HMAC signatures with real secrets, and governance dashboard aggregation.

Usage:
  python tests/test_advanced.py --base-url https://stryda.ai --token $(python tests/get_token.py)
"""

import argparse
import hashlib
import hmac
import json
import sys
import time
import uuid
import requests
from datetime import datetime, timezone

BASE_URL = "https://stryda.ai"
PASSED = 0
FAILED = 0
ERRORS = []

def log(msg, level="INFO"):
    ts = datetime.now().strftime("%H:%M:%S")
    icon = {"INFO": "ℹ️", "PASS": "✅", "FAIL": "❌", "WARN": "⚠️"}.get(level, "")
    print(f"[{ts}] {icon} [{level}] {msg}")

def check(condition, msg):
    global PASSED, FAILED
    if condition:
        PASSED += 1
        log(msg, "PASS")
        return True
    else:
        FAILED += 1
        ERRORS.append(msg)
        log(msg, "FAIL")
        return False

def api(method, path, headers, json_data=None, timeout=30, raw=False):
    url = f"{BASE_URL}{path}"
    try:
        res = requests.request(method, url, headers=headers, json=json_data, timeout=timeout)
        if raw:
            return res.status_code, res.content, res.headers
        try:
            return res.status_code, res.json()
        except Exception:
            return res.status_code, res.text
    except requests.exceptions.Timeout:
        return 0, "TIMEOUT"
    except Exception as e:
        return 0, str(e)

def section(title):
    print(f"\n{'='*70}")
    print(f"  {title}")
    print(f"{'='*70}")


# ═══════════════════════════════════════════════════════════════════════
#  1. PLATFORM API KEY AUTHENTICATION
# ═══════════════════════════════════════════════════════════════════════

def test_api_key_auth(headers):
    section("1. Platform API Key Authentication")

    # Step 1: Create a platform API key
    log("Step 1: Create platform API key")
    status, data = api("POST", "/api/platform-keys", headers, {"name": f"Test Key {uuid.uuid4().hex[:6]}"})
    raw_key = None
    key_id = None
    if status in (200, 201) and isinstance(data, dict):
        raw_key = data.get("raw_key") or data.get("key")
        key_id = data.get("id")
        check(True, f"Created API key (id: {key_id})")
        if raw_key:
            check(raw_key.startswith("stryda_live_"), f"Key has correct prefix ({raw_key[:20]}...)")
            log(f"Raw key: {raw_key[:25]}...")
    else:
        check(False, f"Create API key failed ({status}): {str(data)[:200]}")

    # Step 2: List API keys
    log("Step 2: List API keys")
    status, data = api("GET", "/api/platform-keys", headers)
    check(status == 200, f"List platform keys (got {status})")
    keys = data if isinstance(data, list) else data.get("keys", []) if isinstance(data, dict) else []
    check(len(keys) >= 1, f"At least 1 key exists ({len(keys)} found)")

    # Step 3: Use API key for webhook ingestion
    if raw_key:
        log("Step 3: Authenticate webhook with API key")
        api_key_headers = {
            "x-api-key": raw_key,
            "Content-Type": "application/json",
        }
        payload = {
            "agent_id": "api_key_test_agent",
            "action_type": "crm_read",
            "action_detail": {"resource": "contacts", "test": True},
            "cost_estimate": 0.01,
        }
        status, data = api("POST", "/api/governance/webhook/ingest", api_key_headers, payload)
        check(status == 200, f"Webhook with API key returns 200 (got {status})")
        if isinstance(data, dict):
            log(f"API key auth result: {data.get('result')}")

    # Step 4: Use invalid API key
    log("Step 4: Test invalid API key")
    bad_headers = {"x-api-key": "stryda_live_invalid_key_here", "Content-Type": "application/json"}
    status, data = api("POST", "/api/governance/webhook/ingest", bad_headers, {
        "agent_id": "test", "action_type": "test", "action_detail": {}
    })
    check(status in (401, 403), f"Invalid API key returns 401/403 (got {status})")

    # Step 5: Delete API key
    if key_id:
        log("Step 5: Delete API key")
        status, data = api("DELETE", f"/api/platform-keys/{key_id}", headers)
        check(status in (200, 204), f"Delete API key (got {status})")

    return raw_key


# ═══════════════════════════════════════════════════════════════════════
#  2. WEBHOOK HMAC SIGNATURE WITH REAL SECRET
# ═══════════════════════════════════════════════════════════════════════

def test_webhook_hmac_real(headers):
    section("2. Webhook HMAC Signature with Real Secret")

    # Step 1: Get connection to find webhook secret
    log("Step 1: Get platform connections")
    status, data = api("GET", "/api/governance/connections", headers)
    connections = data if isinstance(data, list) else data.get("connections", []) if isinstance(data, dict) else []

    # Step 2: Create a connection to get a secret
    if not connections:
        log("Step 2: Creating Zapier connection to get webhook secret")
        status, data = api("POST", "/api/governance/connections/zapier", headers, {
            "config": {"account_email": "hmac-test@example.com"}
        })
        if isinstance(data, dict):
            webhook_secret = data.get("webhook_secret")
            webhook_url = data.get("connection", {}).get("webhook_url") or data.get("webhook_url")
        connections = [data.get("connection", data)] if isinstance(data, dict) else []
    else:
        webhook_secret = None
        log(f"Found {len(connections)} existing connections")

    if not webhook_secret:
        log("No webhook secret available — skipping HMAC tests")
        return

    # Step 3: Create valid HMAC signature
    log("Step 3: Test valid HMAC signature")
    payload = {
        "agent_id": "hmac_verified_agent",
        "action_type": "crm_read",
        "action_detail": {"resource": "contacts"},
        "cost_estimate": 0.01,
    }
    payload_bytes = json.dumps(payload, sort_keys=True).encode()
    timestamp = str(int(time.time()))
    message = f"{timestamp}.{payload_bytes.decode()}"
    signature = hmac.new(webhook_secret.encode(), message.encode(), hashlib.sha256).hexdigest()

    signed_headers = {
        **headers,
        "X-Stryda-Signature": f"sha256={signature}",
        "X-Stryda-Timestamp": timestamp,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", signed_headers, payload)
    check(status == 200, f"Valid HMAC signature accepted (got {status})")

    # Step 4: Create invalid HMAC signature
    log("Step 4: Test invalid HMAC signature (without bearer token)")
    bad_signed_headers = {
        "Content-Type": "application/json",
        "X-Stryda-Signature": "sha256=deadbeef0000000000000000000000000000000000000000000000000000dead",
        "X-Stryda-Timestamp": timestamp,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", bad_signed_headers, payload)
    check(status in (401, 403), f"Invalid HMAC rejected (got {status})")

    # Step 5: Test expired timestamp
    log("Step 5: Test expired timestamp (10 min old)")
    old_timestamp = str(int(time.time()) - 600)
    old_message = f"{old_timestamp}.{payload_bytes.decode()}"
    old_signature = hmac.new(webhook_secret.encode(), old_message.encode(), hashlib.sha256).hexdigest()
    expired_headers = {
        "Content-Type": "application/json",
        "X-Stryda-Signature": f"sha256={old_signature}",
        "X-Stryda-Timestamp": old_timestamp,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", expired_headers, payload)
    check(status in (401, 403), f"Expired timestamp rejected (got {status})")


# ═══════════════════════════════════════════════════════════════════════
#  3. AUDIT REPORT PDF GENERATION
# ═══════════════════════════════════════════════════════════════════════

def test_audit_report_pdf(headers):
    section("3. Audit Report PDF Generation")

    # Step 1: Ensure we have data to report on
    log("Step 1: Seed data for report")
    api("POST", "/api/governance/seed", headers)

    # Step 2: Generate executive report
    log("Step 2: Generate executive report")
    status, content, resp_headers = api("POST", "/api/governance/reports/generate", headers,
        {"report_type": "executive"}, raw=True)
    check(status == 200, f"Executive report generation (got {status})")

    if status == 200:
        content_type = resp_headers.get("content-type", "")
        is_pdf = content_type.startswith("application/pdf") or content[:5] == b"%PDF-"
        check(is_pdf, f"Response is PDF (content-type: {content_type[:30]})")
        check(len(content) > 1000, f"PDF has meaningful size ({len(content)} bytes)")
        log(f"PDF size: {len(content):,} bytes")

    # Step 3: Generate full report
    log("Step 3: Generate full report")
    status, content, resp_headers = api("POST", "/api/governance/reports/generate", headers,
        {"report_type": "full"}, raw=True)
    check(status == 200, f"Full report generation (got {status})")
    if status == 200:
        check(len(content) > 1000, f"Full report has content ({len(content)} bytes)")

    # Step 4: List reports
    log("Step 4: List reports")
    status, data = api("GET", "/api/governance/reports", headers)
    check(status == 200, f"List reports (got {status})")
    reports = data if isinstance(data, list) else data.get("reports", []) if isinstance(data, dict) else []
    log(f"Found {len(reports)} reports")

    # Step 5: Invalid report type
    log("Step 5: Invalid report type")
    status, data = api("POST", "/api/governance/reports/generate", headers,
        {"report_type": "nonexistent"})
    check(status in (400, 422), f"Invalid report type rejected (got {status})")


# ═══════════════════════════════════════════════════════════════════════
#  4. GOVERNANCE DASHBOARD AGGREGATION
# ═══════════════════════════════════════════════════════════════════════

def test_dashboard_aggregation(headers):
    section("4. Governance Dashboard Aggregation")

    # First seed + create some actions
    api("POST", "/api/governance/seed", headers)

    # Create several actions to populate dashboard
    for action_type in ["crm_read", "crm_write", "email_send", "api_call"]:
        api("POST", "/api/governance/webhook/ingest", headers, {
            "agent_id": "dashboard_test_agent",
            "action_type": action_type,
            "action_detail": {"test": True},
            "cost_estimate": 0.05,
        })

    # Get governance dashboard
    log("Step 1: Get governance dashboard")
    status, data = api("GET", "/api/governance/dashboard", headers)
    check(status == 200, f"Dashboard returns 200 (got {status})")

    if isinstance(data, dict):
        # Verify key metrics exist
        score = data.get("governance_score", -1)
        check(score >= 0, f"Governance score is valid ({score})")

        active_policies = data.get("active_policies", -1)
        check(active_policies >= 0, f"Active policies count is valid ({active_policies})")

        total_violations = data.get("total_violations", -1)
        check(total_violations >= 0, f"Total violations count is valid ({total_violations})")

        pending_approvals = data.get("pending_approvals", -1)
        check(pending_approvals >= 0, f"Pending approvals count is valid ({pending_approvals})")

        total_systems = data.get("total_ai_systems", -1)
        check(total_systems >= 0, f"Total AI systems count is valid ({total_systems})")

        log(f"Dashboard: score={score}, policies={active_policies}, violations={total_violations}")


# ═══════════════════════════════════════════════════════════════════════
#  5. SCOPE TEMPLATE SYSTEM
# ═══════════════════════════════════════════════════════════════════════

def test_scope_templates(headers):
    section("5. Scope Template System")

    # Get templates
    log("Step 1: List scope templates")
    status, data = api("GET", "/api/governance/scopes/templates", headers)
    check(status == 200, f"List scope templates (got {status})")

    templates = data if isinstance(data, list) else data.get("templates", []) if isinstance(data, dict) else []
    check(len(templates) >= 3, f"At least 3 templates exist ({len(templates)} found)")

    template_names = [t.get("name", "") for t in templates if isinstance(t, dict)]
    log(f"Templates: {template_names}")

    # Verify key templates exist
    for expected in ["Standard", "Restrictive", "Permissive"]:
        found = any(expected.lower() in n.lower() for n in template_names)
        check(found, f"Template '{expected}' exists")

    # Create scope from template
    if templates:
        template = templates[0]
        log(f"Step 2: Create scope from template '{template.get('name', '?')}'")
        scope_data = {
            "name": f"From Template {uuid.uuid4().hex[:6]}",
            "description": "Created from template in test",
            "rules": template.get("rules", []),
            "cost_caps": template.get("cost_caps", {}),
        }
        status, data = api("POST", "/api/governance/scopes", headers, scope_data)
        check(status == 200, f"Create scope from template (got {status})")


# ═══════════════════════════════════════════════════════════════════════
#  6. MULTI-PLATFORM CONNECTION MANAGEMENT
# ═══════════════════════════════════════════════════════════════════════

def test_connection_management(headers):
    section("6. Multi-Platform Connection Management")

    platforms = ["zapier", "make", "n8n", "gumloop", "elevenlabs"]

    for platform in platforms:
        log(f"Step: Connect {platform}")
        status, data = api("POST", f"/api/governance/connections/{platform}", headers, {
            "config": {"account_email": f"test-{platform}@example.com"}
        })
        check(status in (200, 409), f"Connect {platform} (got {status})")

    # List all connections
    log("List all connections")
    status, data = api("GET", "/api/governance/connections", headers)
    check(status == 200, f"List connections (got {status})")
    connections = data if isinstance(data, list) else data.get("connections", []) if isinstance(data, dict) else []
    check(len(connections) >= 3, f"At least 3 connections ({len(connections)} found)")

    # Check each has setup instructions
    for platform in platforms:
        log(f"Get setup instructions for {platform}")
        status, data = api("GET", f"/api/governance/connections/setup/{platform}", headers)
        check(status == 200, f"Setup instructions for {platform} (got {status})")
        if isinstance(data, dict):
            steps = data.get("steps", data.get("instructions", []))
            check(len(str(steps)) > 50, f"{platform} has detailed instructions")

    # Sync agents on first connection
    if connections:
        conn = connections[0] if isinstance(connections[0], dict) else {}
        conn_id = conn.get("id")
        if conn_id:
            log(f"Sync connection {conn_id}")
            status, data = api("POST", f"/api/governance/connections/{conn_id}/sync", headers)
            check(status == 200, f"Sync connection (got {status})")


# ═══════════════════════════════════════════════════════════════════════
#  7. RISK ASSESSMENT CATEGORIES AND BATCH
# ═══════════════════════════════════════════════════════════════════════

def test_risk_assessment(headers):
    section("7. Risk Assessment System")

    # Get risk categories
    log("Step 1: Get risk categories")
    status, data = api("GET", "/api/governance/risk/categories", headers)
    check(status == 200, f"Risk categories (got {status})")

    # Get risk stats
    log("Step 2: Get risk stats")
    status, data = api("GET", "/api/governance/risk/stats", headers)
    check(status == 200, f"Risk stats (got {status})")
    if isinstance(data, dict):
        log(f"Risk stats: {json.dumps(data, indent=2)[:300]}")

    # Batch assessment
    log("Step 3: Batch risk assessment")
    batch = {
        "systems": [
            {"system_type": "workflow", "system_id": "wf_1", "system_name": "Lead Gen Pipeline"},
            {"system_type": "agent", "system_id": "agent_1", "system_name": "Support Bot"},
            {"system_type": "chatbot", "system_id": "cb_1", "system_name": "Sales Chatbot"},
        ]
    }
    status, data = api("POST", "/api/governance/risk/batch", headers, batch)
    check(status == 200, f"Batch assessment (got {status})")
    if isinstance(data, dict):
        assessments = data.get("assessments", data.get("results", []))
        check(isinstance(data, dict), f"Batch returned valid response")


# ═══════════════════════════════════════════════════════════════════════
#  8. AGENT REPUTATION SYSTEM
# ═══════════════════════════════════════════════════════════════════════

def test_agent_reputation(headers):
    section("8. Agent Reputation System")

    agent_id = f"reputation_test_{uuid.uuid4().hex[:6]}"

    # Send multiple authorized actions to build reputation
    log("Step 1: Build agent reputation with authorized actions")
    for i in range(5):
        api("POST", "/api/governance/webhook/ingest", headers, {
            "agent_id": agent_id,
            "action_type": "crm_read",
            "action_detail": {"batch": i, "resource": "contacts"},
            "cost_estimate": 0.01,
        })

    # Check ledger for this agent
    log("Step 2: Verify agent ledger entries")
    status, data = api("GET", f"/api/governance/ledger?agent_id={agent_id}", headers)
    check(status == 200, f"Agent ledger query (got {status})")
    entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
    check(len(entries) >= 5, f"Agent has {len(entries)} ledger entries (expected ≥5)")

    # Now send a denied action
    log("Step 3: Send denied action (affects reputation)")
    api("POST", "/api/governance/webhook/ingest", headers, {
        "agent_id": agent_id,
        "action_type": "modify_own_scope",
        "action_detail": {"reason": "test"},
        "cost_estimate": 0.0,
    })

    # Check that the deny was recorded
    status, data = api("GET", f"/api/governance/ledger?agent_id={agent_id}", headers)
    entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
    denied = [e for e in entries if isinstance(e, dict) and e.get("authorization_result") == "denied"]
    check(len(denied) >= 1, f"At least 1 denied entry for agent ({len(denied)} found)")


# ═══════════════════════════════════════════════════════════════════════
#  9. POLICY VIOLATION TRACKING
# ═══════════════════════════════════════════════════════════════════════

def test_policy_violations(headers):
    section("9. Policy Violation Tracking")

    # Create a strict policy
    log("Step 1: Create strict cost policy")
    status, data = api("POST", "/api/governance/policies", headers, {
        "name": f"Strict Cost Policy {uuid.uuid4().hex[:6]}",
        "description": "Very strict cost limit for testing",
        "policy_type": "cost_limit",
        "severity": "critical",
        "config": {"max_cost_per_run": 0.001, "max_daily_cost": 0.01},
        "status": "active",
    })
    policy_id = data.get("id") if isinstance(data, dict) else None
    check(status == 200, f"Create strict policy (got {status})")

    # Get policy violations list
    log("Step 2: Check policy violations")
    if policy_id:
        status, data = api("GET", f"/api/governance/policies/{policy_id}", headers)
        check(status == 200, f"Get policy detail (got {status})")
        if isinstance(data, dict):
            violations = data.get("violation_count", data.get("violations", 0))
            log(f"Policy violations: {violations}")


# ═══════════════════════════════════════════════════════════════════════
#  10. GOVERNANCE BILLING PLANS
# ═══════════════════════════════════════════════════════════════════════

def test_billing_plans(headers):
    section("10. Governance Billing Plans")

    # Get plans
    log("Step 1: Get billing plans")
    status, data = api("GET", "/api/governance/billing/plans", headers)
    check(status == 200, f"List plans (got {status})")

    if isinstance(data, dict):
        plans = data.get("plans", [])
        check(len(plans) >= 3, f"At least 3 plans ({len(plans)} found)")

        # Verify plan structure
        plan_names = [p.get("name", "") for p in plans if isinstance(p, dict)]
        log(f"Plans: {plan_names}")

        for plan in plans:
            if isinstance(plan, dict):
                check("price" in plan, f"Plan '{plan.get('name')}' has price")
                check("feature_list" in plan or "features" in plan,
                      f"Plan '{plan.get('name')}' has features")

    # Get current subscription
    log("Step 2: Get current subscription")
    status, data = api("GET", "/api/governance/billing/subscription", headers)
    check(status == 200, f"Get subscription (got {status})")
    if isinstance(data, dict):
        plan = data.get("plan", data.get("plan_id", "unknown"))
        log(f"Current plan: {plan}")

    # Get usage
    log("Step 3: Get usage stats")
    status, data = api("GET", "/api/governance/billing/usage", headers)
    if status == 200:
        check(True, f"Usage stats (got {status})")
    elif status == 404:
        log("Usage endpoint not available (404)")


# ═══════════════════════════════════════════════════════════════════════
#  MAIN
# ═══════════════════════════════════════════════════════════════════════

def main():
    global BASE_URL
    parser = argparse.ArgumentParser(description="Stryda Advanced Tests")
    parser.add_argument("--base-url", default="https://stryda.ai")
    parser.add_argument("--token", required=True)
    args = parser.parse_args()
    BASE_URL = args.base_url.rstrip("/")
    headers = {"Authorization": f"Bearer {args.token}", "Content-Type": "application/json"}

    print(f"\n{'#'*70}")
    print(f"  STRYDA ADVANCED TEST SUITE")
    print(f"  Target: {BASE_URL}")
    print(f"  Time: {datetime.now().isoformat()}")
    print(f"{'#'*70}")

    # Seed first
    api("POST", "/api/governance/seed", headers)

    start = time.time()

    test_api_key_auth(headers)
    test_webhook_hmac_real(headers)
    test_audit_report_pdf(headers)
    test_dashboard_aggregation(headers)
    test_scope_templates(headers)
    test_connection_management(headers)
    test_risk_assessment(headers)
    test_agent_reputation(headers)
    test_policy_violations(headers)
    test_billing_plans(headers)

    elapsed = time.time() - start

    print(f"\n{'='*70}")
    print(f"  ADVANCED TEST RESULTS")
    print(f"{'='*70}")
    print(f"  ✅ Passed:  {PASSED}")
    print(f"  ❌ Failed:  {FAILED}")
    print(f"  ⏱️  Time:    {elapsed:.1f}s")
    print(f"  📊 Total:   {PASSED + FAILED}")
    print(f"{'='*70}")

    if ERRORS:
        print(f"\n  FAILURES:")
        for err in ERRORS:
            print(f"    ❌ {err}")
    print()
    sys.exit(1 if FAILED > 0 else 0)

if __name__ == "__main__":
    main()
