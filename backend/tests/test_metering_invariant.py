"""F7: regression test that pins the metering rule against drift.

F6.3 found that ``marketing/src/content/pricing.ts`` (the FAQ shown
to every prospect) and ``backend/billing_overage.py`` (the code that
posts UsageRecords to Stripe) tell OPPOSITE stories about whether
denied calls count toward the meter:

  pricing.ts FAQ:  "Only successful action checks are metered.
                    Denied calls, replays, and read-only checks
                    do not count."
  billing_overage  "denied + escalated + authorized all count toward
   code-comment:    the meter per the pricing FAQ ('denied calls
                    count — you paid to know')."

The operator hasn't yet picked which side is correct. THIS TEST does
not pick a side either — it asserts the two sources AGREE. If the
FAQ says "denied = free", the SQL must filter on
``authorization_result``. If the FAQ says "denied = counted", the
SQL must count all rows.

Whichever side the operator picks, this test goes green; any future
drift trips it. The test refuses to silently fail when both sides
are inconsistent (today's state).
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest


# ── Source-of-truth helpers ─────────────────────────────────────────


REPO_ROOT = Path(__file__).resolve().parent.parent.parent
PRICING_TS = REPO_ROOT / "marketing" / "src" / "content" / "pricing.ts"
OVERAGE_PY = REPO_ROOT / "backend" / "billing_overage.py"


def _faq_says_denied_is_free() -> bool:
    """Read pricing.ts and return whether the FAQ promises that
    denied calls do NOT count toward the meter."""
    text = PRICING_TS.read_text()
    free_phrases = [
        r"denied[^\n]*do not count",
        r"denied calls[^\n]*are free",
        r"only successful[^\n]*checks are metered",
    ]
    counted_phrases = [
        r"denied[^\n]*count toward",
        r"denied calls count",
        r"all decisions[^\n]*count",
    ]
    has_free = any(re.search(p, text, re.IGNORECASE) for p in free_phrases)
    has_counted = any(re.search(p, text, re.IGNORECASE) for p in counted_phrases)
    if has_free and has_counted:
        pytest.fail(
            "pricing.ts contains BOTH 'denied = free' and 'denied = counted' "
            "phrasing. The FAQ has to pick one — operator decision in "
            "docs/loop-question-2026-04-26-metering-mismatch.md."
        )
    if not has_free and not has_counted:
        pytest.fail(
            "pricing.ts has no recognizable metering-rule statement. The "
            "FAQ entry 'What counts as an action?' must say one of: "
            "'denied calls do not count' / 'denied calls are free' / "
            "'all decisions count'. Update this regex if the wording "
            "evolved."
        )
    return has_free


def _backend_filters_denied_out() -> bool:
    """Read billing_overage.py and return whether the SQL counts
    only authorized rows (denied = free) or all rows (denied = counted).

    The current SQL is ``select(func.count(AccountabilityLedger.id))
    .where(user_id == ..., created_at IN [period])``. If a future
    edit adds ``AccountabilityLedger.authorization_result == 'authorized'``
    (or equivalent) the function returns True; otherwise False.
    """
    src = OVERAGE_PY.read_text()
    m = re.search(r"count_q\s*=\s*select\([^)]*\)[\s\S]{0,500}", src)
    if not m:
        pytest.fail(
            "Could not find count_q in billing_overage.py — the test's "
            "regex is stale relative to the source. Update this finder."
        )
    block = m.group(0)
    has_authorization_filter = bool(
        re.search(r"authorization_result\s*[=!.]", block)
    )
    return has_authorization_filter


# ── The invariant ────────────────────────────────────────────────────


@pytest.mark.xfail(
    reason=(
        "F6.3 operator decision pending — see "
        "docs/loop-question-2026-04-26-metering-mismatch.md. "
        "Removing this xfail marker without resolving the drift will fail "
        "the suite, which is correct: the FAQ and billing code must agree."
    ),
    strict=True,
)
def test_pricing_faq_and_overage_billing_agree_on_metering_rule():
    """Whatever metering rule the FAQ promises, the billing code must
    enforce. Drift between the two is exactly the seed-honesty
    violation CLAUDE.md rule #1 prohibits."""
    faq_says_free = _faq_says_denied_is_free()
    backend_filters_denied = _backend_filters_denied_out()

    if faq_says_free and not backend_filters_denied:
        pytest.fail(
            "DRIFT: pricing.ts FAQ promises 'denied calls do not count' but "
            "backend/billing_overage.py counts every ledger row. This is the "
            "F6.3 finding. Either:\n"
            "  (a) Add ``AccountabilityLedger.authorization_result == 'authorized'`` "
            "to the count_q in sweep_overage_once (matches FAQ).\n"
            "  (b) Update the FAQ in pricing.ts to say denied calls count "
            "(matches current backend behavior).\n"
            "See docs/loop-question-2026-04-26-metering-mismatch.md."
        )
    if not faq_says_free and backend_filters_denied:
        pytest.fail(
            "DRIFT (other direction): backend filters denied rows out of the "
            "count, but pricing.ts FAQ says all decisions count. The two "
            "must agree — pick one."
        )


# ── Bonus: pin the FAQ exists ────────────────────────────────────────


def test_pricing_ts_has_the_metering_faq_entry():
    """Sanity check — if someone deletes the FAQ entry entirely, the
    drift test above could pass for the wrong reason. Pin the
    question's existence here."""
    text = PRICING_TS.read_text()
    assert "What counts as an action?" in text, (
        "pricing.ts FAQ no longer has the 'What counts as an action?' "
        "question. The metering rule MUST be documented in the FAQ — "
        "otherwise prospects hit the cap and don't know why."
    )
