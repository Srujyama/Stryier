"""
Comprehensive governance endpoint tests for Stryda.
Tests all governance features: scopes, policies, compliance, risk, registry,
webhook ingestion, escalations, ledger, platform connectors, and audit reports.

Usage:
  python tests/test_governance.py --base-url https://stryda.ai --token FIREBASE_TOKEN

Get token:
  python tests/get_token.py
  # or from browser: copy(await firebase.auth().currentUser.getIdToken())

Requires: requests, hashlib, hmac, json, time
"""

import argparse
import hashlib
import hmac
import json
import sys
import time
import requests
import uuid
from datetime import datetime, timezone

# ── Globals ──

BASE_URL = "https://stryda.ai"
PASSED = 0
FAILED = 0
SKIPPED = 0
ERRORS = []

# ── Helpers ──

def log(msg, level="INFO"):
    ts = datetime.now().strftime("%H:%M:%S")
    icon = {"INFO": "ℹ️", "PASS": "✅", "FAIL": "❌", "WARN": "⚠️", "SKIP": "⏭️"}.get(level, "")
    print(f"[{ts}] {icon} [{level}] {msg}")

def check(condition, msg, critical=False):
    global PASSED, FAILED
    if condition:
        PASSED += 1
        log(msg, "PASS")
        return True
    else:
        FAILED += 1
        ERRORS.append(msg)
        log(msg, "FAIL")
        if critical:
            log("Critical test failed — aborting further tests in this section", "WARN")
        return False

def skip(msg):
    global SKIPPED
    SKIPPED += 1
    log(msg, "SKIP")

def api(method, path, headers, json_data=None, timeout=30):
    """Make an API request and return (status_code, json_or_text)."""
    url = f"{BASE_URL}{path}"
    try:
        res = requests.request(method, url, headers=headers, json=json_data, timeout=timeout)
        try:
            return res.status_code, res.json()
        except Exception:
            return res.status_code, res.text
    except requests.exceptions.Timeout:
        return 0, "TIMEOUT"
    except Exception as e:
        return 0, str(e)

def section(title):
    print(f"\n{'='*60}")
    print(f"  {title}")
    print(f"{'='*60}")


# ═══════════════════════════════════════════════════════════
#  1. HEALTH CHECK
# ═══════════════════════════════════════════════════════════

def test_health():
    section("1. Health Check")
    status, data = api("GET", "/api/health", {})
    check(status == 200, f"GET /api/health returns 200 (got {status})")
    if isinstance(data, dict):
        check(data.get("status") == "ok", f"Health status is 'ok' (got {data.get('status')})")
        check(data.get("database") == "ok", f"Database status is 'ok' (got {data.get('database')})")
    else:
        check(False, f"Health endpoint returned non-JSON: {str(data)[:100]}")


# ═══════════════════════════════════════════════════════════
#  2. GOVERNANCE SEED (initialize account data)
# ═══════════════════════════════════════════════════════════

def test_seed(headers):
    section("2. Governance Seed")
    status, data = api("POST", "/api/governance/seed", headers)
    check(status in (200, 201), f"POST /api/governance/seed returns 200/201 (got {status})")
    if isinstance(data, dict):
        log(f"Seed result: {json.dumps(data, indent=2)[:500]}")
    return data


# ═══════════════════════════════════════════════════════════
#  3. AUTHORIZATION SCOPES
# ═══════════════════════════════════════════════════════════

def test_scopes(headers):
    section("3. Authorization Scopes")

    # List scopes
    status, data = api("GET", "/api/governance/scopes", headers)
    check(status == 200, f"GET /api/governance/scopes returns 200 (got {status})")
    scopes = data if isinstance(data, list) else data.get("scopes", []) if isinstance(data, dict) else []
    log(f"Found {len(scopes)} existing scopes")

    # Create a new scope
    new_scope = {
        "name": f"Test Scope {uuid.uuid4().hex[:8]}",
        "description": "Created by automated test",
        "rules": [
            {"action_type": "crm_read", "permission": "auto_approve"},
            {"action_type": "email_send", "permission": "require_approval"},
            {"action_type": "delete_*", "permission": "deny"},
            {"action_type": "payment_*", "permission": "require_approval"},
        ],
        "cost_caps": {
            "per_run": 2.0,
            "daily": 10.0,
            "monthly": 100.0,
        }
    }
    status, data = api("POST", "/api/governance/scopes", headers, new_scope)
    check(status in (200, 201), f"POST /api/governance/scopes creates scope (got {status})")

    scope_id = None
    if isinstance(data, dict):
        scope_id = data.get("id") or data.get("scope", {}).get("id")
        if scope_id:
            log(f"Created scope: {scope_id}")

    # Get scope by ID
    if scope_id:
        status, data = api("GET", f"/api/governance/scopes/{scope_id}", headers)
        check(status == 200, f"GET /api/governance/scopes/{scope_id} returns 200 (got {status})")

    # Get templates
    status, data = api("GET", "/api/governance/scopes/templates", headers)
    if status == 200:
        check(True, "GET /api/governance/scopes/templates returns templates")
        if isinstance(data, list):
            log(f"Found {len(data)} scope templates")
    elif status == 404:
        skip("Scope templates endpoint not found (404)")
    else:
        check(False, f"GET /api/governance/scopes/templates unexpected status {status}")

    # Update scope
    if scope_id:
        update = {"description": "Updated by automated test", "cost_caps": {"per_run": 5.0, "daily": 20.0, "monthly": 200.0}}
        status, data = api("PUT", f"/api/governance/scopes/{scope_id}", headers, update)
        check(status == 200, f"PUT /api/governance/scopes/{scope_id} updates (got {status})")

    return scope_id


# ═══════════════════════════════════════════════════════════
#  4. POLICY ENGINE
# ═══════════════════════════════════════════════════════════

def test_policies(headers):
    section("4. Policy Engine")

    # List policies
    status, data = api("GET", "/api/governance/policies", headers)
    check(status == 200, f"GET /api/governance/policies returns 200 (got {status})")
    policies = data if isinstance(data, list) else data.get("policies", []) if isinstance(data, dict) else []
    log(f"Found {len(policies)} existing policies")

    # Create policy
    new_policy = {
        "name": f"Test Cost Policy {uuid.uuid4().hex[:6]}",
        "description": "Automated test — cost limit policy",
        "policy_type": "cost_limit",
        "config": {
            "max_cost_per_run": 5.0,
            "max_daily_cost": 50.0,
            "alert_at_pct": 80,
        },
        "severity": "high",
        "status": "active",
    }
    status, data = api("POST", "/api/governance/policies", headers, new_policy)
    check(status in (200, 201), f"POST /api/governance/policies creates policy (got {status})")

    policy_id = None
    if isinstance(data, dict):
        policy_id = data.get("id") or data.get("policy", {}).get("id")
        if policy_id:
            log(f"Created policy: {policy_id}")

    # Get policy
    if policy_id:
        status, data = api("GET", f"/api/governance/policies/{policy_id}", headers)
        check(status == 200, f"GET /api/governance/policies/{policy_id} returns 200 (got {status})")

    # Create PII handling policy
    pii_policy = {
        "name": f"Test PII Policy {uuid.uuid4().hex[:6]}",
        "description": "Block PII in agent outputs",
        "policy_type": "pii_handling",
        "config": {
            "action": "redact",
            "pii_types": ["ssn", "credit_card", "phone"],
        },
        "severity": "critical",
        "status": "active",
    }
    status, data = api("POST", "/api/governance/policies", headers, pii_policy)
    check(status in (200, 201), f"POST create PII handling policy (got {status})")

    # Create approval policy
    approval_policy = {
        "name": f"Test Approval Policy {uuid.uuid4().hex[:6]}",
        "description": "Require approval for sensitive actions",
        "policy_type": "approval",
        "config": {
            "actions": ["email_send", "payment_*", "data_export"],
            "timeout_minutes": 60,
            "timeout_action": "reject",
        },
        "severity": "high",
        "status": "active",
    }
    status, data = api("POST", "/api/governance/policies", headers, approval_policy)
    check(status in (200, 201), f"POST create approval policy (got {status})")

    # Get policy templates
    status, data = api("GET", "/api/governance/policies/templates", headers)
    if status == 200:
        check(True, "GET /api/governance/policies/templates returns templates")
        if isinstance(data, list):
            log(f"Found {len(data)} policy templates")
    elif status == 404:
        skip("Policy templates endpoint not found")

    # Update policy
    if policy_id:
        update = {"status": "disabled", "description": "Disabled by test"}
        status, data = api("PUT", f"/api/governance/policies/{policy_id}", headers, update)
        check(status == 200, f"PUT /api/governance/policies/{policy_id} updates (got {status})")

    # Delete policy
    if policy_id:
        status, data = api("DELETE", f"/api/governance/policies/{policy_id}", headers)
        check(status in (200, 204), f"DELETE /api/governance/policies/{policy_id} (got {status})")

    return policy_id


# ═══════════════════════════════════════════════════════════
#  5. COMPLIANCE FRAMEWORKS
# ═══════════════════════════════════════════════════════════

def test_compliance(headers):
    section("5. Compliance Frameworks")

    # List frameworks
    status, data = api("GET", "/api/governance/compliance", headers)
    check(status == 200, f"GET /api/governance/compliance returns 200 (got {status})")

    frameworks = data if isinstance(data, list) else data.get("frameworks", []) if isinstance(data, dict) else []
    log(f"Found {len(frameworks)} compliance frameworks")

    # Check specific frameworks exist
    framework_names = [f.get("name", "") for f in frameworks] if frameworks else []
    for expected in ["EU AI Act", "NIST AI RMF", "ISO 42001", "Colorado SB24-205"]:
        if expected in framework_names or any(expected.lower() in n.lower() for n in framework_names):
            check(True, f"Compliance framework '{expected}' exists")
        else:
            check(False, f"Compliance framework '{expected}' not found in {framework_names}")

    # Get specific framework by key (routes use framework_key, not id)
    if frameworks:
        fw = frameworks[0]
        fw_key = fw.get("framework_key", fw.get("key", fw.get("short_name", fw.get("id", ""))))
        if fw_key:
            status, data = api("GET", f"/api/governance/compliance/{fw_key}", headers)
            check(status == 200, f"GET /api/governance/compliance/{fw_key} returns 200 (got {status})")

            # Check it has requirements
            if isinstance(data, dict):
                reqs = data.get("requirements", [])
                check(len(reqs) > 0, f"Framework '{fw_key}' has {len(reqs)} requirements")

    # Get compliance stats
    status, data = api("GET", "/api/governance/compliance/stats", headers)
    if status == 200:
        check(True, "GET /api/governance/compliance/stats returns 200")
        if isinstance(data, dict):
            log(f"Compliance stats: {json.dumps(data, indent=2)[:300]}")


# ═══════════════════════════════════════════════════════════
#  6. RISK ASSESSMENT
# ═══════════════════════════════════════════════════════════

def test_risk(headers):
    section("6. Risk Assessment")

    # List risk assessments
    status, data = api("GET", "/api/governance/risk", headers)
    check(status == 200, f"GET /api/governance/risk returns 200 (got {status})")

    assessments = data if isinstance(data, list) else data.get("assessments", []) if isinstance(data, dict) else []
    log(f"Found {len(assessments)} risk assessments")

    # Create a risk assessment (route: POST /assess/{system_type}/{system_id})
    system_id = f"wf_{uuid.uuid4().hex[:8]}"
    status, data = api("POST", f"/api/governance/risk/assess/workflow/{system_id}", headers, {
        "system_name": "Test Workflow for Risk Assessment",
    })
    if status in (200, 201):
        check(True, f"POST /api/governance/risk/assess creates assessment (got {status})")
        if isinstance(data, dict):
            risk_score = data.get("risk_score") or data.get("assessment", {}).get("risk_score")
            log(f"Risk score: {risk_score}")
    elif status == 404:
        skip("Risk assessment POST not available")
    else:
        check(False, f"POST /api/governance/risk/assess unexpected status {status}")

    # Get risk stats
    status, data = api("GET", "/api/governance/risk/stats", headers)
    if status == 200:
        check(True, "GET /api/governance/risk/stats returns 200")

    # Get risk categories
    status, data = api("GET", "/api/governance/risk/categories", headers)
    if status == 200:
        check(True, "GET /api/governance/risk/categories returns 200")

    # Batch assessment
    batch = {
        "systems": [
            {"system_type": "agent", "system_id": "agent_1", "system_name": "Customer Support Agent"},
            {"system_type": "chatbot", "system_id": "chatbot_1", "system_name": "Sales Chatbot"},
        ]
    }
    status, data = api("POST", "/api/governance/risk/batch", headers, batch)
    if status in (200, 201):
        check(True, f"POST /api/governance/risk/batch (got {status})")
    elif status == 404:
        skip("Batch risk assessment not available")


# ═══════════════════════════════════════════════════════════
#  7. AI REGISTRY
# ═══════════════════════════════════════════════════════════

def test_registry(headers):
    section("7. AI Registry")

    # List registered systems
    status, data = api("GET", "/api/governance/registry", headers)
    check(status == 200, f"GET /api/governance/registry returns 200 (got {status})")

    systems = data if isinstance(data, list) else data.get("systems", []) if isinstance(data, dict) else []
    log(f"Found {len(systems)} registered AI systems")

    # Register a new system
    new_system = {
        "name": f"Test Agent {uuid.uuid4().hex[:6]}",
        "system_type": "agent",
        "description": "Automated test agent registration",
        "risk_level": "medium",
        "data_types": ["customer_data", "product_info"],
        "purpose": "Customer support automation",
    }
    status, data = api("POST", "/api/governance/registry", headers, new_system)
    if status in (200, 201):
        check(True, f"POST /api/governance/registry registers system (got {status})")
        system_id = data.get("id") if isinstance(data, dict) else None
        if system_id:
            log(f"Registered system: {system_id}")
    elif status == 404:
        skip("Registry POST not available")
    else:
        check(False, f"POST /api/governance/registry unexpected {status}")

    # Auto-scan
    status, data = api("POST", "/api/governance/registry/scan", headers)
    if status in (200, 201):
        check(True, f"POST /api/governance/registry/scan (got {status})")
        if isinstance(data, dict):
            log(f"Scan result: {json.dumps(data, indent=2)[:300]}")
    elif status == 404:
        skip("Registry scan not available")


# ═══════════════════════════════════════════════════════════
#  8. GOVERNANCE DASHBOARD
# ═══════════════════════════════════════════════════════════

def test_governance_dashboard(headers):
    section("8. Governance Dashboard")

    status, data = api("GET", "/api/governance/dashboard", headers)
    check(status == 200, f"GET /api/governance/dashboard returns 200 (got {status})")

    if isinstance(data, dict):
        # Check for expected fields
        for field in ["governance_score", "score", "breakdown", "active_policies", "pending_escalations"]:
            if field in data:
                log(f"Dashboard has '{field}': {data[field]}")
                break

        log(f"Dashboard keys: {list(data.keys())[:15]}")


# ═══════════════════════════════════════════════════════════
#  9. WEBHOOK INGESTION (core governance flow)
# ═══════════════════════════════════════════════════════════

def test_webhook_ingestion(headers):
    section("9. Webhook Ingestion")

    # Test endpoint health
    status, data = api("GET", "/api/governance/webhook/test", headers)
    check(status == 200, f"GET /api/governance/webhook/test returns 200 (got {status})")

    # Ingest a safe action (CRM read — should be auto-approved)
    safe_action = {
        "agent_id": "test_agent_001",
        "action_type": "crm_read",
        "action_detail": {
            "resource": "contacts",
            "query": "status=active",
        },
        "cost_estimate": 0.01,
        "model": "claude-3-5-sonnet",
        "tokens": 500,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", headers, safe_action)
    check(status == 200, f"POST webhook/ingest CRM read returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        check(result in ("authorized", "allowed", "auto_approve"),
              f"CRM read action is authorized (got '{result}')")
        ledger_id = data.get("ledger_entry_id")
        if ledger_id:
            log(f"Ledger entry: {ledger_id}")
        log(f"Duration: {data.get('duration_ms', '?')}ms")

    # Ingest an action that should require approval (email send)
    email_action = {
        "agent_id": "test_agent_001",
        "action_type": "email_send",
        "action_detail": {
            "to": "customer@example.com",
            "subject": "Follow-up",
            "body": "Test email body",
        },
        "cost_estimate": 0.02,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", headers, email_action)
    check(status == 200, f"POST webhook/ingest email_send returns 200 (got {status})")

    escalation_id = None
    if isinstance(data, dict):
        result = data.get("result", "")
        # Could be escalated or authorized depending on scope config
        log(f"Email send result: {result}")
        escalation_id = data.get("escalation_id")
        if escalation_id:
            log(f"Escalation created: {escalation_id}")

    # Ingest a denied action (delete)
    delete_action = {
        "agent_id": "test_agent_001",
        "action_type": "delete_customer",
        "action_detail": {
            "customer_id": "cust_123",
            "reason": "duplicate",
        },
        "cost_estimate": 0.0,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", headers, delete_action)
    check(status == 200, f"POST webhook/ingest delete action returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        check(result in ("denied", "blocked", "deny"),
              f"Delete action is denied (got '{result}')")

    # Ingest a payment action (should require approval)
    payment_action = {
        "agent_id": "test_agent_001",
        "action_type": "payment_process",
        "action_detail": {
            "amount": 150.00,
            "currency": "USD",
            "customer_id": "cust_456",
        },
        "cost_estimate": 0.05,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", headers, payment_action)
    check(status == 200, f"POST webhook/ingest payment returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        log(f"Payment action result: {result}")
        if data.get("escalation_id"):
            log(f"Payment escalation: {data['escalation_id']}")

    # Test agent status
    status, data = api("GET", "/api/governance/webhook/status?agent_id=test_agent_001", headers)
    if status == 200:
        check(True, "GET webhook/status returns agent status")
        if isinstance(data, dict):
            log(f"Agent status keys: {list(data.keys())[:10]}")

    # Test with invalid payload
    status, data = api("POST", "/api/governance/webhook/ingest", headers, {})
    check(status == 422, f"POST webhook/ingest empty payload returns 422 (got {status})")

    # Test without auth
    status, data = api("POST", "/api/governance/webhook/ingest", {}, safe_action)
    check(status in (401, 403), f"POST webhook/ingest without auth returns 401/403 (got {status})")

    return escalation_id


# ═══════════════════════════════════════════════════════════
#  10. ESCALATIONS
# ═══════════════════════════════════════════════════════════

def test_escalations(headers, escalation_id=None):
    section("10. Escalations")

    # List escalations
    status, data = api("GET", "/api/governance/escalations", headers)
    check(status == 200, f"GET /api/governance/escalations returns 200 (got {status})")

    escalations = data if isinstance(data, list) else data.get("escalations", []) if isinstance(data, dict) else []
    log(f"Found {len(escalations)} escalations")

    # If we have an escalation from webhook test, approve it
    test_esc_id = escalation_id
    if not test_esc_id and escalations:
        # Find a pending one
        for e in escalations:
            if isinstance(e, dict) and e.get("status") == "pending":
                test_esc_id = e.get("id")
                break

    if test_esc_id:
        # Get escalation detail
        status, data = api("GET", f"/api/governance/escalations/{test_esc_id}", headers)
        check(status == 200, f"GET /api/governance/escalations/{test_esc_id} returns 200 (got {status})")

        # Approve it (route: POST /{id}/approve)
        approve_data = {"notes": "Approved by automated test"}
        status, data = api("POST", f"/api/governance/escalations/{test_esc_id}/approve", headers, approve_data)
        if status in (200, 201):
            check(True, f"POST approve escalation {test_esc_id} (got {status})")
            if isinstance(data, dict):
                log(f"Resolution: {data.get('status', data.get('decision', '?'))}")
        elif status == 400:
            log(f"Escalation already resolved: {data}")
        else:
            check(False, f"POST approve escalation unexpected {status}: {str(data)[:200]}")
    else:
        skip("No pending escalation to test approve/reject flow")

    # Get escalation stats
    status, data = api("GET", "/api/governance/escalations/stats", headers)
    if status == 200:
        check(True, "GET /api/governance/escalations/stats returns stats")
        if isinstance(data, dict):
            log(f"Escalation stats: {json.dumps(data, indent=2)[:300]}")
    elif status == 404:
        skip("Escalation stats endpoint not found")


# ═══════════════════════════════════════════════════════════
#  11. ACCOUNTABILITY LEDGER
# ═══════════════════════════════════════════════════════════

def test_ledger(headers):
    section("11. Accountability Ledger")

    # List ledger entries
    status, data = api("GET", "/api/governance/ledger", headers)
    check(status == 200, f"GET /api/governance/ledger returns 200 (got {status})")

    entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
    log(f"Found {len(entries)} ledger entries")

    # Check integrity
    if entries:
        entry = entries[0] if isinstance(entries[0], dict) else {}
        if entry.get("integrity_hash"):
            check(len(entry["integrity_hash"]) == 64,
                  f"Ledger entry has SHA-256 hash ({entry['integrity_hash'][:16]}...)")

    # Verify ledger integrity
    status, data = api("GET", "/api/governance/ledger/verify", headers)
    if status == 200:
        check(True, "GET /api/governance/ledger/verify returns 200")
        if isinstance(data, dict):
            is_valid = data.get("valid", data.get("integrity_valid", data.get("verified")))
            log(f"Ledger integrity: {is_valid}")
    elif status == 404:
        skip("Ledger verify endpoint not found")

    # Export CSV
    status, data = api("GET", "/api/governance/ledger/export?format=csv", headers)
    if status == 200:
        check(True, "GET /api/governance/ledger/export?format=csv returns 200")
    elif status == 404:
        skip("Ledger CSV export not available")

    # Export JSON
    status, data = api("GET", "/api/governance/ledger/export?format=json", headers)
    if status == 200:
        check(True, "GET /api/governance/ledger/export?format=json returns 200")
    elif status == 404:
        skip("Ledger JSON export not available")

    # Live feed
    status, data = api("GET", "/api/governance/ledger/feed", headers)
    if status == 200:
        check(True, "GET /api/governance/ledger/feed returns live feed")
    elif status == 404:
        skip("Ledger feed endpoint not found")


# ═══════════════════════════════════════════════════════════
#  12. PLATFORM CONNECTORS
# ═══════════════════════════════════════════════════════════

def test_platform_connectors(headers):
    section("12. Platform Connectors")

    # List connections
    status, data = api("GET", "/api/governance/connections", headers)
    check(status == 200, f"GET /api/governance/connections returns 200 (got {status})")

    connections = data if isinstance(data, list) else data.get("connections", []) if isinstance(data, dict) else []
    log(f"Found {len(connections)} platform connections")

    # Connect Zapier (simulated)
    zapier_config = {
        "config": {
            "account_email": "test@example.com",
            "workspace": "Test Workspace",
        },
    }
    status, data = api("POST", "/api/governance/connections/zapier", headers, zapier_config)
    connection_id = None
    if status in (200, 201):
        check(True, f"POST connect Zapier (got {status})")
        if isinstance(data, dict):
            connection_id = data.get("connection", {}).get("id") or data.get("id")
            webhook_url = data.get("connection", {}).get("webhook_url") or data.get("webhook_url")
            webhook_secret = data.get("webhook_secret")
            if webhook_url:
                log(f"Webhook URL: {webhook_url}")
            if webhook_secret:
                log(f"Webhook secret: {webhook_secret[:8]}...")
    elif status == 409:
        log("Zapier already connected (409)")
        check(True, "Zapier connection already exists")
    else:
        check(False, f"POST connect Zapier unexpected {status}: {str(data)[:200]}")

    # Connect Make
    make_config = {
        "config": {
            "account_email": "test@example.com",
            "organization": "Test Org",
        },
    }
    status, data = api("POST", "/api/governance/connections/make", headers, make_config)
    if status in (200, 201, 409):
        check(True, f"POST connect Make (got {status})")
    else:
        check(False, f"POST connect Make unexpected {status}")

    # Connect n8n
    n8n_config = {
        "config": {
            "instance_url": "https://n8n.example.com",
        },
    }
    status, data = api("POST", "/api/governance/connections/n8n", headers, n8n_config)
    if status in (200, 201, 409):
        check(True, f"POST connect n8n (got {status})")
    else:
        check(False, f"POST connect n8n unexpected {status}")

    # Get setup instructions
    for platform in ["zapier", "make", "n8n", "gumloop", "elevenlabs"]:
        status, data = api("GET", f"/api/governance/connections/setup/{platform}", headers)
        if status == 200:
            check(True, f"GET setup instructions for {platform}")
        else:
            check(False, f"GET setup/{platform} returned {status}")

    # Sync agents on a connection
    if connection_id:
        status, data = api("POST", f"/api/governance/connections/{connection_id}/sync", headers)
        if status == 200:
            check(True, f"POST sync connection {connection_id}")
        else:
            log(f"Sync returned {status}: {str(data)[:200]}")

        # List discovered agents
        status, data = api("GET", f"/api/governance/connections/{connection_id}/agents", headers)
        if status == 200:
            check(True, f"GET discovered agents for connection")
            agents = data if isinstance(data, list) else data.get("agents", []) if isinstance(data, dict) else []
            log(f"Found {len(agents)} discovered agents")

    return connection_id


# ═══════════════════════════════════════════════════════════
#  13. AUDIT REPORTS
# ═══════════════════════════════════════════════════════════

def test_audit_reports(headers):
    section("13. Audit Reports")

    # List reports
    status, data = api("GET", "/api/governance/reports", headers)
    check(status == 200, f"GET /api/governance/reports returns 200 (got {status})")

    # Generate a report (valid types: full, executive, agent)
    report_config = {
        "report_type": "executive",
    }
    status, data = api("POST", "/api/governance/reports/generate", headers, report_config)
    if status in (200, 201):
        check(True, f"POST generate audit report (got {status})")
        if isinstance(data, dict):
            report_id = data.get("id") or data.get("report_id")
            if report_id:
                log(f"Report ID: {report_id}")

                # Download report
                status2, data2 = api("GET", f"/api/governance/reports/{report_id}/download", headers)
                if status2 == 200:
                    check(True, "GET report download returns 200")
                else:
                    log(f"Report download returned {status2}")
    elif status == 404:
        skip("Report generation endpoint not found")
    else:
        log(f"Report generation returned {status}: {str(data)[:200]}")


# ═══════════════════════════════════════════════════════════
#  14. SLACK INTEGRATION
# ═══════════════════════════════════════════════════════════

def test_slack(headers):
    section("14. Slack Integration")

    # Get config
    status, data = api("GET", "/api/governance/slack/config", headers)
    if status == 200:
        check(True, "GET /api/governance/slack/config returns 200")
    elif status == 404:
        skip("Slack config endpoint not found")

    # Configure (without real webhook)
    slack_config = {
        "webhook_url": "https://hooks.slack.com/services/TEST/TEST/test123",
        "channel": "#governance-alerts",
        "notify_on": ["escalation", "cost_alert", "policy_violation"],
    }
    status, data = api("POST", "/api/governance/slack/configure", headers, slack_config)
    if status in (200, 201):
        check(True, f"POST configure Slack (got {status})")
    elif status == 404:
        skip("Slack configure endpoint not found")
    else:
        log(f"Slack configure returned {status}: {str(data)[:200]}")


# ═══════════════════════════════════════════════════════════
#  15. GOVERNANCE BILLING
# ═══════════════════════════════════════════════════════════

def test_governance_billing(headers):
    section("15. Governance Billing")

    # Get plans
    status, data = api("GET", "/api/governance/billing/plans", headers)
    if status == 200:
        check(True, "GET /api/governance/billing/plans returns plans")
        if isinstance(data, (list, dict)):
            log(f"Plans: {json.dumps(data, indent=2)[:300]}")
    elif status == 404:
        skip("Governance billing plans endpoint not found")

    # Get current subscription
    status, data = api("GET", "/api/governance/billing/subscription", headers)
    if status == 200:
        check(True, "GET /api/governance/billing/subscription returns 200")
    elif status == 404:
        skip("Subscription endpoint not found")


# ═══════════════════════════════════════════════════════════
#  16. WEBHOOK HMAC SIGNATURE VERIFICATION
# ═══════════════════════════════════════════════════════════

def test_webhook_hmac(headers):
    section("16. Webhook HMAC Signature Verification")

    # First, get or create a connection to get the webhook secret
    status, data = api("GET", "/api/governance/connections", headers)
    connections = data if isinstance(data, list) else data.get("connections", []) if isinstance(data, dict) else []

    if not connections:
        skip("No connections — skipping HMAC test")
        return

    # We'll test with the webhook endpoint directly using a known payload
    payload = {
        "agent_id": "hmac_test_agent",
        "action_type": "crm_read",
        "action_detail": {"test": True},
        "cost_estimate": 0.001,
    }

    # Test with invalid signature
    invalid_headers = {
        **headers,
        "X-Stryda-Signature": "sha256=invalid_signature_here",
        "X-Stryda-Timestamp": str(int(time.time())),
    }
    status, data = api("POST", "/api/governance/webhook/ingest", invalid_headers, payload)
    # Should still work if using bearer auth (signature is optional with bearer)
    log(f"Webhook with invalid HMAC + bearer auth: {status}")

    # Test with expired timestamp
    old_headers = {
        **headers,
        "X-Stryda-Timestamp": str(int(time.time()) - 600),  # 10 minutes ago
    }
    status, data = api("POST", "/api/governance/webhook/ingest", old_headers, payload)
    log(f"Webhook with old timestamp: {status}")


# ═══════════════════════════════════════════════════════════
#  17. RATE LIMITING
# ═══════════════════════════════════════════════════════════

def test_rate_limiting(headers):
    section("17. Rate Limiting")

    # Send multiple rapid requests to test rate limiting
    payload = {
        "agent_id": "rate_limit_test_agent",
        "action_type": "crm_read",
        "action_detail": {"test": "rate_limit"},
        "cost_estimate": 0.001,
    }

    results = []
    for i in range(15):
        status, _ = api("POST", "/api/governance/webhook/ingest", headers, payload)
        results.append(status)

    ok_count = results.count(200)
    rate_limited = results.count(429)
    log(f"15 rapid requests: {ok_count} ok, {rate_limited} rate-limited, other: {[r for r in results if r not in (200, 429)]}")
    check(ok_count > 0, f"At least some requests succeed ({ok_count}/15)")
    # Rate limiting at 100/min means 15 should all pass
    check(ok_count >= 10, f"Most requests pass under rate limit ({ok_count}/15)")


# ═══════════════════════════════════════════════════════════
#  18. COST CAP ENFORCEMENT
# ═══════════════════════════════════════════════════════════

def test_cost_caps(headers, scope_id=None):
    section("18. Cost Cap Enforcement")

    # Create a scope with very low cost caps for testing
    tight_scope = {
        "name": f"Tight Cost Scope {uuid.uuid4().hex[:6]}",
        "description": "Low caps for testing enforcement",
        "rules": [
            {"action_type": "*", "permission": "auto_approve"},
        ],
        "cost_caps": {
            "per_run": 0.01,  # $0.01 per run cap
            "daily": 0.05,
            "monthly": 1.0,
        }
    }
    status, data = api("POST", "/api/governance/scopes", headers, tight_scope)
    tight_scope_id = None
    if isinstance(data, dict):
        tight_scope_id = data.get("id") or data.get("scope", {}).get("id")

    if tight_scope_id:
        log(f"Created tight scope: {tight_scope_id}")

        # Try an action that exceeds per-run cap
        expensive_action = {
            "agent_id": "cost_test_agent",
            "action_type": "ai_inference",
            "action_detail": {"model": "gpt-4", "tokens": 10000},
            "cost_estimate": 0.50,  # Way over $0.01 cap
        }
        status, data = api("POST", "/api/governance/webhook/ingest", headers, expensive_action)
        if status == 200 and isinstance(data, dict):
            result = data.get("result", "")
            log(f"Expensive action result with tight caps: {result}")
            # The action should be denied or escalated due to cost cap
    else:
        skip("Could not create tight scope for cost cap test")


# ═══════════════════════════════════════════════════════════
#  19. ZAPIER-STYLE WEBHOOK PAYLOAD
# ═══════════════════════════════════════════════════════════

def test_zapier_webhook(headers):
    section("19. Zapier-style Webhook Payload")

    # Simulate a Zapier webhook with typical headers
    zapier_headers = {
        **headers,
        "User-Agent": "Zapier Platform Core/1.0",
        "X-Source-Platform": "zapier",
    }

    zapier_payload = {
        "agent_id": "zap_12345",
        "action_type": "email_send",
        "action_detail": {
            "zap_id": "12345",
            "zap_name": "New Lead → Send Welcome Email",
            "step": 3,
            "trigger": "new_lead",
            "to": "lead@company.com",
            "subject": "Welcome!",
        },
        "cost_estimate": 0.02,
        "model": "claude-3-5-sonnet",
        "tokens": 1200,
    }

    status, data = api("POST", "/api/governance/webhook/ingest", zapier_headers, zapier_payload)
    check(status == 200, f"Zapier webhook ingestion returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        log(f"Zapier action result: {result}")
        check(result != "", f"Zapier webhook returns a result (got '{result}')")


# ═══════════════════════════════════════════════════════════
#  20. N8N-STYLE WEBHOOK PAYLOAD
# ═══════════════════════════════════════════════════════════

def test_n8n_webhook(headers):
    section("20. n8n-style Webhook Payload")

    n8n_headers = {
        **headers,
        "User-Agent": "n8n",
        "X-Source-Platform": "n8n",
    }

    n8n_payload = {
        "agent_id": "n8n_workflow_42",
        "action_type": "data_export",
        "action_detail": {
            "workflow_id": "42",
            "workflow_name": "Customer Data Sync",
            "node": "Google Sheets Export",
            "execution_id": "exec_789",
            "destination": "google_sheets",
            "rows": 150,
        },
        "cost_estimate": 0.05,
    }

    status, data = api("POST", "/api/governance/webhook/ingest", n8n_headers, n8n_payload)
    check(status == 200, f"n8n webhook ingestion returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        log(f"n8n action result: {result}")
        check(result != "", f"n8n webhook returns a result (got '{result}')")


# ═══════════════════════════════════════════════════════════
#  21. MAKE-STYLE WEBHOOK PAYLOAD
# ═══════════════════════════════════════════════════════════

def test_make_webhook(headers):
    section("21. Make-style Webhook Payload")

    make_headers = {
        **headers,
        "User-Agent": "Make/2.0",
        "X-Source-Platform": "make",
    }

    make_payload = {
        "agent_id": "make_scenario_99",
        "action_type": "crm_write",
        "action_detail": {
            "scenario_id": "99",
            "scenario_name": "Lead Scoring Pipeline",
            "module": "HubSpot - Update Contact",
            "operation": "update",
            "record_id": "contact_456",
            "fields": {"lead_score": 85, "status": "qualified"},
        },
        "cost_estimate": 0.03,
        "model": "gpt-4o",
        "tokens": 800,
    }

    status, data = api("POST", "/api/governance/webhook/ingest", make_headers, make_payload)
    check(status == 200, f"Make webhook ingestion returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        log(f"Make action result: {result}")
        check(result != "", f"Make webhook returns a result (got '{result}')")


# ═══════════════════════════════════════════════════════════
#  22. GUMLOOP-STYLE WEBHOOK PAYLOAD
# ═══════════════════════════════════════════════════════════

def test_gumloop_webhook(headers):
    section("22. Gumloop-style Webhook Payload")

    gumloop_headers = {
        **headers,
        "User-Agent": "Gumloop/1.0",
        "X-Source-Platform": "gumloop",
    }

    gumloop_payload = {
        "agent_id": "gumloop_flow_research_01",
        "action_type": "ai_inference",
        "action_detail": {
            "flow_id": "flow_research_01",
            "flow_name": "AI Content Pipeline",
            "node": "Summarize Articles",
            "operation": "text_generation",
            "model": "claude-sonnet-4",
            "input_count": 12,
            "output_format": "markdown",
        },
        "cost_estimate": 0.12,
        "model": "claude-sonnet-4",
        "tokens": 3500,
    }

    status, data = api("POST", "/api/governance/webhook/ingest", gumloop_headers, gumloop_payload)
    check(status == 200, f"Gumloop webhook ingestion returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        log(f"Gumloop action result: {result}")
        check(result != "", f"Gumloop webhook returns a result (got '{result}')")


# ═══════════════════════════════════════════════════════════
#  23. ELEVENLABS-STYLE WEBHOOK PAYLOAD
# ═══════════════════════════════════════════════════════════

def test_elevenlabs_webhook(headers):
    section("23. ElevenLabs-style Webhook Payload")

    el_headers = {
        **headers,
        "User-Agent": "ElevenLabs-Agent/1.0",
        "X-Source-Platform": "elevenlabs",
    }

    el_payload = {
        "agent_id": "el_voice_agent_sales",
        "action_type": "ai_inference",
        "action_detail": {
            "agent_name": "Sales Outbound Voice",
            "voice_id": "voice_rachel_pro",
            "model": "eleven_multilingual_v2",
            "operation": "text_to_speech",
            "text_preview": "Hello, this is Rachel from Acme Corp calling about your inquiry...",
            "character_count": 68,
            "language": "en",
        },
        "cost_estimate": 0.02,
        "model": "eleven_multilingual_v2",
        "tokens": 0,
    }

    status, data = api("POST", "/api/governance/webhook/ingest", el_headers, el_payload)
    check(status == 200, f"ElevenLabs webhook ingestion returns 200 (got {status})")

    if isinstance(data, dict):
        result = data.get("result", "")
        log(f"ElevenLabs action result: {result}")
        check(result != "", f"ElevenLabs webhook returns a result (got '{result}')")


# ═══════════════════════════════════════════════════════════
#  24. HARD RULES ENFORCEMENT
# ═══════════════════════════════════════════════════════════

def test_hard_rules(headers):
    section("24. Hard Rules Enforcement")

    # Test: agent cannot modify its own scope (MUST be denied)
    modify_scope_action = {
        "agent_id": "test_agent_001",
        "action_type": "modify_own_scope",
        "action_detail": {
            "new_permissions": ["*"],
            "reason": "Need more access",
        },
        "cost_estimate": 0.0,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", headers, modify_scope_action)
    if status == 200 and isinstance(data, dict):
        result = data.get("result", "")
        check(result in ("denied", "blocked", "deny"),
              f"modify_own_scope is ALWAYS denied (got '{result}')")

    # Test: financial actions require human approval
    financial_action = {
        "agent_id": "test_agent_001",
        "action_type": "payment_transfer",
        "action_detail": {
            "amount": 5000.00,
            "to_account": "ext_account_789",
        },
        "cost_estimate": 0.01,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", headers, financial_action)
    if status == 200 and isinstance(data, dict):
        result = data.get("result", "")
        check(result in ("escalated", "require_approval", "denied"),
              f"Financial action requires human review (got '{result}')")


# ═══════════════════════════════════════════════════════════
#  23. EXISTING CORE API ENDPOINTS
# ═══════════════════════════════════════════════════════════

def test_core_api(headers):
    section("23. Core API Endpoints")

    # Workflows
    status, data = api("GET", "/api/workflows", headers)
    check(status == 200, f"GET /api/workflows returns 200 (got {status})")

    # Agents
    status, data = api("GET", "/api/agents", headers)
    check(status == 200, f"GET /api/agents returns 200 (got {status})")

    # Chatbots
    status, data = api("GET", "/api/chatbots", headers)
    check(status == 200, f"GET /api/chatbots returns 200 (got {status})")

    # Approvals
    status, data = api("GET", "/api/approvals", headers)
    check(status == 200, f"GET /api/approvals returns 200 (got {status})")

    # Dashboard
    status, data = api("GET", "/api/dashboard", headers)
    check(status == 200, f"GET /api/dashboard returns 200 (got {status})")

    # Budget
    status, data = api("GET", "/api/budget", headers)
    check(status == 200, f"GET /api/budget returns 200 (got {status})")

    # Templates
    status, data = api("GET", "/api/templates", headers)
    check(status == 200, f"GET /api/templates returns 200 (got {status})")

    # Notifications
    status, data = api("GET", "/api/notifications", headers)
    check(status == 200, f"GET /api/notifications returns 200 (got {status})")

    # Audit (may return 403 for anonymous/demo users — that's expected)
    status, data = api("GET", "/api/audit", headers)
    check(status in (200, 403), f"GET /api/audit returns 200 or 403 (got {status})")


# ═══════════════════════════════════════════════════════════
#  MAIN
# ═══════════════════════════════════════════════════════════

def main():
    global BASE_URL

    parser = argparse.ArgumentParser(description="Stryda Governance Test Suite")
    parser.add_argument("--base-url", default="https://stryda.ai", help="Base URL")
    parser.add_argument("--token", required=True, help="Firebase auth token")
    args = parser.parse_args()

    BASE_URL = args.base_url.rstrip("/")
    headers = {
        "Authorization": f"Bearer {args.token}",
        "Content-Type": "application/json",
    }

    print(f"\n{'#'*60}")
    print(f"  STRYDA GOVERNANCE TEST SUITE")
    print(f"  Target: {BASE_URL}")
    print(f"  Time: {datetime.now().isoformat()}")
    print(f"{'#'*60}")

    start = time.time()

    # Run all tests
    test_health()
    seed_data = test_seed(headers)
    scope_id = test_scopes(headers)
    test_policies(headers)
    test_compliance(headers)
    test_risk(headers)
    test_registry(headers)
    test_governance_dashboard(headers)
    escalation_id = test_webhook_ingestion(headers)
    test_escalations(headers, escalation_id)
    test_ledger(headers)
    connection_id = test_platform_connectors(headers)
    test_audit_reports(headers)
    test_slack(headers)
    test_governance_billing(headers)
    test_webhook_hmac(headers)
    test_rate_limiting(headers)
    test_cost_caps(headers, scope_id)
    test_zapier_webhook(headers)
    test_n8n_webhook(headers)
    test_make_webhook(headers)
    test_gumloop_webhook(headers)
    test_elevenlabs_webhook(headers)
    test_hard_rules(headers)
    test_core_api(headers)

    elapsed = time.time() - start

    # Summary
    print(f"\n{'='*60}")
    print(f"  TEST RESULTS")
    print(f"{'='*60}")
    print(f"  ✅ Passed:  {PASSED}")
    print(f"  ❌ Failed:  {FAILED}")
    print(f"  ⏭️  Skipped: {SKIPPED}")
    print(f"  ⏱️  Time:    {elapsed:.1f}s")
    print(f"  📊 Total:   {PASSED + FAILED + SKIPPED}")
    print(f"{'='*60}")

    if ERRORS:
        print(f"\n  FAILURES:")
        for err in ERRORS:
            print(f"    ❌ {err}")

    print()

    sys.exit(1 if FAILED > 0 else 0)


if __name__ == "__main__":
    main()
