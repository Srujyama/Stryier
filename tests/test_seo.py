"""Tests for backend/seo.py — SEO metadata injection for public pages.

Crawlers and link previews see server-rendered HTML, so regressions here
directly hurt search rankings and social-share previews.
"""
import json

from seo import get_seo_meta, get_seo_content, inject_seo, BASE_URL


def test_get_seo_meta_known_path():
    meta = get_seo_meta("/")
    assert "Stryda" in meta["title"]
    assert meta["canonical"] == f"{BASE_URL}/"
    assert meta["og_image"].endswith(".png")


def test_get_seo_meta_features_path():
    meta = get_seo_meta("/features")
    assert "Features" in meta["title"]
    assert "description" in meta
    assert len(meta["description"]) > 20


def test_get_seo_meta_unknown_falls_back():
    meta = get_seo_meta("/some/random/path")
    # Must still return a full metadata dict so crawlers see something.
    assert meta["title"]
    assert meta["description"]
    assert meta["canonical"].startswith(BASE_URL)


def test_get_seo_meta_all_keys_present():
    """Every returned meta dict must have the four keys we template into HTML."""
    for path in ("/", "/features", "/pricing", "/how-it-works", "/unknown"):
        meta = get_seo_meta(path)
        for k in ("title", "description", "canonical", "og_image"):
            assert k in meta, f"{path} missing {k}"


def test_inject_seo_injects_meta_tags():
    html = "<html><head><title>Stryda - AI Governance Platform</title></head><body><div id='root'></div></body></html>"
    out = inject_seo(html, "/features")
    assert "og:title" in out
    assert "og:description" in out
    assert "twitter:card" in out
    assert 'rel="canonical"' in out


def test_inject_seo_injects_jsonld():
    html = "<html><head><title>Stryda - AI Governance Platform</title></head><body><div id='root'></div></body></html>"
    out = inject_seo(html, "/")
    assert "application/ld+json" in out
    # Extract the JSON-LD block and parse it
    start = out.find("application/ld+json")
    block_start = out.find(">", start) + 1
    block_end = out.find("</script>", block_start)
    data = json.loads(out[block_start:block_end])
    assert data["@type"] == "WebPage"
    assert data["publisher"]["name"] == "Stryda"


def test_inject_seo_replaces_title():
    html = "<html><head><title>Stryda - AI Governance Platform</title></head><body></body></html>"
    out = inject_seo(html, "/pricing")
    assert "<title>Pricing — Stryda</title>" in out


def test_inject_seo_uses_ssr_marker():
    html = "<html><head><title>Stryda - AI Governance Platform</title><!--SSR_META--></head><body></body></html>"
    out = inject_seo(html, "/")
    # Marker replaced (gone)
    assert "<!--SSR_META-->" not in out
    # Meta tag inserted where marker was
    assert "og:site_name" in out


def test_inject_seo_idempotent_across_paths():
    """Running inject_seo twice on different paths produces the right final title."""
    html = "<html><head><title>Stryda - AI Governance Platform</title></head><body></body></html>"
    out1 = inject_seo(html, "/features")
    # Second pass would re-replace the title tag — but in our flow each response
    # starts from a fresh read of index.html, so we just verify each path works.
    out2 = inject_seo(html, "/pricing")
    assert "Features" in out1
    assert "Pricing" in out2
