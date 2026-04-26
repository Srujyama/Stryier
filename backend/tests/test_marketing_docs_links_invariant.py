"""F9.7: regression test for dead /docs/* links in marketing copy.

Found by autonomous loop iter 9: marketing/src/content/architecture.ts
linked to /docs/integrations which doesn't exist as a docs subpage.
The link returned 404 in production. Updated to /docs/sdks (which
does exist).

This test scans every marketing content file for /docs/<path> links
and asserts each <path> has a matching .astro page on disk. Catches
future broken docs links before they ship.
"""

from __future__ import annotations

import re
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parent.parent.parent
MARKETING_CONTENT = REPO_ROOT / "marketing" / "src" / "content"
DOCS_PAGES = REPO_ROOT / "marketing" / "src" / "pages" / "docs"


def _docs_paths_in_marketing_copy() -> set[str]:
    """Return every /docs/<page> path string referenced by content/*.ts.

    Matches both single-quoted and double-quoted hrefs. Skips bare
    "/docs" (the index) and anchor-only references like "/docs#section".
    """
    pattern = re.compile(r"['\"](\/docs\/[a-z0-9_/-]+)['\"]")
    paths = set()
    for f in MARKETING_CONTENT.glob("*.ts"):
        try:
            text = f.read_text(encoding="utf-8")
        except Exception:
            continue
        for m in pattern.finditer(text):
            paths.add(m.group(1))
    return paths


def _astro_pages_under_docs() -> set[str]:
    """Return /docs/<page> paths that have a matching .astro file.

    Astro convention: ``src/pages/docs/foo.astro`` serves ``/docs/foo``.
    ``src/pages/docs/index.astro`` serves ``/docs`` (the index).
    """
    out = set()
    for f in DOCS_PAGES.glob("*.astro"):
        stem = f.stem
        if stem == "index":
            continue
        out.add(f"/docs/{stem}")
    # Also include /docs itself if index.astro exists.
    if (DOCS_PAGES / "index.astro").exists():
        out.add("/docs")
    return out


def test_every_docs_link_in_marketing_copy_has_a_real_page():
    """Every ``/docs/<page>`` href in marketing/src/content/*.ts must
    resolve to a real .astro page on disk. Broken links from any
    marketing page (architecture, security, platform, landing, ...)
    fail this test before they ship."""
    referenced = _docs_paths_in_marketing_copy()
    available = _astro_pages_under_docs()

    broken = referenced - available
    assert not broken, (
        f"Marketing copy references {len(broken)} /docs/ path(s) that don't "
        f"exist as .astro pages: {sorted(broken)}.\n"
        f"Available pages: {sorted(available)}.\n"
        f"Either add the missing page(s), or update the link(s) in "
        f"marketing/src/content/*.ts to point at one that exists."
    )
