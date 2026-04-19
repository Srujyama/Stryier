"""Sustained-load driver — httpx.AsyncClient with configurable RPS.

Run against a booted backend:

    python -m backend.tests.harness.load \\
        --target http://127.0.0.1:8000/api/health \\
        --rps 50 --duration 10

Writes a JSON report to ``backend/tests/.loadreport.json``. The report
is git-ignored by convention (add to .gitignore if not already).

Design choices:

* **Open-loop schedule.** The driver dispatches requests at wall-clock
  intervals, not one-after-the-other. If the target slows down, we
  don't slow down too — that's how you see tail latency explode rather
  than disappear into back-pressure.
* **Per-request timeout defaults to 10s.** A stuck request must not
  wedge the report forever; it counts as an error instead.
* **p50/p95/p99 + error rate.** The four numbers operators actually
  look at. Min/max only in debug mode to avoid anchoring on outliers.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import math
import sys
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

try:
    import httpx
except ImportError:  # httpx is a backend dep already; surface a clear message.
    print(
        "httpx is required. Install with: pip install httpx",
        file=sys.stderr,
    )
    raise


logger = logging.getLogger(__name__)


DEFAULT_REPORT_PATH = Path(__file__).resolve().parent.parent / ".loadreport.json"


@dataclass
class RequestOutcome:
    ok: bool
    status: int
    latency_ms: float
    error: str = ""


@dataclass
class LoadReport:
    target: str
    method: str
    rps: float
    duration_s: float
    total: int
    ok: int
    errors: int
    error_rate: float
    p50_ms: float
    p95_ms: float
    p99_ms: float
    min_ms: float
    max_ms: float
    mean_ms: float
    started_at: str
    finished_at: str
    status_codes: dict[str, int] = field(default_factory=dict)
    error_examples: list[str] = field(default_factory=list)


def _percentile(sorted_values: list[float], pct: float) -> float:
    """Linear-interpolated percentile on a pre-sorted list.

    Returns 0.0 for an empty list so the report stays serializable.
    NumPy is a heavy dep for a test harness — open-coding it is fine
    at the sizes this driver operates on.
    """
    if not sorted_values:
        return 0.0
    if pct <= 0:
        return sorted_values[0]
    if pct >= 100:
        return sorted_values[-1]
    k = (len(sorted_values) - 1) * (pct / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_values[int(k)]
    d0 = sorted_values[f] * (c - k)
    d1 = sorted_values[c] * (k - f)
    return d0 + d1


async def _one_request(
    client: httpx.AsyncClient,
    method: str,
    target: str,
    body: Any,
    timeout: float,
) -> RequestOutcome:
    started = time.perf_counter()
    try:
        resp = await client.request(
            method,
            target,
            json=body if body is not None else None,
            timeout=timeout,
        )
        latency_ms = (time.perf_counter() - started) * 1000.0
        ok = 200 <= resp.status_code < 400
        return RequestOutcome(ok=ok, status=resp.status_code, latency_ms=latency_ms)
    except Exception as e:
        latency_ms = (time.perf_counter() - started) * 1000.0
        return RequestOutcome(
            ok=False,
            status=0,
            latency_ms=latency_ms,
            error=f"{type(e).__name__}: {e}",
        )


async def run_load(
    *,
    target: str,
    rps: float,
    duration_s: float,
    method: str = "GET",
    body: Any = None,
    headers: dict[str, str] | None = None,
    request_timeout_s: float = 10.0,
    max_concurrency: int = 500,
) -> LoadReport:
    """Dispatch ``rps`` requests/second for ``duration_s`` seconds.

    Each request is fired-and-forgotten into a task group; outcomes
    are collected at the end. ``max_concurrency`` caps in-flight tasks
    so a completely dead target doesn't OOM the process.
    """
    if rps <= 0:
        raise ValueError("rps must be > 0")
    if duration_s <= 0:
        raise ValueError("duration_s must be > 0")

    inter_request_s = 1.0 / rps
    total_requests = int(rps * duration_s)

    outcomes: list[RequestOutcome] = []
    sem = asyncio.Semaphore(max_concurrency)

    async with httpx.AsyncClient(
        headers=headers or {},
        follow_redirects=False,
        # Allow a generous per-host pool so the driver can sustain
        # its RPS target without serializing on keepalive reuse.
        limits=httpx.Limits(
            max_keepalive_connections=max_concurrency,
            max_connections=max_concurrency,
        ),
    ) as client:

        async def _task():
            async with sem:
                outcome = await _one_request(client, method, target, body, request_timeout_s)
                outcomes.append(outcome)

        started = time.perf_counter()
        started_wall = time.time()
        tasks: list[asyncio.Task] = []
        for i in range(total_requests):
            schedule_for = started + i * inter_request_s
            now = time.perf_counter()
            delay = schedule_for - now
            if delay > 0:
                await asyncio.sleep(delay)
            tasks.append(asyncio.create_task(_task()))

        # Wait for every dispatched task to finish. ``gather`` keeps the
        # harness honest even when the target is slow and tail tasks
        # finish well after the nominal duration.
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        finished_wall = time.time()

    latencies_ms = sorted(o.latency_ms for o in outcomes)
    ok_count = sum(1 for o in outcomes if o.ok)
    err_count = len(outcomes) - ok_count
    status_counts: dict[str, int] = {}
    for o in outcomes:
        key = str(o.status)
        status_counts[key] = status_counts.get(key, 0) + 1

    error_examples: list[str] = []
    for o in outcomes:
        if not o.ok and o.error and o.error not in error_examples:
            error_examples.append(o.error)
            if len(error_examples) >= 5:
                break

    total = len(outcomes)
    mean_ms = sum(latencies_ms) / total if total else 0.0

    report = LoadReport(
        target=target,
        method=method,
        rps=rps,
        duration_s=duration_s,
        total=total,
        ok=ok_count,
        errors=err_count,
        error_rate=(err_count / total) if total else 0.0,
        p50_ms=_percentile(latencies_ms, 50),
        p95_ms=_percentile(latencies_ms, 95),
        p99_ms=_percentile(latencies_ms, 99),
        min_ms=latencies_ms[0] if latencies_ms else 0.0,
        max_ms=latencies_ms[-1] if latencies_ms else 0.0,
        mean_ms=mean_ms,
        started_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(started_wall)),
        finished_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(finished_wall)),
        status_codes=status_counts,
        error_examples=error_examples,
    )
    return report


def write_report(report: LoadReport, path: Path = DEFAULT_REPORT_PATH) -> Path:
    """Write the report as JSON; return the absolute path written."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(asdict(report), indent=2, sort_keys=True))
    return path.resolve()


def _parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m backend.tests.harness.load",
        description="Sustained-load driver for the Stryda backend.",
    )
    parser.add_argument("--target", default="http://127.0.0.1:8000/api/health",
                        help="Full URL of the endpoint under test.")
    parser.add_argument("--rps", type=float, default=10.0,
                        help="Requests per second.")
    parser.add_argument("--duration", type=float, default=5.0,
                        help="Duration in seconds.")
    parser.add_argument("--method", default="GET",
                        help="HTTP method (default: GET).")
    parser.add_argument("--body-json", default=None,
                        help="Optional JSON body string for non-GET methods.")
    parser.add_argument("--header", action="append", default=[],
                        metavar="K: V",
                        help="Extra header, repeatable.")
    parser.add_argument("--timeout", type=float, default=10.0,
                        help="Per-request timeout in seconds.")
    parser.add_argument("--report", default=str(DEFAULT_REPORT_PATH),
                        help=f"Report output path (default: {DEFAULT_REPORT_PATH}).")
    parser.add_argument("--verbose", action="store_true",
                        help="Log each request outcome.")
    return parser.parse_args(argv)


def _parse_headers(raw: list[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for entry in raw:
        if ":" not in entry:
            raise SystemExit(f"--header must be 'Key: Value' (got {entry!r})")
        k, v = entry.split(":", 1)
        out[k.strip()] = v.strip()
    return out


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    args = _parse_args(sys.argv[1:] if argv is None else argv)
    body = json.loads(args.body_json) if args.body_json else None
    headers = _parse_headers(args.header)
    if args.verbose:
        logging.getLogger().setLevel(logging.DEBUG)

    logger.info(
        "Load driver: %s %s @ %.1f rps for %.1fs",
        args.method, args.target, args.rps, args.duration,
    )
    report = asyncio.run(run_load(
        target=args.target,
        rps=args.rps,
        duration_s=args.duration,
        method=args.method,
        body=body,
        headers=headers,
        request_timeout_s=args.timeout,
    ))
    path = write_report(report, Path(args.report))
    logger.info(
        "Done: total=%d ok=%d errors=%d (%.2f%%) p50=%.1fms p95=%.1fms p99=%.1fms",
        report.total, report.ok, report.errors, 100 * report.error_rate,
        report.p50_ms, report.p95_ms, report.p99_ms,
    )
    logger.info("Report written to %s", path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


__all__ = [
    "LoadReport",
    "RequestOutcome",
    "run_load",
    "write_report",
    "DEFAULT_REPORT_PATH",
    "main",
]
