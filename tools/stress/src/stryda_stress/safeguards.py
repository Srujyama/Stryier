"""Production guardrails. The tool refuses to run unless these pass.

Principle: a runaway stress run against prod would burn rate-limit
buckets, pollute the hash-chain ledger with bogus rows (which are
*cryptographically valid* rows but noise from a compliance perspective),
and risk paging the operator's own oncall. Belt-and-braces here is the
right trade.
"""

from __future__ import annotations

import sys
from typing import Optional

import httpx

from .config import Config


class SafeguardError(RuntimeError):
    """Raised when a safeguard refuses to proceed."""


# ── Prod-target confirmation ───────────────────────────────────────────────


def _is_prod(target: str) -> bool:
    t = target.lower()
    return ("stryda.ai" in t or "api.stryda.ai" in t) and "localhost" not in t


def require_prod_confirmation(config: Config) -> None:
    """Refuse to run against prod without an explicit opt-in flag.

    The caller (``cli.py``) sets ``config.prod_confirmed=True`` when the
    operator passed ``--i-understand-i-am-stress-testing-production``.
    We also print the bearer hint so the operator can triple-check scope
    — a stress run against the wrong account is a recoverable mistake,
    but only if you catch it before it lands 10,000 rows.
    """
    if not _is_prod(config.target):
        return
    if not config.prod_confirmed:
        raise SafeguardError(
            f"target {config.target!r} looks like production. "
            "Re-run with --i-understand-i-am-stress-testing-production "
            "AND confirm the bearer is attached to a dedicated stress-test user."
        )
    # Surface the hint so a careless operator sees it before any calls go out.
    print(
        "  ⚠  PROD STRESS RUN CONFIRMED",
        f"target={config.target}",
        f"bearer={config.bearer_hint}",
        f"max_calls={config.max_calls}",
        sep="\n    ",
        file=sys.stderr,
    )


# ── Health check ───────────────────────────────────────────────────────────


def check_health(
    target: str,
    *,
    client: Optional[httpx.Client] = None,
    timeout: float = 10.0,
) -> None:
    """Refuse to run if the target ``/api/health`` isn't 200 OK.

    Better to bail early than to dogpile a degraded service. Network
    errors are surfaced the same way as a non-200 so DNS failures don't
    look like "the test succeeded, nothing to test against".
    """
    url = target.rstrip("/") + "/api/health"
    owns = client is None
    c = client or httpx.Client(timeout=timeout)
    try:
        try:
            res = c.get(url)
        except httpx.HTTPError as e:
            raise SafeguardError(
                f"Health check failed — could not reach {url}: {e}"
            ) from e
        if res.status_code != 200:
            raise SafeguardError(
                f"Health check failed — {url} returned HTTP {res.status_code}. "
                "Refusing to stress a degraded backend."
            )
    finally:
        if owns:
            c.close()


# ── Auth check ─────────────────────────────────────────────────────────────


def check_bearer(
    target: str,
    bearer: str,
    *,
    client: Optional[httpx.Client] = None,
    timeout: float = 10.0,
) -> dict:
    """Verify the bearer actually works by calling ``/api/mcp`` tools/list.

    Returns the tools/list response so the caller can sanity-check that
    the two governance tools are present. A 401/403 here beats discovering
    the bearer is dead after 5,000 events have landed in a half-broken
    state.
    """
    url = target.rstrip("/") + "/api/mcp"
    owns = client is None
    c = client or httpx.Client(timeout=timeout)
    try:
        try:
            res = c.post(
                url,
                headers={"Authorization": f"Bearer {bearer}"},
                json={"jsonrpc": "2.0", "id": "sg-1", "method": "tools/list"},
            )
        except httpx.HTTPError as e:
            raise SafeguardError(
                f"Auth check failed — could not reach {url}: {e}"
            ) from e
        if res.status_code in (401, 403):
            raise SafeguardError(
                f"Auth check failed — bearer rejected (HTTP {res.status_code}). "
                "Confirm the bearer is attached to a valid user."
            )
        if res.status_code != 200:
            raise SafeguardError(
                f"Auth check failed — tools/list returned HTTP {res.status_code}"
            )
        try:
            body = res.json()
        except Exception as e:
            raise SafeguardError(
                f"Auth check failed — tools/list response not JSON: {e}"
            ) from e

        tools = (body.get("result") or {}).get("tools") or []
        names = {t.get("name") for t in tools if isinstance(t, dict)}
        required = {"stryda.check_action", "stryda.record_outcome"}
        missing = required - names
        if missing:
            raise SafeguardError(
                f"Auth check failed — governance tools missing from tools/list: {missing}. "
                "Either the backend is old or the bearer is attached to a user "
                "whose scope hides the governance tools — which should never happen."
            )
        return body
    finally:
        if owns:
            c.close()


def run_all_preflight(config: Config, *, client: Optional[httpx.Client] = None) -> dict:
    """Full preflight in one call. Used by ``cli.py`` before any scenario.

    Returns the tools/list body so the CLI can log how many tools are
    registered on the target (useful sanity check if the governance tool
    surface ever grows past two).
    """
    require_prod_confirmation(config)
    check_health(config.target, client=client)
    return check_bearer(config.target, config.bearer, client=client)


__all__ = [
    "SafeguardError",
    "require_prod_confirmation",
    "check_health",
    "check_bearer",
    "run_all_preflight",
]
