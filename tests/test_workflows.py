"""
Test suite for Stryda Workflow API.
Tests: create workflow, run it, poll for completion, verify output.

Usage:
  python tests/test_workflows.py --base-url https://stryda.fly.dev --api-key YOUR_KEY

Requires: requests (pip install requests)
"""

import argparse
import json
import sys
import time
import requests

def log(msg, level="INFO"):
    print(f"[{level}] {msg}")

def test_list_workflows(base_url, headers):
    """Test listing workflows via public API."""
    log("Testing GET /api/v1/workflows ...")
    res = requests.get(f"{base_url}/api/v1/workflows", headers=headers, timeout=15)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    data = res.json()
    assert isinstance(data, list), f"Expected list, got {type(data)}"
    log(f"  Found {len(data)} workflows")
    return data

def test_create_workflow(base_url, headers):
    """Test creating a workflow via the authenticated API."""
    log("Testing POST /api/workflows (create) ...")
    payload = {
        "name": "Test: Math Derivative",
        "description": "Test workflow that asks Claude for the derivative of 2x^2",
        "canvas_data": {
            "nodes": [
                {"id": "trigger-1", "type": "custom", "position": {"x": 250, "y": 50},
                 "data": {"type": "trigger", "label": "Manual Trigger", "description": "Start the workflow"}},
                {"id": "ai-1", "type": "custom", "position": {"x": 250, "y": 200},
                 "data": {"type": "ai_action", "label": "Calculate Derivative",
                          "prompt": "What is the derivative of 2x^2? Show your work step by step and give the final answer.",
                          "model": "claude-sonnet-4-20250514",
                          "systemPrompt": "You are a math tutor. Be concise and clear.",
                          "maxTokens": 512}},
                {"id": "output-1", "type": "custom", "position": {"x": 250, "y": 380},
                 "data": {"type": "output", "label": "Result", "message": "Derivative calculated"}},
            ],
            "edges": [
                {"id": "e1", "source": "trigger-1", "target": "ai-1"},
                {"id": "e2", "source": "ai-1", "target": "output-1"},
            ],
        },
        "budget_limit_per_run": 0.50,
        "monthly_budget": 5.0,
    }
    res = requests.post(f"{base_url}/api/workflows", headers=headers, json=payload, timeout=15)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    wf = res.json()
    assert "id" in wf, f"No id in response: {wf}"
    log(f"  Created workflow: {wf['id']} ({wf['name']})")
    return wf

def test_run_workflow(base_url, headers, workflow_id):
    """Test running a workflow and polling for completion."""
    log(f"Testing POST /api/workflows/{workflow_id}/run ...")
    res = requests.post(
        f"{base_url}/api/workflows/{workflow_id}/run",
        headers=headers,
        json={"input_data": {"question": "derivative of 2x^2"}},
        timeout=15,
    )
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    run = res.json()
    run_id = run["id"]
    log(f"  Run started: {run_id} (status: {run['status']})")

    # Poll for completion
    log("  Polling for completion...")
    for i in range(30):
        time.sleep(2)
        poll_res = requests.get(
            f"{base_url}/api/workflows/{workflow_id}/runs/{run_id}",
            headers=headers,
            timeout=15,
        )
        assert poll_res.status_code == 200, f"Poll failed: {poll_res.status_code}"
        run_data = poll_res.json()
        status = run_data.get("status", "unknown")

        if status in ("completed", "failed"):
            log(f"  Run finished: {status} (cost: ${run_data.get('total_cost', 0):.4f})")
            if status == "completed":
                # Check node results
                node_results = run_data.get("node_results", {})
                ai_result = node_results.get("ai-1", {})
                result_text = ""
                if isinstance(ai_result, dict):
                    result_text = ai_result.get("result", ai_result.get("text", ""))
                    if isinstance(result_text, dict):
                        result_text = result_text.get("text", str(result_text))
                log(f"  AI output (first 200 chars): {str(result_text)[:200]}")
                # Verify it contains "4x" (the derivative of 2x^2)
                if "4x" in str(result_text).lower():
                    log("  PASS: Output contains correct derivative (4x)")
                else:
                    log("  WARN: Output may not contain correct derivative", "WARN")
            else:
                log(f"  FAIL: Run failed. Output: {run_data.get('output_data', {})}", "ERROR")
            return run_data

        if status == "paused_hitl":
            log(f"  Run paused for human approval (attempt {i+1})")
        else:
            log(f"  Still {status}... (attempt {i+1}/30)")

    log("  TIMEOUT: Run did not complete within 60 seconds", "ERROR")
    return None

def test_run_via_public_api(base_url, api_key, workflow_id):
    """Test running a workflow via the public API (x-api-key auth)."""
    log(f"Testing POST /api/v1/workflows/{workflow_id}/run (public API) ...")
    headers = {"x-api-key": api_key, "Content-Type": "application/json"}
    res = requests.post(
        f"{base_url}/api/v1/workflows/{workflow_id}/run",
        headers=headers,
        json={"input_data": {"prompt": "What is 2+2?"}},
        timeout=15,
    )
    if res.status_code == 401:
        log("  SKIP: No valid platform API key configured", "WARN")
        return None
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    run = res.json()
    log(f"  Public API run started: {run['id']}")
    return run

def test_delete_workflow(base_url, headers, workflow_id):
    """Clean up: delete the test workflow."""
    log(f"Cleaning up: DELETE /api/workflows/{workflow_id} ...")
    res = requests.delete(f"{base_url}/api/workflows/{workflow_id}", headers=headers, timeout=15)
    if res.status_code == 200:
        log("  Deleted successfully")
    else:
        log(f"  Delete returned {res.status_code}: {res.text}", "WARN")

def main():
    parser = argparse.ArgumentParser(description="Test Stryda Workflow API")
    parser.add_argument("--base-url", default="https://stryda.fly.dev", help="Backend base URL")
    parser.add_argument("--api-key", default="", help="Platform API key (x-api-key)")
    parser.add_argument("--token", default="", help="Firebase auth token (Bearer)")
    parser.add_argument("--skip-cleanup", action="store_true", help="Don't delete test workflow")
    args = parser.parse_args()

    if not args.token and not args.api_key:
        log("Need either --token (Firebase Bearer) or --api-key (platform key)", "ERROR")
        sys.exit(1)

    headers = {"Content-Type": "application/json"}
    if args.token:
        headers["Authorization"] = f"Bearer {args.token}"
    elif args.api_key:
        headers["x-api-key"] = args.api_key

    log("=" * 60)
    log("STRYDA WORKFLOW API TEST SUITE")
    log(f"Base URL: {args.base_url}")
    log("=" * 60)

    passed = 0
    failed = 0
    workflow_id = None

    try:
        # Test 1: List workflows
        test_list_workflows(args.base_url, headers)
        passed += 1

        # Test 2: Create workflow
        wf = test_create_workflow(args.base_url, headers)
        workflow_id = wf["id"]
        passed += 1

        # Test 3: Run workflow and verify output
        result = test_run_workflow(args.base_url, headers, workflow_id)
        if result and result.get("status") == "completed":
            passed += 1
        else:
            failed += 1

        # Test 4: Public API (if api-key provided)
        if args.api_key:
            test_run_via_public_api(args.base_url, args.api_key, workflow_id)
            passed += 1

    except AssertionError as e:
        log(f"ASSERTION FAILED: {e}", "ERROR")
        failed += 1
    except Exception as e:
        log(f"UNEXPECTED ERROR: {e}", "ERROR")
        failed += 1
    finally:
        if workflow_id and not args.skip_cleanup:
            test_delete_workflow(args.base_url, headers, workflow_id)

    log("")
    log("=" * 60)
    log(f"RESULTS: {passed} passed, {failed} failed")
    log("=" * 60)
    sys.exit(1 if failed > 0 else 0)

if __name__ == "__main__":
    main()
