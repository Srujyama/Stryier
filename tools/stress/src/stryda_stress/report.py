"""Report generator — consumes events.jsonl + RunReport, emits report.md,
report.html, findings.jsonl.

Findings schema (findings.jsonl, one per line):

    {
      "category": "probe" | "invariant" | "chain" | "attestation" | "latency",
      "name": "...",                  # human-readable title
      "severity": "info" | "warn" | "fail" | "critical",
      "ok": true | false,
      "detail": "...",
      "scenario_id": "..." | null,
      "evidence": {...}
    }

CI consumers should fail the build on any ``severity in {"fail",
"critical"} and ok == false`` row.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Optional

from .events import read_events
from .runner import RunReport


# ── Latency breakdown ──────────────────────────────────────────────────────


def _percentiles(values: list[float]) -> dict[str, float]:
    if not values:
        return {"p50": 0.0, "p95": 0.0, "p99": 0.0, "count": 0}
    sorted_v = sorted(values)
    n = len(sorted_v)
    def _pct(p: float) -> float:
        idx = min(n - 1, int(p * n))
        return sorted_v[idx]
    return {
        "p50": _pct(0.50), "p95": _pct(0.95), "p99": _pct(0.99),
        "min": sorted_v[0], "max": sorted_v[-1], "count": n,
    }


def _latency_by_endpoint(events: list[dict]) -> dict[str, dict]:
    buckets: dict[str, list[float]] = {}
    for ev in events:
        ep = ev.get("endpoint") or ""
        if not ep:
            continue
        lat = ev.get("latency_ms")
        if isinstance(lat, (int, float)) and lat > 0:
            buckets.setdefault(ep, []).append(float(lat))
    return {ep: _percentiles(vals) for ep, vals in sorted(buckets.items())}


def _http_status_taxonomy(events: list[dict]) -> dict[str, int]:
    out: dict[str, int] = {}
    for ev in events:
        status = int(ev.get("http_status") or 0)
        if status == 0:
            continue
        bucket = (
            "2xx" if 200 <= status < 300 else
            "4xx" if 400 <= status < 500 else
            "5xx" if 500 <= status < 600 else
            f"{status}"
        )
        if status == 429:
            bucket = "429"
        out[bucket] = out.get(bucket, 0) + 1
    return out


# ── Findings extraction ────────────────────────────────────────────────────


def _extract_findings(run: RunReport) -> list[dict]:
    findings: list[dict] = []

    for p in run.probe_results:
        findings.append({
            "category": "probe",
            "name": p["name"],
            "severity": p.get("severity", "warn"),
            "ok": bool(p["ok"]),
            "detail": p.get("detail", ""),
            "scenario_id": None,
            "evidence": p.get("evidence") or {},
        })

    for inv in run.invariants:
        findings.append({
            "category": "invariant",
            "name": inv["text"],
            "severity": inv.get("severity", "fail"),
            "ok": bool(inv["ok"]),
            "detail": inv.get("detail", ""),
            "scenario_id": inv.get("scenario_id"),
            "evidence": {},
        })

    for ch in run.chain_checks:
        findings.append({
            "category": "chain",
            "name": "chain_verify",
            "severity": "critical" if not ch["clean"] else "info",
            "ok": bool(ch["clean"]),
            "detail": f"first_bad_row_id={ch.get('first_bad_row_id')}",
            "scenario_id": ch["scenario_id"],
            "evidence": ch,
        })

    for att in run.attestation_checks:
        findings.append({
            "category": "attestation",
            "name": f"attestation_verify({att['jti'][:8]}…)",
            "severity": "critical" if not att["ok"] else "info",
            "ok": bool(att["ok"]),
            "detail": att.get("detail", ""),
            "scenario_id": att.get("scenario_id"),
            "evidence": {"jti": att["jti"]},
        })

    return findings


def _verdict(findings: list[dict]) -> str:
    if any(f["severity"] == "critical" and not f["ok"] for f in findings):
        return "CRITICAL — governance invariants violated"
    if any(f["severity"] == "fail" and not f["ok"] for f in findings):
        return "FAIL — at least one check failed"
    if any(f["severity"] == "warn" and not f["ok"] for f in findings):
        return "WARN — non-blocking concerns"
    return "PASS"


# ── Blind spots ────────────────────────────────────────────────────────────

_BLIND_SPOTS = [
    "Multi-tenant isolation (every run is one user — cross-user bleed is not exercised).",
    "Redis-down / cache-cold scenarios — dependency outages are not simulated.",
    "DB connection-pool exhaustion — we don't open 10,000 sockets.",
    "Cross-region latency — all calls originate from one host.",
    "HSM / key-signing outages — Ed25519 signing is local and fast, so rotation under load isn't tested.",
    "Prompt-injection against the designer itself — the designer is a dev aid, not the product.",
    "Adapter-side failures — Stryda never calls adapters, so downstream provider outages aren't in scope.",
    "Long-running escalations past the expiration TTL (requires hours; out of scope for a single run).",
]


# ── Report writers ─────────────────────────────────────────────────────────


def write_findings_jsonl(run: RunReport, out_dir: Path) -> Path:
    path = out_dir / "findings.jsonl"
    findings = _extract_findings(run)
    with path.open("w", encoding="utf-8") as fp:
        for f in findings:
            fp.write(json.dumps(f, default=str) + "\n")
    return path


def write_markdown(run: RunReport, out_dir: Path) -> Path:
    all_events = read_events(out_dir / "events.jsonl")
    latency = _latency_by_endpoint(all_events)
    http_taxonomy = _http_status_taxonomy(all_events)
    findings = _extract_findings(run)
    verdict = _verdict(findings)

    lines: list[str] = []
    lines.append("# Stryda stress-test report\n")
    lines.append(f"_Generated {time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}_\n")
    lines.append(f"**Verdict: {verdict}**\n")
    lines.append(f"- Total calls executed: {run.total_calls}")
    lines.append(f"- Scenarios run: {len(run.scenarios)}")
    lines.append(f"- Probes run: {len(run.probe_results)}")
    lines.append(f"- Elapsed: {round(run.finished_at - run.started_at, 2)}s\n")

    # Probes first — they are the baseline.
    lines.append("## Probes (baseline)\n")
    lines.append("| Probe | Result | Severity | Detail |")
    lines.append("|---|---|---|---|")
    for p in run.probe_results:
        mark = "✓" if p["ok"] else "✗"
        lines.append(f"| {p['name']} | {mark} | {p.get('severity','warn')} | {p.get('detail','')[:120]} |")
    lines.append("")

    # Scenarios.
    lines.append("## Scenarios\n")
    lines.append("| ID | Goal | Agent | Calls | Allow/Deny/Escalate | Chain | Invariants |")
    lines.append("|---|---|---|---|---|---|---|")
    for s in run.scenarios:
        d = s["decisions"]
        chain = "✓" if s["chain_clean"] else "✗"
        inv = f"{s['invariants_pass']}✓/{s['invariants_fail']}✗"
        lines.append(
            f"| {s['id']} | {s['goal']} | {s['agent_kind']} | {s['tool_calls']} "
            f"| {d['allow']}/{d['deny']}/{d['escalate']} | {chain} | {inv} |"
        )
    lines.append("")

    # Latency.
    lines.append("## Latency per endpoint\n")
    lines.append("| Endpoint | Count | p50 | p95 | p99 | max |")
    lines.append("|---|---|---|---|---|---|")
    for ep, pct in latency.items():
        lines.append(
            f"| `{ep}` | {pct['count']} | {pct.get('p50',0):.0f}ms | "
            f"{pct.get('p95',0):.0f}ms | {pct.get('p99',0):.0f}ms | {pct.get('max',0):.0f}ms |"
        )
    lines.append("")

    # HTTP taxonomy.
    lines.append("## HTTP status taxonomy\n")
    lines.append("| Bucket | Count |")
    lines.append("|---|---|")
    for bucket, count in sorted(http_taxonomy.items()):
        lines.append(f"| {bucket} | {count} |")
    lines.append("")

    # Failed invariants (full list, even if empty).
    failed = [f for f in findings if not f["ok"] and f["severity"] in ("fail", "critical")]
    lines.append(f"## Failed invariants / critical findings ({len(failed)})\n")
    if failed:
        for f in failed:
            scope = f" [{f['scenario_id']}]" if f.get("scenario_id") else ""
            lines.append(f"- **[{f['severity'].upper()}]** {f['name']}{scope} — {f['detail']}")
    else:
        lines.append("_None._")
    lines.append("")

    # Blind spots — honesty is MISSION-aligned.
    lines.append("## What this run does NOT cover\n")
    for item in _BLIND_SPOTS:
        lines.append(f"- {item}")
    lines.append("")

    path = out_dir / "report.md"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def write_html(run: RunReport, out_dir: Path) -> Path:
    all_events = read_events(out_dir / "events.jsonl")
    latency = _latency_by_endpoint(all_events)
    findings = _extract_findings(run)
    verdict = _verdict(findings)

    # Build a cheap SVG bar chart of p95 latency per endpoint. No JS deps.
    chart_svg = _svg_latency_chart(latency)

    rows_scn = "".join(
        f"<tr><td>{_e(s['id'])}</td><td>{_e(s['goal'])}</td>"
        f"<td>{_e(s['agent_kind'])}</td><td>{s['tool_calls']}</td>"
        f"<td>{s['decisions']['allow']}/{s['decisions']['deny']}/{s['decisions']['escalate']}</td>"
        f"<td>{'✓' if s['chain_clean'] else '✗'}</td>"
        f"<td>{s['invariants_pass']}✓ / {s['invariants_fail']}✗</td></tr>"
        for s in run.scenarios
    )
    rows_probes = "".join(
        f"<tr class='{'ok' if p['ok'] else 'bad'}'>"
        f"<td>{_e(p['name'])}</td><td>{'✓' if p['ok'] else '✗'}</td>"
        f"<td>{_e(p.get('severity','warn'))}</td><td>{_e(p.get('detail',''))}</td></tr>"
        for p in run.probe_results
    )
    rows_findings = "".join(
        f"<tr class='{'ok' if f['ok'] else 'bad'}'>"
        f"<td>{_e(f['category'])}</td><td>{_e(f['name'])}</td>"
        f"<td>{_e(f['severity'])}</td>"
        f"<td>{'✓' if f['ok'] else '✗'}</td>"
        f"<td>{_e(f.get('scenario_id') or '')}</td>"
        f"<td>{_e(f.get('detail',''))}</td></tr>"
        for f in findings
    )
    blind_spots_html = "".join(f"<li>{_e(s)}</li>" for s in _BLIND_SPOTS)

    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Stryda stress report — {_e(verdict)}</title>
<style>
body {{ font: 14px/1.5 -apple-system, "Segoe UI", system-ui, sans-serif; margin: 2em; max-width: 1100px; color: #111; }}
h1 {{ margin-bottom: 0.2em; }}
.verdict {{ font-size: 1.2em; padding: 0.5em 0.8em; border-radius: 6px; display: inline-block; }}
.verdict.pass {{ background: #e6ffea; color: #064; }}
.verdict.warn {{ background: #fff3d6; color: #7a4d00; }}
.verdict.fail {{ background: #ffe5e5; color: #8a1f1f; }}
.verdict.crit {{ background: #3a0000; color: #fff; }}
table {{ border-collapse: collapse; width: 100%; margin: 1em 0; }}
th, td {{ border: 1px solid #ddd; padding: 6px 10px; text-align: left; font-size: 13px; }}
th {{ background: #f4f4f4; }}
tr.bad td {{ background: #fff0f0; }}
tr.ok td {{ background: #f6fff7; }}
.chart {{ margin: 1em 0; border: 1px solid #eee; padding: 0.5em; }}
.meta {{ color: #666; font-size: 12px; }}
ul {{ margin-top: 0; }}
</style></head><body>
<h1>Stryda stress-test report</h1>
<p class="meta">{time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())} · {run.total_calls} calls · {len(run.scenarios)} scenarios</p>
<div class="verdict {_verdict_class(verdict)}">{_e(verdict)}</div>
<h2>Probes</h2>
<table><thead><tr><th>Name</th><th>OK</th><th>Severity</th><th>Detail</th></tr></thead>
<tbody>{rows_probes or '<tr><td colspan=4>No probes run.</td></tr>'}</tbody></table>
<h2>Scenarios</h2>
<table><thead><tr><th>ID</th><th>Goal</th><th>Agent</th><th>Calls</th>
<th>Allow/Deny/Esc</th><th>Chain</th><th>Invariants</th></tr></thead>
<tbody>{rows_scn or '<tr><td colspan=7>No scenarios run.</td></tr>'}</tbody></table>
<h2>Latency p95 by endpoint</h2>
<div class="chart">{chart_svg}</div>
<h2>All findings</h2>
<table><thead><tr><th>Category</th><th>Name</th><th>Severity</th><th>OK</th><th>Scenario</th><th>Detail</th></tr></thead>
<tbody>{rows_findings or '<tr><td colspan=6>No findings recorded.</td></tr>'}</tbody></table>
<h2>Blind spots — what this run does NOT cover</h2>
<ul>{blind_spots_html}</ul>
</body></html>
"""
    path = out_dir / "report.html"
    path.write_text(html, encoding="utf-8")
    return path


def _verdict_class(verdict: str) -> str:
    if verdict.startswith("CRITICAL"):
        return "crit"
    if verdict.startswith("FAIL"):
        return "fail"
    if verdict.startswith("WARN"):
        return "warn"
    return "pass"


def _svg_latency_chart(latency: dict[str, dict]) -> str:
    if not latency:
        return "<em>No latency data.</em>"
    items = list(latency.items())
    w, h = 900, 30 + 22 * len(items)
    max_p95 = max((l.get("p95", 0.0) for _, l in items), default=1.0) or 1.0
    svg = [f'<svg viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" role="img">']
    svg.append(f'<rect width="{w}" height="{h}" fill="#fff"/>')
    for i, (name, pct) in enumerate(items):
        y = 15 + i * 22
        bar_w = int((pct.get("p95", 0.0) / max_p95) * (w - 320))
        svg.append(
            f'<text x="0" y="{y + 4}" font-size="11" fill="#333">{_e(name)[:38]}</text>'
            f'<rect x="300" y="{y - 8}" width="{bar_w}" height="14" fill="#5a9"/>'
            f'<text x="{300 + bar_w + 4}" y="{y + 3}" font-size="11" fill="#333">'
            f'p95 {int(pct.get("p95",0))}ms · n={pct.get("count", 0)}</text>'
        )
    svg.append("</svg>")
    return "".join(svg)


def _e(s: Any) -> str:
    import html as _html
    return _html.escape(str(s), quote=True)


def write_all(run: RunReport, out_dir: Path) -> dict:
    """Entry point — writes all three artifacts. Returns paths."""
    out_dir.mkdir(parents=True, exist_ok=True)
    md = write_markdown(run, out_dir)
    html = write_html(run, out_dir)
    jsonl = write_findings_jsonl(run, out_dir)
    return {"md": str(md), "html": str(html), "findings": str(jsonl)}


__all__ = [
    "write_markdown",
    "write_html",
    "write_findings_jsonl",
    "write_all",
]
