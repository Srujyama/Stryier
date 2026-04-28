"""``stryda`` CLI — login / logout / whoami / quickstart.

Backed by the OAuth 2.0 Device Authorization Grant flow at
``/api/v1/auth/device/*``. The CLI:

  1. ``stryda login`` — POSTs /auth/device/start, prints the user-code
     and verification URL, polls /auth/device/poll until the user
     approves in their browser, writes the resulting plaintext key to
     ``~/.config/stryda/credentials``. Subsequent ``StrydaClient()``
     calls read the key from disk if no env var is set.

  2. ``stryda logout`` — wipes ``~/.config/stryda/credentials``.

  3. ``stryda whoami`` — calls ``GET /api/v1/whoami`` (or whatever the
     equivalent ends up being) and prints the resolved user. v1: prints
     the key prefix from disk so the user can sanity-check what's
     active without a network roundtrip.

  4. ``stryda quickstart`` — runs the embedded quickstart against the
     configured key. Same body as ``examples/quickstart.py``.

Credentials file format (``~/.config/stryda/credentials``):

    [default]
    api_key = stryda_live_...
    base_url = https://mcp.stryda.ai

INI-style. Profiles supported via ``--profile <name>`` so a developer
can hold dev + prod keys side by side without flipping env vars.

Resolution order (matches ``StrydaClient``):

  1. Explicit ``api_key=`` / ``base_url=`` kwarg
  2. ``STRYDA_API_KEY`` / ``STRYDA_BASE_URL`` env vars
  3. ``~/.config/stryda/credentials`` (this file)
  4. raise StrydaError

Security notes:

  * The credentials file is written ``mode=0o600`` (owner-readable
    only). On Windows we don't have POSIX permissions; we still write
    to an os-specific location and document the tradeoff.
  * ``logout`` removes the file rather than zeroing it. The OS may keep
    deleted blocks readable until overwritten — anyone with disk
    forensics on your laptop can theoretically recover. For typical
    threat models (lost laptop) revoke the key in the dashboard
    instead, which is what kills it server-side.
"""

from __future__ import annotations

import argparse
import configparser
import json
import os
import sys
import time
from pathlib import Path
from typing import Optional

import httpx

from . import __version__
from .client import _DEFAULT_BASE_URL, _ENV_API_KEY, _ENV_BASE_URL


# ── Config locations ──────────────────────────────────────────────────


def _config_dir() -> Path:
    """Cross-platform config dir — XDG on Linux/macOS, AppData on Windows.

    We deliberately avoid pulling in ``platformdirs`` to keep the SDK
    dependency-light. The two-line implementation here matches what
    most Python CLIs do.
    """
    if sys.platform == "win32":
        base = os.environ.get("APPDATA")
        if base:
            return Path(base) / "stryda"
    base = os.environ.get("XDG_CONFIG_HOME")
    if base:
        return Path(base) / "stryda"
    return Path.home() / ".config" / "stryda"


def _credentials_path() -> Path:
    return _config_dir() / "credentials"


# ── Read / write credentials ──────────────────────────────────────────


def _load_credentials(profile: str = "default") -> Optional[tuple[str, str]]:
    """Return ``(api_key, base_url)`` from ``~/.config/stryda/credentials``,
    or ``None`` if the profile / file is missing."""
    path = _credentials_path()
    if not path.exists():
        return None
    cfg = configparser.ConfigParser()
    try:
        cfg.read(path)
    except configparser.Error:
        return None
    if profile not in cfg:
        return None
    section = cfg[profile]
    api_key = section.get("api_key", "")
    base_url = section.get("base_url", _DEFAULT_BASE_URL)
    if not api_key:
        return None
    return api_key, base_url


def _save_credentials(api_key: str, base_url: str, profile: str = "default") -> Path:
    """Write the credentials file with restrictive permissions."""
    path = _credentials_path()
    path.parent.mkdir(parents=True, exist_ok=True)

    cfg = configparser.ConfigParser()
    if path.exists():
        cfg.read(path)
    cfg[profile] = {"api_key": api_key, "base_url": base_url}
    with path.open("w") as f:
        cfg.write(f)

    # Lock down permissions on POSIX. Best-effort on Windows.
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return path


def _delete_credentials(profile: str = "default") -> bool:
    path = _credentials_path()
    if not path.exists():
        return False
    cfg = configparser.ConfigParser()
    cfg.read(path)
    if profile in cfg:
        del cfg[profile]
    if cfg.sections():
        # Other profiles still exist — rewrite without the deleted one.
        with path.open("w") as f:
            cfg.write(f)
    else:
        # Last profile — remove the file.
        path.unlink()
    return True


# Public — used by ``StrydaClient`` to read the credentials file as a
# fallback after env-var resolution.
def credentials_for_profile(profile: str = "default") -> Optional[tuple[str, str]]:
    """Public accessor: return ``(api_key, base_url)`` or ``None``.

    ``StrydaClient`` calls this when neither the kwarg nor the env-var
    is set, so a CLI-logged-in user gets implicit auth with no
    boilerplate.
    """
    return _load_credentials(profile)


# ── login command ─────────────────────────────────────────────────────


def cmd_login(args: argparse.Namespace) -> int:
    base_url = (args.base_url or os.environ.get(_ENV_BASE_URL) or _DEFAULT_BASE_URL).rstrip("/")
    client_name = args.client_name or _default_client_name()
    expected_email = (args.expected_email or "").strip().lower()

    # 1. Start the device flow.
    print(f"→ Logging in to {base_url}…")
    try:
        with httpx.Client(timeout=15.0) as http:
            res = http.post(
                f"{base_url}/api/v1/auth/device/start",
                json={"client_name": client_name},
            )
            res.raise_for_status()
            start = res.json()
    except httpx.HTTPError as e:
        print(f"✗ Could not reach Stryda: {e}", file=sys.stderr)
        return 1

    user_code = start["user_code"]
    verification_uri = start["verification_uri"]
    verification_uri_complete = start.get("verification_uri_complete") or verification_uri
    interval = max(int(start.get("interval", 5)), 1)
    expires_in = int(start.get("expires_in", 600))

    print()
    print("  Visit:  " + verification_uri_complete)
    print("  Code:   " + user_code)
    print()
    print("Waiting for approval (you have %d minutes)…" % (expires_in // 60))

    # 2. Poll for approval.
    device_code = start["device_code"]
    deadline = time.monotonic() + expires_in
    api_key: Optional[str] = None
    approved_email: str = ""
    while time.monotonic() < deadline:
        time.sleep(interval)
        try:
            with httpx.Client(timeout=10.0) as http:
                poll = http.post(
                    f"{base_url}/api/v1/auth/device/poll",
                    json={"device_code": device_code},
                )
                poll.raise_for_status()
                body = poll.json()
        except httpx.HTTPError as e:
            print(f"✗ Poll failed: {e}", file=sys.stderr)
            return 1

        status = body.get("status", "")
        if status == "authorization_pending":
            continue
        if status == "slow_down":
            interval += 2
            continue
        if status == "approved":
            api_key = body.get("api_key") or ""
            approved_email = (body.get("user_email") or "").strip()
            break
        if status == "access_denied":
            print("✗ Access denied (user clicked Deny, or the code was already used).", file=sys.stderr)
            return 1
        if status == "expired_token":
            print("✗ Code expired before approval. Run `stryda login` again.", file=sys.stderr)
            return 1
        # Unknown — keep polling but log it once.
        print(f"  (server returned status={status!r}, retrying)", file=sys.stderr)

    if not api_key:
        print("✗ Timed out waiting for approval.", file=sys.stderr)
        return 1

    # 3. Identity-binding check (session-fixation defense).
    #
    # The minted key is bound to whichever logged-in user clicked
    # Approve in the browser. Without confirming that user matches the
    # intended one, an attacker who learns the user_code (screencast,
    # phishing link with ?user_code=, shoulder-surf) can pre-empt the
    # approval from THEIR account, and we'd silently write THEIR key
    # to disk — every subsequent tool call would flow through the
    # attacker's ledger. Verify before persisting.
    if not approved_email:
        print(
            "✗ Server did not return the approving user's email. "
            "Refusing to save the key — please update your Stryda backend "
            "or pass --expected-email to bypass.",
            file=sys.stderr,
        )
        return 1
    if expected_email:
        if approved_email.lower() != expected_email:
            print(
                f"✗ Identity mismatch — server says key was approved by "
                f"{approved_email!r}, but you expected {expected_email!r}. "
                "Run `stryda login` again from a fresh terminal.",
                file=sys.stderr,
            )
            return 1
    elif args.yes:
        # Caller passed --yes (e.g. CI / scripted flow). Identity is
        # logged but no interactive confirm — caller assumed the risk.
        print(f"  Approved by: {approved_email} (--yes; not prompting)")
    elif sys.stdin.isatty():
        print()
        print(f"  Approved by: {approved_email}")
        try:
            answer = input("  Is that you? [y/N] ").strip().lower()
        except (EOFError, KeyboardInterrupt):
            answer = ""
        if answer not in ("y", "yes"):
            print("✗ Aborted — key NOT written to disk.", file=sys.stderr)
            return 1
    else:
        # Non-TTY without --yes / --expected-email: refuse rather than
        # silently trust. CI users should pass --expected-email so we
        # can verify, or --yes to acknowledge the risk.
        print(
            f"✗ Approved by {approved_email}, but stdin is not a TTY and "
            "neither --expected-email nor --yes was passed. Refusing to "
            "save the key without identity confirmation.",
            file=sys.stderr,
        )
        return 1

    path = _save_credentials(api_key, base_url, profile=args.profile)
    print(f"✓ Logged in as {approved_email}. Credentials written to {path} (chmod 600).")
    print(f"  Active profile: {args.profile}")
    print(f"  Key prefix:     {api_key[:16]}…")
    return 0


def _default_client_name() -> str:
    """Best-effort hostname so the user can recognize the CLI on the
    approve page."""
    import socket

    try:
        host = socket.gethostname()
    except Exception:  # noqa: BLE001
        host = "unknown"
    return f"Stryda CLI ({host})"


# ── logout / whoami / quickstart ──────────────────────────────────────


def cmd_logout(args: argparse.Namespace) -> int:
    if _delete_credentials(profile=args.profile):
        print(f"✓ Logged out (profile: {args.profile}).")
        return 0
    print(f"  No credentials for profile {args.profile!r}; nothing to do.")
    return 0


def cmd_whoami(args: argparse.Namespace) -> int:
    creds = _load_credentials(profile=args.profile)
    if not creds:
        print(
            f"Not logged in (profile: {args.profile}). Run `stryda login`.",
            file=sys.stderr,
        )
        return 1
    api_key, base_url = creds
    print(f"  Profile:  {args.profile}")
    print(f"  Base URL: {base_url}")
    print(f"  Key:      {api_key[:16]}…")
    print()
    print("(Use `stryda whoami --verify` to call the server.)")
    if not args.verify:
        return 0

    # Verify by calling /api/v1/check-action with a no-op tool. 401 →
    # the local key doesn't match the server. Otherwise we're good.
    try:
        with httpx.Client(timeout=10.0, headers={"x-api-key": api_key}) as http:
            res = http.post(
                f"{base_url}/api/v1/check-action",
                json={"tool": "example.demo", "action_type": "example.demo", "args": {}},
            )
    except httpx.HTTPError as e:
        print(f"✗ Could not reach Stryda: {e}", file=sys.stderr)
        return 1

    if res.status_code == 401:
        print(
            "✗ Server rejected the key (401). "
            "Run `stryda login` again to refresh.",
            file=sys.stderr,
        )
        return 1
    if res.status_code >= 500:
        print(f"✗ Server error {res.status_code}: {res.text[:200]}", file=sys.stderr)
        return 1
    print("✓ Server accepted the key.")
    return 0


def cmd_quickstart(args: argparse.Namespace) -> int:
    """Inline copy of examples/quickstart.py so the CLI works without
    importing from the examples directory."""
    from . import StrydaClient
    from . import DeniedError, PendingApprovalError, StrydaError, governed

    creds = _load_credentials(profile=args.profile)
    if creds is None and not os.environ.get(_ENV_API_KEY):
        print(
            "Not logged in. Run `stryda login` first, or set "
            "STRYDA_API_KEY in your environment.",
            file=sys.stderr,
        )
        return 1

    if creds:
        api_key, base_url = creds
        client = StrydaClient(api_key=api_key, base_url=base_url)
    else:
        client = StrydaClient()  # env-var fallback

    try:
        with client as stryda:
            with governed(
                stryda,
                tool="example.demo",
                action_type="example.demo",
                args={"hello": "world"},
                cost_estimate=0.0,
                agent_id="cli-quickstart",
            ) as decision:
                outcome = decision.record_outcome(
                    status="succeeded",
                    cost_usd=0.0,
                    provider_ref="cli-demo",
                )
        print("✓ Authorized + recorded.")
        print(f"  audit_id    = {outcome.get('audit_id')}")
        print(f"  recorded_at = {outcome.get('recorded_at')}")
        att = outcome.get("attestation") or ""
        print(f"  attestation = {att[:60]}{'…' if att else ''}")
        return 0
    except DeniedError as e:
        print(f"✗ Denied — {e.reason}", file=sys.stderr)
        return 1
    except PendingApprovalError as e:
        print(f"⏸ Escalated — escalation_id={e.escalation_id}", file=sys.stderr)
        return 1
    except StrydaError as e:
        print(f"✗ Stryda error — {e}", file=sys.stderr)
        return 1


# ── argparse wiring ───────────────────────────────────────────────────


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="stryda",
        description="Stryda CLI — log in, manage SDK credentials, run a quickstart.",
    )
    parser.add_argument(
        "--version", action="version", version=f"stryda-sdk {__version__}"
    )
    parser.add_argument(
        "--profile",
        default=os.environ.get("STRYDA_PROFILE", "default"),
        help="Profile name in the credentials file (default: 'default'). "
        "Useful for holding dev + prod keys on the same laptop.",
    )

    sub = parser.add_subparsers(dest="command", required=True)

    p_login = sub.add_parser("login", help="Log in via browser device flow.")
    p_login.add_argument("--base-url", default=None, help="Stryda host (default: https://mcp.stryda.ai)")
    p_login.add_argument("--client-name", default=None, help="Friendly name shown on the approve page.")
    p_login.add_argument(
        "--expected-email",
        default=None,
        help=(
            "Email the approving user is expected to be. Login fails if the "
            "minted key is bound to a different account. Required for "
            "non-interactive (non-TTY) use; recommended interactively. "
            "Defends against device-code hijacks where an attacker approves "
            "the flow from their own session."
        ),
    )
    p_login.add_argument(
        "--yes",
        action="store_true",
        help=(
            "Skip the interactive 'Is that you?' confirmation. Use only "
            "in trusted scripted contexts; --expected-email is safer."
        ),
    )
    p_login.set_defaults(func=cmd_login)

    p_logout = sub.add_parser("logout", help="Wipe local credentials.")
    p_logout.set_defaults(func=cmd_logout)

    p_who = sub.add_parser("whoami", help="Show the active profile.")
    p_who.add_argument(
        "--verify", action="store_true",
        help="Make a server round-trip to confirm the key is live.",
    )
    p_who.set_defaults(func=cmd_whoami)

    p_qs = sub.add_parser("quickstart", help="Run the embedded SDK quickstart.")
    p_qs.set_defaults(func=cmd_quickstart)

    return parser


def main(argv: Optional[list[str]] = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
