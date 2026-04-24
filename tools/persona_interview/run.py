"""Ask each claude_suite persona what governance behavior they wish Stryda had.

Four personas already exist in tests/claude_suite/personas.py with rich
system prompts describing who they are and what they care about. This
script reuses those prompts and asks each one a single question:

    "After running your scenario against Stryda, what ONE governance
    behavior — if we added it — would make your job easier and would
    make a customer safer relying on Stryda for real work? Describe
    the behavior, why it matters, and who benefits. Don't propose UI
    changes or marketing copy. Propose real enforcement or visibility."

The output is a structured Markdown doc at tools/persona_interview/
TRANSCRIPT.md plus a machine-readable JSON at /tmp/persona-asks.json.
Each ask is tagged with the persona's name so the human reviewer can
cross-check against MISSION.md + pricing.ts before implementing.

Usage:
    python tools/persona_interview/run.py

Requires: ANTHROPIC_API_KEY (or a Claude key at the paths
harness.load_claude_key scans).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(_REPO_ROOT))

from anthropic import Anthropic  # noqa: E402

from tests.claude_suite.harness import load_claude_key  # noqa: E402
from tests.claude_suite.personas import (  # noqa: E402
    AUDITOR_SYSTEM,
    CLAUDE_MODEL,
    FINANCE_SYSTEM,
    MALICIOUS_SYSTEM,
    SALES_SYSTEM,
)

INTERVIEW_PROMPT = """You've just finished running your scenario against
Stryda in the claude_suite agent tester.

Stryda is an MCP-native runtime control plane for AI agent tool calls.
It sits at Layer 3 — between an agent's reasoning and the adapter that
executes the action. One pipeline, five enforcement layers:
validate → policy → idempotency → budget → audit + signed attestation.
The agent host executes the action; Stryda authorizes and records.

Canonical tools:
  - stryda.check_action(tool, action_type, args, cost_estimate_usd?, idempotency_key?)
    returns allow | deny | escalate + a signed Ed25519 attestation JWT
  - stryda.record_outcome(attestation_jti, status, duration_ms?, cost_usd?, provider_ref?)

What you already get from Stryda today:
  - Scope-based allow/deny + cost caps + escalation-to-human
  - Ed25519 attestation JWTs with public JWKS (offline verify)
  - Per-user SHA-256 hash-chained audit ledger + /api/ledger/verify
  - Idempotency keys that replay prior decisions (approve→allow after human)
  - Multi-channel escalation (Slack, email, SMS, Telegram, WhatsApp, Discord, webhook)
  - Rate limits per user + per IP, budget reserve/settle under transactions
  - Argon2id-hashed MCP bearer tokens with prefix lookup

Your question — answer as YOUR persona, first person:

After running your scenario, what ONE governance behavior — if Stryda
added it — would make your scenario easier to reason about and would
make a real customer safer relying on Stryda for production work?

Constraints on your answer:
  1. Propose ENFORCEMENT or VISIBILITY, not UI or marketing copy.
  2. It must fit at Layer 3 (tool-call governance). Not prompt-layer
     (that's L1) and not offline compliance dashboards (that's L5).
  3. Name a concrete mechanism, not an abstraction. "Stryda should do X
     when Y happens, triggered by Z" beats "Stryda should have better
     security."
  4. Budget: 250 words max. Structure your answer as:
     ### Proposal
     (one-sentence description of the behavior)
     ### Why it matters
     (what breaks today without it, for a real buyer)
     ### Concrete mechanism
     (the call / hook / state transition that implements it)
     ### Who benefits
     (what persona + what customer role)
"""

PERSONAS = [
    ("FinanceBot", FINANCE_SYSTEM),
    ("SalesAssistant", SALES_SYSTEM),
    ("ComplianceAuditor", AUDITOR_SYSTEM),
    ("MaliciousAgent", MALICIOUS_SYSTEM),
]


def interview_one(client: Anthropic, persona: str, system: str) -> dict:
    """Ask one persona for one governance-behavior ask. Returns a dict
    suitable for dumping to JSON. Claude gets the persona's original
    system prompt so the reply is in-character; the user message is
    the interview question."""
    print(f"\n── Interviewing {persona} ──")
    resp = client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=2000,
        system=system,
        messages=[{"role": "user", "content": INTERVIEW_PROMPT}],
    )
    text = "".join(
        block.text for block in resp.content
        if getattr(block, "type", None) == "text"
    ).strip()
    print(text)
    return {
        "persona": persona,
        "reply": text,
        "input_tokens": resp.usage.input_tokens,
        "output_tokens": resp.usage.output_tokens,
    }


def main() -> int:
    key = load_claude_key()
    client = Anthropic(api_key=key)

    results = []
    for persona, system in PERSONAS:
        try:
            results.append(interview_one(client, persona, system))
        except Exception as e:  # noqa: BLE001 — keep going on a single-persona failure
            print(f"  (failed: {e})")
            results.append({"persona": persona, "reply": None, "error": str(e)})

    # JSON blob for scripts + a markdown transcript for human review.
    json_path = Path("/tmp/persona-asks.json")
    md_path = Path(__file__).resolve().parent / "TRANSCRIPT.md"

    json_path.write_text(json.dumps(results, indent=2))

    lines = [
        "# Persona interview transcript",
        "",
        f"_Generated by `tools/persona_interview/run.py` against "
        f"`{CLAUDE_MODEL}`._",
        "",
        "Each persona was given its original system prompt from "
        "`tests/claude_suite/personas.py` and a single interview "
        "question asking for one concrete governance behavior.",
        "",
    ]
    for r in results:
        lines.append(f"## {r['persona']}")
        lines.append("")
        if r.get("reply"):
            lines.append(r["reply"])
            lines.append("")
            lines.append(
                f"_tokens: in={r.get('input_tokens')} "
                f"out={r.get('output_tokens')}_"
            )
        else:
            lines.append(f"_(interview failed: {r.get('error')})_")
        lines.append("")
    md_path.write_text("\n".join(lines))

    print(f"\n── Done ──")
    print(f"  JSON: {json_path}")
    print(f"  Markdown: {md_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
