#!/usr/bin/env python3
"""
Demo 3: Research Agent CLI
============================
Creates a Stryda agent that researches a topic and returns a structured report.
Shows real-time step-by-step progress as the agent thinks and acts.

Usage:
  python3 demos/research_agent.py --token $(python3 tests/get_token.py)
  python3 demos/research_agent.py --token TOKEN --topic "quantum computing applications"
"""

import argparse
import json
import sys
import time
import requests

BASE = "https://stryda.fly.dev"


def create_research_agent(headers):
    """Create a research agent."""
    payload = {
        "name": "Research Assistant",
        "goal": "Research a given topic and produce a structured analysis",
        "instructions": """You are a thorough research analyst. When given a topic:

1. Think about what aspects to cover
2. If you have web_browse.fetch available, fetch relevant URLs for real data
3. Synthesize your knowledge into a structured report

Your final answer should be a structured report with:
- OVERVIEW: 2-3 sentence summary
- KEY POINTS: 3-5 bullet points with the most important facts
- ANALYSIS: Your analytical take on the topic (2-3 paragraphs)
- CONCLUSION: 1-2 sentence takeaway

Be factual and cite specific details where possible.""",
        "model": "claude-sonnet-4-20250514",
        "allowed_integrations": ["web_browse"],
        "allowed_actions": ["web_browse.fetch"],
        "require_approval": False,
        "max_actions_per_run": 5,
        "max_cost_per_run": 0.50,
    }
    res = requests.post(f"{BASE}/api/agents", headers=headers, json=payload, timeout=15)
    res.raise_for_status()
    return res.json()


def run_agent(headers, agent_id, topic):
    """Run the agent and show real-time progress."""
    res = requests.post(
        f"{BASE}/api/agents/{agent_id}/run",
        headers=headers,
        json={"input_data": {"task": f"Research and analyze: {topic}"}},
        timeout=15,
    )
    res.raise_for_status()
    run = res.json()
    run_id = run["id"]

    print(f"\n  Run ID: {run_id}")
    print("  Agent is thinking...\n")

    seen_steps = 0
    for i in range(60):
        time.sleep(3)
        poll = requests.get(
            f"{BASE}/api/agents/{agent_id}/runs/{run_id}",
            headers=headers,
            timeout=15,
        )
        if poll.status_code != 200:
            continue

        data = poll.json()
        steps = data.get("steps", [])
        status = data.get("status", "running")

        # Show new steps as they appear
        for j in range(seen_steps, len(steps)):
            step = steps[j]
            step_num = step.get("step", j + 1)
            thought = step.get("thought", "")
            action = step.get("action", "")
            final = step.get("final_answer", "")
            error = step.get("error", "")

            if thought:
                print(f"  Step {step_num} | Thinking: {thought[:120]}")
            if action:
                action_input = step.get("action_input", {})
                print(f"         | Action: {action}")
                if action_input:
                    print(f"         | Input: {json.dumps(action_input)[:100]}")
            if step.get("observation"):
                obs = str(step["observation"])
                print(f"         | Result: {obs[:120]}{'...' if len(obs) > 120 else ''}")
            if final:
                print(f"         | Final Answer!")
            if error:
                print(f"         | Error: {error}")
            print()

        seen_steps = len(steps)

        if status in ("completed", "failed"):
            return data

        if i > 0 and i % 10 == 0:
            elapsed = i * 3
            print(f"  ... still working ({elapsed}s, {len(steps)} steps so far)")

    print("  Agent timed out after 180s")
    return data


def main():
    parser = argparse.ArgumentParser(description="Research Agent Demo")
    parser.add_argument("--token", required=True, help="Firebase auth token")
    parser.add_argument("--topic", default="How AI agents are changing software development in 2026", help="Research topic")
    parser.add_argument("--base-url", default="https://stryda.fly.dev")
    args = parser.parse_args()

    global BASE
    BASE = args.base_url
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}

    print("=" * 70)
    print("STRYDA DEMO: RESEARCH AGENT")
    print("=" * 70)
    print(f"\nTopic: {args.topic}")

    # Create agent
    print("\n[1/3] Creating research agent...")
    agent = create_research_agent(headers)
    agent_id = agent["id"]
    print(f"  Agent: {agent_id} ({agent['name']})")

    # Run
    print(f"\n[2/3] Running research on: \"{args.topic}\"")
    result = run_agent(headers, agent_id, args.topic)

    if not result:
        print("No result returned")
        requests.delete(f"{BASE}/api/agents/{agent_id}", headers=headers)
        sys.exit(1)

    # Display final report
    print("\n[3/3] Results")
    print("=" * 70)

    status = result.get("status", "unknown")
    output = result.get("output", {})
    steps = result.get("steps", [])

    # Extract the final answer
    report = ""
    if isinstance(output, dict) and output.get("final_answer"):
        report = output["final_answer"]
    else:
        for step in reversed(steps):
            if isinstance(step, dict) and "final_answer" in step:
                report = step["final_answer"]
                break

    if report:
        print(f"\nRESEARCH REPORT")
        print("-" * 70)
        print(report)
    else:
        print(f"\nAgent finished with status: {status}")
        if steps:
            print(f"Last step: {json.dumps(steps[-1], indent=2)[:500]}")

    print("\n" + "-" * 70)
    print(f"Status: {status}")
    print(f"Steps: {len(steps)}")
    print(f"Tokens: {result.get('total_tokens', 0)}")
    print(f"Cost: ${result.get('total_cost', 0):.4f}")
    print("=" * 70)

    # Cleanup
    requests.delete(f"{BASE}/api/agents/{agent_id}", headers=headers)
    print("\nAgent cleaned up. Done!")


if __name__ == "__main__":
    main()
