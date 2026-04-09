#!/usr/bin/env python3
"""
Demo 2: Customer Support Bot
==============================
Creates a Stryda chatbot and serves a local web app with the bot embedded.
Also demonstrates the REST API for programmatic chat.

Usage:
  pip3 install flask requests
  python3 demos/support_bot_app.py --token $(python3 tests/get_token.py)

Then open http://localhost:5050 in your browser.
"""

import argparse
import json
import sys
import time
import requests
import threading

BASE = "https://stryda.fly.dev"

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Acme Corp - Support</title>
    <style>
        * {{ margin: 0; padding: 0; box-sizing: border-box; }}
        body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8f9fa; color: #1a1a2e; }}
        .header {{ background: white; border-bottom: 1px solid #e2e8f0; padding: 16px 32px; display: flex; align-items: center; gap: 12px; }}
        .header h1 {{ font-size: 20px; font-weight: 600; }}
        .header span {{ color: #64748b; font-size: 14px; }}
        .container {{ max-width: 900px; margin: 40px auto; padding: 0 24px; }}
        .hero {{ text-align: center; padding: 60px 0; }}
        .hero h2 {{ font-size: 32px; font-weight: 700; margin-bottom: 12px; }}
        .hero p {{ color: #64748b; font-size: 16px; max-width: 500px; margin: 0 auto; }}
        .cards {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 40px; }}
        .card {{ background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }}
        .card h3 {{ font-size: 16px; font-weight: 600; margin-bottom: 8px; }}
        .card p {{ color: #64748b; font-size: 14px; line-height: 1.5; }}
        .api-section {{ background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; margin-top: 40px; }}
        .api-section h3 {{ font-size: 18px; font-weight: 600; margin-bottom: 16px; }}
        .api-section pre {{ background: #0f172a; color: #e2e8f0; padding: 16px; border-radius: 8px; overflow-x: auto; font-size: 13px; line-height: 1.6; }}
        .chat-section {{ background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; margin-top: 20px; }}
        .chat-section h3 {{ font-size: 18px; font-weight: 600; margin-bottom: 8px; }}
        .chat-section p {{ color: #64748b; font-size: 14px; margin-bottom: 16px; }}
        #chat-log {{ border: 1px solid #e2e8f0; border-radius: 8px; height: 300px; overflow-y: auto; padding: 16px; margin-bottom: 12px; background: #f8fafc; }}
        .msg {{ margin-bottom: 12px; }}
        .msg.user {{ text-align: right; }}
        .msg .bubble {{ display: inline-block; padding: 8px 14px; border-radius: 12px; font-size: 14px; max-width: 80%; text-align: left; }}
        .msg.user .bubble {{ background: #6d28d9; color: white; }}
        .msg.bot .bubble {{ background: #e2e8f0; color: #1a1a2e; }}
        .chat-input {{ display: flex; gap: 8px; }}
        .chat-input input {{ flex: 1; padding: 10px 14px; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 14px; }}
        .chat-input button {{ padding: 10px 20px; background: #6d28d9; color: white; border: none; border-radius: 8px; font-size: 14px; cursor: pointer; }}
        .chat-input button:hover {{ background: #5b21b6; }}
        .badge {{ display: inline-block; background: #f0fdf4; color: #16a34a; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600; }}
        footer {{ text-align: center; padding: 40px; color: #94a3b8; font-size: 13px; }}
    </style>
</head>
<body>
    <div class="header">
        <h1>Acme Corp</h1>
        <span>Customer Portal</span>
        <span class="badge" style="margin-left: auto;">Powered by Stryda</span>
    </div>

    <div class="container">
        <div class="hero">
            <h2>How can we help?</h2>
            <p>Get instant answers from our AI support bot, or browse our help articles below.</p>
        </div>

        <div class="cards">
            <div class="card">
                <h3>Getting Started</h3>
                <p>Learn how to set up your Acme account, configure integrations, and start automating.</p>
            </div>
            <div class="card">
                <h3>Billing & Plans</h3>
                <p>View pricing, manage your subscription, and understand usage-based billing.</p>
            </div>
            <div class="card">
                <h3>API Documentation</h3>
                <p>Explore our REST API, webhooks, and integration guides for developers.</p>
            </div>
        </div>

        <!-- Live chat with Stryda REST API -->
        <div class="chat-section">
            <h3>Chat with our Support Bot</h3>
            <p>This chat uses the Stryda Chatbot REST API. Type a message below.</p>
            <div id="chat-log">
                <div class="msg bot"><div class="bubble">{welcome}</div></div>
            </div>
            <div class="chat-input">
                <input type="text" id="msg-input" placeholder="Ask a question..." onkeydown="if(event.key==='Enter')sendMsg()">
                <button onclick="sendMsg()">Send</button>
            </div>
        </div>

        <!-- API usage example -->
        <div class="api-section">
            <h3>How this works (for developers)</h3>
            <pre>
// This chatbot is powered by the Stryda REST API.
// Embed ID: {embed_id}

// Option 1: Script tag (drop into any HTML page)
&lt;script src="https://stryda.ai/embed.js" data-chatbot-id="{embed_id}"&gt;&lt;/script&gt;

// Option 2: REST API (what this demo uses)
fetch("{base}/api/embed/{embed_id}/chat", {{
  method: "POST",
  headers: {{ "Content-Type": "application/json" }},
  body: JSON.stringify({{
    message: "How do I reset my password?",
    session_id: "user-123"
  }})
}})
.then(r => r.json())
.then(data => console.log(data.response));
            </pre>
        </div>
    </div>

    <footer>
        Built with Stryda &mdash; AI workflow automation platform
    </footer>

    <script>
    const EMBED_ID = "{embed_id}";
    const BASE = "{base}";
    const SESSION = "demo-" + Math.random().toString(36).slice(2, 10);

    async function sendMsg() {{
        const input = document.getElementById("msg-input");
        const msg = input.value.trim();
        if (!msg) return;
        input.value = "";

        // Show user message
        const log = document.getElementById("chat-log");
        log.innerHTML += `<div class="msg user"><div class="bubble">${{msg}}</div></div>`;
        log.innerHTML += `<div class="msg bot" id="typing"><div class="bubble" style="color:#94a3b8">Thinking...</div></div>`;
        log.scrollTop = log.scrollHeight;

        try {{
            const res = await fetch(`${{BASE}}/api/embed/${{EMBED_ID}}/chat`, {{
                method: "POST",
                headers: {{ "Content-Type": "application/json" }},
                body: JSON.stringify({{ message: msg, session_id: SESSION }})
            }});
            const data = await res.json();
            document.getElementById("typing").remove();
            log.innerHTML += `<div class="msg bot"><div class="bubble">${{data.response || "Sorry, I couldn't process that."}}</div></div>`;
        }} catch (e) {{
            document.getElementById("typing").remove();
            log.innerHTML += `<div class="msg bot"><div class="bubble" style="color:#ef4444">Error: ${{e.message}}</div></div>`;
        }}
        log.scrollTop = log.scrollHeight;
    }}
    </script>
</body>
</html>"""


def create_chatbot(headers):
    """Create a support chatbot with knowledge base."""
    payload = {
        "name": "Acme Support Bot",
        "instructions": "You are the Acme Corp support bot. Answer customer questions about the product, billing, and account management. Be friendly, concise, and helpful. If you don't know something, suggest contacting support@acme.com.",
        "model": "claude-sonnet-4-20250514",
        "welcome_message": "Hi! I'm the Acme support bot. I can help with account setup, billing questions, and troubleshooting. What can I help you with?",
        "knowledge_text": """Acme Corp Product Knowledge Base:

PRICING:
- Free plan: 100 tasks/month, 5 projects
- Pro plan: $29/month, unlimited tasks, priority support
- Enterprise: Custom pricing, SSO, dedicated account manager

FEATURES:
- Project management with Kanban boards
- Time tracking and reporting
- Team collaboration with real-time chat
- API access for custom integrations
- Mobile apps for iOS and Android

COMMON ISSUES:
- Password reset: Go to Settings > Security > Reset Password
- Two-factor auth: Settings > Security > Enable 2FA
- Billing: Settings > Billing > Manage Subscription
- API keys: Settings > Developer > API Keys
- Data export: Settings > Account > Export Data (CSV or JSON)

SUPPORT:
- Email: support@acme.com
- Hours: Mon-Fri 9am-6pm EST
- Pro/Enterprise: Priority support with 2hr response SLA""",
        "max_tokens": 512,
        "temperature": 0.7,
        "is_active": True,
    }
    res = requests.post(f"{BASE}/api/chatbots", headers=headers, json=payload, timeout=15)
    res.raise_for_status()
    return res.json()


def main():
    parser = argparse.ArgumentParser(description="Support Bot Demo")
    parser.add_argument("--token", required=True, help="Firebase auth token")
    parser.add_argument("--port", type=int, default=5050, help="Local server port")
    parser.add_argument("--base-url", default="https://stryda.fly.dev")
    args = parser.parse_args()

    global BASE
    BASE = args.base_url
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {args.token}"}

    print("=" * 60)
    print("STRYDA DEMO: CUSTOMER SUPPORT BOT")
    print("=" * 60)

    # Create chatbot
    print("\n[1/2] Creating support chatbot...")
    cb = create_chatbot(headers)
    embed_id = cb.get("embed_id", cb["id"])
    print(f"  Chatbot: {cb['id']}")
    print(f"  Embed ID: {embed_id}")

    # Quick test
    print("\n[2/2] Testing chatbot...")
    test_res = requests.post(
        f"{BASE}/api/chatbots/{cb['id']}/test",
        headers=headers,
        json={"message": "What are your pricing plans?"},
        timeout=30,
    )
    if test_res.status_code == 200:
        print(f"  Bot says: {test_res.json().get('response', '')[:100]}...")
    else:
        print(f"  Test failed: {test_res.status_code}")

    # Serve web app
    print(f"\n  Starting web server on http://localhost:{args.port}")
    print(f"  Press Ctrl+C to stop\n")

    try:
        from flask import Flask
        app = Flask(__name__)

        @app.route("/")
        def index():
            html = HTML_TEMPLATE.format(
                embed_id=embed_id,
                base=BASE,
                welcome=cb.get("welcome_message", "Hello!"),
            )
            return html

        app.run(port=args.port, debug=False)
    except ImportError:
        print("Flask not installed. Install with: pip3 install flask")
        print(f"\nAlternatively, open this URL directly:")
        print(f"  {BASE}/api/embed/{embed_id}/page")
    except KeyboardInterrupt:
        pass
    finally:
        # Cleanup
        print("\n\nCleaning up chatbot...")
        requests.delete(f"{BASE}/api/chatbots/{cb['id']}", headers=headers)
        print("Done!")


if __name__ == "__main__":
    main()
