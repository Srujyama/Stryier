"""
Test suite for Stryda Agent API.
Tests: create agent, run it, poll for completion, verify output.

Usage:
  python tests/test_agents.py --base-url https://stryda.fly.dev --token FIREBASE_TOKEN

Requires: requests (pip install requests)
"""

import argparse
import json
import sys
import time
import requests

def log(msg, level="INFO"):
    print(f"[{level}] {msg}")

def test_list_agents(base_url, headers):
    """Test listing agents."""
    log("Testing GET /api/agents ...")
    res = requests.get(f"{base_url}/api/agents", headers=headers, timeout=15)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    data = res.json()
    assert isinstance(data, list), f"Expected list, got {type(data)}"
    log(f"  Found {len(data)} agents")
    return data

def test_create_agent(base_url, headers):
    """Test creating an agent."""
    log("Testing POST /api/agents (create) ...")
    payload = {
        "name": "Test: Research Agent",
        "goal": "Research a topic and provide a structured summary",
        "instructions": "You are a research assistant. When given a topic, provide a clear, concise summary with key facts. Always structure your response with: Overview, Key Points, and Conclusion.",
        "model": "claude-sonnet-4-20250514",
        "allowed_integrations": ["web_browse"],
        "allowed_actions": ["web_browse.fetch"],
        "require_approval": False,
        "max_actions_per_run": 5,
        "max_cost_per_run": 0.50,
    }
    res = requests.post(f"{base_url}/api/agents", headers=headers, json=payload, timeout=15)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    agent = res.json()
    assert "id" in agent, f"No id in response: {agent}"
    log(f"  Created agent: {agent['id']} ({agent['name']})")
    return agent

def test_run_agent(base_url, headers, agent_id):
    """Test running an agent and polling for completion."""
    log(f"Testing POST /api/agents/{agent_id}/run ...")
    res = requests.post(
        f"{base_url}/api/agents/{agent_id}/run",
        headers=headers,
        json={"input_data": {"task": "Explain what quantum computing is in 3 bullet points. Be concise."}},
        timeout=15,
    )
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    run = res.json()
    run_id = run["id"]
    log(f"  Run started: {run_id} (status: {run['status']})")

    # Poll for completion
    log("  Polling for completion...")
    for i in range(40):
        time.sleep(3)
        poll_res = requests.get(
            f"{base_url}/api/agents/{agent_id}/runs/{run_id}",
            headers=headers,
            timeout=15,
        )
        if poll_res.status_code != 200:
            log(f"  Poll returned {poll_res.status_code}", "WARN")
            continue

        run_data = poll_res.json()
        status = run_data.get("status", "unknown")
        steps = run_data.get("steps", [])
        total_steps = len(steps)

        if status in ("completed", "failed"):
            log(f"  Run finished: {status}")
            log(f"  Total steps: {total_steps}")
            log(f"  Total tokens: {run_data.get('total_tokens', 0)}")
            log(f"  Total cost: ${run_data.get('total_cost', 0):.4f}")

            if status == "completed":
                output = run_data.get("output", {})
                if isinstance(output, dict):
                    answer = output.get("final_answer", output.get("result", str(output)))
                else:
                    answer = str(output)
                log(f"  Output (first 300 chars): {str(answer)[:300]}")
                if answer and len(str(answer)) > 10:
                    log("  PASS: Agent produced meaningful output")
                else:
                    log("  WARN: Agent output seems empty", "WARN")
            else:
                log(f"  FAIL: Agent run failed. Output: {run_data.get('output', {})}", "ERROR")

            # Show steps summary
            for j, step in enumerate(steps):
                step_type = step.get("type", "unknown")
                step_status = step.get("status", "unknown")
                log(f"    Step {j+1}: {step_type} -> {step_status}")

            return run_data

        log(f"  Still {status}... ({total_steps} steps so far, attempt {i+1}/40)")

    log("  TIMEOUT: Agent did not complete within 120 seconds", "ERROR")
    return None

def test_delete_agent(base_url, headers, agent_id):
    """Clean up: delete the test agent."""
    log(f"Cleaning up: DELETE /api/agents/{agent_id} ...")
    res = requests.delete(f"{base_url}/api/agents/{agent_id}", headers=headers, timeout=15)
    if res.status_code == 200:
        log("  Deleted successfully")
    else:
        log(f"  Delete returned {res.status_code}: {res.text}", "WARN")

def main():
    parser = argparse.ArgumentParser(description="Test Stryda Agent API")
    parser.add_argument("--base-url", default="https://stryda.fly.dev", help="Backend base URL")
    parser.add_argument("--token", default="", help="Firebase auth token (Bearer)")
    parser.add_argument("--skip-cleanup", action="store_true", help="Don't delete test agent")
    args = parser.parse_args()

    if not args.token:
        log("Need --token (Firebase Bearer token)", "ERROR")
        log("Get it from browser: Firebase Auth > currentUser.getIdToken()", "INFO")
        sys.exit(1)

    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}

    log("=" * 60)
    log("STRYDA AGENT API TEST SUITE")
    log(f"Base URL: {args.base_url}")
    log("=" * 60)

    passed = 0
    failed = 0
    agent_id = None

    try:
        # Test 1: List agents
        test_list_agents(args.base_url, headers)
        passed += 1

        # Test 2: Create agent
        agent = test_create_agent(args.base_url, headers)
        agent_id = agent["id"]
        passed += 1

        # Test 3: Run agent
        result = test_run_agent(args.base_url, headers, agent_id)
        if result and result.get("status") == "completed":
            passed += 1
        else:
            failed += 1

    except AssertionError as e:
        log(f"ASSERTION FAILED: {e}", "ERROR")
        failed += 1
    except Exception as e:
        log(f"UNEXPECTED ERROR: {e}", "ERROR")
        failed += 1
    finally:
        if agent_id and not args.skip_cleanup:
            test_delete_agent(args.base_url, headers, agent_id)

    log("")
    log("=" * 60)
    log(f"RESULTS: {passed} passed, {failed} failed")
    log("=" * 60)
    sys.exit(1 if failed > 0 else 0)

if __name__ == "__main__":
    main()
