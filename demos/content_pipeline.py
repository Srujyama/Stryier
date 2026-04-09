#!/usr/bin/env python3
"""
Demo 1: AI Content Pipeline
============================
Uses a Stryda workflow to generate a structured blog post from a topic.

The workflow has 3 AI steps:
  1. Research & outline the topic
  2. Write the full article
  3. Generate a tweet-sized summary

Usage:
  python3 demos/content_pipeline.py --token $(python3 tests/get_token.py)
  python3 demos/content_pipeline.py --token TOKEN --topic "AI in healthcare"
"""

import argparse
import json
import sys
import time
import requests

BASE = "https://stryda.fly.dev"

def create_content_workflow(headers):
    """Create a 3-step content generation workflow."""
    payload = {
        "name": "Content Pipeline Demo",
        "description": "Generates a structured blog post with outline, article, and social summary",
        "canvas_data": {
            "nodes": [
                {
                    "id": "trigger", "type": "custom",
                    "position": {"x": 250, "y": 50},
                    "data": {
                        "type": "trigger",
                        "label": "Topic Input",
                        "description": "Receives the blog topic"
                    }
                },
                {
                    "id": "outline", "type": "custom",
                    "position": {"x": 250, "y": 200},
                    "data": {
                        "type": "ai_action",
                        "label": "Create Outline",
                        "prompt": "Create a detailed blog post outline for: {{input.topic}}\n\nInclude:\n- A compelling title\n- 4-5 main sections with bullet points\n- Key takeaways\n\nFormat as structured text.",
                        "model": "claude-sonnet-4-20250514",
                        "systemPrompt": "You are a content strategist who creates clear, engaging blog outlines.",
                        "maxTokens": 1024
                    }
                },
                {
                    "id": "article", "type": "custom",
                    "position": {"x": 250, "y": 400},
                    "data": {
                        "type": "ai_action",
                        "label": "Write Article",
                        "prompt": "Using this outline, write a complete blog post (600-800 words). Make it informative, engaging, and well-structured with headers.\n\nOutline:\n{{outline.text}}",
                        "model": "claude-sonnet-4-20250514",
                        "systemPrompt": "You are a professional content writer. Write clear, engaging blog posts with a conversational tone.",
                        "maxTokens": 2048
                    }
                },
                {
                    "id": "social", "type": "custom",
                    "position": {"x": 250, "y": 600},
                    "data": {
                        "type": "ai_action",
                        "label": "Social Summary",
                        "prompt": "Write a tweet-length summary (under 280 characters) of this article that would make people want to read it:\n\n{{article.text}}",
                        "model": "claude-sonnet-4-20250514",
                        "systemPrompt": "You write viral tweets. Be concise and punchy.",
                        "maxTokens": 100
                    }
                },
                {
                    "id": "output", "type": "custom",
                    "position": {"x": 250, "y": 780},
                    "data": {
                        "type": "output",
                        "label": "Done",
                        "message": "Content pipeline complete"
                    }
                },
            ],
            "edges": [
                {"id": "e1", "source": "trigger", "target": "outline"},
                {"id": "e2", "source": "outline", "target": "article"},
                {"id": "e3", "source": "article", "target": "social"},
                {"id": "e4", "source": "social", "target": "output"},
            ],
        },
        "budget_limit_per_run": 1.00,
        "monthly_budget": 10.0,
    }
    res = requests.post(f"{BASE}/api/workflows", headers=headers, json=payload, timeout=15)
    res.raise_for_status()
    return res.json()


def run_pipeline(headers, workflow_id, topic):
    """Run the content pipeline and poll for results."""
    res = requests.post(
        f"{BASE}/api/workflows/{workflow_id}/run",
        headers=headers,
        json={"input_data": {"topic": topic}},
        timeout=15,
    )
    res.raise_for_status()
    run = res.json()
    run_id = run["id"]

    print(f"\n  Run started: {run_id}")
    print("  Processing", end="", flush=True)

    for _ in range(60):
        time.sleep(2)
        print(".", end="", flush=True)
        poll = requests.get(f"{BASE}/api/workflows/{workflow_id}/runs/{run_id}", headers=headers, timeout=15)
        if poll.status_code != 200:
            continue
        data = poll.json()
        if data["status"] in ("completed", "failed"):
            print(f" {data['status']}!")
            return data

    print(" timeout!")
    return None


def extract_text(node_result):
    """Extract text from a node result (handles dict or string)."""
    if isinstance(node_result, dict):
        r = node_result.get("result", node_result.get("text", ""))
        if isinstance(r, dict):
            return r.get("text", str(r))
        return str(r)
    return str(node_result)


def main():
    parser = argparse.ArgumentParser(description="AI Content Pipeline Demo")
    parser.add_argument("--token", required=True, help="Firebase auth token")
    parser.add_argument("--topic", default="The future of AI agents in business automation", help="Blog topic")
    parser.add_argument("--base-url", default="https://stryda.fly.dev")
    args = parser.parse_args()

    global BASE
    BASE = args.base_url
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}

    print("=" * 70)
    print("STRYDA DEMO: AI CONTENT PIPELINE")
    print("=" * 70)
    print(f"\nTopic: {args.topic}")

    # Step 1: Create workflow
    print("\n[1/3] Creating content pipeline workflow...")
    wf = create_content_workflow(headers)
    wf_id = wf["id"]
    print(f"  Workflow created: {wf_id}")

    # Step 2: Run it
    print(f"\n[2/3] Running pipeline for: \"{args.topic}\"")
    result = run_pipeline(headers, wf_id, args.topic)

    if not result or result["status"] != "completed":
        print(f"\nPipeline failed: {result}")
        requests.delete(f"{BASE}/api/workflows/{wf_id}", headers=headers)
        sys.exit(1)

    # Step 3: Display results
    nr = result.get("node_results", {})

    print("\n" + "=" * 70)
    print("OUTLINE")
    print("=" * 70)
    print(extract_text(nr.get("outline", {})))

    print("\n" + "=" * 70)
    print("ARTICLE")
    print("=" * 70)
    print(extract_text(nr.get("article", {})))

    print("\n" + "=" * 70)
    print("TWEET")
    print("=" * 70)
    print(extract_text(nr.get("social", {})))

    print("\n" + "=" * 70)
    print(f"Total cost: ${result.get('total_cost', 0):.4f}")
    print(f"Total tokens: {result.get('total_input_tokens', 0) + result.get('total_output_tokens', 0)}")
    print("=" * 70)

    # Cleanup
    requests.delete(f"{BASE}/api/workflows/{wf_id}", headers=headers)
    print("\nWorkflow cleaned up. Done!")


if __name__ == "__main__":
    main()
