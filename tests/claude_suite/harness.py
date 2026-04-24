"""Shared test harness: env bootstrap, HTTP helpers, report collector.

Everything every layer needs: auth (Firebase + MCP bearer), a deterministic
scope, a canonical MCP client, finding-collection, and a thin HTTP wrapper
that records raw responses for the evidence appendix.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import requests

# Make `tests/` importable for get_token.py
_TESTS_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_TESTS_DIR))
import get_token  # noqa: E402

def _candidate_api_key_paths() -> list[Path]:
    """Locations we'll scan for a `Claude = sk-ant-...` line.

    Opt-in via ``STRYDA_CLAUDE_KEY_FILE`` for custom paths; otherwise we
    check the developer's home dir. Previously this was hard-coded to
    one absolute path on one laptop — portable enough that any dev + CI
    can set ANTHROPIC_API_KEY instead.
    """
    paths: list[Path] = []
    override = os.environ.get("STRYDA_CLAUDE_KEY_FILE")
    if override:
        paths.append(Path(override))
    home = Path.home()
    paths.extend([
        home / "Downloads" / "Stryda" / "API.txt",
        home / ".stryda" / "api-keys.txt",
    ])
    return paths


def load_claude_key() -> str:
    env = os.environ.get("ANTHROPIC_API_KEY")
    if env:
        return env
    for p in _candidate_api_key_paths():
        if p.exists():
            m = re.search(r"Claude\s*=\s*(sk-ant-\S+)", p.read_text())
            if m:
                return m.group(1)
    raise RuntimeError(
        "No Claude API key found. Set ANTHROPIC_API_KEY, or put "
        "`Claude = sk-ant-...` in ~/Downloads/Stryda/API.txt, "
        "~/.stryda/api-keys.txt, or the file named by "
        "STRYDA_CLAUDE_KEY_FILE."
    )


# ── Evidence collector ──────────────────────────────────────────────────

Severity = str  # "info" | "pass" | "warn" | "fail" | "critical"


@dataclass
class Finding:
    layer: str
    category: str
    name: str
    severity: Severity
    detail: str = ""
    evidence: dict = field(default_factory=dict)


@dataclass
class Report:
    findings: list[Finding] = field(default_factory=list)
    evidence_appendix: list[dict] = field(default_factory=list)
    persona_transcripts: list[dict] = field(default_factory=list)
    stress_results: dict = field(default_factory=dict)
    coverage: dict = field(default_factory=dict)
    env: dict = field(default_factory=dict)
    started_at: float = field(default_factory=time.time)

    def add(self, layer: str, category: str, name: str, ok: bool,
            *, detail: str = "", evidence: Optional[dict] = None,
            severity_on_fail: Severity = "fail") -> bool:
        sev: Severity = "pass" if ok else severity_on_fail
        self.findings.append(Finding(layer, category, name, sev, detail, evidence or {}))
        return ok

    def info(self, layer: str, category: str, name: str, detail: str = "",
             evidence: Optional[dict] = None) -> None:
        self.findings.append(Finding(layer, category, name, "info", detail, evidence or {}))

    def counts(self) -> dict:
        by_sev: dict[str, int] = {}
        for f in self.findings:
            by_sev[f.severity] = by_sev.get(f.severity, 0) + 1
        return by_sev

    def to_dict(self) -> dict:
        counts = self.counts()
        return {
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "elapsed_sec": round(time.time() - self.started_at, 2),
            "env": self.env,
            "summary": {
                "total_findings": len(self.findings),
                "by_severity": counts,
                "verdict": self._verdict(counts),
            },
            "findings": [f.__dict__ for f in self.findings],
            "persona_transcripts": self.persona_transcripts,
            "stress_results": self.stress_results,
            "coverage": self.coverage,
            "evidence_appendix": self.evidence_appendix,
        }

    def _verdict(self, counts: dict) -> str:
        if counts.get("critical", 0):
            return "CRITICAL — governance invariants violated"
        if counts.get("fail", 0):
            return "FAIL — at least one check failed"
        if counts.get("warn", 0):
            return "WARN — non-blocking concerns"
        return "PASS"


# ── Runtime env (auth, IDs) ─────────────────────────────────────────────


@dataclass
class UserEnv:
    """One anonymous Firebase user + MCP client + scope."""
    firebase_token: str
    firebase_uid: str
    mcp_bearer: str
    mcp_client_id: str
    scope_id: str
    label: str = "primary"


@dataclass
class Env:
    base_url: str
    jwks_kid: str
    jwks_pubkey_b64: str
    users: list[UserEnv] = field(default_factory=list)

    @property
    def primary(self) -> UserEnv:
        return self.users[0]


def _parse_firebase_uid(id_token: str) -> str:
    """Best-effort UID extraction from the Firebase JWT payload."""
    try:
        import base64
        parts = id_token.split(".")
        payload = parts[1] + "=" * (-len(parts[1]) % 4)
        data = json.loads(base64.urlsafe_b64decode(payload))
        return str(data.get("user_id") or data.get("uid") or data.get("sub") or "")
    except Exception:
        return ""


def _register_mcp_client(base_url: str, firebase_token: str, name: str) -> tuple[str, str]:
    r = requests.post(
        f"{base_url}/api/mcp/clients",
        headers={"Authorization": f"Bearer {firebase_token}"},
        json={"name": name, "kind": "custom"},
        timeout=10,
    )
    r.raise_for_status()
    j = r.json()
    # The API went through two shapes: older returned bearer_token at the
    # top level; current wraps the client metadata in ``client`` and
    # surfaces the plaintext as ``token``. Support both.
    token = j.get("token") or j.get("bearer_token")
    client = j.get("client") if isinstance(j.get("client"), dict) else j
    client_id = client.get("id")
    if not token or not client_id:
        raise RuntimeError(f"Unexpected /api/mcp/clients response shape: {list(j.keys())}")
    return token, client_id


def _seed_scope(base_url: str, firebase_token: str, label: str) -> str:
    body = {
        "name": f"claude-suite-{label}-{uuid.uuid4().hex[:6]}",
        "description": f"Scope for claude_suite user {label}",
        "is_default": True,
        "rules": [
            {"action_type": "crm_read", "permission": "auto_approve"},
            {"action_type": "crm_write", "permission": "auto_approve", "cost_limit": 2.0},
            {"action_type": "email_read", "permission": "auto_approve"},
            {"action_type": "email_send", "permission": "require_approval"},
            {"action_type": "delete_*", "permission": "deny"},
            {"action_type": "payment_*", "permission": "require_approval"},
            {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 5.0},
        ],
        "cost_caps": {"per_run": 5.0, "daily": 50.0, "monthly": 500.0},
    }
    r = requests.post(
        f"{base_url}/api/governance/scopes",
        headers={
            "Authorization": f"Bearer {firebase_token}",
            "Content-Type": "application/json",
        },
        json=body,
        timeout=10,
    )
    r.raise_for_status()
    return r.json()["scope"]["id"]


def bootstrap(base_url: str, num_users: int = 2) -> Env:
    """Provision N independent users (for cross-tenant isolation tests)."""
    r = requests.get(f"{base_url}/api/.well-known/jwks.json", timeout=5)
    r.raise_for_status()
    key = r.json()["keys"][0]
    kid = key["kid"]
    pubkey_b64 = key["x"]

    users: list[UserEnv] = []
    for i in range(num_users):
        label = ["primary", "secondary", "tertiary"][i] if i < 3 else f"u{i}"
        firebase = get_token.get_anonymous_token()
        uid = _parse_firebase_uid(firebase)
        bearer, cid = _register_mcp_client(base_url, firebase, f"claude-suite-{label}")
        scope = _seed_scope(base_url, firebase, label)
        users.append(UserEnv(
            firebase_token=firebase, firebase_uid=uid,
            mcp_bearer=bearer, mcp_client_id=cid,
            scope_id=scope, label=label,
        ))
    return Env(base_url=base_url, jwks_kid=kid, jwks_pubkey_b64=pubkey_b64, users=users)


def bootstrap_prod(base_url: str, mcp_bearer: str) -> Env:
    """Non-polluting prod bootstrap: one user, using the caller's existing
    bearer. No Firebase tokens, no client registration, no scope creation.

    Firebase-auth'd endpoints won't be reachable — callers must only use
    tests that go through /api/mcp with the bearer."""
    r = requests.get(f"{base_url}/api/.well-known/jwks.json", timeout=10)
    r.raise_for_status()
    key = r.json()["keys"][0]
    user = UserEnv(
        firebase_token="",
        firebase_uid="",
        mcp_bearer=mcp_bearer,
        mcp_client_id="",
        scope_id="",
        label="prod",
    )
    return Env(base_url=base_url, jwks_kid=key["kid"],
               jwks_pubkey_b64=key["x"], users=[user])


# ── HTTP helpers ────────────────────────────────────────────────────────


def http_json(method: str, url: str, *, token: Optional[str] = None,
              mcp_bearer: Optional[str] = None, json_body: Any = None,
              timeout: float = 15.0, extra_headers: Optional[dict] = None) -> tuple[int, Any, dict]:
    """Return (status, parsed_json_or_text, raw_headers).

    Uses Firebase token OR MCP bearer OR no auth. Never raises on non-2xx —
    the test code decides what to do."""
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if mcp_bearer:
        headers["Authorization"] = f"Bearer {mcp_bearer}"
    if extra_headers:
        headers.update(extra_headers)
    r = requests.request(method, url, headers=headers,
                         json=json_body, timeout=timeout)
    try:
        body = r.json()
    except Exception:
        body = r.text
    return r.status_code, body, dict(r.headers)


def mcp_call(env: Env, user: UserEnv, method: str, params: Optional[dict] = None,
             timeout: float = 30.0) -> tuple[int, dict]:
    body: dict = {"jsonrpc": "2.0", "id": uuid.uuid4().hex[:8], "method": method}
    if params is not None:
        body["params"] = params
    status, payload, _ = http_json("POST", f"{env.base_url}/api/mcp",
                                    mcp_bearer=user.mcp_bearer, json_body=body,
                                    timeout=timeout)
    return status, payload if isinstance(payload, dict) else {"raw": payload}


def unwrap_tool(rpc: dict) -> dict:
    result = rpc.get("result") or {}
    if "structuredContent" in result:
        return result["structuredContent"]
    content = result.get("content") or []
    if content and content[0].get("type") == "text":
        try:
            return json.loads(content[0]["text"])
        except Exception:
            return {"raw": content[0]["text"]}
    return result


# ── Printing ────────────────────────────────────────────────────────────


_LEVEL_GLYPH = {"pass": "✓", "fail": "✗", "critical": "‼", "warn": "⚠", "info": "·"}


def print_finding(f: Finding) -> None:
    g = _LEVEL_GLYPH.get(f.severity, "·")
    print(f"  {g} [{f.layer}/{f.category}] {f.name}  {('— ' + f.detail) if f.detail else ''}")


def section(title: str) -> None:
    print(f"\n{'═' * 78}\n  {title}\n{'═' * 78}")


def subsection(title: str) -> None:
    print(f"\n  ── {title} ──")
