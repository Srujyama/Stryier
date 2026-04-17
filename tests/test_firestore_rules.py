"""Structural tests for firestore.rules.

Running these against the real Firestore emulator would be ideal but would
require spinning up Node + the Firebase CLI in CI. Instead we parse the rules
file as text and assert the invariants we care about: user data is scoped to
the owner, global templates require admin or verified-human, anonymous users
can't write globally, etc.

If these fail, the rules are probably wrong — fix them AND verify in the
emulator before deploying.
"""
from pathlib import Path

import pytest


RULES = Path(__file__).resolve().parent.parent / "firestore.rules"


@pytest.fixture(scope="module")
def rules_text() -> str:
    return RULES.read_text()


# ── Existence / version ────────────────────────────────────────────────

def test_rules_file_exists():
    assert RULES.is_file()


def test_rules_v2(rules_text):
    assert "rules_version = '2'" in rules_text


# ── User-scoped access ─────────────────────────────────────────────────

def test_user_profile_scoped_to_owner(rules_text):
    """users/{userId} — only the owner can read/write their profile."""
    assert "match /users/{userId}" in rules_text
    assert "request.auth.uid == userId" in rules_text


def test_user_subcollections_recursive(rules_text):
    """users/{userId}/{document=**} — recursive match for any subcollection."""
    assert "users/{userId}/{document=**}" in rules_text


# ── Anonymous-provider protection ──────────────────────────────────────

def test_anonymous_users_blocked_from_template_writes(rules_text):
    """Global templates must not accept writes from anonymous sessions."""
    assert "sign_in_provider" in rules_text
    # The new helper excludes anonymous explicitly
    assert "'anonymous'" in rules_text or '"anonymous"' in rules_text


def test_template_writes_require_admin_or_verified(rules_text):
    """Writes to /templates must go through either admin or verified-human gate."""
    assert "isAdmin" in rules_text
    assert "isVerifiedHuman" in rules_text


def test_admin_claim_is_checked(rules_text):
    """admin custom claim is server-set; nothing client-side can forge it."""
    assert "request.auth.token.admin" in rules_text


def test_email_verified_is_checked(rules_text):
    """Verified email gate stops unverified sessions from seeding templates."""
    assert "email_verified" in rules_text


# ── Auth presence ──────────────────────────────────────────────────────

def test_all_matches_require_auth(rules_text):
    """Every top-level match block should check request.auth != null somewhere."""
    # Count "allow ... if" lines and ensure they reference auth.
    lines = [ln.strip() for ln in rules_text.splitlines() if ln.strip().startswith("allow")]
    assert len(lines) >= 3, "Expected at least 3 allow rules"
    # Each allow line must reference isSignedIn, isOwner, isAdmin, or auth directly.
    for line in lines:
        assert (
            "isSignedIn" in line
            or "isOwner" in line
            or "isAdmin" in line
            or "isVerifiedHuman" in line
            or "request.auth" in line
        ), f"Allow rule without auth gate: {line}"


def test_no_allow_read_write_if_true(rules_text):
    """Catch copy-paste disasters where someone leaves `if true`."""
    assert "if true" not in rules_text
    assert ": true;" not in rules_text.replace("== true", "")  # ignore `== true` comparisons


def test_no_wildcard_open_document(rules_text):
    """Catch the classic firestore footgun: `match /{document=**}` with allow."""
    lines = rules_text.splitlines()
    for i, line in enumerate(lines):
        if "match /{document=**}" in line:
            # A bare top-level wildcard match is a red flag. We don't want it
            # at all in this app.
            pytest.fail(f"Top-level wildcard match at line {i}: {line}")


# ── Helper functions are defined ───────────────────────────────────────

def test_helper_functions_present(rules_text):
    for helper in ("function isSignedIn", "function isOwner", "function isAdmin", "function isVerifiedHuman"):
        assert helper in rules_text, f"missing helper: {helper}"
