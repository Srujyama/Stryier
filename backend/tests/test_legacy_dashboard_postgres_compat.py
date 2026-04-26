"""Postgres-compat regression for legacy /api/dashboard.

Found by autonomous loop iteration 3. After F2 (auth unification) opened
the legacy /api/dashboard to MCP-token callers, the next request hit a
boolean-vs-integer compare in the raw-SQL stats query:

    sqlalchemy.dialects.postgresql.asyncpg.ProgrammingError:
    operator does not exist: boolean = integer
    HINT:  No operator matches the given name and argument types.

SQLite coerces ``is_active = 1`` against a BOOLEAN column silently;
Postgres refuses. The fix is to use ``is_active = TRUE`` so both
dialects agree. We can't easily test against Postgres here, but we
can assert the raw SQL doesn't contain the broken integer-compare
pattern — cheap, fast, regression-net.
"""

from __future__ import annotations

import re


def test_dashboard_raw_sql_uses_boolean_literals_not_integers():
    """The dashboard's raw-SQL counts query must compare booleans
    against ``TRUE``/``FALSE``, not against ``1``/``0``. The latter
    fails on Postgres with UndefinedFunctionError."""
    import inspect
    from routes_dashboard import get_dashboard

    src = inspect.getsource(get_dashboard)

    # Look for any "is_active = N" or "is_active=N" where N is a digit.
    bad = re.findall(r"is_active\s*=\s*[01]\b", src)
    assert not bad, (
        "Postgres-incompat boolean-vs-integer compare in routes_dashboard.py: "
        f"{bad!r}. Use ``is_active = TRUE`` so the same SQL works on SQLite "
        "and Postgres."
    )

    # Same check for any other boolean column in the same query.
    other_bool_cols = ["is_template", "is_admin", "has_guardrails", "is_default"]
    for col in other_bool_cols:
        bad_other = re.findall(rf"{col}\s*=\s*[01]\b", src)
        assert not bad_other, (
            f"Postgres-incompat boolean compare on {col!r}: {bad_other!r}"
        )
