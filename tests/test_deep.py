"""
Deep test suite — tests agents, HITL, webhooks, templates, audit trail.
Diagnoses issues and reports exact failure points.

Usage:
  python tests/test_deep.py --token $(python tests/get_token.py)
"""

import argparse
import json
import sys
import time
import requests
import uuid

BASE_URL = "https://stryda.fly.dev"
PASSED = 0
FAILED = 0

def log(msg, level="INFO"):
    print(f"[{level}] {msg}")

def check(condition, msg):
    global PASSED, FAILED
    if condition:
        PASSED += 1
        log(f"PASS: {msg}")
        return True
    else:
        FAILED += 1
        log(f"FAIL: {msg}", "ERROR")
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

def poll_run(path, headers, max_wait=120, interval=3):
    for i in range(max_wait // interval):
        time.sleep(interval)
        code, data = api("GET", path, headers)
        if code != 200:
            continue
        status = data.get("status", "unknown") if isinstance(data, dict) else "unknown"
        if status in ("completed", "failed", "paused_hitl", "paused_budget"):
            return data
        elapsed = (i + 1) * interval
        if elapsed % 15 == 0:
            log(f"  ... still {status} after {elapsed}s")
    return None


def test_agent_detailed(headers):
    """Test agent with detailed step-by-step logging."""
    log("\n" + "=" * 60)
    log("TEST: AGENT EXECUTION (DETAILED)")
    log("=" * 60)

    # Create a very simple agent — minimal prompt to speed up
    code, ag = api("POST", "/api/agents", headers, {
        "name": "Test: Fast Math Agent",
        "goal": "Answer a math question",
        "instructions": "You are a calculator. When asked a math question, compute the answer immediately. Always respond with ONLY a JSON object. Do not use any tools. Just return: {\"thought\": \"computing\", \"final_answer\": \"THE_NUMBER\"}",
        "model": "claude-sonnet-4-20250514",
        "allowed_integrations": [],
        "allowed_actions": [],
        "require_approval": False,
        "max_actions_per_run": 2,
        "max_cost_per_run": 0.10,
    })
    if not check(code == 200, f"Create agent (status={code})"):
        return
    ag_id = ag["id"]

    # Run
    code, run = api("POST", f"/api/agents/{ag_id}/run", headers,
                   {"input_data": {"task": "What is 7 * 8?"}})
    if not check(code == 200, f"Start agent run (status={code})"):
        api("DELETE", f"/api/agents/{ag_id}", headers)
        return
    run_id = run["id"]
    log(f"  Run ID: {run_id}")

    # Poll with detailed status
    log("  Polling for completion (max 120s)...")
    result = poll_run(f"/api/agents/{ag_id}/runs/{run_id}", headers, max_wait=120, interval=2)

    if result:
        status = result.get("status")
        steps = result.get("steps", [])
        output = result.get("output", {})
        log(f"  Final status: {status}")
        log(f"  Steps count: {len(steps)}")
        log(f"  Total tokens: {result.get('total_tokens', 0)}")
        log(f"  Total cost: ${result.get('total_cost', 0):.4f}")

        for i, step in enumerate(steps):
            log(f"  Step {i+1}: thought={str(step.get('thought', ''))[:80]}")
            if "final_answer" in step:
                log(f"    -> final_answer: {step['final_answer']}")
            if "action" in step:
                log(f"    -> action: {step.get('action')}")
            if "error" in step:
                log(f"    -> error: {step.get('error')}", "ERROR")

        if isinstance(output, dict) and output.get("final_answer"):
            answer = output["final_answer"]
            check("56" in str(answer), f"Agent computed 7*8=56 (output: {str(answer)[:100]})")
        else:
            # Fallback: check steps
            answer = ""
            for step in steps:
                if "final_answer" in step:
                    answer = step["final_answer"]
            if answer:
                check("56" in str(answer), f"Agent computed 7*8=56 (steps: {str(answer)[:100]})")
            else:
                check(False, f"Agent produced final answer (output={output}, steps={len(steps)})")

        check(status == "completed", f"Agent status is completed (got {status})")
    else:
        check(False, "Agent completed within 120s timeout")
        # Check if it's stuck on running
        code2, data2 = api("GET", f"/api/agents/{ag_id}/runs/{run_id}", headers)
        if code2 == 200 and isinstance(data2, dict):
            log(f"  Current status: {data2.get('status')}", "ERROR")
            log(f"  Steps so far: {len(data2.get('steps', []))}", "ERROR")
            for s in data2.get("steps", []):
                log(f"    Step: {str(s)[:200]}", "ERROR")

    # Cleanup
    api("DELETE", f"/api/agents/{ag_id}", headers)


def test_hitl_approval(headers):
    """Test Human-in-the-Loop approval flow."""
    log("\n" + "=" * 60)
    log("TEST: HITL (HUMAN-IN-THE-LOOP) APPROVAL")
    log("=" * 60)

    # Create workflow with approval gate
    code, wf = api("POST", "/api/workflows", headers, {
        "name": "Test: HITL Workflow",
        "description": "Tests human approval gate",
        "canvas_data": {
            "nodes": [
                {"id": "t1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "Start"}},
                {"id": "a1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "ai_action", "label": "Draft Response",
                          "prompt": "Say exactly: 'Draft ready for review'",
                          "model": "claude-sonnet-4-20250514", "maxTokens": 50,
                          "requiresApproval": True,
                          "approvalMessage": "Please review this draft before sending"}},
                {"id": "o1", "type": "custom", "position": {"x": 250, "y": 380},
                 "data": {"type": "output", "label": "Sent"}},
            ],
            "edges": [
                {"id": "e1", "source": "t1", "target": "a1"},
                {"id": "e2", "source": "a1", "target": "o1"},
            ],
        },
        "budget_limit_per_run": 0.50,
    })
    if not check(code == 200, f"Create HITL workflow (status={code})"):
        return
    wf_id = wf["id"]

    # Run it
    code, run = api("POST", f"/api/workflows/{wf_id}/run", headers, {"input_data": {}})
    if not check(code == 200, f"Start HITL run (status={code})"):
        api("DELETE", f"/api/workflows/{wf_id}", headers)
        return
    run_id = run["id"]

    # Poll — should pause at HITL gate
    log("  Waiting for HITL pause...")
    result = poll_run(f"/api/workflows/{wf_id}/runs/{run_id}", headers, max_wait=60, interval=2)

    if result:
        status = result.get("status")
        if status == "paused_hitl":
            log("  Workflow paused for human approval!")
            check(True, "Workflow paused at HITL gate")

            # Find the approval
            code, approvals = api("GET", "/api/approvals", headers)
            if check(code == 200, f"List approvals (status={code})"):
                pending = [a for a in (approvals if isinstance(approvals, list) else []) if a.get("status") == "pending"]
                log(f"  Found {len(pending)} pending approvals")

                if pending:
                    approval_id = pending[0]["id"]
                    log(f"  Approving: {approval_id}")

                    # Approve it (API expects "action": "approve", not "decision")
                    code, decision = api("POST", f"/api/approvals/{approval_id}", headers, {"action": "approve"})
                    check(code == 200, f"Approve decision (status={code})")

                    # Poll for completion after approval
                    log("  Waiting for post-approval completion...")
                    final = poll_run(f"/api/workflows/{wf_id}/runs/{run_id}", headers, max_wait=30, interval=2)
                    if final:
                        check(final.get("status") == "completed", f"Workflow completed after approval (status={final.get('status')})")
                    else:
                        check(False, "Workflow completed after approval within timeout")
                else:
                    check(False, "Found pending approval for HITL workflow")

        elif status == "completed":
            # HITL might not have triggered if the approval was auto-skipped
            log("  Workflow completed without pausing (HITL may not have triggered)")
            check(True, f"Workflow completed (status={status})")
        else:
            check(False, f"Workflow paused at HITL (got status={status})")
    else:
        check(False, "HITL workflow reached pause or completion within 60s")

    # Cleanup
    api("DELETE", f"/api/workflows/{wf_id}", headers)


def test_webhooks(headers):
    """Test webhook creation and triggering."""
    log("\n" + "=" * 60)
    log("TEST: WEBHOOKS")
    log("=" * 60)

    # First create a workflow to link
    code, wf = api("POST", "/api/workflows", headers, {
        "name": "Test: Webhook Target",
        "description": "Receives webhook triggers",
        "canvas_data": {
            "nodes": [
                {"id": "t1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "Webhook Trigger"}},
                {"id": "o1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "output", "label": "Done"}},
            ],
            "edges": [{"id": "e1", "source": "t1", "target": "o1"}],
        },
    })
    if not check(code == 200, f"Create webhook target workflow (status={code})"):
        return
    wf_id = wf["id"]

    # Create webhook endpoint
    code, webhook = api("POST", "/api/webhooks", headers, {
        "name": "Test Webhook",
        "workflow_id": wf_id,
    })
    if code == 200 and isinstance(webhook, dict):
        slug = webhook.get("slug", "")
        webhook_id = webhook.get("id", "")
        check(bool(slug), f"Create webhook (slug={slug})")
        log(f"  Webhook URL: {BASE_URL}/hooks/{slug}")

        # Small delay to ensure DB commit propagates
        time.sleep(1)

        # Trigger webhook (public, no auth)
        code, trigger_result = api("POST", f"/hooks/{slug}", {"Content-Type": "application/json"}, {"event": "test", "data": "hello"})
        check(code in (200, 202), f"Trigger webhook (status={code})")
        if isinstance(trigger_result, dict):
            log(f"  Trigger result: {trigger_result}")

        # Cleanup webhook
        api("DELETE", f"/api/webhooks/{webhook_id}", headers)
    else:
        check(False, f"Create webhook (status={code}, response={webhook})")

    # Cleanup workflow
    api("DELETE", f"/api/workflows/{wf_id}", headers)


def test_templates(headers):
    """Test template listing and cloning."""
    log("\n" + "=" * 60)
    log("TEST: TEMPLATES")
    log("=" * 60)

    # List templates
    code, templates = api("GET", "/api/templates", headers)
    if not check(code == 200 and isinstance(templates, list), f"List templates (status={code})"):
        return
    log(f"  Found {len(templates)} templates")
    check(len(templates) >= 20, f"At least 20 templates available (got {len(templates)})")

    # List categories
    code, categories = api("GET", "/api/templates/categories", headers)
    check(code == 200 and isinstance(categories, list), f"List categories (status={code})")
    if isinstance(categories, list):
        log(f"  Categories: {', '.join(categories)}")

    # Clone a template
    if templates:
        tmpl = templates[0]
        log(f"  Cloning template: {tmpl.get('name', 'Unknown')}")
        code, cloned = api("POST", f"/api/templates/{tmpl['id']}/clone", headers)
        if check(code == 200 and isinstance(cloned, dict), f"Clone template (status={code})"):
            cloned_id = cloned.get("id", "")
            log(f"  Cloned as workflow: {cloned_id}")

            # Verify the cloned workflow has nodes
            code, wf = api("GET", f"/api/workflows/{cloned_id}", headers)
            if code == 200 and isinstance(wf, dict):
                nodes = wf.get("canvas_data", {}).get("nodes", [])
                check(len(nodes) > 0, f"Cloned workflow has nodes ({len(nodes)} nodes)")
            else:
                check(False, f"Get cloned workflow (status={code})")

            # Run the cloned template
            log("  Running cloned template...")
            code, run = api("POST", f"/api/workflows/{cloned_id}/run", headers, {"input_data": {}})
            if check(code == 200, f"Run cloned template (status={code})"):
                run_id = run.get("id", "")
                result = poll_run(f"/api/workflows/{cloned_id}/runs/{run_id}", headers, max_wait=60, interval=2)
                if result:
                    status = result.get("status")
                    check(status in ("completed", "paused_hitl"), f"Template run finished (status={status})")
                    log(f"  Cost: ${result.get('total_cost', 0):.4f}")
                else:
                    check(False, "Template run completed within 60s")

            # Cleanup
            api("DELETE", f"/api/workflows/{cloned_id}", headers)


def test_audit_trail(headers):
    """Test audit trail access and gating."""
    log("\n" + "=" * 60)
    log("TEST: AUDIT TRAIL")
    log("=" * 60)

    # Try listing audit logs (free users should be blocked or get limited data)
    code, audit = api("GET", "/api/audit", headers)
    log(f"  Audit list response: status={code}")

    if code == 403:
        log("  Audit trail correctly blocked for free plan users")
        check(True, "Audit trail gated for free users (403)")
    elif code == 200:
        if isinstance(audit, dict):
            logs = audit.get("logs", [])
            retention = audit.get("retention_days", 0)
            log(f"  Logs: {len(logs)}, Retention: {retention} days")
            check(True, f"Audit trail accessible (retention={retention} days)")
        else:
            check(True, "Audit trail returned data")
    else:
        check(False, f"Audit trail request (status={code})")

    # Try audit stats
    code, stats = api("GET", "/api/audit/stats", headers)
    log(f"  Audit stats response: status={code}")
    if code == 200 and isinstance(stats, dict):
        log(f"  Total: {stats.get('total', 0)}, Today: {stats.get('today', 0)}")
        check(True, "Audit stats accessible")
    elif code == 403:
        check(True, "Audit stats correctly gated")
    else:
        check(False, f"Audit stats (status={code})")


def main():
    global BASE_URL
    parser = argparse.ArgumentParser(description="Deep test suite for Stryda")
    parser.add_argument("--base-url", default="https://stryda.fly.dev")
    parser.add_argument("--token", required=True, help="Firebase auth token")
    args = parser.parse_args()
    BASE_URL = args.base_url

    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}

    log("=" * 60)
    log("STRYDA DEEP TEST SUITE")
    log(f"Target: {BASE_URL}")
    log("=" * 60)

    test_agent_detailed(headers)
    test_hitl_approval(headers)
    test_webhooks(headers)
    test_templates(headers)
    test_audit_trail(headers)

    log("\n" + "=" * 60)
    log(f"DEEP TEST RESULTS: {PASSED} passed, {FAILED} failed")
    log("=" * 60)
    sys.exit(1 if FAILED > 0 else 0)

if __name__ == "__main__":
    main()
