"""The DDL migration allowlist must reject anything that could extend DDL."""

import re


_SAFE_COL_TYPE = re.compile(
    r"^(TEXT|INTEGER|REAL|BOOLEAN)(\s+DEFAULT\s+(\d+(\.\d+)?|'[^';]*'|CURRENT_TIMESTAMP))?$",
    re.IGNORECASE,
)


def test_accepts_all_real_migrations():
    """Every col_type actually used in database.py must be accepted."""
    safe = [
        "TEXT", "TEXT DEFAULT 'draft'", "TEXT DEFAULT '{}'", "TEXT DEFAULT ''",
        "TEXT DEFAULT '[]'", "INTEGER DEFAULT 0", "INTEGER DEFAULT 30",
        "INTEGER DEFAULT 300", "REAL DEFAULT 0.0",
        "BOOLEAN DEFAULT 0", "BOOLEAN DEFAULT 1",
    ]
    for t in safe:
        assert _SAFE_COL_TYPE.match(t.strip()) is not None, t


def test_rejects_injection_variants():
    evil = [
        "TEXT; DROP TABLE users;--",
        "TEXT DEFAULT ''); DROP TABLE users--",
        "TEXT DEFAULT 'x' CHECK(0)",
        "TEXT GENERATED ALWAYS AS ('x')",
        "TEXT DEFAULT 'x; DROP TABLE users'",  # semicolon inside quotes
        "BLOB",
        "INTEGER DEFAULT 0 UNIQUE",
    ]
    for t in evil:
        assert _SAFE_COL_TYPE.match(t.strip()) is None, t


# ``test_database_module_uses_the_same_regex`` lived here until 2026-04;
# ``database.init_db`` no longer hand-rolls DDL (everything now routes
# through Alembic migrations under ``backend/alembic/versions/``), so
# there is nothing for the drift check to pin. The two tests above still
# protect the shape of the allowlist regex itself in case a future
# migration tool imports it; deleting the drift check keeps CI honest
# without weakening actual guarantees.
