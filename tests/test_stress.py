"""
Stryda Full Feature Stress Test
================================
Comprehensive test covering ALL features including new governance,
memory, analytics, audit, and compliance features.

Usage:
  python tests/test_stress.py --base-url https://stryda.ai --token FIREBASE_TOKEN

Get your Firebase token:
  1. Open stryda.ai, log in (or Try Demo)
  2. Open DevTools Console (F12)
  3. Run: copy(await firebase.auth().currentUser.getIdToken())
  4. Paste as --token argument

Requires: requests (pip install requests)
"""

import argparse
import json
import sys
import time
import requests

BASE_URL = "https://stryda.ai"
PASSED = 0
FAILED = 0
WARNINGS = 0
CREATED_IDS = {"workflows": [], "chatbots": [], "agents": [], "tables": [], "forms": [], "memories": []}

def log(msg, level="INFO"):
    global WARNINGS
    colors = {"INFO": "\033[36m", "PASS": "\033[32m", "ERROR": "\033[31m", "WARN": "\033[33m", "SECTION": "\033[35m"}
    reset = "\033[0m"
    c = colors.get(level, "")
    if level == "WARN":
        WARNINGS += 1
    print(f"{c}[{level}]{reset} {msg}")

def check(condition, msg):
    global PASSED, FAILED
    if condition:
        PASSED += 1
        log(f"✓ {msg}", "PASS")
    else:
        FAILED += 1
        log(f"✗ {msg}", "ERROR")
    return condition

def section(name):
    log(f"\n{'═' * 60}", "SECTION")
    log(f"  {name}", "SECTION")
    log(f"{'═' * 60}", "SECTION")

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

def api_raw(method, path, headers, timeout=30):
    """Raw request returning response object (for exports)."""
    url = f"{BASE_URL}{path}"
    try:
        return requests.request(method, url, headers=headers, timeout=timeout)
    except Exception as e:
        return None

def poll_run(path, headers, max_wait=60, interval=2):
    for i in range(max_wait // interval):
        time.sleep(interval)
        code, data = api("GET", path, headers)
        if code != 200:
            continue
        status = data.get("status", "unknown") if isinstance(data, dict) else "unknown"
        if status in ("completed", "failed"):
            return data
    return None


def main():
    global BASE_URL
    parser = argparse.ArgumentParser(description="Stryda Full Stress Test")
    parser.add_argument("--base-url", default="https://stryda.ai")
    parser.add_argument("--token", required=True, help="Firebase auth token")
    parser.add_argument("--skip-cleanup", action="store_true", help="Don't delete created resources")
    args = parser.parse_args()
    BASE_URL = args.base_url

    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}
    start_time = time.time()

    print(f"""
╔══════════════════════════════════════════════════════════════╗
║          STRYDA FULL FEATURE STRESS TEST                     ║
║          Target: {BASE_URL:<42}║
╚══════════════════════════════════════════════════════════════╝
""")

    # ═══════════════════════════════════════════
    # 1. HEALTH & INFRASTRUCTURE
    # ═══════════════════════════════════════════
    section("1. HEALTH & INFRASTRUCTURE")

    code, data = api("GET", "/api/health", headers)
    check(code == 200, f"Health endpoint returns 200 (got {code})")
    if code == 200:
        check(data.get("status") == "ok", f"Health status is 'ok' (got {data.get('status')})")

    # Logs endpoint
    code, data = api("GET", "/api/logs?n=5", headers)
    check(code == 200, f"Logs endpoint accessible (got {code})")
    if code == 200:
        check("logs" in data, "Logs endpoint returns logs array")

    # Auth sync (should work with valid token)
    code, data = api("GET", "/api/templates", headers)
    check(code == 200, f"Templates endpoint accessible (got {code})")
    if code == 200:
        check(isinstance(data, list), f"Templates returns list ({len(data)} templates)")

    # ═══════════════════════════════════════════
    # 2. WORKFLOW LIFECYCLE
    # ═══════════════════════════════════════════
    section("2. WORKFLOW LIFECYCLE")

    # Create workflow
    code, wf = api("POST", "/api/workflows", headers, {
        "name": "Stress Test: AI Workflow",
        "description": "Automated stress test workflow",
        "canvas_data": {
            "nodes": [
                {"id": "t1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "Start"}},
                {"id": "a1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "ai_action", "label": "Generate",
                          "prompt": "Reply with exactly: 'stress test passed'",
                          "model": "claude-sonnet-4-20250514", "systemPrompt": "Follow instructions.", "maxTokens": 50}},
                {"id": "o1", "type": "custom", "position": {"x": 250, "y": 380},
                 "data": {"type": "output", "label": "Done"}},
            ],
            "edges": [
                {"id": "e1", "source": "t1", "target": "a1"},
                {"id": "e2", "source": "a1", "target": "o1"},
            ],
        },
    })
    wf_created = check(code == 200, f"Create workflow (got {code})")
    wf_id = wf.get("id", "") if isinstance(wf, dict) else ""
    if wf_id:
        CREATED_IDS["workflows"].append(wf_id)

    # List workflows
    code, wfs = api("GET", "/api/workflows", headers)
    check(code == 200, f"List workflows (got {code})")
    if code == 200:
        check(isinstance(wfs, list), f"Workflows is list ({len(wfs)} items)")

    # Update workflow
    if wf_id:
        code, updated = api("PUT", f"/api/workflows/{wf_id}", headers, {
            "name": "Stress Test: Updated Workflow",
            "description": "Updated stress test workflow",
            "canvas_data": wf.get("canvas_data", {}),
        })
        check(code == 200, f"Update workflow name (got {code})")

    # Run workflow
    if wf_id:
        code, run = api("POST", f"/api/workflows/{wf_id}/run", headers, {})
        run_started = check(code == 200, f"Start workflow run (got {code})")
        run_id = run.get("id", "") if isinstance(run, dict) else ""

        if run_id:
            result = poll_run(f"/api/workflows/{wf_id}/runs/{run_id}", headers, max_wait=45)
            if result:
                check(result.get("status") == "completed", f"Workflow run completed (got {result.get('status')})")
                cost = result.get("total_cost", 0)
                log(f"  Run cost: ${cost:.4f}")
            else:
                check(False, "Workflow run completed within timeout")

    # ═══════════════════════════════════════════
    # 3. CHATBOT LIFECYCLE
    # ═══════════════════════════════════════════
    section("3. CHATBOT LIFECYCLE")

    code, cb = api("POST", "/api/chatbots", headers, {
        "name": "Stress Test Bot",
        "instructions": "You are a helpful test bot. Always reply with 'Test response OK'.",
        "model": "claude-sonnet-4-20250514",
        "welcome_message": "Hello! I am a stress test bot.",
    })
    cb_created = check(code == 200, f"Create chatbot (got {code})")
    cb_id = cb.get("id", "") if isinstance(cb, dict) else ""
    if cb_id:
        CREATED_IDS["chatbots"].append(cb_id)

    # List chatbots
    code, cbs = api("GET", "/api/chatbots", headers)
    check(code == 200, f"List chatbots (got {code})")

    # Update chatbot
    if cb_id:
        code, _ = api("PUT", f"/api/chatbots/{cb_id}", headers, {
            "name": "Stress Test Bot Updated",
            "instructions": "Updated instructions",
            "model": "claude-sonnet-4-20250514",
            "welcome_message": "Updated welcome",
            "primary_color": "#3b82f6",
            "position": "bottom-right",
        })
        check(code == 200, f"Update chatbot (got {code})")

    # Test chat (may fail with 500 if no AI API key configured for demo user)
    if cb_id:
        code, chat = api("POST", f"/api/chatbots/{cb_id}/test", headers, {
            "message": "Hello, are you working?",
        })
        if code == 200:
            check(True, f"Test chat message (got {code})")
            if isinstance(chat, dict):
                check("response" in chat, "Chat returned a response")
                log(f"  Bot response: {str(chat.get('response', ''))[:80]}...")
        elif code == 500:
            log("Chat test returned 500 — likely no AI API key for demo user (expected)", "WARN")
        else:
            check(False, f"Test chat message unexpected status (got {code})")

    # ═══════════════════════════════════════════
    # 4. AGENT LIFECYCLE
    # ═══════════════════════════════════════════
    section("4. AGENT LIFECYCLE")

    code, agent = api("POST", "/api/agents", headers, {
        "name": "Stress Test Agent",
        "goal": "Test agent for stress testing",
        "instructions": "You are a test agent. When asked to do something, respond concisely.",
        "model": "claude-sonnet-4-20250514",
        "tools": [],
    })
    agent_created = check(code == 200, f"Create agent (got {code})")
    agent_id = agent.get("id", "") if isinstance(agent, dict) else ""
    if agent_id:
        CREATED_IDS["agents"].append(agent_id)

    # List agents
    code, agents = api("GET", "/api/agents", headers)
    check(code == 200, f"List agents (got {code})")

    # ═══════════════════════════════════════════
    # 5. TABLES & FORMS
    # ═══════════════════════════════════════════
    section("5. TABLES & FORMS")

    # Create table
    code, tbl = api("POST", "/api/tables", headers, {
        "name": "Stress Test Table",
        "description": "Test table for stress testing",
        "fields": [
            {"name": "Name", "type": "text"},
            {"name": "Email", "type": "email"},
            {"name": "Score", "type": "number"},
            {"name": "Active", "type": "boolean"},
        ],
    })
    tbl_created = check(code == 200, f"Create table (got {code})")
    tbl_id = tbl.get("id", "") if isinstance(tbl, dict) else ""
    if tbl_id:
        CREATED_IDS["tables"].append(tbl_id)

    # Add records to table
    if tbl_id:
        for i in range(5):
            code, row = api("POST", f"/api/tables/{tbl_id}/records", headers, {
                "data": {"Name": f"User {i+1}", "Email": f"user{i+1}@test.com", "Score": (i+1)*10, "Active": i % 2 == 0}
            })
        check(code == 200, f"Add records to table (got {code})")

        # Get records
        code, rows = api("GET", f"/api/tables/{tbl_id}/records", headers)
        check(code == 200, f"Get table records (got {code})")
        if code == 200 and isinstance(rows, dict):
            row_count = len(rows.get("records", rows.get("data", [])))
            check(row_count >= 5, f"Table has {row_count} records (expected ≥5)")

    # Create form
    code, form = api("POST", "/api/forms", headers, {
        "name": "Stress Test Form",
        "description": "Test form",
        "fields": [
            {"label": "Full Name", "type": "text", "required": True},
            {"label": "Email", "type": "email", "required": True},
            {"label": "Feedback", "type": "textarea", "required": False},
        ],
    })
    form_created = check(code == 200, f"Create form (got {code})")
    form_id = form.get("id", "") if isinstance(form, dict) else ""
    if form_id:
        CREATED_IDS["forms"].append(form_id)

    # ═══════════════════════════════════════════
    # 6. MEMORY SYSTEM (Core Feature)
    # ═══════════════════════════════════════════
    section("6. MEMORY SYSTEM")

    # Create multiple memories of different types
    memory_payloads = [
        {"content": "Customer prefers email communication over phone calls.", "type": "user", "tags": ["preference", "communication"], "workflow_name": "Support Triage"},
        {"content": "Haiku model is 3x faster than Sonnet for classification tasks.", "type": "agent", "tags": ["performance", "model-selection"], "workflow_name": "Content Pipeline"},
        {"content": "Company policy: refunds over $100 require manager approval.", "type": "system", "tags": ["policy", "refund", "approval"], "workflow_name": "Refund Flow"},
        {"content": "User prefers dark mode and compact view settings.", "type": "user", "tags": ["preference", "ui"], "workflow_name": "Manual"},
        {"content": "GPT-4o performs better on structured data extraction tasks.", "type": "agent", "tags": ["performance", "gpt-4o", "extraction"], "workflow_name": "Data Pipeline"},
        {"content": "SLA: respond to Tier 1 support tickets within 4 hours.", "type": "system", "tags": ["policy", "sla", "support"], "workflow_name": "Support Triage"},
        {"content": "Customer's last purchase was a Pro plan upgrade on March 15.", "type": "user", "tags": ["purchase", "billing"], "workflow_name": "Sales Agent"},
        {"content": "Claude Sonnet excels at multi-step reasoning and long-form content.", "type": "agent", "tags": ["performance", "claude", "reasoning"], "workflow_name": "Content Pipeline"},
    ]

    for i, payload in enumerate(memory_payloads):
        code, mem = api("POST", "/api/memory", headers, payload)
        if code == 200 and isinstance(mem, dict):
            CREATED_IDS["memories"].append(mem.get("id", ""))
        if i == 0:
            check(code == 200, f"Create user memory (got {code})")
        elif i == 1:
            check(code == 200, f"Create agent memory (got {code})")
        elif i == 2:
            check(code == 200, f"Create system memory (got {code})")

    check(len(CREATED_IDS["memories"]) >= 6, f"Created {len(CREATED_IDS['memories'])} memories (expected ≥6)")

    # List memories
    code, mems = api("GET", "/api/memory", headers)
    check(code == 200, f"List all memories (got {code})")
    if code == 200 and isinstance(mems, list):
        check(len(mems) >= 6, f"Memory list has {len(mems)} items (expected ≥6)")

    # Filter by type
    code, user_mems = api("GET", "/api/memory?type=user", headers)
    check(code == 200, f"Filter memories by type=user (got {code})")
    if code == 200 and isinstance(user_mems, list):
        check(all(m.get("type") == "user" for m in user_mems), "All filtered memories are type 'user'")

    # Search memories (keyword)
    code, search_mems = api("GET", "/api/memory?search=refund", headers)
    check(code == 200, f"Search memories for 'refund' (got {code})")
    if code == 200 and isinstance(search_mems, list):
        check(len(search_mems) >= 1, f"Found {len(search_mems)} memories matching 'refund'")

    # Memory stats
    code, stats = api("GET", "/api/memory/stats", headers)
    check(code == 200, f"Memory stats endpoint (got {code})")
    if code == 200 and isinstance(stats, dict):
        check(stats.get("total", 0) >= 6, f"Stats total={stats.get('total')} (expected ≥6)")
        log(f"  Memory breakdown: user={stats.get('user')}, agent={stats.get('agent')}, system={stats.get('system')}")

    # Semantic search (may require add-on)
    code, sem = api("POST", "/api/memory/search", headers, {
        "query": "What communication channel does the customer prefer?",
        "top_k": 3,
    })
    if code == 200:
        check(True, f"Semantic search works (got {code})")
        if isinstance(sem, list):
            log(f"  Semantic search returned {len(sem)} results")
    elif code == 403:
        log("Semantic search requires Advanced Memory add-on (expected for free tier)", "WARN")
    else:
        check(False, f"Semantic search unexpected status (got {code})")

    # Memory insights (may require add-on)
    code, insights = api("GET", "/api/memory/insights", headers)
    if code == 200:
        check(True, f"Memory insights endpoint works (got {code})")
        if isinstance(insights, dict):
            log(f"  Top tags: {insights.get('most_common_tags', [])[:3]}")
    elif code == 403:
        log("Memory insights requires Advanced Memory add-on (expected)", "WARN")
    else:
        check(code in (200, 403), f"Memory insights status (got {code})")

    # ═══════════════════════════════════════════
    # 7. BUDGET & COST CONTROL
    # ═══════════════════════════════════════════
    section("7. BUDGET & COST CONTROL")

    # Get budget config
    code, budget = api("GET", "/api/budget", headers)
    check(code == 200, f"Get budget config (got {code})")
    if code == 200 and isinstance(budget, dict):
        log(f"  Monthly budget: ${budget.get('global_monthly_budget', 0)}")
        log(f"  Alert threshold: {budget.get('alert_threshold_pct', 0)}%")

    # Get spend summary
    code, spend = api("GET", "/api/budget/spend", headers)
    check(code == 200, f"Get spend summary (got {code})")
    if code == 200 and isinstance(spend, dict):
        log(f"  Month spend: ${spend.get('total_month_spend', 0):.4f}")
        log(f"  Budget remaining: ${spend.get('budget_remaining', 0):.2f}")
        log(f"  Utilization: {spend.get('utilization_pct', 0):.1f}%")
        check("per_workflow" in spend, "Spend includes per-workflow breakdown")
        check("per_model" in spend, "Spend includes per-model breakdown")
        check("daily_spend" in spend, "Spend includes daily breakdown")

    # Update budget
    code, updated_budget = api("PUT", "/api/budget", headers, {
        "global_monthly_budget": 100,
        "alert_threshold_pct": 80,
    })
    check(code == 200, f"Update budget settings (got {code})")

    # Cost logs
    code, logs_data = api("GET", "/api/budget/logs", headers)
    check(code == 200, f"Get cost logs (got {code})")
    if code == 200 and isinstance(logs_data, list):
        log(f"  {len(logs_data)} cost log entries")

    # Advanced analytics (may require add-on)
    code, analytics = api("GET", "/api/budget/analytics", headers)
    if code == 200:
        check(True, f"Analytics endpoint works (got {code})")
        if isinstance(analytics, dict):
            forecast = analytics.get("forecast", {})
            log(f"  Projected month-end: ${forecast.get('projected_month_end', 0):.2f}")
            log(f"  Forecast confidence: {forecast.get('confidence', 0):.0%}")
            trends = analytics.get("trends", {})
            log(f"  Week-over-week: {trends.get('week_over_week_change', 0):.1f}% ({trends.get('direction', 'unknown')})")
            check("model_comparison" in analytics, "Analytics includes model comparison")
            check("workflow_roi" in analytics, "Analytics includes workflow ROI")
            check("top_cost_drivers" in analytics, "Analytics includes top cost drivers")
    elif code == 403:
        log("Advanced analytics requires add-on (expected for free tier)", "WARN")
    else:
        check(False, f"Analytics unexpected status (got {code})")

    # Export costs (may require add-on)
    code, export = api("GET", "/api/budget/export?format=json&days=7", headers)
    if code == 200:
        check(True, f"Cost export works (got {code})")
    elif code == 403:
        log("Cost export requires add-on (expected)", "WARN")

    # ═══════════════════════════════════════════
    # 8. APPROVALS & HITL
    # ═══════════════════════════════════════════
    section("8. APPROVALS & HITL")

    # List pending approvals (GET /api/approvals returns pending by default)
    code, pending = api("GET", "/api/approvals", headers)
    check(code == 200, f"List pending approvals (got {code})")
    if code == 200 and isinstance(pending, list):
        log(f"  {len(pending)} pending approvals")

    # List all approvals
    code, all_approvals = api("GET", "/api/approvals/all", headers)
    check(code == 200, f"List all approvals (got {code})")
    if code == 200 and isinstance(all_approvals, list):
        log(f"  {len(all_approvals)} total approvals")
        approved = sum(1 for a in all_approvals if a.get("status") == "approved")
        rejected = sum(1 for a in all_approvals if a.get("status") == "rejected")
        log(f"  Approved: {approved}, Rejected: {rejected}")

    # Test approval decision (if any pending)
    if code == 200 and isinstance(pending, list) and len(pending) > 0:
        approval_id = pending[0].get("id")
        if approval_id:
            code, result = api("POST", f"/api/approvals/{approval_id}/approve", headers, {})
            check(code in (200, 409), f"Approve pending item (got {code})")

    # ═══════════════════════════════════════════
    # 9. AUDIT TRAIL & COMPLIANCE
    # ═══════════════════════════════════════════
    section("9. AUDIT TRAIL & COMPLIANCE")

    # Audit logs (may require paid plan)
    code, audit = api("GET", "/api/audit", headers)
    if code == 200:
        check(True, f"Get audit logs (got {code})")
        if isinstance(audit, dict):
            log(f"  {audit.get('total', 0)} total events")
            log(f"  Retention: {audit.get('retention_days', 0)} days")
            check("logs" in audit, "Audit response includes logs array")
    elif code == 403:
        log("Audit logs require paid plan (expected for free/demo tier)", "WARN")
    else:
        check(False, f"Audit logs unexpected status (got {code})")

    # Audit stats
    code, audit_stats = api("GET", "/api/audit/stats", headers)
    check(code == 200, f"Get audit stats (got {code})")
    if code == 200 and isinstance(audit_stats, dict):
        log(f"  Total: {audit_stats.get('total', 0)}, Today: {audit_stats.get('today', 0)}, This week: {audit_stats.get('this_week', 0)}")

    # Anomaly detection (may require add-on)
    code, anomalies = api("GET", "/api/audit/anomalies", headers)
    if code == 200:
        check(True, f"Anomaly detection works (got {code})")
        if isinstance(anomalies, dict):
            log(f"  Risk score: {anomalies.get('risk_score', 0)}")
            log(f"  Anomalies found: {len(anomalies.get('anomalies', []))}")
    elif code == 403:
        log("Anomaly detection requires Audit add-on (expected)", "WARN")

    # Compliance report (may require add-on)
    code, report = api("GET", "/api/audit/compliance-report?period=month", headers)
    if code == 200:
        check(True, f"Compliance report works (got {code})")
        if isinstance(report, dict):
            log(f"  Period events: {report.get('total_events', 0)}")
            log(f"  Data modifications: {report.get('data_modifications', 0)}")
    elif code == 403:
        log("Compliance reports require Audit add-on (expected)", "WARN")

    # Audit export (may require add-on)
    code, _ = api("GET", "/api/audit/export?format=json&days=7", headers)
    if code == 200:
        check(True, f"Audit export works (got {code})")
    elif code == 403:
        log("Audit export requires add-on (expected)", "WARN")

    # ═══════════════════════════════════════════
    # 10. BILLING & PLANS
    # ═══════════════════════════════════════════
    section("10. BILLING & PLANS")

    # Get billing info
    code, billing = api("GET", "/api/billing", headers)
    if code == 200:
        check(True, f"Get billing info (got {code})")
        if isinstance(billing, dict):
            log(f"  Plan: {billing.get('plan', 'unknown')}")

    # Get active add-ons
    code, addons = api("GET", "/api/billing/addons", headers)
    if code == 200:
        check(True, f"Get active add-ons (got {code})")
        if isinstance(addons, list):
            log(f"  Active add-ons: {len(addons)}")
            for a in addons:
                log(f"    - {a.get('addon_key', 'unknown')}: {a.get('status', 'unknown')}")

    # ═══════════════════════════════════════════
    # 11. INTEGRATIONS & WEBHOOKS
    # ═══════════════════════════════════════════
    section("11. INTEGRATIONS & WEBHOOKS")

    code, integrations = api("GET", "/api/v1/integrations", headers)
    check(code == 200, f"List integrations (got {code})")
    if code == 200 and isinstance(integrations, list):
        log(f"  {len(integrations)} integrations available")
        connected = sum(1 for i in integrations if i.get("connected"))
        log(f"  Connected: {connected}")

    # ═══════════════════════════════════════════
    # 12. TEMPLATES
    # ═══════════════════════════════════════════
    section("12. TEMPLATES")

    code, templates = api("GET", "/api/templates", headers)
    check(code == 200, f"List templates (got {code})")
    if code == 200 and isinstance(templates, list):
        log(f"  {len(templates)} templates available")
        # Try to clone a template
        if templates:
            tmpl = templates[0]
            tmpl_id = tmpl.get("id", "")
            if tmpl_id:
                code, inst = api("POST", f"/api/templates/{tmpl_id}/clone", headers, {})
                if code == 200:
                    check(True, f"Clone template '{tmpl.get('name', 'unknown')}' (got {code})")
                    inst_id = inst.get("id", "") if isinstance(inst, dict) else ""
                    if inst_id:
                        CREATED_IDS["workflows"].append(inst_id)
                else:
                    log(f"Template clone returned {code} (may need auth)", "WARN")

    # ═══════════════════════════════════════════
    # 13. DASHBOARD
    # ═══════════════════════════════════════════
    section("13. DASHBOARD & RUNS")

    code, dashboard = api("GET", "/api/dashboard", headers)
    check(code == 200, f"Dashboard endpoint (got {code})")
    if code == 200 and isinstance(dashboard, dict):
        log(f"  Active workflows: {dashboard.get('active_workflows', 0)}")
        log(f"  Total runs: {dashboard.get('total_runs', 0)}")

    # List runs (scoped under workflow)
    if wf_id:
        code, runs = api("GET", f"/api/workflows/{wf_id}/runs", headers)
        check(code == 200, f"List workflow runs (got {code})")
        if code == 200 and isinstance(runs, list):
            log(f"  {len(runs)} runs found")
            completed = sum(1 for r in runs if r.get("status") == "completed")
            failed = sum(1 for r in runs if r.get("status") == "failed")
            log(f"  Completed: {completed}, Failed: {failed}")
    else:
        log("Skipping runs list — no workflow created", "WARN")

    # ═══════════════════════════════════════════
    # 14. CONCURRENT STRESS TEST
    # ═══════════════════════════════════════════
    section("14. CONCURRENT REQUESTS STRESS")

    # Fire 10 rapid requests to test server stability
    import concurrent.futures
    endpoints = [
        "/api/health",
        "/api/workflows",
        "/api/chatbots",
        "/api/agents",
        "/api/memory",
        "/api/memory/stats",
        "/api/budget",
        "/api/budget/spend",
        "/api/audit/stats",
        "/api/templates",
    ]

    def hit_endpoint(path):
        try:
            code, _ = api("GET", path, headers, timeout=15)
            return path, code
        except Exception as e:
            return path, 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        futures = [executor.submit(hit_endpoint, ep) for ep in endpoints]
        results = [f.result() for f in concurrent.futures.as_completed(futures)]

    success_count = sum(1 for _, code in results if code == 200)
    check(success_count >= 8, f"Concurrent requests: {success_count}/{len(endpoints)} succeeded")
    for path, code in sorted(results):
        status = "✓" if code == 200 else "✗"
        log(f"  {status} {path} → {code}")

    # ═══════════════════════════════════════════
    # 15. RAPID MEMORY OPERATIONS
    # ═══════════════════════════════════════════
    section("15. RAPID MEMORY OPERATIONS")

    rapid_start = time.time()
    rapid_count = 10
    rapid_ids = []
    for i in range(rapid_count):
        code, mem = api("POST", "/api/memory", headers, {
            "content": f"Rapid test memory #{i+1}: benchmark data for stress testing performance under load.",
            "type": ["user", "agent", "system"][i % 3],
            "tags": [f"rapid-{i}", "stress-test", "benchmark"],
            "workflow_name": "Stress Test",
        })
        if code == 200 and isinstance(mem, dict):
            rapid_ids.append(mem.get("id", ""))
    rapid_elapsed = time.time() - rapid_start
    check(len(rapid_ids) >= rapid_count - 1, f"Created {len(rapid_ids)}/{rapid_count} memories in {rapid_elapsed:.1f}s")
    log(f"  Avg: {rapid_elapsed/rapid_count*1000:.0f}ms per memory create")

    # Delete rapid test memories
    for mid in rapid_ids:
        if mid:
            api("DELETE", f"/api/memory/{mid}", headers)
    log(f"  Cleaned up {len(rapid_ids)} rapid test memories")

    # ═══════════════════════════════════════════
    # CLEANUP
    # ═══════════════════════════════════════════
    if not args.skip_cleanup:
        section("CLEANUP")
        for resource, ids in CREATED_IDS.items():
            endpoint_map = {
                "workflows": "/api/workflows",
                "chatbots": "/api/chatbots",
                "agents": "/api/agents",
                "tables": "/api/tables",
                "forms": "/api/forms",
                "memories": "/api/memory",
            }
            ep = endpoint_map.get(resource, "")
            deleted = 0
            for rid in ids:
                if rid:
                    code, _ = api("DELETE", f"{ep}/{rid}", headers)
                    if code in (200, 204):
                        deleted += 1
            if ids:
                log(f"  Deleted {deleted}/{len(ids)} {resource}")
    else:
        log("\nSkipping cleanup (--skip-cleanup flag)")

    # ═══════════════════════════════════════════
    # RESULTS
    # ═══════════════════════════════════════════
    elapsed = time.time() - start_time

    print(f"""
╔══════════════════════════════════════════════════════════════╗
║                    STRESS TEST RESULTS                       ║
╠══════════════════════════════════════════════════════════════╣
║  ✓ Passed:    {PASSED:>4}                                          ║
║  ✗ Failed:    {FAILED:>4}                                          ║
║  ⚠ Warnings:  {WARNINGS:>4}                                          ║
║  Duration:    {elapsed:>6.1f}s                                       ║
╠══════════════════════════════════════════════════════════════╣
║  Result: {'ALL TESTS PASSED ✓' if FAILED == 0 else 'SOME TESTS FAILED ✗':^50} ║
╚══════════════════════════════════════════════════════════════╝
""")

    sys.exit(0 if FAILED == 0 else 1)


if __name__ == "__main__":
    main()
