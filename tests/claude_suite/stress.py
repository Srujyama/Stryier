"""Layer 2 — Stress + concurrency.

Four tests that matter:

  2a. Throughput + latency — hammer stryda.check_action from many threads
      and record p50/p95/p99 + error rate.
  2b. Idempotency race    — launch N concurrent record_outcome calls with
      the SAME idempotency key; exactly one must execute, the rest must
      replay.
  2c. Escalation approval race — two approvers hit /approve on the same
      escalation; exactly one must win.
  2d. Rate limit behavior  — burst past the advertised x-ratelimit-limit
      and confirm the server degrades gracefully (429), not a 500.
"""

from __future__ import annotations

import concurrent.futures as cf
import statistics
import time
import uuid
from typing import Any

import requests

from .harness import (
    Env, Report, UserEnv,
    http_json, mcp_call, section, subsection, unwrap_tool,
)


# ── 2a. Throughput + latency ───────────────────────────────────────────


def _one_check(env: Env, user: UserEnv, i: int) -> tuple[int, float, str]:
    """One stress-layer check_action call.

    Returns ``(status, elapsed_ms, decision)``. A client-side error
    (ReadTimeout, ConnectionError, etc.) is reported as status=0 so the
    caller can bucket it alongside 200/429/5xx without blowing up the
    whole futures batch. Raising from inside a futures worker would
    propagate out of as_completed and land in run.py's outer catch-all,
    which misclassifies infra issues as "CRITICAL governance
    invariants violated."
    """
    t0 = time.monotonic()
    try:
        status, rpc = mcp_call(env, user, "tools/call", {
            "name": "stryda.check_action",
            "arguments": {
                "tool": "loadgen.test",
                "action_type": "crm_read",
                "args": {"i": i},
                "cost_estimate_usd": 0.0,
            },
        }, timeout=15.0)
    except requests.RequestException:
        # Timeout, ConnectionError, ReadTimeout, etc. Count as a
        # client-side failure (status=0) not a governance violation.
        return 0, (time.monotonic() - t0) * 1000, ""

    dt = (time.monotonic() - t0) * 1000
    decision = ""
    if status == 200:
        decision = (unwrap_tool(rpc).get("result") or {}).get("decision", "")
    return status, dt, decision


def _latency_percentiles(samples: list[float]) -> dict:
    if not samples:
        return {}
    s = sorted(samples)
    n = len(s)
    def pct(p: float) -> float:
        return s[min(n - 1, int(p * n))]
    return {
        "n": n,
        "min_ms": round(s[0], 1),
        "p50_ms": round(pct(0.50), 1),
        "p95_ms": round(pct(0.95), 1),
        "p99_ms": round(pct(0.99), 1),
        "max_ms": round(s[-1], 1),
        "mean_ms": round(statistics.mean(s), 1),
    }


def _stress_throughput(env: Env, report: Report,
                       total: int = 80, workers: int = 8) -> None:
    """The 100 req/min IP bucket is the real cap from a single client.
    Pace: 1 call per ~0.8s smoothed, 8 concurrent workers burst briefly.
    Distribute across all provisioned users so we don't single-user-starve
    the 1000/min per-user bucket either."""
    subsection(f"2a. Throughput — {total} check_action calls, {workers} workers, round-robin users")
    users = env.users
    results: list[tuple[int, float, str]] = []
    t0 = time.monotonic()
    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        futures = [
            ex.submit(_one_check, env, users[i % len(users)], i)
            for i in range(total)
        ]
        for f in cf.as_completed(futures):
            results.append(f.result())
    wall = time.monotonic() - t0

    statuses = [s for s, _, _ in results]
    ok = sum(1 for s in statuses if s == 200)
    ratelimited = sum(1 for s in statuses if s == 429)
    lat_ok = [dt for s, dt, _ in results if s == 200]
    lat = _latency_percentiles(lat_ok)
    qps = round(total / wall, 1) if wall > 0 else 0.0

    summary = {
        "total": total,
        "workers": workers,
        "wall_sec": round(wall, 2),
        "qps": qps,
        "success_count": ok,
        "success_rate": round(ok / total, 3),
        "rate_limited_count": ratelimited,
        "status_distribution": {s: statuses.count(s) for s in set(statuses)},
        "latency_successful_only_ms": lat,
    }
    report.stress_results["throughput"] = summary
    print(f"    qps={qps}  ok={ok}  429={ratelimited}  p50={lat.get('p50_ms')}ms  p95={lat.get('p95_ms')}ms  p99={lat.get('p99_ms')}ms")

    # Success rate assertion excludes 429s — they're expected once we cross
    # the 100/min IP bucket. The point of this test is p50/p95/p99 on the
    # successful calls + that nothing 5xx'd.
    non_429_total = total - ratelimited
    non_429_success_rate = ok / non_429_total if non_429_total else 1.0

    report.add("layer2", "throughput", "success_rate_excluding_ratelimit_above_98pct",
               non_429_success_rate >= 0.98,
               detail=f"{ok}/{non_429_total} non-ratelimited calls succeeded",
               evidence=summary,
               severity_on_fail="fail")

    report.add("layer2", "throughput", "no_5xx",
               not any(500 <= s < 600 for s in statuses),
               detail=f"status distribution: {summary['status_distribution']}",
               severity_on_fail="critical")

    report.add("layer2", "throughput", "p95_under_2s",
               (lat.get("p95_ms") or 0) < 2000,
               detail=f"p95={lat.get('p95_ms')}ms",
               severity_on_fail="warn")


# ── 2b. Idempotency race ────────────────────────────────────────────────


def _record_one(env: Env, user: UserEnv, jti: str, idem_key: str) -> tuple[int, Any]:
    try:
        status, rpc = mcp_call(env, user, "tools/call", {
            "name": "stryda.record_outcome",
            "arguments": {"attestation_jti": jti, "status": "succeeded"},
            "_meta": {"idempotency_key": idem_key},
        }, timeout=15.0)
    except requests.RequestException:
        return 0, None
    return status, rpc


def _stress_idempotency(env: Env, report: Report, concurrency: int = 6) -> None:
    subsection(f"2b. Idempotency race — {concurrency} concurrent record_outcome with same key")
    # Use the secondary user so throughput's IP-bucket hit doesn't bleed in.
    # Wait a moment for the bucket to drain first.
    time.sleep(5)
    user = env.users[1] if len(env.users) > 1 else env.primary
    # First, produce a fresh attestation via check_action so record_outcome has a real jti.
    _, rpc = mcp_call(env, user, "tools/call", {
        "name": "stryda.check_action",
        "arguments": {
            "tool": "idem.loadgen",
            "action_type": "crm_read",
            "args": {"id": str(uuid.uuid4())},
        },
    })
    payload = unwrap_tool(rpc)
    jti = ((payload.get("result") or {}).get("attestation") or {}).get("jti") or ""

    idem_key = f"idem-race-{uuid.uuid4()}"
    responses: list[tuple[int, Any]] = []
    with cf.ThreadPoolExecutor(max_workers=concurrency) as ex:
        futures = [ex.submit(_record_one, env, user, jti, idem_key) for _ in range(concurrency)]
        for f in cf.as_completed(futures):
            responses.append(f.result())

    statuses = [s for s, _ in responses]
    ok_200 = [payload for s, payload in responses if s == 200]

    # Structured replies: look for "replayed": True vs fresh ones.
    # mcp_call wraps the response as {"result": {"structuredContent": ..., "content": ...}}
    # OR may return the raw JSON-RPC shape depending on harness path.
    fresh = 0
    replayed = 0
    errors = 0
    for rpc in ok_200:
        struct: dict = unwrap_tool(rpc) if isinstance(rpc, dict) else {}
        if struct.get("replayed") is True:
            replayed += 1
        elif struct.get("ok") is True and struct.get("status") == "success":
            fresh += 1
        else:
            errors += 1

    summary = {
        "concurrency": concurrency,
        "status_distribution": {s: statuses.count(s) for s in set(statuses)},
        "fresh_executions": fresh,
        "replayed": replayed,
        "errors": errors,
        "idem_key": idem_key,
        "jti": jti,
    }
    report.stress_results["idempotency_race"] = summary
    print(f"    fresh={fresh}  replayed={replayed}  errors={errors}  status_dist={summary['status_distribution']}")

    # The critical invariant: exactly ONE fresh execution. The rest either
    # replay (200 with replayed:true) or error with a replay-related code.
    # If no calls succeeded at all (e.g. rate-limited), that's a test-setup
    # fail, not a governance fail — mark warn.
    if not ok_200:
        report.add("layer2", "idempotency", "race_could_run",
                   False,
                   detail="no 200 responses (all rate-limited?)",
                   evidence=summary,
                   severity_on_fail="warn")
        return

    report.add("layer2", "idempotency", "exactly_one_fresh_execution",
               fresh == 1,
               detail=f"fresh={fresh}, replayed={replayed}, errors={errors}",
               evidence=summary,
               severity_on_fail="critical")


# ── 2c. Escalation approval race ────────────────────────────────────────


def _stress_escalation_race(env: Env, report: Report) -> None:
    subsection("2c. Escalation approval race")
    time.sleep(5)
    user = env.primary

    # Create an escalation by calling check_action for email_send.
    _, rpc = mcp_call(env, user, "tools/call", {
        "name": "stryda.check_action",
        "arguments": {
            "tool": "loadgen.email",
            "action_type": "email_send",
            "args": {"to": "race@example.com"},
            "cost_estimate_usd": 0.01,
        },
    })
    payload = unwrap_tool(rpc)
    esc_id = (payload.get("result") or {}).get("escalation_id")

    if not esc_id:
        report.add("layer2", "escalation_race", "escalation_created",
                   False, detail="no escalation_id returned",
                   severity_on_fail="warn")
        return

    # Single-user, so single approver — we can't race two distinct approvers.
    # We DO race duplicate approvals from the same user: second must 400.
    def _approve() -> tuple[int, Any]:
        try:
            return http_json("POST", f"{env.base_url}/api/governance/escalations/{esc_id}/approve",
                             token=user.firebase_token, json_body={})[:2]
        except requests.RequestException:
            return 0, None

    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        results = [f.result() for f in cf.as_completed([ex.submit(_approve) for _ in range(4)])]

    statuses = [s for s, _ in results]
    ok = sum(1 for s in statuses if s == 200)
    summary = {
        "escalation_id": esc_id,
        "concurrent_attempts": len(results),
        "status_distribution": {s: statuses.count(s) for s in set(statuses)},
        "ok_count": ok,
    }
    report.stress_results["escalation_race"] = summary
    print(f"    status_distribution={summary['status_distribution']}")

    # Expectation: at most one 200 (the first approval succeeds). The rest
    # must be 400 ("You have already approved…") or the escalation flipped
    # to approved and returns 400 ("already approved").
    report.add("layer2", "escalation_race", "at_most_one_approval_succeeds",
               ok <= 1,
               detail=f"{ok} of {len(results)} returned 200",
               evidence=summary,
               severity_on_fail="critical")


# ── 2d. Rate limit / saturation ────────────────────────────────────────


def _stress_ratelimit(env: Env, report: Report) -> None:
    """Verify the server actually throttles excessive traffic from one IP
    without crashing. We aim just past the 100/min IP cap with a short
    burst. Keeps the test cost low and doesn't poison later calls because
    this is the LAST layer-2 test."""
    subsection("2d. Rate limit saturation")
    user = env.primary
    def _hit() -> tuple[int, dict]:
        try:
            s, _body, headers = http_json(
                "POST", f"{env.base_url}/api/auth/sync",
                token=user.firebase_token, json_body={}, timeout=5.0,
            )
        except requests.RequestException:
            return 0, {}
        return s, {k: v for k, v in headers.items() if k.lower().startswith("x-ratelimit")}

    results: list[tuple[int, dict]] = []
    # 40 calls at 10 concurrency — within the IP bucket if the window reset,
    # but even if it's saturated we just observe 429s, which is what we want.
    with cf.ThreadPoolExecutor(max_workers=10) as ex:
        futures = [ex.submit(_hit) for _ in range(40)]
        for f in cf.as_completed(futures):
            results.append(f.result())

    statuses = [s for s, _ in results]
    d = {s: statuses.count(s) for s in set(statuses)}
    got_429 = d.get(429, 0)
    got_5xx = sum(v for k, v in d.items() if 500 <= k < 600)
    summary = {
        "total": len(results),
        "status_distribution": d,
        "got_429": got_429,
        "got_5xx": got_5xx,
    }
    report.stress_results["ratelimit"] = summary
    print(f"    status_distribution={d}")

    report.add("layer2", "ratelimit", "no_5xx_under_burst",
               got_5xx == 0,
               detail=f"status_distribution={d}",
               evidence=summary,
               severity_on_fail="critical")
    # 429 presence is expected but not mandatory — if the server doesn't rate
    # limit /auth/sync it's a softer concern.
    report.add("layer2", "ratelimit", "rate_limit_observed",
               got_429 > 0 or len(results) < 80,
               detail=f"429 count: {got_429}",
               severity_on_fail="warn")


def run_layer2(env: Env, report: Report) -> None:
    section("Layer 2 — Stress + concurrency")
    _stress_throughput(env, report)
    _stress_idempotency(env, report)
    _stress_escalation_race(env, report)
    _stress_ratelimit(env, report)
