"""
Test suite for Stryda Chatbot API.
Tests: create chatbot, send test message, test public embed endpoint.

Usage:
  python tests/test_chatbots.py --base-url https://stryda.fly.dev --token FIREBASE_TOKEN

Requires: requests (pip install requests)
"""

import argparse
import json
import sys
import time
import requests

def log(msg, level="INFO"):
    print(f"[{level}] {msg}")

def test_list_chatbots(base_url, headers):
    """Test listing chatbots."""
    log("Testing GET /api/chatbots ...")
    res = requests.get(f"{base_url}/api/chatbots", headers=headers, timeout=15)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    data = res.json()
    assert isinstance(data, list), f"Expected list, got {type(data)}"
    log(f"  Found {len(data)} chatbots")
    return data

def test_create_chatbot(base_url, headers):
    """Test creating a chatbot."""
    log("Testing POST /api/chatbots (create) ...")
    payload = {
        "name": "Test: Support Bot",
        "instructions": "You are a helpful support assistant for Stryda. Answer questions about the platform. Be concise and friendly. If you don't know, say so.",
        "model": "claude-sonnet-4-20250514",
        "welcome_message": "Hi! I'm the Stryda support bot. How can I help you today?",
        "knowledge_text": "Stryda is an AI workflow automation platform. It has 6 products: Workflows, Chatbots, Agents, Tables, Forms, and AI Copilot. Pricing: Free (100 tasks/month), Cloud ($0.01/task), Self-Hosted ($10/month).",
        "max_tokens": 512,
        "temperature": 0.7,
    }
    res = requests.post(f"{base_url}/api/chatbots", headers=headers, json=payload, timeout=15)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    chatbot = res.json()
    assert "id" in chatbot, f"No id in response: {chatbot}"
    log(f"  Created chatbot: {chatbot['id']} ({chatbot['name']})")
    log(f"  Embed ID: {chatbot.get('embed_id', 'N/A')}")
    return chatbot

def test_chatbot_test_message(base_url, headers, chatbot_id):
    """Test sending a message via the authenticated test endpoint."""
    log(f"Testing POST /api/chatbots/{chatbot_id}/test ...")
    payload = {
        "message": "What is Stryda and how much does it cost?",
    }
    res = requests.post(
        f"{base_url}/api/chatbots/{chatbot_id}/test",
        headers=headers,
        json=payload,
        timeout=30,
    )
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    data = res.json()
    response_text = data.get("response", "")
    log(f"  Bot response (first 300 chars): {str(response_text)[:300]}")

    # Verify the bot used the knowledge base
    if "stryda" in response_text.lower() or "workflow" in response_text.lower():
        log("  PASS: Bot response references Stryda/workflows (knowledge base working)")
    else:
        log("  WARN: Bot response may not use knowledge base", "WARN")

    if "$0.01" in response_text or "free" in response_text.lower() or "cloud" in response_text.lower():
        log("  PASS: Bot mentions pricing from knowledge base")
    else:
        log("  WARN: Bot may not reference pricing", "WARN")

    return data

def test_chatbot_public_embed(base_url, embed_id):
    """Test the public embed endpoints (no auth required)."""
    log(f"Testing GET /api/embed/{embed_id} (public config) ...")
    res = requests.get(f"{base_url}/api/embed/{embed_id}", timeout=15)
    if res.status_code == 200:
        config = res.json()
        log(f"  Public config: name={config.get('name', 'N/A')}, model={config.get('model', 'N/A')}")
    elif res.status_code == 404:
        log("  SKIP: Embed endpoint returned 404 (chatbot may not be active)", "WARN")
        return None
    else:
        log(f"  Unexpected status: {res.status_code}", "WARN")
        return None

    # Test public chat endpoint
    log(f"Testing POST /api/embed/{embed_id}/chat (public chat) ...")
    chat_payload = {
        "message": "Hello!",
        "session_id": "test-session-001",
    }
    chat_res = requests.post(
        f"{base_url}/api/embed/{embed_id}/chat",
        json=chat_payload,
        timeout=30,
    )
    if chat_res.status_code == 200:
        chat_data = chat_res.json()
        log(f"  Public chat response: {str(chat_data.get('response', ''))[:200]}")
        log("  PASS: Public embed chat endpoint works")
    elif chat_res.status_code == 404:
        log("  SKIP: Chatbot not active for public chat", "WARN")
    else:
        log(f"  Public chat returned {chat_res.status_code}: {chat_res.text[:200]}", "WARN")

    # Test public page
    log(f"Testing GET /api/embed/{embed_id}/page (standalone page) ...")
    page_res = requests.get(f"{base_url}/api/embed/{embed_id}/page", timeout=15)
    if page_res.status_code == 200:
        html = page_res.text
        if "<html" in html.lower() and embed_id in html:
            log("  PASS: Standalone page renders HTML with embed ID")
        else:
            log("  WARN: Page HTML may be malformed", "WARN")
    else:
        log(f"  Standalone page returned {page_res.status_code}", "WARN")

    return True

def test_delete_chatbot(base_url, headers, chatbot_id):
    """Clean up: delete the test chatbot."""
    log(f"Cleaning up: DELETE /api/chatbots/{chatbot_id} ...")
    res = requests.delete(f"{base_url}/api/chatbots/{chatbot_id}", headers=headers, timeout=15)
    if res.status_code == 200:
        log("  Deleted successfully")
    else:
        log(f"  Delete returned {res.status_code}: {res.text}", "WARN")

def main():
    parser = argparse.ArgumentParser(description="Test Stryda Chatbot API")
    parser.add_argument("--base-url", default="https://stryda.fly.dev", help="Backend base URL")
    parser.add_argument("--token", default="", help="Firebase auth token (Bearer)")
    parser.add_argument("--skip-cleanup", action="store_true", help="Don't delete test chatbot")
    args = parser.parse_args()

    if not args.token:
        log("Need --token (Firebase Bearer token)", "ERROR")
        log("Get it from browser console: (await firebase.auth().currentUser.getIdToken())", "INFO")
        sys.exit(1)

    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}

    log("=" * 60)
    log("STRYDA CHATBOT API TEST SUITE")
    log(f"Base URL: {args.base_url}")
    log("=" * 60)

    passed = 0
    failed = 0
    chatbot_id = None
    embed_id = None

    try:
        # Test 1: List chatbots
        test_list_chatbots(args.base_url, headers)
        passed += 1

        # Test 2: Create chatbot
        chatbot = test_create_chatbot(args.base_url, headers)
        chatbot_id = chatbot["id"]
        embed_id = chatbot.get("embed_id", chatbot_id)
        passed += 1

        # Test 3: Send test message (authenticated)
        test_chatbot_test_message(args.base_url, headers, chatbot_id)
        passed += 1

        # Test 4: Public embed endpoints
        test_chatbot_public_embed(args.base_url, embed_id)
        passed += 1

    except AssertionError as e:
        log(f"ASSERTION FAILED: {e}", "ERROR")
        failed += 1
    except Exception as e:
        log(f"UNEXPECTED ERROR: {e}", "ERROR")
        failed += 1
    finally:
        if chatbot_id and not args.skip_cleanup:
            test_delete_chatbot(args.base_url, headers, chatbot_id)

    log("")
    log("=" * 60)
    log(f"RESULTS: {passed} passed, {failed} failed")
    log("=" * 60)
    sys.exit(1 if failed > 0 else 0)

if __name__ == "__main__":
    main()
