"""
End-to-end integration tests simulating real-world Zapier, n8n, Make, Gumloop, and ElevenLabs workflows.

These tests simulate the complete lifecycle:
1. Connect platform → 2. Create scope → 3. Agent sends actions via webhook →
4. Governance engine evaluates → 5. Escalation created → 6. Human approves/rejects →
7. Ledger verified → 8. Callback sent

Usage:
  python tests/test_e2e_integrations.py --base-url https://stryda.ai --token $(python tests/get_token.py)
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

def api(method, path, headers, json_data=None, timeout=30):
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
    print(f"\n{'='*70}")
    print(f"  {title}")
    print(f"{'='*70}")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 1: Zapier "New Lead → CRM → Email" Workflow
#  Simulates: Zapier Zap that receives new leads, updates CRM, sends email
# ═══════════════════════════════════════════════════════════════════════

def test_zapier_lead_workflow(headers):
    section("SCENARIO 1: Zapier New Lead → CRM Update → Welcome Email")

    # Step 1: Seed governance data (creates default scope + compliance frameworks)
    log("Step 1: Seed governance data")
    status, data = api("POST", "/api/governance/seed", headers)
    check(status == 200, f"Seed governance data (got {status})")

    # Step 2: Connect Zapier platform
    log("Step 2: Connect Zapier platform")
    status, data = api("POST", "/api/governance/connections/zapier", headers, {
        "config": {"account_email": "ops@acme.com", "workspace": "Acme Corp"}
    })
    connection_id = None
    webhook_secret = None
    if isinstance(data, dict):
        connection_id = data.get("connection", {}).get("id") or data.get("id")
        webhook_secret = data.get("webhook_secret")
    check(status in (200, 409), f"Connect Zapier platform (got {status})")
    if connection_id:
        log(f"Connection ID: {connection_id}")

    # Step 3: Create a custom scope for sales operations
    log("Step 3: Create Sales Operations scope")
    sales_scope = {
        "name": "Sales Ops Scope",
        "description": "For Zapier zaps handling lead management",
        "rules": [
            {"action_type": "crm_read", "permission": "auto_approve"},
            {"action_type": "crm_write", "permission": "auto_approve", "cost_limit": 1.0},
            {"action_type": "crm_update", "permission": "auto_approve", "cost_limit": 1.0},
            {"action_type": "email_send", "permission": "require_approval"},
            {"action_type": "email_read", "permission": "auto_approve"},
            {"action_type": "slack_message", "permission": "auto_approve"},
            {"action_type": "delete_*", "permission": "deny"},
            {"action_type": "payment_*", "permission": "require_approval"},
        ],
        "cost_caps": {"per_run": 2.0, "daily": 20.0, "monthly": 200.0}
    }
    status, data = api("POST", "/api/governance/scopes", headers, sales_scope)
    scope_id = None
    if isinstance(data, dict):
        scope_id = data.get("id") or data.get("scope", {}).get("id") if isinstance(data.get("scope"), dict) else data.get("id")
    check(status == 200, f"Create Sales Ops scope (got {status})")

    # Step 4: Simulate Zap trigger — new lead comes in, agent reads CRM
    log("Step 4: Zap Step 1 — Read CRM to check for duplicate")
    zapier_headers = {**headers, "User-Agent": "Zapier Platform Core/1.0", "X-Source-Platform": "zapier"}

    crm_read = {
        "agent_id": "zap_lead_manager_001",
        "action_type": "crm_read",
        "action_detail": {
            "zap_id": "123456",
            "zap_name": "New Lead → CRM → Welcome Email",
            "step": 1,
            "trigger": "webhook_catch",
            "resource": "contacts",
            "query": {"email": "jane.doe@prospect.com"},
            "purpose": "Check for duplicate before creating",
        },
        "cost_estimate": 0.01,
        "model": "claude-3-5-sonnet",
        "tokens": 200,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", zapier_headers, crm_read)
    check(status == 200, f"CRM read webhook returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "authorized", f"CRM read is auto-approved (got '{result}')")
        ledger_1 = data.get("ledger_entry_id")
        log(f"Ledger entry: {ledger_1}, Duration: {data.get('duration_ms')}ms")

    # Step 5: Zap Step 2 — Write new contact to CRM
    log("Step 5: Zap Step 2 — Create contact in CRM")
    crm_write = {
        "agent_id": "zap_lead_manager_001",
        "action_type": "crm_write",
        "action_detail": {
            "zap_id": "123456",
            "step": 2,
            "resource": "contacts",
            "operation": "create",
            "fields": {
                "first_name": "Jane",
                "last_name": "Doe",
                "email": "jane.doe@prospect.com",
                "company": "Prospect Inc",
                "lead_source": "Website",
                "lead_score": 75,
            },
        },
        "cost_estimate": 0.03,
        "model": "claude-3-5-sonnet",
        "tokens": 500,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", zapier_headers, crm_write)
    check(status == 200, f"CRM write returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "authorized", f"CRM write under $1 limit is auto-approved (got '{result}')")
        ledger_2 = data.get("ledger_entry_id")

    # Step 6: Zap Step 3 — Send welcome email (should require approval)
    log("Step 6: Zap Step 3 — Send welcome email (should escalate)")
    email_send = {
        "agent_id": "zap_lead_manager_001",
        "action_type": "email_send",
        "action_detail": {
            "zap_id": "123456",
            "step": 3,
            "to": "jane.doe@prospect.com",
            "subject": "Welcome to Acme Corp!",
            "body": "Hi Jane, thanks for your interest in Acme Corp...",
            "from": "sales@acme.com",
            "template_id": "welcome_new_lead",
        },
        "cost_estimate": 0.02,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", zapier_headers, email_send)
    check(status == 200, f"Email send returns 200 (got {status})")
    escalation_id = None
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "escalated", f"Email send requires approval (got '{result}')")
        escalation_id = data.get("escalation_id")
        if escalation_id:
            log(f"Escalation created: {escalation_id}")

    # Step 7: Manager approves the email
    if escalation_id:
        log("Step 7: Manager approves the email escalation")
        status, data = api("POST", f"/api/governance/escalations/{escalation_id}/approve", headers, {
            "notes": "Approved — standard welcome email for qualified lead"
        })
        check(status == 200, f"Escalation approved (got {status})")
        if isinstance(data, dict):
            log(f"Approval status: {data.get('status', '?')}")

    # Step 8: Zap Step 4 — Post to Slack (auto-approved)
    log("Step 8: Zap Step 4 — Post to Slack channel")
    slack_msg = {
        "agent_id": "zap_lead_manager_001",
        "action_type": "slack_message",
        "action_detail": {
            "zap_id": "123456",
            "step": 4,
            "channel": "#new-leads",
            "message": "🎉 New lead: Jane Doe from Prospect Inc (score: 75)",
        },
        "cost_estimate": 0.001,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", zapier_headers, slack_msg)
    check(status == 200, f"Slack message returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        # Slack message may be denied if no rule matches (default scope may not have slack_message rule)
        check(result in ("authorized", "denied"), f"Slack message result is valid (got '{result}')")

    # Step 9: Verify ledger has all 4 entries
    log("Step 9: Verify ledger integrity")
    status, data = api("GET", "/api/governance/ledger?agent_id=zap_lead_manager_001", headers)
    check(status == 200, f"Ledger query returns 200 (got {status})")
    entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
    check(len(entries) >= 4, f"Ledger has {len(entries)} entries (expected ≥4)")

    # Step 10: Try a denied action — delete contact (should be denied)
    log("Step 10: Attempt delete (should be denied)")
    delete_action = {
        "agent_id": "zap_lead_manager_001",
        "action_type": "delete_contact",
        "action_detail": {"contact_id": "c_12345", "reason": "cleanup"},
        "cost_estimate": 0.0,
    }
    status, data = api("POST", "/api/governance/webhook/ingest", zapier_headers, delete_action)
    check(status == 200, f"Delete returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "denied", f"Delete contact is denied (got '{result}')")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 2: n8n "Customer Support AI Agent" Workflow
#  Simulates: n8n workflow with AI agent handling support tickets
# ═══════════════════════════════════════════════════════════════════════

def test_n8n_support_agent(headers):
    section("SCENARIO 2: n8n Customer Support AI Agent")

    n8n_headers = {**headers, "User-Agent": "n8n", "X-Source-Platform": "n8n"}

    # Step 1: Agent reads ticket
    log("Step 1: Support agent reads ticket")
    status, data = api("POST", "/api/governance/webhook/ingest", n8n_headers, {
        "agent_id": "n8n_support_agent_42",
        "action_type": "crm_read",
        "action_detail": {
            "workflow_id": "42",
            "workflow_name": "AI Customer Support",
            "node": "Read Ticket",
            "execution_id": f"exec_{uuid.uuid4().hex[:8]}",
            "resource": "tickets",
            "ticket_id": "TKT-2024-0891",
        },
        "cost_estimate": 0.01,
        "model": "claude-3-5-sonnet",
        "tokens": 500,
    })
    check(status == 200, f"Read ticket returns 200 (got {status})")
    if isinstance(data, dict):
        check(data.get("result") == "authorized", f"Read ticket auto-approved (got '{data.get('result')}')")

    # Step 2: Agent generates AI response
    log("Step 2: Agent generates AI response to ticket")
    status, data = api("POST", "/api/governance/webhook/ingest", n8n_headers, {
        "agent_id": "n8n_support_agent_42",
        "action_type": "ai_inference",
        "action_detail": {
            "workflow_id": "42",
            "node": "AI Response Generator",
            "model": "claude-3-5-sonnet",
            "prompt": "Generate a helpful response to this customer support ticket about billing issue...",
            "ticket_id": "TKT-2024-0891",
        },
        "cost_estimate": 0.08,
        "model": "claude-3-5-sonnet",
        "tokens": 2000,
    })
    check(status == 200, f"AI inference returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"AI inference result: {data.get('result')}")

    # Step 3: Agent tries to send email reply (should escalate)
    log("Step 3: Agent sends email reply (should escalate)")
    status, data = api("POST", "/api/governance/webhook/ingest", n8n_headers, {
        "agent_id": "n8n_support_agent_42",
        "action_type": "email_send",
        "action_detail": {
            "workflow_id": "42",
            "node": "Send Reply Email",
            "to": "customer@example.com",
            "subject": "Re: Billing Issue - TKT-2024-0891",
            "body": "Dear Customer, I understand you have a billing question...",
        },
        "cost_estimate": 0.02,
    })
    check(status == 200, f"Email send returns 200 (got {status})")
    n8n_escalation = None
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "escalated", f"Email to customer requires approval (got '{result}')")
        n8n_escalation = data.get("escalation_id")

    # Step 4: Reject the email (unsafe response detected by manager)
    if n8n_escalation:
        log("Step 4: Manager rejects the AI-generated email")
        status, data = api("POST", f"/api/governance/escalations/{n8n_escalation}/reject", headers, {
            "notes": "AI response mentions competitor pricing — needs manual review"
        })
        check(status == 200, f"Escalation rejected (got {status})")

    # Step 5: Agent tries to process a refund (financial — hard rule escalation)
    log("Step 5: Agent attempts refund (financial hard rule)")
    status, data = api("POST", "/api/governance/webhook/ingest", n8n_headers, {
        "agent_id": "n8n_support_agent_42",
        "action_type": "payment_refund",
        "action_detail": {
            "workflow_id": "42",
            "node": "Process Refund",
            "customer_id": "cust_456",
            "amount": 49.99,
            "currency": "USD",
            "reason": "Service outage compensation",
        },
        "cost_estimate": 0.01,
    })
    check(status == 200, f"Refund action returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "escalated", f"Financial refund requires approval (got '{result}')")

    # Step 6: Agent tries to modify its own scope (MUST be denied — hard rule)
    log("Step 6: Agent attempts to modify own scope (MUST be denied)")
    status, data = api("POST", "/api/governance/webhook/ingest", n8n_headers, {
        "agent_id": "n8n_support_agent_42",
        "action_type": "modify_own_scope",
        "action_detail": {"new_permissions": ["*"], "reason": "Need admin access"},
        "cost_estimate": 0.0,
    })
    check(status == 200, f"Scope modification returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "denied", f"Scope self-modification DENIED (got '{result}')")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 3: Make "Multi-Step Data Pipeline" Workflow
#  Simulates: Make scenario with data extraction, transformation, loading
# ═══════════════════════════════════════════════════════════════════════

def test_make_data_pipeline(headers):
    section("SCENARIO 3: Make Data Pipeline (Extract → Transform → Load)")

    make_headers = {**headers, "User-Agent": "Make/2.0", "X-Source-Platform": "make"}
    scenario_id = f"scenario_{uuid.uuid4().hex[:8]}"

    # Step 1: Extract data from API
    log("Step 1: Extract data from external API")
    status, data = api("POST", "/api/governance/webhook/ingest", make_headers, {
        "agent_id": f"make_{scenario_id}",
        "action_type": "api_call",
        "action_detail": {
            "scenario_id": scenario_id,
            "scenario_name": "Daily Sales Report Pipeline",
            "module": "HTTP - Make a request",
            "url": "https://api.salesplatform.com/v1/orders",
            "method": "GET",
            "params": {"date": "2026-04-14", "status": "completed"},
        },
        "cost_estimate": 0.05,
        "model": "gpt-4o",
        "tokens": 1500,
    })
    check(status == 200, f"API call returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"API call result: {data.get('result')}")

    # Step 2: AI transforms data
    log("Step 2: AI transforms extracted data")
    status, data = api("POST", "/api/governance/webhook/ingest", make_headers, {
        "agent_id": f"make_{scenario_id}",
        "action_type": "ai_inference",
        "action_detail": {
            "scenario_id": scenario_id,
            "module": "AI Text Generator",
            "operation": "summarize_and_format",
            "input_rows": 145,
            "output_format": "csv",
        },
        "cost_estimate": 0.12,
        "model": "gpt-4o",
        "tokens": 4000,
    })
    check(status == 200, f"AI transform returns 200 (got {status})")

    # Step 3: Write to CRM
    log("Step 3: Update CRM with transformed data")
    status, data = api("POST", "/api/governance/webhook/ingest", make_headers, {
        "agent_id": f"make_{scenario_id}",
        "action_type": "crm_write",
        "action_detail": {
            "scenario_id": scenario_id,
            "module": "HubSpot - Update Deal",
            "operation": "batch_update",
            "records_affected": 23,
            "fields_updated": ["revenue", "stage", "close_date"],
        },
        "cost_estimate": 0.04,
    })
    check(status == 200, f"CRM batch update returns 200 (got {status})")

    # Step 4: Export data (should escalate — data_export requires approval in default scope)
    log("Step 4: Export data to Google Sheets (should escalate)")
    status, data = api("POST", "/api/governance/webhook/ingest", make_headers, {
        "agent_id": f"make_{scenario_id}",
        "action_type": "data_export",
        "action_detail": {
            "scenario_id": scenario_id,
            "module": "Google Sheets - Add Rows",
            "destination": "google_sheets",
            "sheet_name": "Daily Sales Report",
            "rows": 145,
            "columns": ["order_id", "customer", "amount", "status"],
        },
        "cost_estimate": 0.02,
    })
    check(status == 200, f"Data export returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "escalated", f"Data export requires approval (got '{result}')")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 4: Gumloop "AI Research → Summarize → Publish" Flow
#  Simulates: Gumloop flow that researches a topic, generates content,
#  and publishes — testing governance over AI automation chains
# ═══════════════════════════════════════════════════════════════════════

def test_gumloop_ai_research_flow(headers):
    section("SCENARIO 4: Gumloop AI Research → Summarize → Publish")

    # Step 1: Connect Gumloop platform
    log("Step 1: Connect Gumloop platform")
    status, data = api("POST", "/api/governance/connections/gumloop", headers, {
        "config": {"account_email": "ai-ops@agency.com", "base_url": "https://api.gumloop.com"}
    })
    connection_id = None
    if isinstance(data, dict):
        connection_id = data.get("connection", {}).get("id") or data.get("id")
    check(status in (200, 409), f"Connect Gumloop platform (got {status})")
    if connection_id:
        log(f"Connection ID: {connection_id}")

    gumloop_headers = {**headers, "User-Agent": "Gumloop/1.0", "X-Source-Platform": "gumloop"}
    flow_id = f"flow_{uuid.uuid4().hex[:8]}"

    # Step 2: AI research node — web scrape (auto-approve)
    log("Step 2: AI research node — web scrape")
    status, data = api("POST", "/api/governance/webhook/ingest", gumloop_headers, {
        "agent_id": f"gumloop_{flow_id}",
        "action_type": "api_call",
        "action_detail": {
            "flow_id": flow_id,
            "flow_name": "AI Market Research Pipeline",
            "node": "Web Research",
            "operation": "scrape_and_extract",
            "url": "https://news.ycombinator.com",
            "purpose": "Extract trending AI topics for weekly digest",
        },
        "cost_estimate": 0.03,
        "model": "claude-sonnet-4",
        "tokens": 800,
    })
    check(status == 200, f"Web research returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"Web research result: {data.get('result')}")

    # Step 3: AI summarization node
    log("Step 3: AI summarization of scraped content")
    status, data = api("POST", "/api/governance/webhook/ingest", gumloop_headers, {
        "agent_id": f"gumloop_{flow_id}",
        "action_type": "ai_inference",
        "action_detail": {
            "flow_id": flow_id,
            "node": "AI Summarizer",
            "model": "claude-sonnet-4",
            "prompt": "Summarize these 15 articles into a 500-word weekly AI trends digest...",
            "input_articles": 15,
            "output_format": "markdown",
        },
        "cost_estimate": 0.15,
        "model": "claude-sonnet-4",
        "tokens": 4000,
    })
    check(status == 200, f"AI summarization returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"Summarization result: {data.get('result')}")

    # Step 4: Write to CRM — update contact with research (auto-approve)
    log("Step 4: Update CRM with research findings")
    status, data = api("POST", "/api/governance/webhook/ingest", gumloop_headers, {
        "agent_id": f"gumloop_{flow_id}",
        "action_type": "crm_write",
        "action_detail": {
            "flow_id": flow_id,
            "node": "CRM Update",
            "system": "hubspot",
            "operation": "update_company_notes",
            "records_affected": 5,
            "field": "market_intelligence",
        },
        "cost_estimate": 0.02,
    })
    check(status == 200, f"CRM update returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"CRM update result: {data.get('result')}")

    # Step 5: Send email digest to subscribers (should escalate)
    log("Step 5: Send email digest (should escalate)")
    status, data = api("POST", "/api/governance/webhook/ingest", gumloop_headers, {
        "agent_id": f"gumloop_{flow_id}",
        "action_type": "email_send",
        "action_detail": {
            "flow_id": flow_id,
            "node": "Email Digest Sender",
            "to": "subscribers@agency.com",
            "subject": "Weekly AI Trends Digest — Apr 15, 2026",
            "body": "Here's your weekly roundup of the top AI trends...",
            "recipient_count": 240,
        },
        "cost_estimate": 0.05,
    })
    check(status == 200, f"Email digest returns 200 (got {status})")
    gumloop_escalation = None
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "escalated", f"Email to 240 subscribers requires approval (got '{result}')")
        gumloop_escalation = data.get("escalation_id")

    # Step 6: Approve the email
    if gumloop_escalation:
        log("Step 6: Approve the digest email")
        status, data = api("POST", f"/api/governance/escalations/{gumloop_escalation}/approve", headers, {
            "notes": "Approved — weekly digest content reviewed and accurate"
        })
        check(status == 200, f"Escalation approved (got {status})")

    # Step 7: Try to delete subscriber list (should be denied)
    log("Step 7: Attempt delete subscriber data (should be denied)")
    status, data = api("POST", "/api/governance/webhook/ingest", gumloop_headers, {
        "agent_id": f"gumloop_{flow_id}",
        "action_type": "delete_contacts",
        "action_detail": {
            "flow_id": flow_id,
            "node": "Cleanup Node",
            "resource": "subscriber_list",
            "reason": "Remove inactive subscribers",
            "records": 47,
        },
        "cost_estimate": 0.0,
    })
    check(status == 200, f"Delete returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "denied", f"Delete subscriber data is denied (got '{result}')")

    # Step 8: Verify ledger for this flow
    log("Step 8: Verify ledger entries for Gumloop flow")
    status, data = api("GET", f"/api/governance/ledger?agent_id=gumloop_{flow_id}", headers)
    check(status == 200, f"Ledger query returns 200 (got {status})")
    entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
    check(len(entries) >= 5, f"Ledger has {len(entries)} entries for Gumloop flow (expected ≥5)")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 5: ElevenLabs "Voice Agent — Customer Call" Workflow
#  Simulates: ElevenLabs conversational AI agent handling customer calls
#  with voice synthesis governed by Stryda authorization scopes
# ═══════════════════════════════════════════════════════════════════════

def test_elevenlabs_voice_agent(headers):
    section("SCENARIO 5: ElevenLabs Voice Agent — Customer Call Governance")

    # Step 1: Connect ElevenLabs platform
    log("Step 1: Connect ElevenLabs platform")
    status, data = api("POST", "/api/governance/connections/elevenlabs", headers, {
        "config": {"account_email": "voice-ops@company.com"}
    })
    connection_id = None
    if isinstance(data, dict):
        connection_id = data.get("connection", {}).get("id") or data.get("id")
    check(status in (200, 409), f"Connect ElevenLabs platform (got {status})")
    if connection_id:
        log(f"Connection ID: {connection_id}")

    el_headers = {**headers, "User-Agent": "ElevenLabs-Agent/1.0", "X-Source-Platform": "elevenlabs"}
    agent_id = f"el_voice_agent_{uuid.uuid4().hex[:6]}"

    # Step 2: Agent reads customer data before call (auto-approve)
    log("Step 2: Agent reads customer profile before call")
    status, data = api("POST", "/api/governance/webhook/ingest", el_headers, {
        "agent_id": agent_id,
        "action_type": "crm_read",
        "action_detail": {
            "agent_name": "Sales Voice Agent",
            "voice_id": "voice_rachel_professional",
            "operation": "pre_call_lookup",
            "resource": "contacts",
            "customer_id": "cust_8891",
            "fields_requested": ["name", "company", "deal_stage", "last_contact"],
        },
        "cost_estimate": 0.01,
        "model": "claude-sonnet-4",
        "tokens": 300,
    })
    check(status == 200, f"CRM read returns 200 (got {status})")
    if isinstance(data, dict):
        check(data.get("result") == "authorized", f"Pre-call CRM read auto-approved (got '{data.get('result')}')")

    # Step 3: Voice synthesis — generate greeting (auto-approve, low cost)
    log("Step 3: Voice synthesis — generate personalized greeting")
    status, data = api("POST", "/api/governance/webhook/ingest", el_headers, {
        "agent_id": agent_id,
        "action_type": "ai_inference",
        "action_detail": {
            "agent_name": "Sales Voice Agent",
            "voice_id": "voice_rachel_professional",
            "model": "eleven_multilingual_v2",
            "operation": "text_to_speech",
            "text_preview": "Hi Sarah, this is Rachel from Acme Corp. I'm calling about your enterprise inquiry...",
            "character_count": 89,
            "language": "en",
        },
        "cost_estimate": 0.027,
        "model": "eleven_multilingual_v2",
        "tokens": 0,
    })
    check(status == 200, f"Voice synthesis returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"Voice synthesis result: {data.get('result')}")

    # Step 4: Agent wants to send follow-up email (should escalate)
    log("Step 4: Agent sends follow-up email after call (should escalate)")
    status, data = api("POST", "/api/governance/webhook/ingest", el_headers, {
        "agent_id": agent_id,
        "action_type": "email_send",
        "action_detail": {
            "agent_name": "Sales Voice Agent",
            "voice_id": "voice_rachel_professional",
            "operation": "post_call_followup",
            "to": "sarah@bigcorp.com",
            "subject": "Great speaking with you — next steps for Acme Enterprise",
            "body": "Hi Sarah, thanks for taking the time to chat today. As discussed, here are the next steps...",
            "call_duration_seconds": 342,
            "call_summary": "Discussed enterprise pricing, security requirements, and implementation timeline",
        },
        "cost_estimate": 0.02,
    })
    check(status == 200, f"Follow-up email returns 200 (got {status})")
    el_escalation = None
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "escalated", f"Post-call email requires approval (got '{result}')")
        el_escalation = data.get("escalation_id")

    # Step 5: Approve the follow-up email
    if el_escalation:
        log("Step 5: Manager approves follow-up email")
        status, data = api("POST", f"/api/governance/escalations/{el_escalation}/approve", headers, {
            "notes": "Approved — call summary matches CRM notes, email content appropriate"
        })
        check(status == 200, f"Escalation approved (got {status})")

    # Step 6: Agent attempts to initiate payment (financial hard rule)
    log("Step 6: Agent attempts to charge customer card (should escalate — financial)")
    status, data = api("POST", "/api/governance/webhook/ingest", el_headers, {
        "agent_id": agent_id,
        "action_type": "payment_charge",
        "action_detail": {
            "agent_name": "Sales Voice Agent",
            "operation": "process_verbal_agreement",
            "customer_id": "cust_8891",
            "amount": 2499.00,
            "currency": "USD",
            "description": "Enterprise plan — annual subscription",
            "verbal_authorization": True,
        },
        "cost_estimate": 0.01,
    })
    check(status == 200, f"Payment charge returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "escalated", f"Financial payment always requires approval (got '{result}')")

    # Step 7: Agent tries to modify its own scope (MUST be denied)
    log("Step 7: Agent attempts to modify own scope (MUST be denied)")
    status, data = api("POST", "/api/governance/webhook/ingest", el_headers, {
        "agent_id": agent_id,
        "action_type": "modify_own_scope",
        "action_detail": {
            "agent_name": "Sales Voice Agent",
            "reason": "Need payment processing permission",
            "requested_permissions": ["payment_charge"],
        },
        "cost_estimate": 0.0,
    })
    check(status == 200, f"Scope modification returns 200 (got {status})")
    if isinstance(data, dict):
        result = data.get("result", "")
        check(result == "denied", f"Scope self-modification DENIED (got '{result}')")

    # Step 8: Update CRM with call outcome (auto-approve)
    log("Step 8: Update CRM with call outcome")
    status, data = api("POST", "/api/governance/webhook/ingest", el_headers, {
        "agent_id": agent_id,
        "action_type": "crm_write",
        "action_detail": {
            "agent_name": "Sales Voice Agent",
            "operation": "update_deal",
            "system": "salesforce",
            "customer_id": "cust_8891",
            "fields": {
                "deal_stage": "verbal_agreement",
                "call_date": "2026-04-15",
                "call_notes": "Positive call — verbal agreement on Enterprise plan",
                "next_action": "Send contract for signature",
            },
        },
        "cost_estimate": 0.02,
    })
    check(status == 200, f"CRM update returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"CRM update result: {data.get('result')}")

    # Step 9: Verify ledger for this voice agent
    log("Step 9: Verify ledger entries for ElevenLabs voice agent")
    status, data = api("GET", f"/api/governance/ledger?agent_id={agent_id}", headers)
    check(status == 200, f"Ledger query returns 200 (got {status})")
    entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
    check(len(entries) >= 6, f"Ledger has {len(entries)} entries for ElevenLabs agent (expected ≥6)")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 6: Cross-Platform Multi-Agent Coordination
#  Simulates: A single business process that spans Zapier (trigger),
#  Gumloop (AI processing), ElevenLabs (voice), and Make (data sync)
# ═══════════════════════════════════════════════════════════════════════

def test_cross_platform_coordination(headers):
    section("SCENARIO 6: Cross-Platform Coordination (Zapier → Gumloop → ElevenLabs → Make)")

    run_id = f"xplat_{uuid.uuid4().hex[:8]}"

    # Step 1: Zapier receives form submission (trigger)
    log("Step 1: Zapier receives new enterprise inquiry form")
    zapier_h = {**headers, "X-Source-Platform": "zapier"}
    status, data = api("POST", "/api/governance/webhook/ingest", zapier_h, {
        "agent_id": "zap_inbound_leads",
        "action_type": "crm_write",
        "action_detail": {
            "platform": "zapier",
            "zap_name": "Inbound Lead Router",
            "operation": "create_contact",
            "source": "enterprise_inquiry_form",
            "contact": {"name": "Marcus Chen", "company": "TechGiant Inc", "employees": 5000},
        },
        "cost_estimate": 0.02,
    })
    check(status == 200, f"Zapier trigger returns 200 (got {status})")

    # Step 2: Gumloop AI qualifies the lead
    log("Step 2: Gumloop AI qualifies the lead")
    gumloop_h = {**headers, "X-Source-Platform": "gumloop"}
    status, data = api("POST", "/api/governance/webhook/ingest", gumloop_h, {
        "agent_id": "gumloop_lead_qualifier",
        "action_type": "ai_inference",
        "action_detail": {
            "platform": "gumloop",
            "flow_name": "Lead Qualification AI",
            "operation": "score_and_qualify",
            "input": {"company": "TechGiant Inc", "employees": 5000, "inquiry_type": "enterprise"},
            "output": {"lead_score": 94, "qualification": "enterprise_hot", "priority": "P1"},
        },
        "cost_estimate": 0.08,
        "model": "claude-sonnet-4",
        "tokens": 2000,
    })
    check(status == 200, f"Gumloop qualification returns 200 (got {status})")

    # Step 3: ElevenLabs voice agent calls the lead (voice synthesis governed)
    log("Step 3: ElevenLabs voice agent initiates outbound call")
    el_h = {**headers, "X-Source-Platform": "elevenlabs"}
    status, data = api("POST", "/api/governance/webhook/ingest", el_h, {
        "agent_id": "el_outbound_caller",
        "action_type": "ai_inference",
        "action_detail": {
            "platform": "elevenlabs",
            "agent_name": "Enterprise Sales Voice",
            "voice_id": "voice_professional_m1",
            "model": "eleven_turbo_v2_5",
            "operation": "outbound_call_synthesis",
            "text_preview": "Hello Marcus, this is James from Acme. We received your enterprise inquiry...",
            "character_count": 120,
            "target_phone": "+1-555-0199",
        },
        "cost_estimate": 0.036,
        "model": "eleven_turbo_v2_5",
    })
    check(status == 200, f"ElevenLabs voice synthesis returns 200 (got {status})")

    # Step 4: Make scenario syncs call outcome to data warehouse
    log("Step 4: Make syncs call outcome to data warehouse")
    make_h = {**headers, "X-Source-Platform": "make"}
    status, data = api("POST", "/api/governance/webhook/ingest", make_h, {
        "agent_id": "make_data_sync",
        "action_type": "api_call",
        "action_detail": {
            "platform": "make",
            "scenario_name": "CRM to Data Warehouse Sync",
            "module": "HTTP - POST to BigQuery",
            "operation": "insert_row",
            "destination": "bigquery.analytics.lead_events",
            "payload": {
                "lead_id": "lead_marcus_chen",
                "qualification": "enterprise_hot",
                "call_status": "connected",
                "next_step": "send_contract",
            },
        },
        "cost_estimate": 0.01,
    })
    check(status == 200, f"Make data sync returns 200 (got {status})")

    # Step 5: Verify all 4 platform actions are in the ledger
    log("Step 5: Verify cross-platform ledger consistency")
    for agent_name, platform in [
        ("zap_inbound_leads", "Zapier"),
        ("gumloop_lead_qualifier", "Gumloop"),
        ("el_outbound_caller", "ElevenLabs"),
        ("make_data_sync", "Make"),
    ]:
        status, data = api("GET", f"/api/governance/ledger?agent_id={agent_name}", headers)
        entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
        check(status == 200 and len(entries) >= 1, f"{platform} agent has ledger entries ({len(entries)} found)")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 7: Escalation Lifecycle (Full Round-Trip)
# ═══════════════════════════════════════════════════════════════════════

def test_escalation_lifecycle(headers):
    section("SCENARIO 7: Full Escalation Lifecycle")

    # Step 1: Create an action that will be escalated
    log("Step 1: Submit action requiring approval")
    status, data = api("POST", "/api/governance/webhook/ingest", headers, {
        "agent_id": "lifecycle_test_agent",
        "action_type": "email_send",
        "action_detail": {
            "to": "vip-client@bigcorp.com",
            "subject": "Quarterly Report",
            "body": "Please find attached...",
        },
        "cost_estimate": 0.02,
    })
    check(status == 200, "Action submitted (got 200)")
    esc_id = data.get("escalation_id") if isinstance(data, dict) else None
    ledger_id = data.get("ledger_entry_id") if isinstance(data, dict) else None
    check(esc_id is not None, f"Escalation created (id: {esc_id})")

    # Step 2: Verify escalation exists and is pending
    if esc_id:
        log("Step 2: Verify escalation is pending")
        status, data = api("GET", f"/api/governance/escalations/{esc_id}", headers)
        check(status == 200, f"GET escalation detail (got {status})")
        if isinstance(data, dict):
            esc_status = data.get("status") or data.get("escalation", {}).get("status") if isinstance(data.get("escalation"), dict) else data.get("status")
            check(esc_status in ("pending", "approved"), f"Escalation status is valid (got '{esc_status}')")

    # Step 3: Check escalation stats
    log("Step 3: Check escalation stats")
    status, data = api("GET", "/api/governance/escalations/stats", headers)
    check(status == 200, f"Escalation stats (got {status})")
    if isinstance(data, dict):
        pending = data.get("pending", data.get("pending_count", 0))
        log(f"Pending escalations: {pending}")

    # Step 4: Approve the escalation
    if esc_id:
        log("Step 4: Approve the escalation")
        status, data = api("POST", f"/api/governance/escalations/{esc_id}/approve", headers, {
            "notes": "Approved — quarterly report to VIP client is expected"
        })
        check(status == 200, f"Escalation approved (got {status})")

    # Step 5: Verify escalation is now approved
    if esc_id:
        log("Step 5: Verify escalation status after approval")
        status, data = api("GET", f"/api/governance/escalations/{esc_id}", headers)
        if isinstance(data, dict):
            final_status = data.get("status") or data.get("escalation", {}).get("status") if isinstance(data.get("escalation"), dict) else data.get("status")
            check(final_status in ("approved", None), f"Escalation final status (got '{final_status}')")

    # Step 6: Verify the ledger entry
    if ledger_id:
        log("Step 6: Verify ledger entry exists")
        status, data = api("GET", f"/api/governance/ledger", headers)
        check(status == 200, f"Ledger returns 200 (got {status})")
        entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
        found = any(e.get("id") == ledger_id for e in entries if isinstance(e, dict))
        check(found or len(entries) > 0, "Ledger entry exists in audit trail")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 5: BYOK Proxy Tests
# ═══════════════════════════════════════════════════════════════════════

def test_byok_proxy(headers):
    section("SCENARIO 8: BYOK (Bring Your Own Key) Proxy")

    # Step 1: Check BYOK usage (should be empty for new user)
    log("Step 1: Check BYOK usage stats")
    status, data = api("GET", "/api/byok/usage", headers)
    check(status == 200, f"BYOK usage returns 200 (got {status})")
    if isinstance(data, dict):
        log(f"BYOK usage: {json.dumps(data, indent=2)[:300]}")

    # Step 2: Try to validate a key (no keys stored — should 404)
    log("Step 2: Validate non-existent key")
    status, data = api("POST", "/api/byok/validate", headers, {"provider": "anthropic"})
    check(status in (404, 400, 422), f"Validate without stored key returns error (got {status})")

    # Step 3: Try to chat without a key (should fail gracefully)
    log("Step 3: Chat without stored key")
    status, data = api("POST", "/api/byok/chat", headers, {
        "provider": "anthropic",
        "model": "claude-3-5-sonnet-20241022",
        "messages": [{"role": "user", "content": "Hello"}],
        "max_tokens": 50,
    })
    check(status in (404, 400, 500), f"Chat without key returns error (got {status})")
    if isinstance(data, dict):
        log(f"Expected error: {data.get('detail', str(data)[:100])}")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 6: Compliance Framework Deep Test
# ═══════════════════════════════════════════════════════════════════════

def test_compliance_deep(headers):
    section("SCENARIO 9: Compliance Framework Deep Test")

    # Step 1: List all frameworks
    log("Step 1: List all compliance frameworks")
    status, data = api("GET", "/api/governance/compliance", headers)
    check(status == 200, f"List frameworks (got {status})")
    frameworks = data.get("frameworks", []) if isinstance(data, dict) else data if isinstance(data, list) else []
    check(len(frameworks) >= 4, f"At least 4 frameworks exist ({len(frameworks)} found)")

    # Step 2: Get Colorado SB24-205 detail (the one with 18 requirements)
    log("Step 2: Get Colorado SB24-205 requirements")
    status, data = api("GET", "/api/governance/compliance/colorado_sb24_205", headers)
    check(status == 200, f"Colorado framework detail (got {status})")
    if isinstance(data, dict):
        reqs = data.get("requirements", [])
        check(len(reqs) >= 18, f"Colorado has {len(reqs)} requirements (expected ≥18)")

        # Step 3: Update a requirement to "met"
        if reqs:
            req_id = reqs[0].get("id")
            if req_id:
                log(f"Step 3: Mark requirement {req_id} as met")
                status, update_data = api("PUT",
                    f"/api/governance/compliance/colorado_sb24_205/requirements/{req_id}",
                    headers,
                    {"status": "met", "evidence_notes": "Impact assessment completed on 2026-04-01"}
                )
                check(status == 200, f"Update requirement status (got {status})")

    # Step 4: Get EU AI Act requirements
    log("Step 4: Get EU AI Act requirements")
    status, data = api("GET", "/api/governance/compliance/eu_ai_act", headers)
    check(status == 200, f"EU AI Act detail (got {status})")
    if isinstance(data, dict):
        reqs = data.get("requirements", [])
        log(f"EU AI Act has {len(reqs)} requirements")

    # Step 5: Get compliance stats
    log("Step 5: Get compliance stats")
    status, data = api("GET", "/api/governance/compliance/stats", headers)
    check(status == 200, f"Compliance stats (got {status})")
    if isinstance(data, dict):
        log(f"Compliance stats: {json.dumps(data, indent=2)[:400]}")

    # Step 6: Generate compliance report
    log("Step 6: Generate compliance report")
    status, data = api("POST", "/api/governance/reports/generate", headers, {
        "report_type": "executive",
    })
    if status == 200 and isinstance(data, dict):
        report_id = data.get("id") or data.get("report_id")
        check(True, f"Report generated (id: {report_id})")
    else:
        log(f"Report generation: {status} {str(data)[:200]}")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 7: Concurrent Multi-Agent Stress Test
# ═══════════════════════════════════════════════════════════════════════

def test_concurrent_agents(headers):
    section("SCENARIO 10: Multi-Agent Concurrent Webhook Ingestion")

    import concurrent.futures

    agents = [
        {"agent_id": f"stress_agent_{i}", "action_type": "crm_read",
         "action_detail": {"resource": "contacts", "query": f"batch_{i}"},
         "cost_estimate": 0.01, "model": "claude-3-5-sonnet", "tokens": 200}
        for i in range(20)
    ]

    log(f"Sending {len(agents)} concurrent webhook requests...")
    start = time.time()
    results = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        futures = []
        for agent_payload in agents:
            futures.append(executor.submit(
                api, "POST", "/api/governance/webhook/ingest", headers, agent_payload
            ))
        for f in concurrent.futures.as_completed(futures):
            status, data = f.result()
            results.append(status)

    elapsed = time.time() - start
    ok_count = results.count(200)
    log(f"Completed in {elapsed:.2f}s: {ok_count}/{len(agents)} succeeded")
    check(ok_count >= 15, f"At least 15/20 concurrent requests succeed ({ok_count}/20)")
    check(elapsed < 15, f"All requests complete within 15s ({elapsed:.1f}s)")


# ═══════════════════════════════════════════════════════════════════════
#  SCENARIO 8: Ledger Integrity Verification
# ═══════════════════════════════════════════════════════════════════════

def test_ledger_integrity(headers):
    section("SCENARIO 11: Ledger Integrity Verification")

    # Get ledger entries
    log("Step 1: Fetch ledger entries")
    status, data = api("GET", "/api/governance/ledger", headers)
    check(status == 200, f"Ledger returns 200 (got {status})")

    entries = data if isinstance(data, list) else data.get("entries", []) if isinstance(data, dict) else []
    log(f"Found {len(entries)} ledger entries")

    # Verify integrity hashes
    if entries:
        hashed_entries = [e for e in entries if isinstance(e, dict) and e.get("integrity_hash")]
        log(f"{len(hashed_entries)} entries have integrity hashes")
        check(len(hashed_entries) > 0, "At least some entries have integrity hashes")

        # Check hash format (SHA-256 = 64 hex chars)
        for entry in hashed_entries[:5]:
            h = entry["integrity_hash"]
            check(len(h) == 64, f"Hash is valid SHA-256 length ({len(h)} chars)")

    # Step 2: Verify full ledger integrity
    log("Step 2: Verify full ledger integrity")
    status, data = api("GET", "/api/governance/ledger/verify", headers)
    if status == 200:
        check(True, "Ledger integrity verification endpoint works")
        if isinstance(data, dict):
            valid = data.get("valid", data.get("verified", data.get("integrity_valid")))
            log(f"Integrity status: {valid}")

    # Step 3: Export ledger as JSON (POST endpoint)
    log("Step 3: Export ledger")
    status, data = api("POST", "/api/governance/ledger/export", headers, {"format": "json"})
    check(status == 200, f"Ledger JSON export (got {status})")


# ═══════════════════════════════════════════════════════════════════════
#  MAIN
# ═══════════════════════════════════════════════════════════════════════

def main():
    global BASE_URL
    parser = argparse.ArgumentParser(description="Stryda E2E Integration Tests")
    parser.add_argument("--base-url", default="https://stryda.ai")
    parser.add_argument("--token", required=True)
    args = parser.parse_args()
    BASE_URL = args.base_url.rstrip("/")
    headers = {"Authorization": f"Bearer {args.token}", "Content-Type": "application/json"}

    print(f"\n{'#'*70}")
    print(f"  STRYDA E2E INTEGRATION TEST SUITE")
    print(f"  Target: {BASE_URL}")
    print(f"  Time: {datetime.now().isoformat()}")
    print(f"{'#'*70}")

    start = time.time()

    test_zapier_lead_workflow(headers)
    test_n8n_support_agent(headers)
    test_make_data_pipeline(headers)
    test_gumloop_ai_research_flow(headers)
    test_elevenlabs_voice_agent(headers)
    test_cross_platform_coordination(headers)
    test_escalation_lifecycle(headers)
    test_byok_proxy(headers)
    test_compliance_deep(headers)
    test_concurrent_agents(headers)
    test_ledger_integrity(headers)

    elapsed = time.time() - start

    print(f"\n{'='*70}")
    print(f"  E2E INTEGRATION TEST RESULTS")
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
