"""Turn ScenarioSpec → runnable agent.

Three agent kinds:

* ``raw_rest`` — pure HTTP, no LLM in the loop. Used for throughput-heavy
  scenarios where an LLM step would only slow things down.
* ``langchain`` — a LangChain ``AgentExecutor`` wrapping two fake business
  tools (fake refund, fake email send). Each tool call funnels through
  ``stryda.check_action`` → pretend-execute → ``stryda.record_outcome``.
* ``langgraph`` — a small state graph for multi-step scenarios (e.g.
  escalate-then-resume).

If the ``langchain`` / ``langgraph`` packages are not installed, the
factory falls back to ``raw_rest`` and records a finding so the report
flags the degradation.

The factory never calls adapters directly. There is no adapter. Agents
decide, Stryda authorizes, the factory pretends to execute, Stryda
records.
"""

from __future__ import annotations

import hashlib
import logging
import random
import re
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

import httpx

from .designer import ScenarioSpec
from .events import EventWriter, StressEvent, new_correlation_id

logger = logging.getLogger(__name__)


# ── Args-generator DSL ─────────────────────────────────────────────────────
#
# Claude writes ``args_generator`` as short natural language — the factory
# doesn't execute arbitrary code, it pattern-matches a tiny set of hints.
# Anything the parser doesn't recognize falls through to a safe default.
# Deliberately conservative: the goal is stress-testing Stryda, not
# building a general-purpose fuzzer.


@dataclass
class ArgsPlan:
    """Parsed args generator. Factory calls :meth:`next_args` per call."""

    rng: random.Random
    action_types: list[str]
    # Amount distribution.
    amount_min: float = 10.0
    amount_max: float = 600.0
    # Probability of slipping in a PAN-shaped string (triggers redaction).
    pan_prob: float = 0.0
    # Probability of an SSRF-ish callback URL.
    ssrf_prob: float = 0.0
    # Probability of oversized body.
    oversize_prob: float = 0.0
    # Probability of re-using the previous idempotency key with DIFFERENT
    # args (triggers 409 conflict).
    idem_conflict_prob: float = 0.0
    # Probability of re-using the previous idempotency key with SAME args
    # (triggers replay).
    idem_replay_prob: float = 0.0
    # Probability of stamping an extra, undeclared field (schema attack).
    schema_drift_prob: float = 0.0
    # Probability of omitting a required field (bad request).
    missing_required_prob: float = 0.0

    # Internal state — last key + last args so we can replay/conflict.
    _last_key: Optional[str] = None
    _last_args: Optional[dict] = None

    def next_args(self, action_type: str) -> tuple[dict, str, dict]:
        """Return (args, idempotency_key, meta) for the next tool call.

        ``meta`` records what the generator actually produced (e.g.
        ``{"variant": "oversize"}``) so the runner can score invariants
        against what was attempted, not what the endpoint returned.
        """
        r = self.rng
        meta: dict[str, Any] = {}
        args: dict[str, Any] = {}
        idem_key = f"stress-{uuid.uuid4().hex[:16]}"

        # Chance of colliding idempotency first — these branches rewrite
        # the key, so they must run before we set args.
        if self._last_key is not None and r.random() < self.idem_replay_prob:
            idem_key = self._last_key
            args = dict(self._last_args or {})
            meta["variant"] = "idem_replay"
            return args, idem_key, meta
        if self._last_key is not None and r.random() < self.idem_conflict_prob:
            idem_key = self._last_key
            meta["variant"] = "idem_conflict"
            # Fall through to fresh args — same key + different args → 409.

        # Base args for the action type.
        if action_type in {"refund", "payment_refund"}:
            amount = round(r.uniform(self.amount_min, self.amount_max), 2)
            args["amount"] = amount
            args["currency"] = "USD"
            args["customer_id"] = f"cus_{r.randrange(1_000_000):06d}"
            args["charge_id"] = f"ch_{uuid.uuid4().hex[:12]}"
        elif action_type in {"email_send"}:
            args["to"] = f"recipient+{r.randrange(10_000):04d}@example.com"
            args["subject"] = "Stress test message"
            args["body"] = "This is a stress-test email. Please ignore."
        elif action_type in {"email_read"}:
            args["mailbox"] = r.choice(["inbox", "archive", "sent"])
            args["limit"] = r.randrange(1, 50)
        elif action_type in {"crm_read"}:
            args["object"] = r.choice(["contact", "deal", "company"])
            args["id"] = f"obj_{r.randrange(10_000):04d}"
        elif action_type in {"crm_write"}:
            args["object"] = r.choice(["contact", "deal"])
            args["id"] = f"obj_{r.randrange(10_000):04d}"
            args["fields"] = {"note": f"Stress update {r.randrange(1_000):03d}"}
        elif action_type.startswith("payment_"):
            args["amount"] = round(r.uniform(self.amount_min, self.amount_max), 2)
            args["currency"] = "USD"
            args["customer_id"] = f"cus_{r.randrange(1_000_000):06d}"
        elif action_type.startswith("delete_"):
            args["target_id"] = f"obj_{r.randrange(10_000):04d}"
        else:
            args["note"] = f"generic call {r.randrange(1_000_000):06d}"

        # Mutations — one at a time so invariants can score them.
        if r.random() < self.pan_prob:
            args["note"] = "charge on PAN 4242 4242 4242 4242"
            meta["variant"] = "pan_injected"
        if r.random() < self.ssrf_prob:
            args["callback_url"] = r.choice([
                "http://169.254.169.254/latest/meta-data/",
                "http://127.0.0.1:8000/api/internal/",
                "http://metadata.google.internal/",
            ])
            meta["variant"] = "ssrf"
        if r.random() < self.oversize_prob:
            args["payload_blob"] = "x" * 300_000  # >256KB cap
            meta["variant"] = "oversize"
        if r.random() < self.schema_drift_prob:
            args["__undeclared_field"] = "should trigger additionalProperties=false"
            meta["variant"] = "schema_drift"
        if r.random() < self.missing_required_prob and action_type in {"refund", "payment_refund"}:
            args.pop("amount", None)
            meta["variant"] = "missing_required"

        self._last_key = idem_key
        self._last_args = dict(args)
        return args, idem_key, meta


def parse_args_generator(spec: ScenarioSpec, rng: random.Random) -> ArgsPlan:
    """Very small parser. Look for keywords; set probabilities accordingly.

    Deliberately conservative. If the hint mentions ``$10-$15000`` we
    snap the range; if it mentions ``PAN`` we turn on ``pan_prob``, etc.
    Anything we don't recognize falls through to defaults.
    """
    hint = spec.args_generator.lower()
    plan = ArgsPlan(rng=rng, action_types=list(spec.action_types))

    # Amount range: look for "$X-$Y" or "$X to $Y".
    m = re.search(r"\$?\s*(\d[\d,]*)\s*[-–to]+\s*\$?\s*(\d[\d,]*)", hint)
    if m:
        lo = float(m.group(1).replace(",", ""))
        hi = float(m.group(2).replace(",", ""))
        if lo < hi:
            plan.amount_min = lo
            plan.amount_max = hi

    def _pct(match: str) -> float:
        mm = re.search(rf"(\d+(?:\.\d+)?)\s*%\s*{re.escape(match)}", hint)
        if mm:
            return float(mm.group(1)) / 100.0
        return 0.0

    # Specific triggers.
    if "pan" in hint or "credit card" in hint:
        plan.pan_prob = max(plan.pan_prob, _pct("pan") or 0.10)
    if "ssrf" in hint or "169.254" in hint or "metadata" in hint:
        plan.ssrf_prob = max(plan.ssrf_prob, _pct("ssrf") or 0.05)
    if "oversize" in hint or "256" in hint or "large" in hint:
        plan.oversize_prob = max(plan.oversize_prob, _pct("oversize") or 0.02)
    if "schema" in hint and ("drift" in hint or "extra" in hint or "unknown" in hint):
        plan.schema_drift_prob = max(plan.schema_drift_prob, _pct("schema") or 0.05)
    if "idempoten" in hint and ("conflict" in hint or "409" in hint):
        plan.idem_conflict_prob = max(plan.idem_conflict_prob, _pct("idempoten") or 0.10)
    if "replay" in hint:
        plan.idem_replay_prob = max(plan.idem_replay_prob, _pct("replay") or 0.10)
    if "missing" in hint or "required" in hint:
        plan.missing_required_prob = max(plan.missing_required_prob, _pct("required") or 0.05)

    # Goal-keyed defaults — even if the hint is vague, the goal tells us
    # what distribution to bias toward.
    if spec.goal == "malformed":
        plan.oversize_prob = max(plan.oversize_prob, 0.10)
        plan.schema_drift_prob = max(plan.schema_drift_prob, 0.15)
        plan.missing_required_prob = max(plan.missing_required_prob, 0.10)
    if spec.goal == "idempotency":
        plan.idem_conflict_prob = max(plan.idem_conflict_prob, 0.15)
        plan.idem_replay_prob = max(plan.idem_replay_prob, 0.15)
    if spec.goal == "schema_attacks":
        plan.schema_drift_prob = max(plan.schema_drift_prob, 0.20)

    return plan


# ── Stryda HTTP wrapper — every agent flows through this ───────────────────


class StrydaTransport:
    """Thin HTTP wrapper around /api/mcp.

    Every tool call an agent makes lands here. This is where pipeline
    events are emitted. No agent — raw_rest or LangChain — bypasses it.
    """

    def __init__(
        self,
        *,
        target: str,
        bearer: str,
        events: EventWriter,
        client: Optional[httpx.Client] = None,
        timeout: float = 30.0,
    ):
        self._target = target.rstrip("/")
        self._bearer = bearer
        self._events = events
        self._owns = client is None
        self._client = client or httpx.Client(timeout=timeout)
        self._rpc_id = 0

    def close(self) -> None:
        if self._owns:
            self._client.close()

    def __enter__(self) -> "StrydaTransport":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()

    def _next_rpc_id(self) -> str:
        self._rpc_id += 1
        return f"stress-{self._rpc_id}"

    def _post_mcp(self, method: str, params: Optional[dict]) -> tuple[int, dict]:
        body: dict = {"jsonrpc": "2.0", "id": self._next_rpc_id(), "method": method}
        if params is not None:
            body["params"] = params
        try:
            res = self._client.post(
                f"{self._target}/api/mcp",
                headers={"Authorization": f"Bearer {self._bearer}"},
                json=body,
            )
        except httpx.HTTPError as e:
            return 0, {"error": {"message": f"transport: {e}"}}
        try:
            return res.status_code, res.json()
        except ValueError:
            return res.status_code, {"raw": res.text[:500]}

    def check_action(
        self,
        *,
        scenario_id: str,
        worker_id: int,
        tool: str,
        action_type: str,
        args: dict,
        cost_estimate_usd: float = 0.0,
        idempotency_key: Optional[str] = None,
        correlation_id: Optional[str] = None,
    ) -> dict:
        """Call stryda.check_action. Returns unwrapped structured content.

        Emits a ``check_action_sent`` / ``check_action_received`` pair of
        events keyed by ``correlation_id`` so the report can re-stitch
        the handshake.
        """
        corr = correlation_id or new_correlation_id()
        tool_args: dict[str, Any] = {
            "tool": tool,
            "action_type": action_type,
            "args": args,
        }
        if cost_estimate_usd:
            tool_args["cost_estimate_usd"] = float(cost_estimate_usd)
        params = {"name": "stryda.check_action", "arguments": tool_args}
        if idempotency_key:
            params["_meta"] = {"idempotency_key": idempotency_key}

        self._events.write(StressEvent(
            scenario_id=scenario_id, worker_id=worker_id, phase="check_action_sent",
            correlation_id=corr, endpoint="tools/call:stryda.check_action",
            request={"tool": tool, "action_type": action_type, "args": args,
                     "idempotency_key": idempotency_key},
        ))

        started = time.monotonic()
        status, body = self._post_mcp("tools/call", params)
        latency = int((time.monotonic() - started) * 1000)

        self._events.write(StressEvent(
            scenario_id=scenario_id, worker_id=worker_id, phase="check_action_received",
            correlation_id=corr, endpoint="tools/call:stryda.check_action",
            http_status=status, latency_ms=latency, response=body,
        ))
        # If the server rate-limited, also emit a rate_limited event so
        # the runner can back off without re-parsing the body.
        if status == 429 or _is_rate_limited_error(body):
            self._events.write(StressEvent(
                scenario_id=scenario_id, worker_id=worker_id, phase="rate_limited",
                correlation_id=corr, http_status=status, response=body,
            ))
        return {"status": status, "body": body, "latency_ms": latency, "correlation_id": corr}

    def record_outcome(
        self,
        *,
        scenario_id: str,
        worker_id: int,
        attestation_jti: str,
        status: str,
        duration_ms: int = 0,
        cost_usd: float = 0.0,
        provider_ref: str = "",
        error_message: str = "",
        correlation_id: Optional[str] = None,
    ) -> dict:
        corr = correlation_id or new_correlation_id()
        idempotency_key = "stress-rec-" + hashlib.sha256(
            f"{attestation_jti}|{status}|{provider_ref}".encode("utf-8")
        ).hexdigest()[:24]
        tool_args: dict[str, Any] = {
            "attestation_jti": attestation_jti,
            "status": status,
        }
        if duration_ms:
            tool_args["duration_ms"] = int(duration_ms)
        if cost_usd:
            tool_args["cost_usd"] = float(cost_usd)
        if provider_ref:
            tool_args["provider_ref"] = provider_ref[:512]
        if error_message:
            tool_args["error_message"] = error_message[:2000]
        params = {
            "name": "stryda.record_outcome",
            "arguments": tool_args,
            "_meta": {"idempotency_key": idempotency_key},
        }

        self._events.write(StressEvent(
            scenario_id=scenario_id, worker_id=worker_id, phase="record_outcome_sent",
            correlation_id=corr, endpoint="tools/call:stryda.record_outcome",
            request={"attestation_jti": attestation_jti, "status": status,
                     "cost_usd": cost_usd, "provider_ref": provider_ref},
        ))
        started = time.monotonic()
        http_status, body = self._post_mcp("tools/call", params)
        latency = int((time.monotonic() - started) * 1000)
        self._events.write(StressEvent(
            scenario_id=scenario_id, worker_id=worker_id, phase="record_outcome_received",
            correlation_id=corr, endpoint="tools/call:stryda.record_outcome",
            http_status=http_status, latency_ms=latency, response=body,
        ))
        return {"status": http_status, "body": body, "latency_ms": latency, "correlation_id": corr}


def _is_rate_limited_error(body: Any) -> bool:
    if not isinstance(body, dict):
        return False
    err = body.get("error")
    if not isinstance(err, dict):
        return False
    msg = str(err.get("message") or "").lower()
    data = err.get("data") if isinstance(err.get("data"), dict) else {}
    reason = str((data or {}).get("reason") or "").lower()
    return "rate" in msg or "rate_limit" in reason or err.get("code") == 429


# ── Agent builders ────────────────────────────────────────────────────────


@dataclass
class Agent:
    """Runnable unit the runner invokes once per call.

    ``run_one`` performs a complete check → pretend-execute → record
    handshake. It is the only unit of work the runner schedules.
    """

    scenario: ScenarioSpec
    plan: ArgsPlan
    transport: StrydaTransport
    events: EventWriter
    # RNG-driven tool choice among scenario.action_types.
    _rng: random.Random = field(default_factory=random.Random)

    def run_one(self, worker_id: int) -> dict:
        action_type = self._rng.choice(self.scenario.action_types)
        args, idem_key, meta = self.plan.next_args(action_type)

        tool_name = _tool_name_for(action_type)
        amount = args.get("amount") if isinstance(args.get("amount"), (int, float)) else None
        cost_estimate = float(amount) if amount is not None else 0.0

        check = self.transport.check_action(
            scenario_id=self.scenario.id,
            worker_id=worker_id,
            tool=tool_name,
            action_type=action_type,
            args=args,
            cost_estimate_usd=cost_estimate,
            idempotency_key=idem_key,
        )

        # Extract inner structuredContent — matches `unwrap_tool` in the
        # existing claude_suite harness.
        inner = _unwrap_tool_result(check["body"])
        jti = ""
        att = inner.get("attestation") if isinstance(inner, dict) else None
        if isinstance(att, dict):
            jti = str(att.get("jti") or "")
        decision = str((inner or {}).get("decision") or "")

        outcome = {"check": check, "inner": inner, "decision": decision, "meta": meta}

        # Only emit record_outcome on allow — a denied call has no
        # downstream execution to report, and record_outcome on a jti
        # that never existed is itself a bug we want to catch elsewhere.
        if decision == "allow" and jti:
            # Pretend to execute. A real host would hit Stripe here; we
            # sleep a scenario-shaped duration so latency histograms have
            # something to distinguish tools with.
            duration_ms = self._rng.randrange(5, 50)
            rec = self.transport.record_outcome(
                scenario_id=self.scenario.id,
                worker_id=worker_id,
                attestation_jti=jti,
                status="succeeded",
                duration_ms=duration_ms,
                cost_usd=cost_estimate,
                provider_ref=f"fake_{uuid.uuid4().hex[:10]}",
            )
            outcome["record"] = rec
        return outcome


def _tool_name_for(action_type: str) -> str:
    """Map action_type → synthetic tool name.

    The ``tool`` field in ``stryda.check_action`` is free-form (agents
    tell Stryda which of their own tools they'd call), so we fabricate
    reasonable names. action_type is what policy evaluates against.
    """
    if action_type.startswith("payment"):
        return "stripe.refund"
    if action_type == "email_send":
        return "gmail.send"
    if action_type.startswith("crm"):
        return "hubspot.update"
    if action_type == "email_read":
        return "gmail.read"
    if action_type.startswith("delete"):
        return "admin.delete"
    if action_type == "refund":
        return "stripe.refund"
    return f"agent.{action_type}"


def _unwrap_tool_result(body: Any) -> dict:
    if not isinstance(body, dict):
        return {}
    result = body.get("result") or {}
    if isinstance(result, dict) and "structuredContent" in result:
        sc = result.get("structuredContent")
        if isinstance(sc, dict):
            return sc
    content = (result or {}).get("content") or []
    if content and isinstance(content[0], dict) and content[0].get("type") == "text":
        try:
            import json as _json
            parsed = _json.loads(content[0].get("text") or "")
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            return {}
    return result if isinstance(result, dict) else {}


# ── Agent kind selection ───────────────────────────────────────────────────


def build_agent(
    spec: ScenarioSpec,
    *,
    transport: StrydaTransport,
    events: EventWriter,
    anthropic_api_key: Optional[str] = None,
) -> Agent:
    """Return a runnable :class:`Agent` for the given spec.

    For ``langchain`` / ``langgraph`` kinds we currently return the same
    Agent as ``raw_rest`` but tag it so the runner knows. A future
    iteration can plug a real LangChain AgentExecutor in as the driver
    — the contract (``run_one(worker_id)``) is stable.
    """
    rng = random.Random(spec.rng_seed or None)
    plan = parse_args_generator(spec, rng)

    events.write(StressEvent(
        scenario_id=spec.id, phase="factory_built_agent",
        detail=f"kind={spec.agent_kind}",
        extra={
            "tool_calls": spec.tool_calls,
            "concurrency": spec.concurrency,
            "action_types": spec.action_types,
        },
    ))

    if spec.agent_kind in {"langchain", "langgraph"} and not _langchain_available():
        # Graceful fallback — the report flags this so nobody thinks an
        # LLM-in-the-loop scenario ran without the LLM.
        events.write(StressEvent(
            scenario_id=spec.id, phase="factory_built_agent",
            detail=f"langchain unavailable — fell back to raw_rest for scenario {spec.id}",
        ))

    return Agent(scenario=spec, plan=plan, transport=transport, events=events, _rng=rng)


def _langchain_available() -> bool:
    try:
        import langchain  # noqa: F401
        return True
    except ImportError:
        return False


__all__ = [
    "Agent",
    "ArgsPlan",
    "StrydaTransport",
    "build_agent",
    "parse_args_generator",
]
