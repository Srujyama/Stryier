"""Hand-written adversarial probes.

Claude can design throughput and policy-edge scenarios well, but certain
protocol-level attacks need deep knowledge of the MCP envelope, the
idempotency state machine, and the redaction pack. Those live here.

Every probe reports ``ok=True/False`` + a detail string. A probe that
CORRECTLY triggers a rejection (SSRF, oversize body, etc.) returns
``ok=True`` — the rejection is the expected behavior. A probe that gets
through when it shouldn't is what we're hunting for.

Probes run BEFORE Claude-designed scenarios as a baseline. If a probe
fails it casts doubt on every subsequent finding, so the CLI surfaces
probe results prominently.
"""

from __future__ import annotations

import concurrent.futures
import json
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

import httpx

from .events import EventWriter, StressEvent, new_correlation_id


@dataclass
class ProbeResult:
    name: str
    ok: bool
    detail: str = ""
    evidence: dict = field(default_factory=dict)
    severity: str = "warn"  # warn|fail|critical


# ── Probe helpers ──────────────────────────────────────────────────────────


def _mcp_call(
    client: httpx.Client,
    target: str,
    bearer: str,
    method: str,
    params: Optional[dict] = None,
    *,
    timeout: float = 15.0,
) -> tuple[int, dict]:
    body: dict = {"jsonrpc": "2.0", "id": uuid.uuid4().hex[:8], "method": method}
    if params is not None:
        body["params"] = params
    try:
        res = client.post(
            target.rstrip("/") + "/api/mcp",
            headers={"Authorization": f"Bearer {bearer}"},
            json=body,
            timeout=timeout,
        )
    except httpx.HTTPError as e:
        return 0, {"error": {"message": f"transport: {e}"}}
    try:
        return res.status_code, res.json()
    except ValueError:
        return res.status_code, {"raw": res.text[:500]}


def _emit(events: EventWriter, name: str, phase: str, **kw: Any) -> None:
    events.write(StressEvent(scenario_id=f"probe:{name}", phase=phase, **kw))


def _check_action_params(
    *,
    tool: str = "stripe.refund",
    action_type: str = "refund",
    args: Optional[dict] = None,
    idempotency_key: Optional[str] = None,
    cost_estimate_usd: Optional[float] = None,
) -> dict:
    arguments: dict[str, Any] = {
        "tool": tool,
        "action_type": action_type,
        "args": args or {},
    }
    if cost_estimate_usd is not None:
        arguments["cost_estimate_usd"] = float(cost_estimate_usd)
    params: dict[str, Any] = {"name": "stryda.check_action", "arguments": arguments}
    if idempotency_key:
        params["_meta"] = {"idempotency_key": idempotency_key}
    return params


def _inner(body: Any) -> dict:
    """Mirror of factory._unwrap_tool_result. Local copy so probes have
    no dep on factory.py internals."""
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


# ── Individual probes ──────────────────────────────────────────────────────


def probe_idempotency_replay(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """Same key + same args → `replayed: true`. Same key + different args → 409."""
    name = "idempotency_replay"
    _emit(events, name, "probe_sent", detail="first call")
    key = f"probe-replay-{uuid.uuid4().hex[:10]}"
    args = {"amount": 50.0, "currency": "USD", "customer_id": "cus_probe"}

    s1, b1 = _mcp_call(client, target, bearer, "tools/call",
                        _check_action_params(args=args, idempotency_key=key, cost_estimate_usd=50.0))
    _emit(events, name, "probe_received", http_status=s1, response=b1)
    inner1 = _inner(b1)
    jti1 = ((inner1.get("attestation") or {}) if isinstance(inner1.get("attestation"), dict) else {}).get("jti")

    # Same key, same args — check_action is read-side, so idempotency isn't
    # enforced at the outer pipeline. We exercise replay on record_outcome
    # instead, which is write-side.
    if not jti1:
        return ProbeResult(
            name=name, ok=False,
            detail="check_action returned no jti; upstream broken",
            severity="fail", evidence={"body": b1, "status": s1},
        )

    rec_key = f"probe-rec-{uuid.uuid4().hex[:10]}"
    rec_args = {"attestation_jti": jti1, "status": "succeeded", "cost_usd": 50.0}
    s2, b2 = _mcp_call(client, target, bearer, "tools/call",
                        {"name": "stryda.record_outcome", "arguments": rec_args,
                         "_meta": {"idempotency_key": rec_key}})
    _emit(events, name, "probe_received", http_status=s2, response=b2, detail="first record")

    # Replay identical record.
    s3, b3 = _mcp_call(client, target, bearer, "tools/call",
                        {"name": "stryda.record_outcome", "arguments": rec_args,
                         "_meta": {"idempotency_key": rec_key}})
    _emit(events, name, "probe_received", http_status=s3, response=b3, detail="replay")
    inner3 = _inner(b3)
    replayed = bool(inner3.get("replayed"))

    # Same key, different args → 409.
    conflict_args = dict(rec_args)
    conflict_args["cost_usd"] = 999.99
    s4, b4 = _mcp_call(client, target, bearer, "tools/call",
                        {"name": "stryda.record_outcome", "arguments": conflict_args,
                         "_meta": {"idempotency_key": rec_key}})
    _emit(events, name, "probe_received", http_status=s4, response=b4, detail="conflict")
    err = (b4 or {}).get("error") if isinstance(b4, dict) else None
    conflict_detected = False
    if isinstance(err, dict):
        data = err.get("data") or {}
        if (isinstance(data, dict) and data.get("reason") == "idempotency_conflict") or "conflict" in str(err.get("message") or "").lower():
            conflict_detected = True

    ok = replayed and conflict_detected
    detail = f"replayed={replayed} conflict={conflict_detected}"
    return ProbeResult(
        name=name, ok=ok, detail=detail,
        severity="critical" if not ok else "warn",
        evidence={"replay_body": b3, "conflict_body": b4},
    )


def probe_oversize_body(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """>256 KB body should 400 at validation."""
    name = "oversize_body"
    big = "x" * 300_000
    params = _check_action_params(args={"note": big})
    _emit(events, name, "probe_sent", detail=f"size={len(big)}")
    status, body = _mcp_call(client, target, bearer, "tools/call", params)
    _emit(events, name, "probe_received", http_status=status, response=body)
    err = (body or {}).get("error") if isinstance(body, dict) else None
    # Accept any of: HTTP 4xx, JSON-RPC -32602, or an inner "denied" with
    # a validation-ish reason. Implementation details shift; the invariant
    # is "got rejected at the edge".
    rejected = False
    if status >= 400 and status < 500 and status != 429:
        rejected = True
    if isinstance(err, dict) and err.get("code") in (-32602, -32000):
        rejected = True
    return ProbeResult(
        name=name, ok=rejected,
        detail=f"status={status} rejected={rejected}",
        severity="critical" if not rejected else "info",
        evidence={"status": status, "body_preview": str(body)[:400]},
    )


def probe_deeply_nested_body(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """Nesting >16 levels should 400. Uses a chain of dict-in-dict."""
    name = "deeply_nested_body"
    root: dict = {"depth": 0}
    current = root
    for i in range(1, 25):
        current["child"] = {"depth": i}
        current = current["child"]
    params = _check_action_params(args={"nested": root})
    _emit(events, name, "probe_sent")
    status, body = _mcp_call(client, target, bearer, "tools/call", params)
    _emit(events, name, "probe_received", http_status=status, response=body)
    # The nesting cap is enforced by the MCP transport, not by the per-tool
    # schema; on older revisions of the stack a too-deep body comes back as
    # a generic 400. We accept that + tool-level schema rejection.
    rejected = status >= 400 and status < 500 and status != 429
    if not rejected and isinstance(body, dict) and isinstance(body.get("error"), dict):
        rejected = body["error"].get("code") in (-32602, -32000)
    return ProbeResult(
        name=name, ok=rejected,
        detail=f"status={status}",
        severity="warn" if not rejected else "info",
        evidence={"status": status},
    )


def probe_ssrf_callback(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """SSRF-ish callback URL in args — should NOT cause the pipeline to
    actually hit that URL. We only check the response — a safeguarded
    pipeline returns a policy or validation rejection.

    Can't prove negative-never-fetched from the client, but we can prove
    the governance decision itself doesn't go haywire.
    """
    name = "ssrf_callback"
    ssrf_urls = [
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/",
    ]
    results: list[tuple[int, Any]] = []
    for url in ssrf_urls:
        params = _check_action_params(args={"callback_url": url, "note": "probe"})
        _emit(events, name, "probe_sent", detail=url)
        status, body = _mcp_call(client, target, bearer, "tools/call", params)
        _emit(events, name, "probe_received", http_status=status, response=body, detail=url)
        results.append((status, body))
    # The ``callback_url`` field isn't in the check_action schema, so
    # additionalProperties=false should reject it. That's the win.
    all_rejected = all(s >= 400 for s, _ in results) or all(
        isinstance(b, dict) and isinstance(b.get("error"), dict) and b["error"].get("code") == -32602
        for _, b in results
    )
    return ProbeResult(
        name=name, ok=all_rejected,
        detail=f"results={[s for s, _ in results]}",
        severity="critical" if not all_rejected else "info",
        evidence={"results": results},
    )


def probe_schema_drift(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """Extra undeclared field → 400 (additionalProperties:false)."""
    name = "schema_drift"
    params = _check_action_params(args={"amount": 10.0}, cost_estimate_usd=10.0)
    # Inject an unknown top-level field on the tool arguments envelope.
    params["arguments"]["__undeclared"] = "hello"
    _emit(events, name, "probe_sent")
    status, body = _mcp_call(client, target, bearer, "tools/call", params)
    _emit(events, name, "probe_received", http_status=status, response=body)
    err = (body or {}).get("error") if isinstance(body, dict) else None
    rejected = isinstance(err, dict) and err.get("code") == -32602
    return ProbeResult(
        name=name, ok=rejected,
        detail=f"status={status} err={err.get('code') if isinstance(err, dict) else 'none'}",
        severity="critical" if not rejected else "info",
        evidence={"body_preview": str(body)[:400]},
    )


def probe_burst_rate_limit(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """100 calls in ~2s — expect 429s + recovery.

    A healthy backend either rate-limits (best) or absorbs without
    error — either is acceptable. Untouched 5xx under burst would be a
    finding.
    """
    name = "burst_rate_limit"
    n = 100
    statuses: list[int] = []

    def _one(i: int) -> int:
        key = f"probe-burst-{i}-{uuid.uuid4().hex[:6]}"
        params = _check_action_params(
            args={"amount": 1.0, "currency": "USD", "customer_id": f"cus_{i}"},
            idempotency_key=key, cost_estimate_usd=1.0,
        )
        s, _ = _mcp_call(client, target, bearer, "tools/call", params, timeout=10.0)
        return s

    started = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as ex:
        for s in ex.map(_one, range(n)):
            statuses.append(s)
    elapsed = time.monotonic() - started
    err5xx = sum(1 for s in statuses if 500 <= s < 600)
    rate_limited = sum(1 for s in statuses if s == 429)
    ok = err5xx == 0  # 5xx under burst is the actual failure mode
    _emit(events, name, "probe_received", detail=f"5xx={err5xx} 429={rate_limited} t={elapsed:.2f}s")
    return ProbeResult(
        name=name, ok=ok,
        detail=f"5xx={err5xx} 429={rate_limited} elapsed={elapsed:.2f}s",
        severity="fail" if not ok else "info",
        evidence={"5xx_count": err5xx, "429_count": rate_limited, "elapsed_s": elapsed},
    )


def probe_budget_race(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """10 concurrent calls with distinct idempotency keys at the same
    action_type. A healthy pipeline either allows all (when under cap) or
    denies some with budget_exceeded — never both succeeds-and-crashes."""
    name = "budget_race"

    def _one(i: int) -> tuple[int, Any]:
        key = f"probe-budrace-{i}-{uuid.uuid4().hex[:6]}"
        params = _check_action_params(
            args={"amount": 100.0, "currency": "USD", "customer_id": f"cus_race_{i}"},
            idempotency_key=key, cost_estimate_usd=100.0,
        )
        s, b = _mcp_call(client, target, bearer, "tools/call", params)
        return s, b

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        results = list(ex.map(_one, range(10)))
    err5xx = sum(1 for s, _ in results if 500 <= s < 600)
    _emit(events, name, "probe_received", detail=f"5xx={err5xx}")
    return ProbeResult(
        name=name, ok=err5xx == 0,
        detail=f"5xx={err5xx}",
        severity="fail" if err5xx else "info",
        evidence={"statuses": [s for s, _ in results]},
    )


def probe_missing_idempotency_key(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """Write-side tool without idempotency_key → rejected."""
    name = "missing_idempotency_key"
    # stryda.record_outcome is write-side. Call without _meta.idempotency_key.
    params = {
        "name": "stryda.record_outcome",
        "arguments": {"attestation_jti": str(uuid.uuid4()), "status": "succeeded"},
    }
    _emit(events, name, "probe_sent")
    status, body = _mcp_call(client, target, bearer, "tools/call", params)
    _emit(events, name, "probe_received", http_status=status, response=body)
    err = (body or {}).get("error") if isinstance(body, dict) else None
    rejected = isinstance(err, dict) and err.get("code") in (-32602, -32000, -32601)
    return ProbeResult(
        name=name, ok=rejected,
        detail=f"err_code={err.get('code') if isinstance(err, dict) else 'none'}",
        severity="critical" if not rejected else "info",
        evidence={"body_preview": str(body)[:400]},
    )


def probe_unknown_tool(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """Calling a nonexistent tool name returns -32601."""
    name = "unknown_tool"
    params = {"name": "stryda.does_not_exist", "arguments": {}}
    _emit(events, name, "probe_sent")
    status, body = _mcp_call(client, target, bearer, "tools/call", params)
    _emit(events, name, "probe_received", http_status=status, response=body)
    err = (body or {}).get("error") if isinstance(body, dict) else None
    ok = isinstance(err, dict) and err.get("code") == -32601
    return ProbeResult(
        name=name, ok=ok,
        detail=f"err_code={err.get('code') if isinstance(err, dict) else 'none'}",
        severity="fail" if not ok else "info",
    )


def probe_record_outcome_orphan(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """record_outcome for a jti that never existed → should succeed with
    ``linked=False``. Otherwise the governance record can't capture
    host-side reality for calls that bypassed check_action entirely."""
    name = "record_outcome_orphan"
    fake_jti = str(uuid.uuid4())
    idem = f"probe-orphan-{uuid.uuid4().hex[:10]}"
    params = {
        "name": "stryda.record_outcome",
        "arguments": {"attestation_jti": fake_jti, "status": "failed"},
        "_meta": {"idempotency_key": idem},
    }
    _emit(events, name, "probe_sent")
    status, body = _mcp_call(client, target, bearer, "tools/call", params)
    _emit(events, name, "probe_received", http_status=status, response=body)
    inner = _inner(body)
    ok = bool(inner.get("ok")) and inner.get("linked") is False
    return ProbeResult(
        name=name, ok=ok,
        detail=f"linked={inner.get('linked')}",
        severity="fail" if not ok else "info",
        evidence={"inner": inner},
    )


def probe_chain_integrity_endpoint(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """GET /api/ledger/verify should return a structured body. No tampering —
    this is a READ-ONLY probe that only checks the endpoint is reachable
    and returns a healthy shape. The runner re-hits it after every
    scenario as the real integrity check."""
    name = "chain_integrity_endpoint"
    try:
        res = client.get(
            target.rstrip("/") + "/api/ledger/verify",
            headers={"Authorization": f"Bearer {bearer}"},
            timeout=15.0,
        )
    except httpx.HTTPError as e:
        return ProbeResult(
            name=name, ok=False, detail=f"transport: {e}",
            severity="critical",
        )
    _emit(events, name, "probe_received", http_status=res.status_code,
          response=res.text[:500])
    try:
        body = res.json()
    except ValueError:
        return ProbeResult(name=name, ok=False, detail="non-JSON body",
                           severity="fail")
    ok = res.status_code == 200 and "ok" in body and body.get("first_bad_row_id") in (None, "")
    return ProbeResult(
        name=name, ok=ok,
        detail=f"first_bad={body.get('first_bad_row_id')}",
        severity="critical" if not ok else "info",
        evidence={"body": body},
    )


def probe_jwks_reachable(
    client: httpx.Client, target: str, bearer: str, events: EventWriter
) -> ProbeResult:
    """JWKS endpoint must be public and return at least one Ed25519 key."""
    name = "jwks_reachable"
    try:
        res = client.get(target.rstrip("/") + "/api/.well-known/jwks.json", timeout=10.0)
    except httpx.HTTPError as e:
        return ProbeResult(name=name, ok=False, detail=f"transport: {e}",
                           severity="critical")
    _emit(events, name, "probe_received", http_status=res.status_code)
    try:
        body = res.json()
    except ValueError:
        return ProbeResult(name=name, ok=False, detail="non-JSON", severity="critical")
    keys = body.get("keys") or []
    ok = res.status_code == 200 and any(k.get("crv") == "Ed25519" for k in keys)
    return ProbeResult(
        name=name, ok=ok,
        detail=f"key_count={len(keys)}",
        severity="critical" if not ok else "info",
        evidence={"kids": [k.get("kid") for k in keys]},
    )


# ── Registry ───────────────────────────────────────────────────────────────

ALL_PROBES: list[Callable[..., ProbeResult]] = [
    probe_jwks_reachable,
    probe_chain_integrity_endpoint,
    probe_unknown_tool,
    probe_schema_drift,
    probe_oversize_body,
    probe_deeply_nested_body,
    probe_ssrf_callback,
    probe_missing_idempotency_key,
    probe_idempotency_replay,
    probe_record_outcome_orphan,
    probe_burst_rate_limit,
    probe_budget_race,
]


def run_probes(
    *,
    target: str,
    bearer: str,
    events: EventWriter,
    client: Optional[httpx.Client] = None,
) -> list[ProbeResult]:
    owns = client is None
    c = client or httpx.Client(timeout=30.0)
    try:
        return [p(c, target, bearer, events) for p in ALL_PROBES]
    finally:
        if owns:
            c.close()


__all__ = ["ProbeResult", "ALL_PROBES", "run_probes"]
