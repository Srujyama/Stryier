"""``python -m stryda_stress`` entry point.

Subcommands:

* ``run``     — full flow: preflight → probes → design → run → verify → report.
* ``report``  — regenerate ``report.md`` / ``report.html`` from an existing
               ``events.jsonl`` + ``run.json`` inside an existing run dir.
* ``replay``  — rerun a single recorded scenario deterministically.

The CLI is the only place where secrets meet argv. Everything below
takes them as attributes of :class:`Config`.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from pathlib import Path
from typing import Optional

from .config import Config, DEFAULT_TARGET, HARD_CONCURRENCY_CAP, load_config
from .designer import Designer, ScenarioSpec, VALID_GOALS
from .events import EventWriter, StressEvent
from .probes import run_probes
from .runner import RunReport, run_scenarios
from .safeguards import SafeguardError, run_all_preflight
from . import report as report_mod


logger = logging.getLogger("stryda_stress")


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="stryda-stress",
        description="Internal agent-factory for stress-testing Stryda's pipeline.",
    )
    sub = p.add_subparsers(dest="command", required=True)

    run_p = sub.add_parser("run", help="Design and run stress scenarios.")
    run_p.add_argument("--target", default=None,
                       help=f"Stryda base URL (default: {DEFAULT_TARGET}).")
    run_p.add_argument("--bearer", default=None,
                       help="Stryda MCP bearer. Else read from STRYDA_TEST_BEARER.")
    run_p.add_argument("--anthropic-key", default=None,
                       help="Anthropic API key. Else read from ANTHROPIC_API_KEY.")
    run_p.add_argument("--goals", default="concurrency,policy_edges,idempotency",
                       help=f"Comma-sep list of goals. Valid: {sorted(VALID_GOALS)}.")
    run_p.add_argument("--scenarios-per-goal", type=int, default=4)
    run_p.add_argument("--max-calls", type=int, default=2_000)
    run_p.add_argument("--max-concurrency", type=int, default=16)
    run_p.add_argument("--out", type=Path, default=None,
                       help="Output directory (default: ./stress-runs/<timestamp>/).")
    run_p.add_argument("--skip-probes", action="store_true")
    run_p.add_argument("--skip-designer", action="store_true",
                       help="Use --specs-file instead of calling Claude.")
    run_p.add_argument("--specs-file", type=Path, default=None,
                       help="JSON file containing a list of ScenarioSpec objects.")
    run_p.add_argument("--i-understand-i-am-stress-testing-production",
                       action="store_true",
                       help="Required confirmation for prod targets.")

    rep_p = sub.add_parser("report", help="Regenerate report from a run dir.")
    rep_p.add_argument("run_dir", type=Path)

    rpl_p = sub.add_parser("replay", help="Rerun one recorded scenario.")
    rpl_p.add_argument("scenario_dir", type=Path,
                       help="Path to a scenario-<id>/ directory inside a run dir.")
    rpl_p.add_argument("--target", default=None)
    rpl_p.add_argument("--bearer", default=None)
    rpl_p.add_argument("--anthropic-key", default=None)
    rpl_p.add_argument("--out", type=Path, default=None)

    return p


# ── Subcommand: run ────────────────────────────────────────────────────────


def _cmd_run(args: argparse.Namespace) -> int:
    goals = [g.strip() for g in args.goals.split(",") if g.strip()]
    out_dir = args.out or (
        Path("stress-runs") / time.strftime("%Y%m%dT%H%M%S", time.gmtime())
    )
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        config = load_config(
            target=args.target,
            bearer=args.bearer,
            anthropic_api_key=args.anthropic_key,
            goals=goals,
            scenarios_per_goal=args.scenarios_per_goal,
            max_calls=args.max_calls,
            max_concurrency=args.max_concurrency,
            out_dir=out_dir,
            prod_confirmed=getattr(args, "i_understand_i_am_stress_testing_production", False),
        )
    except ValueError as e:
        print(f"config error: {e}", file=sys.stderr)
        return 2

    try:
        tools_body = run_all_preflight(config)
    except SafeguardError as e:
        print(f"safeguard: {e}", file=sys.stderr)
        return 3

    print(f"→ target={config.target}")
    print(f"→ max_calls={config.max_calls} max_concurrency={config.max_concurrency}")
    tools_list = ((tools_body or {}).get("result") or {}).get("tools") or []
    print(f"→ tools exposed by target: {len(tools_list)}")

    with EventWriter(out_dir / "events.jsonl") as events:
        # Preflight bookkeeping.
        events.write(StressEvent(
            scenario_id="_preflight", phase="scenario_started",
            detail="stryda-stress run",
            extra={"config": config.telemetry()},
        ))

        probe_results = []
        if not args.skip_probes:
            print("→ running probes …")
            probe_results = run_probes(
                target=config.target, bearer=config.bearer, events=events,
            )
            for p in probe_results:
                mark = "✓" if p.ok else "✗"
                print(f"   {mark} [{p.severity}] {p.name} — {p.detail}")

        # Scenarios.
        specs: list[ScenarioSpec]
        if args.skip_designer:
            if not args.specs_file or not args.specs_file.exists():
                print("--skip-designer requires --specs-file pointing to a valid JSON.",
                      file=sys.stderr)
                return 2
            raw = json.loads(args.specs_file.read_text(encoding="utf-8"))
            specs = [ScenarioSpec.model_validate(item) for item in raw]
        else:
            print(f"→ calling designer (goals={goals}) …")
            designer = Designer(api_key=config.anthropic_api_key)
            events.write(StressEvent(
                scenario_id="_preflight", phase="designer_called",
                detail=f"goals={goals}",
            ))
            specs = designer.design(
                goals=goals,
                scenarios_per_goal=config.scenarios_per_goal,
                max_calls=config.max_calls,
                max_concurrency=config.max_concurrency,
            )
            (out_dir / "scenarios.json").write_text(
                json.dumps([s.model_dump() for s in specs], indent=2, default=str),
                encoding="utf-8",
            )
        print(f"→ {len(specs)} scenarios to run.")

        # Persist per-scenario scratch for --replay.
        for spec in specs:
            sdir = out_dir / f"scenario-{spec.id}"
            sdir.mkdir(parents=True, exist_ok=True)
            (sdir / "spec.json").write_text(
                json.dumps(spec.model_dump(), indent=2, default=str),
                encoding="utf-8",
            )

        print("→ executing scenarios …")
        run = run_scenarios(
            config=config, specs=specs, events=events,
            probe_results=probe_results,
        )

    # Snapshot RunReport to disk so `report` subcommand can regenerate.
    (out_dir / "run.json").write_text(
        json.dumps(run.__dict__, indent=2, default=str), encoding="utf-8",
    )

    paths = report_mod.write_all(run, out_dir)
    print(f"→ report.md  → {paths['md']}")
    print(f"→ report.html→ {paths['html']}")
    print(f"→ findings   → {paths['findings']}")

    # Return non-zero if any critical finding was recorded, so CI callers
    # can gate on this without parsing the report.
    with open(paths["findings"], "r", encoding="utf-8") as fp:
        for line in fp:
            f = json.loads(line)
            if f.get("severity") == "critical" and not f.get("ok"):
                return 1
    return 0


# ── Subcommand: report ─────────────────────────────────────────────────────


def _cmd_report(args: argparse.Namespace) -> int:
    run_dir: Path = args.run_dir
    if not (run_dir / "run.json").exists():
        print(f"No run.json in {run_dir}", file=sys.stderr)
        return 2
    payload = json.loads((run_dir / "run.json").read_text(encoding="utf-8"))
    run = RunReport()
    for k, v in payload.items():
        setattr(run, k, v)
    paths = report_mod.write_all(run, run_dir)
    print(f"report.md   → {paths['md']}")
    print(f"report.html → {paths['html']}")
    print(f"findings    → {paths['findings']}")
    return 0


# ── Subcommand: replay ─────────────────────────────────────────────────────


def _cmd_replay(args: argparse.Namespace) -> int:
    sdir: Path = args.scenario_dir
    spec_path = sdir / "spec.json"
    if not spec_path.exists():
        print(f"No spec.json in {sdir}", file=sys.stderr)
        return 2
    spec = ScenarioSpec.model_validate(
        json.loads(spec_path.read_text(encoding="utf-8"))
    )

    out_dir = args.out or (sdir.parent / f"replay-{spec.id}-{int(time.time())}")
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        config = load_config(
            target=args.target, bearer=args.bearer,
            anthropic_api_key=args.anthropic_key,
            goals=[spec.goal],
            scenarios_per_goal=1,
            max_calls=spec.tool_calls,
            max_concurrency=spec.concurrency,
            out_dir=out_dir,
        )
    except ValueError as e:
        print(f"config error: {e}", file=sys.stderr)
        return 2

    try:
        run_all_preflight(config)
    except SafeguardError as e:
        print(f"safeguard: {e}", file=sys.stderr)
        return 3

    with EventWriter(out_dir / "events.jsonl") as events:
        run = run_scenarios(config=config, specs=[spec], events=events)
    (out_dir / "run.json").write_text(
        json.dumps(run.__dict__, indent=2, default=str), encoding="utf-8",
    )
    report_mod.write_all(run, out_dir)
    print(f"→ replayed into {out_dir}")
    return 0


# ── Entry ──────────────────────────────────────────────────────────────────


def main(argv: Optional[list[str]] = None) -> int:
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    args = _parser().parse_args(argv)
    if args.command == "run":
        return _cmd_run(args)
    if args.command == "report":
        return _cmd_report(args)
    if args.command == "replay":
        return _cmd_replay(args)
    print(f"unknown command {args.command}", file=sys.stderr)
    return 2


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
