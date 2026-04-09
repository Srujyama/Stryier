"""
Master test runner for Stryda API.
Runs workflow, agent, and chatbot tests sequentially.

Usage:
  python tests/test_all.py --base-url https://stryda.fly.dev --token FIREBASE_TOKEN

Get your Firebase token from the browser console:
  1. Open stryda.ai, log in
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

BASE_URL = "https://stryda.fly.dev"
PASSED = 0
FAILED = 0
WARNINGS = 0

def log(msg, level="INFO"):
    global WARNINGS
    if level == "WARN":
        WARNINGS += 1
    print(f"[{level}] {msg}")

def check(condition, msg):
    global PASSED, FAILED
    if condition:
        PASSED += 1
        log(f"PASS: {msg}")
    else:
        FAILED += 1
        log(f"FAIL: {msg}", "ERROR")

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

def poll_run(path, headers, max_wait=60, interval=2):
    """Poll a run endpoint until completion."""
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
    parser = argparse.ArgumentParser(description="Test all Stryda APIs")
    parser.add_argument("--base-url", default="https://stryda.fly.dev")
    parser.add_argument("--token", required=True, help="Firebase auth token")
    args = parser.parse_args()
    BASE_URL = args.base_url

    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}

    log("=" * 70)
    log("STRYDA FULL API TEST SUITE")
    log(f"Target: {BASE_URL}")
    log("=" * 70)

    # ═══════════════════════════════════════════
    # 1. HEALTH CHECK
    # ═══════════════════════════════════════════
    log("\n--- HEALTH CHECK ---")
    code, data = api("GET", "/api/health", headers)
    check(code == 200, f"Health endpoint returns 200 (got {code})")

    # ═══════════════════════════════════════════
    # 2. WORKFLOW TESTS
    # ═══════════════════════════════════════════
    log("\n--- WORKFLOW TESTS ---")

    # Create
    code, wf = api("POST", "/api/workflows", headers, {
        "name": "Test: Simple AI Workflow",
        "description": "Automated test",
        "canvas_data": {
            "nodes": [
                {"id": "t1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "Start"}},
                {"id": "a1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "ai_action", "label": "Think",
                          "prompt": "Say exactly: 'Hello from Stryda test workflow.' Nothing else.",
                          "model": "claude-sonnet-4-20250514", "systemPrompt": "Follow instructions exactly.", "maxTokens": 100}},
                {"id": "o1", "type": "custom", "position": {"x": 250, "y": 380},
                 "data": {"type": "output", "label": "Done"}},
            ],
            "edges": [{"id": "e1", "source": "t1", "target": "a1"}, {"id": "e2", "source": "a1", "target": "o1"}],
        },
        "budget_limit_per_run": 0.50,
        "monthly_budget": 5.0,
    })
    check(code == 200 and isinstance(wf, dict) and "id" in wf, f"Create workflow (status={code})")
    wf_id = wf.get("id", "") if isinstance(wf, dict) else ""

    if wf_id:
        # Run
        code, run = api("POST", f"/api/workflows/{wf_id}/run", headers, {"input_data": {}})
        check(code == 200, f"Start workflow run (status={code})")
        run_id = run.get("id", "") if isinstance(run, dict) else ""

        if run_id:
            # Poll
            log("  Waiting for workflow completion...")
            result = poll_run(f"/api/workflows/{wf_id}/runs/{run_id}", headers, max_wait=60)
            if result:
                status = result.get("status")
                check(status == "completed", f"Workflow run completed (status={status})")
                cost = result.get("total_cost", 0)
                log(f"  Cost: ${cost:.4f}")
                # Check output
                node_results = result.get("node_results", {})
                ai_out = node_results.get("a1", {})
                if isinstance(ai_out, dict):
                    text = ai_out.get("result", ai_out.get("text", ""))
                    if isinstance(text, dict):
                        text = text.get("text", str(text))
                    check("hello" in str(text).lower() or "stryda" in str(text).lower(),
                          f"AI output contains expected text")
                    log(f"  AI said: {str(text)[:200]}")
            else:
                check(False, "Workflow run completed within timeout")

        # List runs
        code, runs = api("GET", f"/api/workflows/{wf_id}/runs", headers)
        check(code == 200 and isinstance(runs, list), f"List workflow runs (status={code}, count={len(runs) if isinstance(runs, list) else '?'})")

        # Delete
        code, _ = api("DELETE", f"/api/workflows/{wf_id}", headers)
        check(code == 200, f"Delete workflow (status={code})")

    # ═══════════════════════════════════════════
    # 3. CHATBOT TESTS
    # ═══════════════════════════════════════════
    log("\n--- CHATBOT TESTS ---")

    code, cb = api("POST", "/api/chatbots", headers, {
        "name": "Test: Quick Bot",
        "instructions": "You are a test bot. Always respond with exactly: 'Test response OK'",
        "model": "claude-sonnet-4-20250514",
        "welcome_message": "Hello!",
        "knowledge_text": "Stryda is an AI platform.",
        "max_tokens": 100,
        "temperature": 0.0,
    })
    check(code == 200 and isinstance(cb, dict) and "id" in cb, f"Create chatbot (status={code})")
    cb_id = cb.get("id", "") if isinstance(cb, dict) else ""

    if cb_id:
        # Test message
        code, msg = api("POST", f"/api/chatbots/{cb_id}/test", headers, {"message": "Hi!"}, timeout=30)
        check(code == 200, f"Chatbot test message (status={code})")
        if isinstance(msg, dict):
            resp = msg.get("response", "")
            check(len(str(resp)) > 5, f"Chatbot response not empty ({len(str(resp))} chars)")
            log(f"  Bot said: {str(resp)[:200]}")

        # Public embed config
        embed_id = cb.get("embed_id", cb_id)
        code, config = api("GET", f"/api/embed/{embed_id}", {})
        check(code == 200, f"Public embed config (status={code})")

        # Delete
        code, _ = api("DELETE", f"/api/chatbots/{cb_id}", headers)
        check(code == 200, f"Delete chatbot (status={code})")

    # ═══════════════════════════════════════════
    # 4. AGENT TESTS
    # ═══════════════════════════════════════════
    log("\n--- AGENT TESTS ---")

    code, ag = api("POST", "/api/agents", headers, {
        "name": "Test: Simple Agent",
        "goal": "Answer a simple question",
        "instructions": "When asked a question, think step by step and provide a clear answer. Use final_answer when done.",
        "model": "claude-sonnet-4-20250514",
        "allowed_integrations": [],
        "allowed_actions": [],
        "require_approval": False,
        "max_actions_per_run": 3,
        "max_cost_per_run": 0.50,
    })
    check(code == 200 and isinstance(ag, dict) and "id" in ag, f"Create agent (status={code})")
    ag_id = ag.get("id", "") if isinstance(ag, dict) else ""

    if ag_id:
        # Run
        code, run = api("POST", f"/api/agents/{ag_id}/run", headers,
                       {"input_data": {"task": "What is 15 * 23? Just give the number."}})
        check(code == 200, f"Start agent run (status={code})")
        run_id = run.get("id", "") if isinstance(run, dict) else ""

        if run_id:
            log("  Waiting for agent completion...")
            result = poll_run(f"/api/agents/{ag_id}/runs/{run_id}", headers, max_wait=180, interval=3)
            if result:
                status = result.get("status")
                check(status == "completed", f"Agent run completed (status={status})")
                output = result.get("output", {})
                answer = ""
                if isinstance(output, dict):
                    answer = output.get("final_answer", output.get("result", ""))
                # Fallback: check steps for final_answer
                if not answer:
                    for step in result.get("steps", []):
                        if isinstance(step, dict) and "final_answer" in step:
                            answer = step["final_answer"]
                check("345" in str(answer), f"Agent computed 15*23=345 (got: {str(answer)[:100]})")
                log(f"  Agent said: {str(answer)[:200]}")
                log(f"  Steps: {len(result.get('steps', []))}, Cost: ${result.get('total_cost', 0):.4f}")
            else:
                check(False, "Agent run completed within timeout")

        # Delete
        code, _ = api("DELETE", f"/api/agents/{ag_id}", headers)
        check(code == 200, f"Delete agent (status={code})")

    # ═══════════════════════════════════════════
    # 5. MEMORY TESTS
    # ═══════════════════════════════════════════
    log("\n--- MEMORY TESTS ---")

    code, mem = api("POST", "/api/memory", headers, {
        "type": "user",
        "content": "Test memory entry from automated test suite",
        "tags": ["test", "automated"],
        "workflow_id": "",
        "workflow_name": "Test Suite",
    })
    check(code == 200, f"Create memory (status={code})")
    mem_id = mem.get("id", "") if isinstance(mem, dict) else ""

    code, mems = api("GET", "/api/memory", headers)
    check(code == 200 and isinstance(mems, list), f"List memories (status={code})")

    code, stats = api("GET", "/api/memory/stats", headers)
    check(code == 200, f"Memory stats (status={code})")
    if isinstance(stats, dict):
        log(f"  Total memories: {stats.get('total', 0)}, Limit: {stats.get('limit', '?')}")

    if mem_id:
        code, _ = api("DELETE", f"/api/memory/{mem_id}", headers)
        check(code == 200, f"Delete memory (status={code})")

    # ═══════════════════════════════════════════
    # 6. SETTINGS TESTS
    # ═══════════════════════════════════════════
    log("\n--- SETTINGS TESTS ---")

    code, sub = api("GET", "/api/billing/subscription", headers)
    check(code == 200, f"Get subscription status (status={code})")
    if isinstance(sub, dict):
        log(f"  Plan: {sub.get('plan', '?')}, Status: {sub.get('status', '?')}")

    code, addons = api("GET", "/api/billing/addons", headers)
    check(code == 200, f"List active addons (status={code})")

    # ═══════════════════════════════════════════
    # RESULTS
    # ═══════════════════════════════════════════
    log("")
    log("=" * 70)
    log(f"RESULTS: {PASSED} passed, {FAILED} failed, {WARNINGS} warnings")
    log("=" * 70)

    if FAILED > 0:
        log("Some tests failed. Check the output above for details.", "ERROR")
        sys.exit(1)
    else:
        log("All tests passed!")
        sys.exit(0)

if __name__ == "__main__":
    main()
