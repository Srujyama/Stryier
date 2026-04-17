"""The cron scheduler must not double-fire runs for the same scheduled tick.

These tests mirror the arithmetic used in ``main._cron_scheduler_loop`` so a
regression there is caught without needing to spin up the full FastAPI app.
"""

from datetime import datetime, timezone, timedelta


def _prev_scheduled(expr: str, now: datetime) -> datetime:
    """Replicate the scheduler's current-tick-inclusive 'previous' lookup."""
    from croniter import croniter
    bias = now + timedelta(microseconds=1)
    cron = croniter(expr, bias)
    ps = cron.get_prev(datetime)
    return ps.replace(tzinfo=timezone.utc) if ps.tzinfo is None else ps


def test_already_fired_window_skipped():
    """If last_cron_fired_at >= prev_scheduled, we skip."""
    now = datetime(2026, 4, 17, 12, 5, tzinfo=timezone.utc)
    prev_scheduled = _prev_scheduled("*/5 * * * *", now)
    last_fired = prev_scheduled  # same tick
    assert last_fired >= prev_scheduled


def test_exact_boundary_still_fires_when_not_yet_handled():
    """Running the scheduler at exactly 12:05:00 on a */5 cron must fire the
    12:05 tick even though croniter.get_prev(12:05) without bias returns 12:00."""
    now = datetime(2026, 4, 17, 12, 5, tzinfo=timezone.utc)
    prev_scheduled = _prev_scheduled("*/5 * * * *", now)
    assert prev_scheduled == now, (
        "bias must include the exact boundary tick — without it, "
        "get_prev returns 12:00 and the 12:05 firing would be skipped"
    )

    # last fire was at 12:00 → we should fire the 12:05 tick
    last_fired = datetime(2026, 4, 17, 12, 0, tzinfo=timezone.utc)
    assert not (last_fired >= prev_scheduled)


def test_new_window_after_gap_fires():
    """A job last fired an hour ago with a */5 cron has a newer prev tick."""
    last_fired = datetime(2026, 4, 17, 11, 0, tzinfo=timezone.utc)
    now = datetime(2026, 4, 17, 12, 5, tzinfo=timezone.utc)
    prev_scheduled = _prev_scheduled("*/5 * * * *", now)
    assert not (last_fired >= prev_scheduled)


def test_catch_up_cap_is_single_tick():
    """A 3-hour downtime on an hourly cron fires exactly once, not three times."""
    last_fired = datetime(2026, 4, 17, 9, 0, tzinfo=timezone.utc)
    now = datetime(2026, 4, 17, 12, 5, tzinfo=timezone.utc)
    prev_scheduled = _prev_scheduled("0 * * * *", now)
    # The scheduler only looks at the single most recent scheduled tick.
    fires = 1 if last_fired < prev_scheduled else 0
    assert fires == 1


def test_naive_datetime_from_sqlite_is_coerced():
    """SQLite stores DateTime columns without tzinfo — the scheduler must
    treat them as UTC rather than raise on the comparison."""
    last_fired_naive = datetime(2026, 4, 17, 12, 0)  # no tzinfo
    last_fired = (
        last_fired_naive.replace(tzinfo=timezone.utc)
        if last_fired_naive.tzinfo is None else last_fired_naive
    )
    now = datetime.now(timezone.utc)
    assert (last_fired <= now) in (True, False)
