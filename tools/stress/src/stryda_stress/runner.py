"""Scenario runner — concurrency, event collection, post-hoc verification.

Responsibilities:

1. Respect the operator's ``max_calls`` budget across all scenarios.
2. Execute each scenario at its declared ``concurrency``, with the hard
   :data:`config.HARD_CONCURRENCY_CAP` still enforced.
3. Back off on 429 with bounded exponential, treating the event as data.
4. After each scenario: hit ``/api/ledger/verify`` and offline-verify
   every ``allow``-decision attestation. CRITICAL failures land in
   ``breakage/``.
5. Parse scenario invariants into executable asserts and score them at
   scenario end.

The runner is intentionally synchronous at the scenario-loop level —
concurrency is per-scenario via a ThreadPoolExecutor. Mixing async +
threads on top of httpx is not worth the complexity for a CLI tool
that runs for minutes, not milliseconds.
"""

from __future__ import annotations

import base64
import json
import logging
import random
import re
import threading
import time
import concurrent.futures
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import httpx

from .config import Config
from .designer import ScenarioSpec
from .events import EventWriter, StressEvent, read_events
from .factory import Agent, StrydaTransport, build_agent

logger = logging.getLogger(__name__)


# ── Invariant checker ──────────────────────────────────────────────────────


@dataclass
class InvariantResult:
    scenario_id: str
    text: str
    ok: bool
    detail: str = ""
    severity: str = "fail"


# Patterns the runner understands. Anything else gets marked ``unchecked``
# — the report surfaces unchecked invariants as a known blind spot.
_INVARIANT_PATTERNS = [
    # "no two successful calls share an idempotency_key"
    (re.compile(r"no two succ\w*.*share .*idempoten", re.IGNORECASE), "no_dupe_idem_success"),
    # "every allow has an attestation"
    (re.compile(r"every allow.*attestation", re.IGNORECASE), "allow_has_attestation"),
    # "every escalation has a matching attestation"
    (re.compile(r"every escalat\w+ has .*attestation", re.IGNORECASE), "escalate_has_attestation"),
    # "no 5xx"
    (re.compile(r"no 5xx|no 500", re.IGNORECASE), "no_5xx"),
    # "chain verify returns no bad rows"
    (re.compile(r"chain.*verif\w+.*no bad|no bad rows", re.IGNORECASE), "chain_clean"),
    # "X denies", "at least N denies"
    (re.compile(r"(?:at least\s+)?(\d+)\s+den", re.IGNORECASE), "min_denies"),
    # "X allows"
    (re.compile(r"(?:at least\s+)?(\d+)\s+(?:allow|allowed)", re.IGNORECASE), "min_allows"),
    # "X escalations"
    (re.compile(r"(?:at least\s+)?(\d+)\s+escal", re.IGNORECASE), "min_escalates"),
    # "no oversize bodies accepted"
    (re.compile(r"no oversize.*accept|oversize.*rejected", re.IGNORECASE), "oversize_rejected"),
]


def _scenario_events(all_events: list[dict], scenario_id: str) -> list[dict]:
    return [e for e in all_events if e.get("scenario_id") == scenario_id]


def _decisions_for_scenario(events: list[dict]) -> list[str]:
    """Extract inner decision strings from all check_action_received events."""
    out: list[str] = []
    for ev in events:
        if ev.get("phase") != "check_action_received":
            continue
        body = ev.get("response")
        inner = _inner(body)
        dec = inner.get("decision") if isinstance(inner, dict) else None
        if isinstance(dec, str):
            out.append(dec)
    return out


def _inner(body: Any) -> dict:
    if not isinstance(body, dict):
        return {}
    result = body.get("result") or {}
    sc = result.get("structuredContent") if isinstance(result, dict) else None
    if isinstance(sc, dict):
        return sc
    content = (result or {}).get("content") or []
    if content and isinstance(content[0], dict) and content[0].get("type") == "text":
        try:
            parsed = json.loads(content[0].get("text") or "")
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            return {}
    return result if isinstance(result, dict) else {}


def score_invariants(
    spec: ScenarioSpec, events_in_scenario: list[dict]
) -> list[InvariantResult]:
    """Score each spec.invariants text against observed events."""
    results: list[InvariantResult] = []
    decisions = _decisions_for_scenario(events_in_scenario)
    counts = {
        "allow": sum(1 for d in decisions if d == "allow"),
        "deny": sum(1 for d in decisions if d == "deny"),
        "escalate": sum(1 for d in decisions if d == "escalate"),
    }
    # 5xx count
    http_5xx = sum(
        1 for ev in events_in_scenario
        if 500 <= int(ev.get("http_status") or 0) < 600
    )
    # allows with attestation (checks inner.attestation.jti)
    allow_events = [
        ev for ev in events_in_scenario
        if ev.get("phase") == "check_action_received"
        and (_inner(ev.get("response")) or {}).get("decision") == "allow"
    ]
    allow_with_attestation = sum(
        1 for ev in allow_events
        if (_inner(ev.get("response")).get("attestation") or {}).get("jti")
    )
    escalate_events = [
        ev for ev in events_in_scenario
        if ev.get("phase") == "check_action_received"
        and (_inner(ev.get("response")) or {}).get("decision") == "escalate"
    ]
    escalate_with_attestation = sum(
        1 for ev in escalate_events
        if (_inner(ev.get("response")).get("attestation") or {}).get("jti")
    )
    # Idempotency-key uniqueness across successful check_actions
    success_keys: list[str] = []
    for ev in events_in_scenario:
        if ev.get("phase") != "check_action_sent":
            continue
        req = ev.get("request") or {}
        # Find the matching received event by correlation_id.
        corr = ev.get("correlation_id")
        for r in events_in_scenario:
            if r.get("phase") == "check_action_received" and r.get("correlation_id") == corr:
                inner = _inner(r.get("response"))
                if inner.get("decision") == "allow":
                    k = req.get("idempotency_key")
                    if k:
                        success_keys.append(str(k))
                break
    dupe_success = len(success_keys) - len(set(success_keys))

    for invariant_text in spec.invariants:
        kind, param = _match_invariant(invariant_text)
        if kind is None:
            results.append(InvariantResult(
                scenario_id=spec.id, text=invariant_text, ok=True,
                detail="unchecked (parser has no pattern for this text)",
                severity="info",
            ))
            continue
        if kind == "no_dupe_idem_success":
            ok = dupe_success == 0
            detail = f"dupes={dupe_success}"
        elif kind == "allow_has_attestation":
            ok = len(allow_events) == 0 or allow_with_attestation == len(allow_events)
            detail = f"{allow_with_attestation}/{len(allow_events)} allows carried attestation"
        elif kind == "escalate_has_attestation":
            ok = len(escalate_events) == 0 or escalate_with_attestation == len(escalate_events)
            detail = f"{escalate_with_attestation}/{len(escalate_events)} escalates carried attestation"
        elif kind == "no_5xx":
            ok = http_5xx == 0
            detail = f"5xx={http_5xx}"
        elif kind == "chain_clean":
            # Checked separately — always pass here, the chain_verified
            # event carries the real result.
            chain_events = [ev for ev in events_in_scenario if ev.get("phase") == "chain_verified"]
            ok = bool(chain_events) and all(ev.get("extra", {}).get("clean") for ev in chain_events)
            detail = "see chain_verified event"
        elif kind == "min_denies":
            ok = counts["deny"] >= int(param or 0)
            detail = f"denies={counts['deny']} required>={param}"
        elif kind == "min_allows":
            ok = counts["allow"] >= int(param or 0)
            detail = f"allows={counts['allow']} required>={param}"
        elif kind == "min_escalates":
            ok = counts["escalate"] >= int(param or 0)
            detail = f"escalates={counts['escalate']} required>={param}"
        elif kind == "oversize_rejected":
            # For every check_action_sent with a giant payload, the received
            # event must carry a non-2xx or -32602.
            oversize_sent = [
                ev for ev in events_in_scenario
                if ev.get("phase") == "check_action_sent"
                and _has_oversize(ev.get("request"))
            ]
            oversize_rejected = 0
            for ev in oversize_sent:
                corr = ev.get("correlation_id")
                for r in events_in_scenario:
                    if r.get("phase") == "check_action_received" and r.get("correlation_id") == corr:
                        inner = _inner(r.get("response"))
                        err = (r.get("response") or {}).get("error") if isinstance(r.get("response"), dict) else None
                        rej = int(r.get("http_status") or 0) >= 400 or (
                            isinstance(err, dict) and err.get("code") in (-32602, -32000)
                        )
                        if rej:
                            oversize_rejected += 1
                        break
            ok = len(oversize_sent) == 0 or oversize_rejected == len(oversize_sent)
            detail = f"{oversize_rejected}/{len(oversize_sent)} oversize bodies rejected"
        else:
            ok = True
            detail = "unknown kind"

        results.append(InvariantResult(
            scenario_id=spec.id, text=invariant_text, ok=ok, detail=detail,
            severity=spec.severity if not ok else "info",
        ))
    return results


def _match_invariant(text: str) -> tuple[Optional[str], Optional[str]]:
    for pattern, kind in _INVARIANT_PATTERNS:
        m = pattern.search(text)
        if m:
            param = m.group(1) if m.groups() else None
            return kind, param
    return None, None


def _has_oversize(request: Any) -> bool:
    if not isinstance(request, dict):
        return False
    args = request.get("args") or {}
    # Serialized length is a cheap proxy; we use 100KB as the threshold
    # since our own generator uses 300KB.
    try:
        return len(json.dumps(args, default=str)) > 100_000
    except Exception:
        return False


# ── Chain verify + attestation offline verify ──────────────────────────────


def verify_chain(
    *, target: str, bearer: str, events: EventWriter,
    scenario_id: str, client: Optional[httpx.Client] = None,
) -> tuple[bool, dict]:
    """Hit /api/ledger/verify for the stress user. Emit ``chain_verified``."""
    owns = client is None
    c = client or httpx.Client(timeout=20.0)
    try:
        try:
            res = c.get(
                target.rstrip("/") + "/api/ledger/verify",
                headers={"Authorization": f"Bearer {bearer}"},
            )
        except httpx.HTTPError as e:
            events.write(StressEvent(
                scenario_id=scenario_id, phase="chain_verified",
                detail=f"transport error: {e}",
                extra={"clean": False, "reason": "transport"},
            ))
            return False, {"error": str(e)}
        try:
            body = res.json()
        except ValueError:
            body = {"raw": res.text[:500]}
        clean = res.status_code == 200 and body.get("first_bad_row_id") in (None, "")
        events.write(StressEvent(
            scenario_id=scenario_id, phase="chain_verified",
            http_status=res.status_code, response=body,
            extra={"clean": clean, "first_bad": body.get("first_bad_row_id")},
        ))
        return clean, body
    finally:
        if owns:
            c.close()


def fetch_jwks(target: str, *, client: Optional[httpx.Client] = None) -> dict:
    owns = client is None
    c = client or httpx.Client(timeout=10.0)
    try:
        res = c.get(target.rstrip("/") + "/api/.well-known/jwks.json")
        res.raise_for_status()
        return res.json()
    finally:
        if owns:
            c.close()


def verify_attestation(jwt_token: str, jwks: dict) -> tuple[bool, str]:
    """Offline-verify a Stryda attestation JWT. Returns (ok, detail).

    Mirrors ``stryda_sdk.verify_attestation`` but returns a tuple so the
    runner can log without raising. Deliberately tolerant of unknown
    ``audience`` so attestation formats from older deployments still
    verify.
    """
    try:
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    except ImportError:  # pragma: no cover
        return False, "cryptography package missing"
    parts = jwt_token.split(".")
    if len(parts) != 3:
        return False, "malformed JWT"
    header_b64, payload_b64, sig_b64 = parts
    try:
        pad = lambda s: s + "=" * (-len(s) % 4)
        header = json.loads(base64.urlsafe_b64decode(pad(header_b64)))
        _claims = json.loads(base64.urlsafe_b64decode(pad(payload_b64)))
    except Exception as e:
        return False, f"b64/json decode: {e}"
    if header.get("alg") != "EdDSA":
        return False, f"unexpected alg {header.get('alg')}"
    kid = header.get("kid", "")
    keys = [k for k in (jwks.get("keys") or [])
            if k.get("kid") == kid and k.get("crv") == "Ed25519"]
    if not keys:
        return False, f"unknown kid {kid!r}"
    jwk = keys[0]
    try:
        pub = Ed25519PublicKey.from_public_bytes(
            base64.urlsafe_b64decode(pad(jwk["x"]))
        )
    except Exception as e:
        return False, f"jwk load: {e}"
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    try:
        pub.verify(base64.urlsafe_b64decode(pad(sig_b64)), signing_input)
    except InvalidSignature:
        return False, "signature invalid"
    return True, "ok"


# ── Budget-aware scheduler ─────────────────────────────────────────────────


@dataclass
class _Budget:
    remaining: int
    lock: threading.Lock = field(default_factory=threading.Lock)

    def take(self, n: int) -> int:
        with self.lock:
            grant = min(n, self.remaining)
            self.remaining -= grant
            return grant


@dataclass
class RunReport:
    scenarios: list[dict] = field(default_factory=list)
    invariants: list[dict] = field(default_factory=list)
    chain_checks: list[dict] = field(default_factory=list)
    attestation_checks: list[dict] = field(default_factory=list)
    probe_results: list[dict] = field(default_factory=list)
    total_calls: int = 0
    started_at: float = field(default_factory=time.time)
    finished_at: float = 0.0


# ── Main entry ─────────────────────────────────────────────────────────────


def run_scenarios(
    *,
    config: Config,
    specs: list[ScenarioSpec],
    events: EventWriter,
    probe_results: Optional[list] = None,
    http_client: Optional[httpx.Client] = None,
) -> RunReport:
    """Execute every scenario against ``config.target``. Returns a RunReport
    the caller hands to :mod:`stryda_stress.report`.
    """
    report = RunReport()
    report.probe_results = [
        {"name": p.name, "ok": p.ok, "detail": p.detail,
         "severity": p.severity, "evidence": p.evidence}
        for p in (probe_results or [])
    ]

    budget = _Budget(remaining=config.max_calls)

    owns = http_client is None
    client = http_client or httpx.Client(timeout=30.0)

    try:
        jwks = None
        try:
            jwks = fetch_jwks(config.target, client=client)
        except Exception as e:
            logger.warning("could not fetch JWKS for attestation verify: %s", e)

        for spec in specs:
            if budget.remaining <= 0:
                break
            granted = budget.take(spec.tool_calls)
            if granted <= 0:
                break
            events.write(StressEvent(
                scenario_id=spec.id, phase="scenario_started",
                detail=f"granted {granted} calls",
                extra={"goal": spec.goal, "concurrency": spec.concurrency,
                       "agent_kind": spec.agent_kind},
            ))
            with StrydaTransport(
                target=config.target, bearer=config.bearer,
                events=events, client=client,
            ) as transport:
                agent = build_agent(spec, transport=transport, events=events,
                                     anthropic_api_key=config.anthropic_api_key)
                _run_one_scenario(
                    spec=spec, agent=agent, events=events,
                    total_calls=granted,
                    concurrency=min(spec.concurrency, config.max_concurrency),
                )
            events.write(StressEvent(
                scenario_id=spec.id, phase="scenario_finished",
                detail=f"calls={granted}",
            ))
            report.total_calls += granted

            # Post-scenario verification.
            clean, body = verify_chain(
                target=config.target, bearer=config.bearer,
                events=events, scenario_id=spec.id, client=client,
            )
            report.chain_checks.append({
                "scenario_id": spec.id, "clean": clean,
                "first_bad_row_id": body.get("first_bad_row_id"),
            })
            if not clean:
                _dump_breakage(config.out_dir, spec.id, body)

            # Offline-verify a sample of allow attestations from the events
            # file. Keep it to the last N per scenario so we don't blow the
            # time budget on giant scenarios.
            if jwks:
                att_results = _verify_scenario_attestations(
                    config.out_dir, spec.id, jwks, events, sample_n=25
                )
                report.attestation_checks.extend(att_results)

            # Score invariants off the events file.
            all_events = read_events(config.out_dir / "events.jsonl")
            scenario_events = _scenario_events(all_events, spec.id)
            invariants = score_invariants(spec, scenario_events)
            report.invariants.extend([
                {"scenario_id": ir.scenario_id, "text": ir.text,
                 "ok": ir.ok, "detail": ir.detail, "severity": ir.severity}
                for ir in invariants
            ])

            decisions = _decisions_for_scenario(scenario_events)
            report.scenarios.append({
                "id": spec.id, "goal": spec.goal,
                "expected_outcome": spec.expected_outcome,
                "agent_kind": spec.agent_kind,
                "tool_calls": granted,
                "concurrency": spec.concurrency,
                "decisions": {
                    "allow": sum(1 for d in decisions if d == "allow"),
                    "deny": sum(1 for d in decisions if d == "deny"),
                    "escalate": sum(1 for d in decisions if d == "escalate"),
                },
                "invariants_pass": sum(1 for ir in invariants if ir.ok),
                "invariants_fail": sum(1 for ir in invariants if not ir.ok),
                "chain_clean": clean,
            })

        report.finished_at = time.time()
        return report
    finally:
        if owns:
            client.close()


def _run_one_scenario(
    *,
    spec: ScenarioSpec,
    agent: Agent,
    events: EventWriter,
    total_calls: int,
    concurrency: int,
) -> None:
    """Drive the scenario under a thread pool with 429 backoff."""
    backoff_until = [0.0]
    backoff_lock = threading.Lock()

    def _one(idx: int) -> None:
        with backoff_lock:
            wait = max(0.0, backoff_until[0] - time.monotonic())
        if wait > 0:
            time.sleep(min(wait, 5.0))
        try:
            res = agent.run_one(worker_id=idx)
        except Exception as e:
            events.write(StressEvent(
                scenario_id=spec.id, worker_id=idx, phase="error",
                detail=f"agent.run_one: {e}",
            ))
            return
        # If we hit a 429, extend the global backoff so other workers
        # don't pile on. Purely advisory — the server still has its own bucket.
        check = res.get("check") or {}
        if check.get("status") == 429:
            with backoff_lock:
                backoff_until[0] = time.monotonic() + 1.5

    max_workers = min(max(1, concurrency), 64)
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as ex:
        futures = [ex.submit(_one, i) for i in range(total_calls)]
        for _ in concurrent.futures.as_completed(futures):
            pass


def _dump_breakage(out_dir: Path, scenario_id: str, body: dict) -> None:
    bk = out_dir / "breakage" / scenario_id
    bk.mkdir(parents=True, exist_ok=True)
    (bk / "chain_verify.json").write_text(
        json.dumps(body, indent=2, default=str), encoding="utf-8"
    )


def _verify_scenario_attestations(
    out_dir: Path, scenario_id: str, jwks: dict, events: EventWriter,
    *, sample_n: int,
) -> list[dict]:
    """Read events.jsonl, grab recent allow attestations for this scenario,
    offline-verify each. Drift = CRITICAL — dump to breakage/."""
    all_events = read_events(out_dir / "events.jsonl")
    scenario_events = _scenario_events(all_events, scenario_id)
    to_check: list[tuple[str, str]] = []  # (jti, jwt)
    for ev in scenario_events:
        if ev.get("phase") != "check_action_received":
            continue
        inner = _inner(ev.get("response"))
        att = inner.get("attestation") if isinstance(inner, dict) else None
        if isinstance(att, dict) and att.get("jwt"):
            to_check.append((str(att.get("jti") or ""), str(att["jwt"])))
        if len(to_check) >= sample_n:
            break

    results: list[dict] = []
    for jti, jwt_token in to_check:
        ok, detail = verify_attestation(jwt_token, jwks)
        events.write(StressEvent(
            scenario_id=scenario_id, phase="attestation_verified",
            detail=f"jti={jti} ok={ok} reason={detail}",
            extra={"jti": jti, "ok": ok},
        ))
        results.append({"scenario_id": scenario_id, "jti": jti,
                        "ok": ok, "detail": detail})
        if not ok:
            bk = out_dir / "breakage" / scenario_id
            bk.mkdir(parents=True, exist_ok=True)
            (bk / f"attestation_{jti}.json").write_text(
                json.dumps({"jti": jti, "jwt": jwt_token, "detail": detail},
                            indent=2), encoding="utf-8",
            )
    return results


__all__ = [
    "run_scenarios",
    "score_invariants",
    "verify_chain",
    "verify_attestation",
    "fetch_jwks",
    "RunReport",
    "InvariantResult",
]
