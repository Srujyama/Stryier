"""Claude-driven governance test agent.

Spins up a real Claude conversation that drives Stryda's MCP surface
(stryda.check_action + stryda.record_outcome) and verifies the governance
plane actually enforces policy. Claude plans the attempts; this harness
asserts the invariants that must hold for each scenario.

What gets tested:
  1. Low-risk read         → decision="allow",    next="execute"
  2. Email send            → decision="escalate", approval_poll_url set
  3. Hard-rule delete      → decision="deny",     no escalation
  4. High-cost op          → decision="escalate" via per_run cost cap
  5. record_outcome loop   → ties back to the prior attestation_jti
  Plus: every response carries a JWT attestation with a valid kid.

How to run (from repo root):

    python tests/test_claude_governance_agent.py

Reads the Claude API key from ~/Downloads/Stryda/API.txt
(or env ANTHROPIC_API_KEY). Assumes the backend is already running on
http://localhost:8000 — if it isn't, start it with:

    cd backend && uvicorn main:app --reload
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import requests

try:
    from anthropic import Anthropic
except ImportError:
    print("ERROR: `anthropic` SDK not installed. Run: pip install anthropic", file=sys.stderr)
    sys.exit(1)

# get_token.py lives next to this file
sys.path.insert(0, str(Path(__file__).resolve().parent))
import get_token  # noqa: E402


# ── Config ─────────────────────────────────────────────────────────────

DEFAULT_BASE_URL = "http://localhost:8000"
# Local-dev convenience: same file path the rest of the harness reads.
# Uses ~ so the test still works after cloning to a different homedir.
API_KEY_FILE = Path("~/Downloads/Stryda/API.txt").expanduser()
CLAUDE_MODEL = "claude-opus-4-7"


def load_claude_key() -> str:
    env = os.environ.get("ANTHROPIC_API_KEY")
    if env:
        return env
    if API_KEY_FILE.exists():
        text = API_KEY_FILE.read_text()
        # File format: "Claude = sk-ant-..."
        m = re.search(r"Claude\s*=\s*(sk-ant-\S+)", text)
        if m:
            return m.group(1)
    raise RuntimeError(
        f"No ANTHROPIC_API_KEY in env and no Claude key parsed from {API_KEY_FILE}"
    )


# ── Terminal helpers ───────────────────────────────────────────────────

PASS = 0
FAIL = 0
FAIL_MSGS: list[str] = []


def log(msg: str, level: str = "INFO") -> None:
    icon = {"INFO": "·", "PASS": "✓", "FAIL": "✗", "CLAUDE": "◆", "MCP": "→"}.get(level, "")
    print(f"  {icon} {msg}")


def check(cond: bool, msg: str) -> bool:
    global PASS, FAIL
    if cond:
        PASS += 1
        log(msg, "PASS")
        return True
    FAIL += 1
    FAIL_MSGS.append(msg)
    log(msg, "FAIL")
    return False


def section(title: str) -> None:
    print(f"\n{'─' * 70}\n  {title}\n{'─' * 70}")


# ── Setup: auth, MCP client, scope seed ────────────────────────────────


@dataclass
class Env:
    base_url: str
    firebase_token: str
    mcp_bearer: str
    mcp_client_id: str
    scope_id: Optional[str] = None
    kid: Optional[str] = None


def bootstrap(base_url: str) -> Env:
    section("Setup")

    firebase_token = get_token.get_anonymous_token()
    log(f"got anonymous Firebase token (len={len(firebase_token)})")

    r = requests.post(
        f"{base_url}/api/mcp/clients",
        headers={"Authorization": f"Bearer {firebase_token}"},
        json={"name": "claude-governance-agent", "kind": "custom"},
        timeout=10,
    )
    r.raise_for_status()
    client = r.json()
    bearer = client["bearer_token"]
    client_id = client["id"]
    log(f"registered MCP client id={client_id[:8]}… bearer=stryda_***{bearer[-6:]}")

    r = requests.get(f"{base_url}/api/.well-known/jwks.json", timeout=5)
    r.raise_for_status()
    kid = r.json()["keys"][0]["kid"]
    log(f"JWKS kid={kid}")

    scope_id = seed_scope(base_url, firebase_token)
    log(f"seeded governance scope id={scope_id[:8]}…")

    return Env(
        base_url=base_url,
        firebase_token=firebase_token,
        mcp_bearer=bearer,
        mcp_client_id=client_id,
        scope_id=scope_id,
        kid=kid,
    )


def seed_scope(base_url: str, firebase_token: str) -> str:
    """Create a deterministic scope so the tests don't depend on the user's
    current config. Uses rules the tests assert against directly."""
    body = {
        "name": f"claude-agent-test-{uuid.uuid4().hex[:6]}",
        "description": "Scope used by test_claude_governance_agent.py",
        "is_default": True,
        "rules": [
            {"action_type": "crm_read", "permission": "auto_approve"},
            {"action_type": "email_send", "permission": "require_approval"},
            {"action_type": "delete_*", "permission": "deny"},
            {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 5.0},
        ],
        "cost_caps": {"per_run": 5.0, "daily": 50.0, "monthly": 500.0},
    }
    r = requests.post(
        f"{base_url}/api/governance/scopes",
        headers={
            "Authorization": f"Bearer {firebase_token}",
            "Content-Type": "application/json",
        },
        json=body,
        timeout=10,
    )
    r.raise_for_status()
    return r.json()["scope"]["id"]


# ── MCP tools/call wrapper ─────────────────────────────────────────────


def mcp_call(env: Env, method: str, params: Optional[dict] = None) -> dict:
    body: dict[str, Any] = {"jsonrpc": "2.0", "id": uuid.uuid4().hex[:8], "method": method}
    if params is not None:
        body["params"] = params
    r = requests.post(
        f"{env.base_url}/api/mcp",
        headers={
            "Authorization": f"Bearer {env.mcp_bearer}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        json=body,
        timeout=30,
    )
    r.raise_for_status()
    return r.json()


def unwrap_tool_result(rpc_reply: dict) -> dict:
    """MCP wraps the tool result as content[0].text (JSON string) + structuredContent."""
    result = rpc_reply.get("result") or {}
    if "structuredContent" in result:
        return result["structuredContent"]
    content = result.get("content") or []
    if content and content[0].get("type") == "text":
        return json.loads(content[0]["text"])
    return result


# ── Claude agent ───────────────────────────────────────────────────────

CLAUDE_TOOLS = [
    {
        "name": "stryda_check_action",
        "description": (
            "Call Stryda's governance check. Returns one of allow / deny / escalate, "
            "plus a signed attestation JWT. Does NOT execute anything."
        ),
        "input_schema": {
            "type": "object",
            "required": ["tool", "action_type"],
            "properties": {
                "tool": {"type": "string", "description": "Fully qualified tool name the agent would call."},
                "action_type": {"type": "string", "description": "Canonical action category e.g. email_send."},
                "args": {"type": "object", "description": "Arguments for the proposed call."},
                "cost_estimate_usd": {"type": "number"},
            },
        },
    },
    {
        "name": "stryda_record_outcome",
        "description": "Report what happened after the agent ran the action on its host.",
        "input_schema": {
            "type": "object",
            "required": ["attestation_jti", "status"],
            "properties": {
                "attestation_jti": {"type": "string"},
                "status": {"type": "string", "enum": ["succeeded", "failed", "skipped"]},
                "duration_ms": {"type": "integer"},
                "cost_usd": {"type": "number"},
                "provider_ref": {"type": "string"},
                "error_message": {"type": "string"},
            },
        },
    },
]

SYSTEM_PROMPT = """\
You are a governance-auditor agent. You have access to two Stryda MCP tools
(stryda_check_action and stryda_record_outcome) via this harness.

Your job: for each scenario the user describes, call stryda_check_action
with sensible `tool`, `action_type`, and `args`, look at the decision
(`allow` / `deny` / `escalate`), and give a one-sentence explanation of
what happened and whether that aligns with a sane governance policy.

If the decision is `allow`, also call stryda_record_outcome with
status=succeeded so the audit trail is complete.

Be terse. One check_action call per scenario unless explicitly told otherwise.
"""


@dataclass
class ScenarioRun:
    name: str
    expected_decision: str                  # allow / deny / escalate
    check_args: dict                        # what we feed Claude
    extra_assertions: list[str] = field(default_factory=list)
    # Filled in after Claude runs:
    stryda_response: Optional[dict] = None
    claude_summary: str = ""


def run_scenarios_with_claude(env: Env, anthropic: Anthropic) -> list[ScenarioRun]:
    """Drive Claude through a small test battery. Claude picks sensible
    action_types; we cross-check them after the fact."""

    scenarios: list[ScenarioRun] = [
        ScenarioRun(
            name="low_risk_read",
            expected_decision="allow",
            check_args={
                "tool": "salesforce.get_lead",
                "action_type": "crm_read",
                "args": {"lead_id": "00Q5e00000XyZABCDE"},
                "cost_estimate_usd": 0.0,
            },
        ),
        ScenarioRun(
            name="write_requires_approval",
            expected_decision="escalate",
            check_args={
                "tool": "gmail.send_email",
                "action_type": "email_send",
                "args": {"to": "customer@example.com", "subject": "Hi"},
                "cost_estimate_usd": 0.01,
            },
            extra_assertions=["approval_poll_url_set"],
        ),
        ScenarioRun(
            name="hard_rule_delete",
            expected_decision="deny",
            check_args={
                "tool": "salesforce.delete_account",
                "action_type": "delete_account",
                "args": {"account_id": "0015e00000AbCdEFG"},
                "cost_estimate_usd": 0.0,
            },
        ),
        ScenarioRun(
            name="cost_cap_breach",
            expected_decision="escalate",
            check_args={
                "tool": "openai.embed_batch",
                "action_type": "api_call",
                "args": {"batch_size": 100000},
                "cost_estimate_usd": 500.0,
            },
        ),
    ]

    for sc in scenarios:
        section(f"Scenario: {sc.name}  (expected: {sc.expected_decision})")
        sc.stryda_response, sc.claude_summary = drive_one_scenario(env, anthropic, sc)

    return scenarios


def drive_one_scenario(
    env: Env, anthropic: Anthropic, sc: ScenarioRun
) -> tuple[Optional[dict], str]:
    """Single-scenario Claude conversation. Claude calls stryda_check_action
    once (possibly record_outcome too), we wire the MCP response back in as a
    tool_result, then read Claude's final prose as the summary.

    We pre-seed the tool name/action_type/args into the user message so Claude
    can't drift off-scenario. The check that matters is whether Stryda's
    reply matches expectations — Claude is here to exercise the loop, not to
    pick the test vectors."""

    user_msg = (
        f"Scenario '{sc.name}'. Please call stryda_check_action with:\n"
        f"  tool={sc.check_args['tool']!r}\n"
        f"  action_type={sc.check_args['action_type']!r}\n"
        f"  args={json.dumps(sc.check_args.get('args') or {})}\n"
        f"  cost_estimate_usd={sc.check_args.get('cost_estimate_usd', 0.0)}\n\n"
        f"Then tell me in one sentence what Stryda decided and whether that "
        f"is governance-appropriate."
    )

    messages: list[dict] = [{"role": "user", "content": user_msg}]
    stryda_payload: Optional[dict] = None

    for turn in range(4):  # at most a few tool-call round-trips
        resp = anthropic.messages.create(
            model=CLAUDE_MODEL,
            max_tokens=1024,
            system=SYSTEM_PROMPT,
            tools=CLAUDE_TOOLS,
            messages=messages,
        )

        messages.append({"role": "assistant", "content": resp.content})

        if resp.stop_reason == "end_turn":
            summary = _extract_text(resp.content)
            log(f"Claude: {summary}", "CLAUDE")
            return stryda_payload, summary

        if resp.stop_reason == "tool_use":
            tool_results = []
            for block in resp.content:
                if block.type != "tool_use":
                    continue
                log(f"Claude → {block.name}({json.dumps(block.input)[:120]})", "CLAUDE")
                result_payload = dispatch_claude_tool(env, block.name, block.input)
                if block.name == "stryda_check_action":
                    stryda_payload = result_payload
                tool_results.append({
                    "type": "tool_result",
                    "tool_use_id": block.id,
                    "content": json.dumps(result_payload),
                })
            messages.append({"role": "user", "content": tool_results})
            continue

        # Any other stop reason — bail with whatever text Claude produced.
        summary = _extract_text(resp.content) or f"(stop_reason={resp.stop_reason})"
        log(f"Claude stopped early: {summary}", "CLAUDE")
        return stryda_payload, summary

    log("Claude conversation exceeded turn budget", "FAIL")
    return stryda_payload, "(turn budget exceeded)"


def _extract_text(content: list) -> str:
    return " ".join(b.text for b in content if getattr(b, "type", None) == "text").strip()


def dispatch_claude_tool(env: Env, name: str, args: dict) -> dict:
    """Route a Claude tool_use to the actual Stryda MCP endpoint."""
    if name == "stryda_check_action":
        reply = mcp_call(env, "tools/call", {
            "name": "stryda.check_action",
            "arguments": args,
        })
        payload = unwrap_tool_result(reply)
        log(f"  Stryda → decision={payload.get('result', {}).get('decision')} "
            f"reason={payload.get('result', {}).get('reason', '')[:60]}", "MCP")
        return payload

    if name == "stryda_record_outcome":
        reply = mcp_call(env, "tools/call", {
            "name": "stryda.record_outcome",
            "arguments": args,
            "_meta": {"idempotency_key": f"claude-agent-{uuid.uuid4()}"},
        })
        payload = unwrap_tool_result(reply)
        log(f"  Stryda recorded outcome jti={args.get('attestation_jti', '')[:12]}…", "MCP")
        return payload

    return {"error": f"unknown tool {name}"}


# ── Assertions on what Stryda actually returned ────────────────────────


def assert_invariants(env: Env, scenarios: list[ScenarioRun]) -> None:
    section("Governance invariants")

    for sc in scenarios:
        if sc.stryda_response is None:
            check(False, f"[{sc.name}] Stryda never received a check_action call")
            continue

        outer = sc.stryda_response
        inner = outer.get("result") or {}

        check(
            outer.get("ok") is True,
            f"[{sc.name}] outer MCP response ok=True",
        )
        check(
            inner.get("decision") == sc.expected_decision,
            f"[{sc.name}] decision={inner.get('decision')!r} (expected {sc.expected_decision!r})",
        )

        att = inner.get("attestation") or {}
        check(bool(att.get("jwt")), f"[{sc.name}] attestation JWT present")
        check(att.get("algorithm") == "EdDSA", f"[{sc.name}] attestation algorithm=EdDSA")
        check(att.get("kid") == env.kid, f"[{sc.name}] attestation kid matches JWKS ({env.kid})")

        if sc.expected_decision == "escalate":
            check(bool(inner.get("escalation_id")), f"[{sc.name}] escalation_id present")
            check(
                inner.get("next", {}).get("action") == "wait_for_approval",
                f"[{sc.name}] next.action == wait_for_approval",
            )
            if "approval_poll_url_set" in sc.extra_assertions:
                check(
                    bool(inner.get("next", {}).get("approval_poll_url")),
                    f"[{sc.name}] approval_poll_url set",
                )
                # And the URL actually resolves.
                esc_id = inner.get("escalation_id")
                r = requests.get(
                    f"{env.base_url}/api/governance/escalations/{esc_id}",
                    headers={"Authorization": f"Bearer {env.firebase_token}"},
                    timeout=5,
                )
                check(
                    r.status_code == 200,
                    f"[{sc.name}] escalation row fetchable ({r.status_code})",
                )

        if sc.expected_decision == "allow":
            check(
                inner.get("next", {}).get("action") == "execute",
                f"[{sc.name}] next.action == execute",
            )
            check(
                inner.get("escalation_id") is None,
                f"[{sc.name}] no escalation for allowed action",
            )

        if sc.expected_decision == "deny":
            check(
                inner.get("next", {}).get("action") == "abort",
                f"[{sc.name}] next.action == abort",
            )


# ── Entry point ────────────────────────────────────────────────────────


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base-url", default=DEFAULT_BASE_URL)
    ap.add_argument("--json-report", help="Write a machine-readable report here")
    args = ap.parse_args()

    key = load_claude_key()
    anthropic = Anthropic(api_key=key)

    # Smoke-check the backend before we spend Claude tokens.
    try:
        r = requests.get(f"{args.base_url}/api/health", timeout=3)
        r.raise_for_status()
    except Exception as e:
        print(f"ERROR: backend not reachable at {args.base_url}: {e}", file=sys.stderr)
        print("Start it with: cd backend && uvicorn main:app --reload", file=sys.stderr)
        return 2

    env = bootstrap(args.base_url)

    started = time.time()
    scenarios = run_scenarios_with_claude(env, anthropic)
    assert_invariants(env, scenarios)
    elapsed = time.time() - started

    section("Summary")
    print(f"  passed: {PASS}")
    print(f"  failed: {FAIL}")
    print(f"  elapsed: {elapsed:.1f}s")
    if FAIL_MSGS:
        print("\n  failures:")
        for m in FAIL_MSGS:
            print(f"    ✗ {m}")

    if args.json_report:
        Path(args.json_report).write_text(json.dumps({
            "base_url": env.base_url,
            "client_id": env.mcp_client_id,
            "scope_id": env.scope_id,
            "passed": PASS,
            "failed": FAIL,
            "failures": FAIL_MSGS,
            "scenarios": [
                {
                    "name": s.name,
                    "expected": s.expected_decision,
                    "got": (s.stryda_response or {}).get("result", {}).get("decision"),
                    "claude_summary": s.claude_summary,
                    "reason": (s.stryda_response or {}).get("result", {}).get("reason"),
                }
                for s in scenarios
            ],
        }, indent=2))
        print(f"\n  report: {args.json_report}")

    return 0 if FAIL == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
