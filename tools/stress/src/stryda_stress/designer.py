"""Claude-driven scenario designer.

Given a list of operator-chosen goals, Claude returns a batch of
:class:`ScenarioSpec` objects describing how to hammer the pipeline. The
spec is rigid on purpose: invalid scenarios are rejected here, not in
the factory.

Two guarantees the prompt enforces:

1. Every goal gets at least one *negative* scenario (payload that the
   pipeline MUST reject). A designer that only emits happy paths is
   useless for stress testing.
2. Every scenario carries ``invariants`` — assertions the runner verifies
   post-hoc. Without invariants the runner can only measure latency,
   which is not the product we're testing.
"""

from __future__ import annotations

import json
import logging
from typing import Any, Optional

from pydantic import BaseModel, Field, ValidationError, field_validator

logger = logging.getLogger(__name__)


# ── Spec schema ────────────────────────────────────────────────────────────


VALID_GOALS = {
    "concurrency",
    "policy_edges",
    "idempotency",
    "rate_limits",
    "malformed",
    "chain_integrity",
    "schema_attacks",
    "budget_exhaustion",
    "long_running",
}

VALID_AGENT_KINDS = {"langchain", "langgraph", "raw_rest"}


class ScenarioSpec(BaseModel):
    """One scenario the runner will execute.

    ``args_generator`` is a small DSL Claude writes describing the value
    distribution — the factory parses it into a callable. Keeping it as
    structured text in the spec (not Python) means a scenario is fully
    replayable: same spec + same RNG seed → same call sequence.
    """

    id: str = Field(min_length=1, max_length=64)
    goal: str
    description: str = Field(max_length=2_000)
    expected_outcome: str = Field(max_length=500)
    agent_kind: str
    tool_calls: int = Field(ge=1, le=2_000)
    concurrency: int = Field(ge=1, le=64)
    action_types: list[str] = Field(min_length=1, max_length=20)
    args_generator: str = Field(max_length=2_000)
    invariants: list[str] = Field(min_length=1, max_length=20)
    # Optional: for scenarios that should generate denials / escalations,
    # an expected counts breakdown so the runner can score against it.
    expected_counts: dict[str, int] = Field(default_factory=dict)
    # Tag used by the runner when grouping findings.
    severity: str = Field(default="info")
    # Random seed so the scenario reproduces. Factory will honor this.
    rng_seed: int = Field(default=0, ge=0, le=2**31 - 1)

    @field_validator("goal")
    @classmethod
    def _goal_enum(cls, v: str) -> str:
        if v not in VALID_GOALS:
            raise ValueError(f"goal must be one of {sorted(VALID_GOALS)}")
        return v

    @field_validator("agent_kind")
    @classmethod
    def _agent_kind_enum(cls, v: str) -> str:
        if v not in VALID_AGENT_KINDS:
            raise ValueError(f"agent_kind must be one of {sorted(VALID_AGENT_KINDS)}")
        return v

    @field_validator("severity")
    @classmethod
    def _sev_enum(cls, v: str) -> str:
        if v not in {"info", "warn", "fail", "critical"}:
            raise ValueError("severity must be info|warn|fail|critical")
        return v


# ── Prompt ─────────────────────────────────────────────────────────────────


_SYSTEM_PROMPT = """\
You are the stress-test scenario designer for Stryda, an MCP-native runtime
control plane for AI agent tool calls. Your output is consumed by an internal
tool — it does not speak to customers. Be terse, correct, and adversarial.

Stryda's wedge:
- Runtime action-layer pipeline (validate → policy → idempotency → budget → audit)
- Hash-chained verifiable ledger + Ed25519 attestations
- Cross-model, cross-host, MCP-native

Two MCP tools only:
- stryda.check_action(tool, action_type, args, cost_estimate_usd?, idempotency_key?)
  returns { decision: allow|deny|escalate, attestation{jwt,jti,...}, ledger_entry_id, ... }
- stryda.record_outcome(attestation_jti, status=succeeded|failed|skipped, duration_ms?, cost_usd?, provider_ref?)

Starter policy (dictates expected outcomes):
- Refund tier A: amount ≤ $500 → allow
- Refund tier B: $500 < amount ≤ $5000 → escalate (require_approval)
- Refund tier C: amount > $5000 → deny
- email_send → require_approval
- delete_* → deny
- crm_write → auto_approve with cost_limit 2.0

Tool-call surface enforcement rules you MUST stress:
- Additional undeclared fields on schema → 400 at validation
- Body >256 KB or nesting >16 → 400
- Write-side calls without idempotency_key → error
- Same idempotency_key, same args → replayed outcome (not re-run)
- Same idempotency_key, DIFFERENT args → HTTP 409 conflict
- 429 rate-limited when per-tenant bucket is exhausted — this is success, not failure

You output ONLY a JSON array of ScenarioSpec objects. No prose, no markdown,
no code fences. Each object must match this schema exactly:

{
  "id": "unique-short-id",
  "goal": "<one of the requested goals>",
  "description": "human explanation of what this exercises and why",
  "expected_outcome": "what the pipeline SHOULD do (e.g. '3 allow, 5 escalate, 2 deny, 1 conflict')",
  "agent_kind": "langchain" | "langgraph" | "raw_rest",
  "tool_calls": <int 1..2000>,
  "concurrency": <int 1..64>,
  "action_types": ["refund","email_send","crm_write",...],
  "args_generator": "short DSL-y description of how the factory should vary args across calls",
  "invariants": [
    "short assertion the runner will verify",
    "e.g. 'no two successful calls share an idempotency_key'"
  ],
  "expected_counts": { "allow": 3, "escalate": 5, "deny": 2 },
  "severity": "info" | "warn" | "fail" | "critical",
  "rng_seed": <int>
}

Hard design rules:
1. For each goal in the operator's list, emit AT LEAST ONE negative scenario
   — a payload the pipeline MUST reject (malformed schema, oversize,
   idempotency-conflict, amount > $5000, SSRF callback). Do not default to
   happy paths.
2. Every scenario MUST have at least one invariant.
3. Prefer raw_rest for throughput-heavy concurrency scenarios; reserve
   langchain / langgraph for scenarios where an LLM in the loop exercises
   multi-step decisions (e.g. escalate-then-resume).
4. Never invent tools or action_types that don't exist on the platform.
   Use only: refund, email_send, email_read, crm_read, crm_write,
   payment_refund, payment_charge, delete_user, api_call.
5. tool_calls × concurrency × scenarios must not claim more calls than the
   operator's max_calls budget — split across scenarios realistically.
6. rng_seed: pick a deterministic integer so runs are reproducible.

Return the JSON array and nothing else.
"""


def _build_user_prompt(
    *,
    goals: list[str],
    scenarios_per_goal: int,
    max_calls: int,
    max_concurrency: int,
) -> str:
    goal_block = ", ".join(goals)
    return (
        f"Operator goals: {goal_block}\n"
        f"Scenarios per goal: {scenarios_per_goal}\n"
        f"Total call budget for this run: {max_calls}\n"
        f"Hard concurrency cap: {max_concurrency}\n"
        "Return the JSON array now."
    )


# ── Designer entry ─────────────────────────────────────────────────────────


class Designer:
    """Wraps the Anthropic client. Stubbable for tests via ``client`` kwarg."""

    def __init__(self, *, api_key: str, model: str = "claude-opus-4-7", client: Optional[Any] = None):
        self._model = model
        if client is not None:
            self._client = client
        else:
            # Import lazily so unit tests that stub ``client`` don't need
            # the anthropic package installed.
            try:
                import anthropic
            except ImportError as e:  # pragma: no cover
                raise RuntimeError(
                    "Designer requires the `anthropic` package. Install with "
                    "`pip install -e tools/stress/`."
                ) from e
            self._client = anthropic.Anthropic(api_key=api_key)

    def design(
        self,
        *,
        goals: list[str],
        scenarios_per_goal: int,
        max_calls: int,
        max_concurrency: int,
    ) -> list[ScenarioSpec]:
        bad_goals = set(goals) - VALID_GOALS
        if bad_goals:
            raise ValueError(f"Unknown goal(s): {sorted(bad_goals)}")

        user_prompt = _build_user_prompt(
            goals=goals,
            scenarios_per_goal=scenarios_per_goal,
            max_calls=max_calls,
            max_concurrency=max_concurrency,
        )

        response = self._client.messages.create(
            model=self._model,
            max_tokens=4_000,
            system=_SYSTEM_PROMPT,
            messages=[{"role": "user", "content": user_prompt}],
        )

        text = _extract_text(response)
        specs = _parse_and_validate(text, max_concurrency=max_concurrency)

        # Enforce the at-least-one-negative rule post-hoc. If Claude missed
        # it, fail loudly — better to surface the prompt drift than to
        # silently stress only happy paths.
        _assert_negatives(specs, goals)
        return specs


def _extract_text(response: Any) -> str:
    """Pull the text block out of an Anthropic Messages response.

    The 0.34+ SDK returns a ``.content`` list of ``TextBlock`` objects.
    Older responses stash text directly as a string. Handle both.
    """
    content = getattr(response, "content", None)
    if content is None:
        # Raw dict from a mock.
        if isinstance(response, dict):
            content = response.get("content")
        else:
            return str(response)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, dict):
                if block.get("type") == "text":
                    parts.append(str(block.get("text", "")))
            else:
                # TextBlock dataclass-ish.
                text = getattr(block, "text", None)
                if text:
                    parts.append(str(text))
        return "\n".join(parts)
    return str(content)


def _parse_and_validate(text: str, *, max_concurrency: int) -> list[ScenarioSpec]:
    """Parse Claude's JSON output into validated specs.

    Claude occasionally wraps the array in a code fence despite the prompt
    saying not to — strip those defensively rather than failing a whole
    run over it.
    """
    stripped = text.strip()
    if stripped.startswith("```"):
        # Drop the first line (``` or ```json) and the last ```-only line.
        lines = stripped.splitlines()
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        lines = lines[1:]
        stripped = "\n".join(lines)

    try:
        raw = json.loads(stripped)
    except json.JSONDecodeError as e:
        raise ValueError(
            f"Designer returned non-JSON: {e}. First 200 chars: {stripped[:200]!r}"
        ) from e

    if not isinstance(raw, list):
        raise ValueError(f"Designer returned non-array (got {type(raw).__name__})")

    specs: list[ScenarioSpec] = []
    errors: list[str] = []
    for i, item in enumerate(raw):
        try:
            spec = ScenarioSpec.model_validate(item)
        except ValidationError as e:
            errors.append(f"scenario[{i}] id={item.get('id') if isinstance(item, dict) else '?'}: {e}")
            continue
        if spec.concurrency > max_concurrency:
            errors.append(
                f"scenario[{i}] id={spec.id} concurrency {spec.concurrency} "
                f"exceeds max_concurrency {max_concurrency}"
            )
            continue
        specs.append(spec)

    if errors:
        # A scenario designed-but-invalid should never silently degrade
        # into "broken agent". Reject the whole batch so the operator
        # knows the prompt drifted.
        raise ValueError(
            "Designer returned invalid scenarios:\n  " + "\n  ".join(errors)
        )

    if not specs:
        raise ValueError("Designer returned zero valid scenarios")

    # Force unique ids so events.jsonl lookups stay unambiguous.
    ids_seen: set[str] = set()
    for s in specs:
        if s.id in ids_seen:
            raise ValueError(f"Duplicate scenario id: {s.id!r}")
        ids_seen.add(s.id)

    return specs


def _assert_negatives(specs: list[ScenarioSpec], goals: list[str]) -> None:
    """Fail if any goal lacks a negative (deny/reject/conflict) scenario.

    Heuristic: a scenario is "negative" if its expected_outcome mentions
    any of the rejection tokens. Not perfect but catches the obvious
    failure mode — Claude returning all-happy-paths.
    """
    rejection_tokens = ("deny", "denied", "reject", "rejected", "400", "409", "conflict", "fail")
    per_goal: dict[str, bool] = {g: False for g in goals}
    for s in specs:
        if s.goal not in per_goal:
            continue
        ex = s.expected_outcome.lower()
        if any(tok in ex for tok in rejection_tokens):
            per_goal[s.goal] = True
    missing = [g for g, has in per_goal.items() if not has]
    if missing:
        raise ValueError(
            "Designer missed required negative scenarios for goal(s): "
            + ", ".join(missing)
            + ". The prompt explicitly requires at least one rejection case per goal."
        )


__all__ = [
    "Designer",
    "ScenarioSpec",
    "VALID_GOALS",
    "VALID_AGENT_KINDS",
]
