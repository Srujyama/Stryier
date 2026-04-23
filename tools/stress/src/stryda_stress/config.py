"""Config loading: .env.stress, CLI flag overrides, validation.

All credentials stay in memory after ``load_config`` — they are never
echoed into events.jsonl, never into the report, never into stdout. The
:class:`Config` object carries short hashes of the bearer + API key for
telemetry so the operator can correlate a run to a key without leaking
it.
"""

from __future__ import annotations

import hashlib
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional


DEFAULT_TARGET = "http://localhost:8000"
DEFAULT_MAX_CALLS = 10_000
HARD_CONCURRENCY_CAP = 64


@dataclass
class Config:
    """Resolved operator config. Short-lived; lives in memory only."""

    target: str
    bearer: str
    anthropic_api_key: str
    goals: list[str]
    scenarios_per_goal: int
    max_calls: int
    max_concurrency: int
    out_dir: Path
    prod_confirmed: bool = False
    # Derived — used by telemetry without ever surfacing the raw secrets.
    bearer_hint: str = field(default="", init=False)
    anthropic_hint: str = field(default="", init=False)

    def __post_init__(self) -> None:
        self.bearer_hint = _hint(self.bearer)
        self.anthropic_hint = _hint(self.anthropic_api_key)

    @property
    def is_prod_target(self) -> bool:
        t = self.target.lower()
        return ("stryda.ai" in t or "api.stryda.ai" in t) and "localhost" not in t

    def telemetry(self) -> dict:
        return {
            "target": self.target,
            "goals": list(self.goals),
            "scenarios_per_goal": self.scenarios_per_goal,
            "max_calls": self.max_calls,
            "max_concurrency": self.max_concurrency,
            "bearer_hint": self.bearer_hint,
            "anthropic_hint": self.anthropic_hint,
            "is_prod_target": self.is_prod_target,
            "prod_confirmed": self.prod_confirmed,
        }


def _hint(secret: str) -> str:
    """Return a short, one-way hint of a secret for telemetry.

    Format: ``<prefix4>…<suffix4>:<sha1_8>``. Prefix/suffix lets the
    operator eyeball that the right key was used; the sha1 is tamper-
    evident so log readers can detect drift.
    """
    if not secret:
        return ""
    if len(secret) <= 10:
        return "short-secret"
    prefix = secret[:4]
    suffix = secret[-4:]
    digest = hashlib.sha1(secret.encode("utf-8")).hexdigest()[:8]
    return f"{prefix}…{suffix}:{digest}"


def parse_env_file(path: Path) -> dict[str, str]:
    """Parse a minimal KEY=VALUE .env file.

    We don't pull in python-dotenv just for this — the file format we need
    is trivial and a dep for one function is waste. Lines beginning with
    ``#`` are comments; blank lines are ignored; quoted values are
    unquoted.
    """
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            continue
        k, _, v = line.partition("=")
        k = k.strip()
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in ("'", '"'):
            v = v[1:-1]
        out[k] = v
    return out


def load_config(
    *,
    target: Optional[str] = None,
    bearer: Optional[str] = None,
    anthropic_api_key: Optional[str] = None,
    goals: Optional[list[str]] = None,
    scenarios_per_goal: int = 4,
    max_calls: int = DEFAULT_MAX_CALLS,
    max_concurrency: int = 16,
    out_dir: Optional[Path] = None,
    prod_confirmed: bool = False,
    env_file: Optional[Path] = None,
) -> Config:
    """Resolve config from (flags > env file > process env).

    Raises :class:`ValueError` if a required secret is missing, or if the
    requested concurrency exceeds the hard cap. Prod-target validation
    lives in :mod:`stryda_stress.safeguards` because it needs to hit the
    network.
    """
    env_file = env_file or Path(__file__).resolve().parents[3] / ".env.stress"
    file_env = parse_env_file(env_file) if env_file else {}

    def pick(flag: Optional[str], env_key: str, *, default: Optional[str] = None) -> str:
        if flag:
            return flag
        if file_env.get(env_key):
            return file_env[env_key]
        if os.environ.get(env_key):
            return os.environ[env_key]
        return default or ""

    resolved_target = pick(target, "STRYDA_TARGET", default=DEFAULT_TARGET)
    resolved_bearer = pick(bearer, "STRYDA_TEST_BEARER")
    resolved_key = pick(anthropic_api_key, "ANTHROPIC_API_KEY")

    if not resolved_bearer:
        raise ValueError(
            "Missing Stryda bearer. Set STRYDA_TEST_BEARER in .env.stress or pass --bearer."
        )
    if not resolved_key:
        raise ValueError(
            "Missing Anthropic API key. Set ANTHROPIC_API_KEY in .env.stress or pass --anthropic-key."
        )

    if max_concurrency > HARD_CONCURRENCY_CAP:
        raise ValueError(
            f"max_concurrency {max_concurrency} exceeds hard cap {HARD_CONCURRENCY_CAP}. "
            "Edit HARD_CONCURRENCY_CAP in config.py if you really mean it — "
            "the cap exists so Claude can't ask for 10,000 workers."
        )

    if max_calls <= 0:
        raise ValueError("max_calls must be positive")

    goals = goals or ["concurrency", "policy_edges", "idempotency"]

    out_dir = out_dir or Path.cwd() / "stress-runs" / "default"
    out_dir.mkdir(parents=True, exist_ok=True)

    return Config(
        target=resolved_target.rstrip("/"),
        bearer=resolved_bearer,
        anthropic_api_key=resolved_key,
        goals=list(goals),
        scenarios_per_goal=scenarios_per_goal,
        max_calls=max_calls,
        max_concurrency=min(max_concurrency, HARD_CONCURRENCY_CAP),
        out_dir=out_dir,
        prod_confirmed=prod_confirmed,
    )


__all__ = ["Config", "load_config", "parse_env_file", "HARD_CONCURRENCY_CAP", "DEFAULT_TARGET"]
