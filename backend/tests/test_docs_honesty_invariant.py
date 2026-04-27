"""F11 docs-honesty: pin known fabrications out of marketing/src/pages/docs.

The previous version of the docs pages invented endpoints, package
names, GitHub repos, install URLs, JWKS paths, and an entire YAML
policy grammar. Caught and rewritten 2026-04-26 (F11).

This test scans the docs source for the specific fabricated
strings + the key facts the docs MUST cite correctly. New
fabrications that match the same patterns trip the suite before
they ship.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest


REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DOCS_DIR = REPO_ROOT / "marketing" / "src" / "pages" / "docs"
DOCS_FILES = list(DOCS_DIR.glob("*.astro"))

# Read the user-visible body of every docs page (strip Astro frontmatter
# `--- ... ---` and `/** ... */` comment blocks). The frontmatter is not
# rendered to the browser, so warnings like "do not re-introduce
# fictional-grammar:" can mention the bad pattern without tripping the
# test. Only the rendered body matters for honesty.
_FRONTMATTER = re.compile(r"^---\n.*?\n---\n", re.DOTALL)
_BLOCK_COMMENT = re.compile(r"/\*[\s\S]*?\*/")
_LINE_COMMENT = re.compile(r"^\s*//.*$", re.MULTILINE)


def _docs_text() -> str:
    out = []
    for f in DOCS_FILES:
        body = f.read_text(encoding="utf-8")
        body = _FRONTMATTER.sub("", body, count=1)  # strip leading --- block
        body = _BLOCK_COMMENT.sub("", body)
        body = _LINE_COMMENT.sub("", body)
        out.append(body)
    return "\n\n".join(out)


def test_no_fabricated_install_endpoint():
    """Previous docs claimed `curl https://stryda.ai/install/verifier | sh`.
    That URL serves the SPA HTML — running it as a shell script would
    fail noisily. No such endpoint exists. Don't re-introduce."""
    text = _docs_text()
    assert "install/verifier" not in text, (
        "Docs reference stryda.ai/install/verifier — that endpoint "
        "doesn't exist; the URL serves the SPA HTML. Remove or replace."
    )


def test_no_fabricated_pypi_package_stryda_verifier():
    """Previous docs claimed `pip install stryda-verifier`. No such
    PyPI package exists or is planned. The verifier today is in-process."""
    text = _docs_text()
    assert "pip install stryda-verifier" not in text, (
        "Docs reference `pip install stryda-verifier` — no such "
        "PyPI package exists. Verification today is via any standard "
        "JWT library against the published JWKS."
    )


def test_no_fabricated_cli_binaries():
    """Previous docs claimed `stryda-export` and (then-fictional)
    `stryda-verify` CLIs. ``tools/stryda-verify`` was shipped 2026-04-26
    and is now allowed; ``stryda-export`` still doesn't exist and stays
    on the deny-list."""
    text = _docs_text()
    bad = []
    if "stryda-export " in text:
        bad.append("stryda-export")
    # If a doc claims `stryda-verify`, that CLI must actually exist on disk.
    repo_root = Path(__file__).resolve().parent.parent.parent
    if "stryda-verify" in text:
        cli_path = repo_root / "tools" / "stryda-verify"
        assert cli_path.exists(), (
            f"Docs reference `stryda-verify` but {cli_path} does not exist. "
            "Either ship the CLI or remove the reference."
        )
    assert not bad, (
        f"Docs reference CLI binaries that don't exist: {bad}. "
        "Use /api/governance/ledger/verify or a JWT library against "
        "the JWKS instead."
    )


def test_jwks_url_is_correct():
    """The published JWKS lives at mcp.stryda.ai/api/.well-known/jwks.json
    (NOT stryda.ai/.well-known/jwks.json — that path 404s in production).
    Any JWKS reference in docs must use the correct URL."""
    text = _docs_text()

    # If /.well-known/jwks.json appears at all, it must be on the api host
    # AND under /api/.well-known/.
    bad_url = re.compile(r"https?://stryda\.ai/\.well-known/jwks\.json")
    assert not bad_url.search(text), (
        "Docs reference https://stryda.ai/.well-known/jwks.json — "
        "that path 404s. Use https://mcp.stryda.ai/api/.well-known/jwks.json."
    )


def test_sdk_install_does_not_claim_published_packages():
    """Until the SDKs are actually published to PyPI / npm, the install
    instructions must not pretend they are. The packages ARE there in
    packages/, just not on the registries yet — so the instructions
    point at the source."""
    text = _docs_text()

    # The bare `pip install stryda-sdk` (without `-e packages/`) implies
    # PyPI, which isn't published yet. Same for `npm install @stryda/sdk`
    # which is also wrong on the package name (real name is `stryda-sdk`,
    # no scope).
    bad_patterns = [
        (
            r"^pip install stryda-sdk\s*$",
            "pip install stryda-sdk on its own line implies PyPI publication, "
            "but stryda-sdk isn't published yet. Use `pip install -e "
            "packages/stryda-sdk-python` until it is.",
        ),
        (
            r"npm install @stryda/sdk",
            "npm install @stryda/sdk uses the wrong package name "
            "(real name is stryda-sdk, no scope) AND implies npm "
            "publication that hasn't happened. Use the from-source "
            "install instructions until publication.",
        ),
    ]
    failures = []
    for pattern, msg in bad_patterns:
        if re.search(pattern, text, re.MULTILINE):
            failures.append(msg)
    assert not failures, "\n  - ".join(["Bad SDK install commands:"] + failures)


def test_api_path_is_correctly_prefixed():
    """The SDK route is /api/v1/check-action and /api/v1/record-outcome.
    Bare /v1/check-action (no /api prefix) is wrong — the route is mounted
    under the /api prefix everywhere else in the codebase."""
    text = _docs_text()
    bad = re.findall(r"\bPOST\s+/v1/(check-action|record-outcome)", text)
    assert not bad, (
        f"Docs reference /v1/ paths without the /api/ prefix: {bad}. "
        "The real routes are /api/v1/check-action and /api/v1/record-outcome."
    )


def test_api_host_is_correct():
    """The SDK base URL is https://mcp.stryda.ai (NOT api.stryda.ai —
    that subdomain doesn't resolve)."""
    text = _docs_text()
    bad = re.findall(r"\bapi\.stryda\.ai\b", text)
    assert not bad, (
        f"Docs reference api.stryda.ai — that subdomain doesn't exist. "
        "The real host is mcp.stryda.ai."
    )


def test_no_fabricated_yaml_policy_grammar():
    """The previous docs invented an `allow_when:` / `escalate_when:` /
    `deny_when:` YAML grammar that has no backend implementation.
    Real policies are JSON config rows on GovernancePolicy with
    policy_type ∈ {approval, cost_limit, pii_handling, content_filter,
    rate_limit, timeout}. Don't re-introduce the YAML grammar."""
    text = _docs_text()
    bad = []
    for invented in ("allow_when:", "escalate_when:", "deny_when:",
                     "deny_when_rate_exceeded:",
                     "escalate_when_budget_above:"):
        if invented in text:
            bad.append(invented)
    assert not bad, (
        f"Docs use the fabricated YAML policy grammar: {bad}. The real "
        "shape is GovernancePolicy rows with policy_type + JSON config. "
        "See docs/policies.astro for the corrected version."
    )
