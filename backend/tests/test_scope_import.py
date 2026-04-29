"""Tests for scope-import-from-document.

The LLM call is mocked — we test the surrounding logic (extraction,
validation, rate limits, route plumbing) deterministically. The prompt
content is exercised by the live integration test in
``/tmp/stryda_overnight/`` (separately, not in this CI suite).
"""

from __future__ import annotations

import io
import json
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

import auth as auth_mod
from database import get_db
from routes_scopes import router as scopes_router, _recent_calls
from scope_import import (
    ImportError_,
    MAX_DESCRIPTION_CHARS,
    Proposal,
    ProposedCostCaps,
    ProposedRule,
    ProposedScope,
    extract_text,
    proposal_to_dict,
    _check_catalog_coverage,
    _validate_and_coerce,
)
from tests.harness.fixtures import make_user


# Only the route tests are async; the sync helpers below opt out via
# their own naming. Conftest auto-marks anything that looks awaitable;
# being explicit here avoids the noisy "marked asyncio but not async"
# warnings on the synchronous validator/extractor tests.


def _build_app(db_session, user):
    app = FastAPI()
    app.include_router(scopes_router)

    async def _override_db():
        yield db_session

    async def _override_user():
        return user

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[auth_mod.get_current_user_or_api_key] = _override_user
    return app


# ── Extraction ────────────────────────────────────────────────────────


def test_extract_text_plaintext():
    text, fmt = extract_text("spec.txt", b"hello world")
    assert text == "hello world"
    assert fmt == "text"


def test_extract_text_markdown():
    text, fmt = extract_text("spec.md", b"# Title\n\nBody")
    assert "Title" in text
    assert fmt == "text"


def test_extract_text_json_valid():
    blob = b'{"agent": "refund-bot", "tools": ["refund"]}'
    text, fmt = extract_text("config.json", blob)
    assert "refund-bot" in text
    assert fmt == "json"


def test_extract_text_json_invalid_rejected():
    with pytest.raises(ImportError_, match="not valid"):
        extract_text("config.json", b"{not json")


def test_extract_text_unsupported_extension_rejected():
    with pytest.raises(ImportError_, match="Unsupported"):
        extract_text("spec.docx", b"...")


def test_extract_text_pdf_image_only_rejected(tmp_path):
    """A PDF with no extractable text — typically a scanned image. We
    refuse rather than pass an empty document to the LLM."""
    from pypdf import PdfWriter
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    with pytest.raises(ImportError_, match="no extractable text"):
        extract_text("scanned.pdf", buf.getvalue())


# ── Validation ────────────────────────────────────────────────────────


def _good_blob() -> dict:
    return {
        "summary": "Refund-bot agent — auto-approve reads, escalate refunds.",
        "scopes": [
            {
                "name": "Read-only research",
                "description": "Internal CRM + doc lookups.",
                "rationale": "Spec describes read-only research as routine.",
                "rules": [
                    {
                        "action_type": "*_read",
                        "permission": "auto_approve",
                        "rationale": "Spec: 'reads are routine'.",
                    },
                    {
                        "action_type": "payments.refund",
                        "permission": "require_approval",
                        "cost_limit": 500,
                        "rationale": "Spec: refunds capped at $500 per request.",
                    },
                ],
                "cost_caps": {
                    "per_run": 50,
                    "daily": 500,
                    "monthly": 5000,
                    "rationale": "Conservative caps per spec section 4.",
                },
            }
        ],
    }


def test_validate_accepts_well_formed_blob():
    summary, scopes = _validate_and_coerce(_good_blob())
    assert "Refund-bot" in summary
    assert len(scopes) == 1
    assert len(scopes[0].rules) == 2
    refund_rule = scopes[0].rules[1]
    assert refund_rule.permission == "require_approval"
    assert refund_rule.cost_limit == 500.0


def test_validate_drops_rule_with_invalid_permission():
    """A rule with permission='allow' (decision-API verb, not storage
    verb) must be silently dropped — passing it through would create a
    rule the engine ignores at decision time."""
    blob = _good_blob()
    blob["scopes"][0]["rules"].append(
        {"action_type": "x", "permission": "allow", "rationale": "wrong verb"}
    )
    _, scopes = _validate_and_coerce(blob)
    perms = [r.permission for r in scopes[0].rules]
    assert "allow" not in perms
    assert all(p in ("auto_approve", "require_approval", "deny") for p in perms)


def test_validate_drops_rule_with_empty_action_type():
    blob = _good_blob()
    blob["scopes"][0]["rules"].append(
        {"action_type": "", "permission": "deny", "rationale": "blank"}
    )
    _, scopes = _validate_and_coerce(blob)
    assert all(r.action_type for r in scopes[0].rules)


def test_validate_rejects_empty_scopes():
    """If the LLM returns nothing usable, raise. We do NOT silently
    return an empty proposal — the customer should see the error."""
    with pytest.raises(ImportError_, match="couldn't extract"):
        _validate_and_coerce({"summary": "n/a", "scopes": []})


def test_validate_skips_malformed_scope_objects():
    blob = _good_blob()
    blob["scopes"].append("not a dict")  # type: ignore[arg-type]
    blob["scopes"].append({"name": "", "rules": []})  # blank name
    _, scopes = _validate_and_coerce(blob)
    assert len(scopes) == 1  # only the original good scope survives


# ── proposal_to_dict shape ────────────────────────────────────────────


def test_proposal_to_dict_includes_rationales():
    p = Proposal(
        summary="x",
        scopes=[ProposedScope(
            name="s",
            description="d",
            rules=[ProposedRule(
                action_type="t", permission="deny", rationale="why",
            )],
            cost_caps=ProposedCostCaps(per_run=10, rationale="cap-why"),
            rationale="scope-why",
        )],
        source_format="text",
        source_chars=42,
    )
    out = proposal_to_dict(p)
    assert out["scopes"][0]["rationale"] == "scope-why"
    assert out["scopes"][0]["rules"][0]["rationale"] == "why"
    assert out["scopes"][0]["cost_caps"]["rationale"] == "cap-why"
    # cost_limit is omitted — make sure the key is present as null,
    # not missing (frontend reads `?? null`):
    assert out["scopes"][0]["rules"][0]["cost_limit"] is None


# ── Route plumbing ────────────────────────────────────────────────────


@pytest.fixture(autouse=True)
def _reset_rate_limit_state():
    """The in-memory rate limiter survives across tests; clear it so
    a rate-limit test downstream doesn't poison the next."""
    _recent_calls.clear()
    yield
    _recent_calls.clear()


async def test_propose_route_returns_proposal(db_session):
    """Happy path: upload → mocked Claude → 200 with a proposal dict.
    We patch propose_from_document so the test never hits Anthropic."""
    user = await make_user(db_session)
    fake = Proposal(
        summary="fake",
        scopes=[ProposedScope(
            name="Fake",
            description="d",
            rules=[ProposedRule(action_type="x_read", permission="auto_approve")],
        )],
        source_format="text",
        source_chars=10,
    )
    app = _build_app(db_session, user)
    with patch("routes_scopes.propose_from_document", return_value=fake):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r = await client.post(
                "/api/governance/scopes/propose-from-document",
                files={"file": ("spec.txt", b"agent does X", "text/plain")},
            )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["proposal"]["summary"] == "fake"
    assert body["proposal"]["scopes"][0]["name"] == "Fake"


async def test_propose_route_rejects_empty_upload(db_session):
    user = await make_user(db_session)
    app = _build_app(db_session, user)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/governance/scopes/propose-from-document",
            files={"file": ("spec.txt", b"", "text/plain")},
        )
    assert r.status_code == 400
    assert "Empty" in r.json()["detail"]


async def test_propose_route_surfaces_extraction_errors(db_session):
    """ImportError_ raised inside extract_text bubbles to a clean 4xx
    rather than crashing as a 500."""
    user = await make_user(db_session)
    app = _build_app(db_session, user)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/governance/scopes/propose-from-document",
            files={"file": ("config.json", b"{not json", "application/json")},
        )
    assert r.status_code == 400
    assert "not valid" in r.json()["detail"].lower()


async def test_propose_route_rate_limit_fires_after_hourly_cap(db_session):
    """Five uploads in a row should pass; the sixth must 429. Stryda
    pays for these LLM calls so the cap protects our budget."""
    user = await make_user(db_session)
    fake = Proposal(
        summary="fake",
        scopes=[ProposedScope(
            name="Fake", description="",
            rules=[ProposedRule(action_type="x", permission="deny")],
        )],
        source_format="text",
        source_chars=5,
    )
    app = _build_app(db_session, user)
    with patch("routes_scopes.propose_from_document", return_value=fake):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            for i in range(5):
                r = await client.post(
                    "/api/governance/scopes/propose-from-document",
                    files={"file": (f"spec{i}.txt", b"x", "text/plain")},
                )
                assert r.status_code == 200, f"call {i}: {r.text}"
            r = await client.post(
                "/api/governance/scopes/propose-from-document",
                files={"file": ("spec.txt", b"x", "text/plain")},
            )
    assert r.status_code == 429
    assert "limit reached" in r.json()["detail"].lower()


# ── Two-stage coverage check ──────────────────────────────────────────


def test_coverage_check_passes_when_every_synonym_has_a_pattern():
    """The coverage check is the safety net that catches Stage 2's
    rare misses. If catalog says agent might emit ``stripe_refund``
    but no rule pattern matches, return that action_type as uncovered.
    Wildcard rule patterns count as matches via fnmatch."""
    catalog = {
        "tools": [
            {
                "canonical_action_type": "payments.refund",
                "synonyms": ["stripe_refund", "refund_charge"],
            },
            {
                "canonical_action_type": "doc_read",
                "synonyms": ["docs.read", "document_lookup"],
            },
        ],
    }
    # Wildcards that catch every catalog entry — including the
    # underscore variant via the *refund* glob.
    scope_blob = {
        "scopes": [
            {"rules": [
                {"action_type": "*refund*", "permission": "require_approval"},
                {"action_type": "*_read", "permission": "auto_approve"},
                {"action_type": "docs.*", "permission": "auto_approve"},
                {"action_type": "document_lookup", "permission": "auto_approve"},
            ]},
        ],
    }
    uncovered = _check_catalog_coverage(catalog, scope_blob)
    assert uncovered == [], f"unexpected gaps: {uncovered}"


def test_coverage_check_flags_synonyms_no_rule_catches():
    """If the LLM proposes a rule for the canonical name only, the
    underscore synonym slips through unless covered by wildcard.
    Coverage check must surface it."""
    catalog = {
        "tools": [
            {
                "canonical_action_type": "payments.refund",
                "synonyms": ["stripe_refund"],   # underscore form
            },
        ],
    }
    scope_blob = {
        "scopes": [
            {"rules": [
                # Only catches the canonical, not the underscore synonym.
                {"action_type": "payments.refund", "permission": "require_approval"},
            ]},
        ],
    }
    uncovered = _check_catalog_coverage(catalog, scope_blob)
    assert uncovered == ["stripe_refund"], (
        f"expected stripe_refund flagged as uncovered, got: {uncovered}"
    )


# ── /propose-from-description route ───────────────────────────────────


async def test_propose_from_description_returns_proposal(db_session):
    """Happy path on the textarea route. Proposal builder is mocked;
    we test the route shape, auth wiring, and response envelope."""
    user = await make_user(db_session)
    fake = Proposal(
        summary="fake-from-description",
        scopes=[ProposedScope(
            name="Read tools",
            description="d",
            rules=[ProposedRule(action_type="*_read", permission="auto_approve")],
        )],
        source_format="description",
        source_chars=42,
    )
    fake.catalog = {"tools": []}  # type: ignore[attr-defined]
    fake.uncovered_tools = []  # type: ignore[attr-defined]

    app = _build_app(db_session, user)
    with patch("routes_scopes.propose_from_description", return_value=fake):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r = await client.post(
                "/api/governance/scopes/propose-from-description",
                json={"description": "agent that handles refunds and emails"},
            )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["proposal"]["summary"] == "fake-from-description"
    assert body["proposal"]["source_format"] == "description"
    # New fields surfaced in response shape:
    assert "catalog" in body["proposal"]
    assert "uncovered_tools" in body["proposal"]


async def test_propose_from_description_rejects_empty_string(db_session):
    """Pydantic min_length=1 catches the empty case at the route level
    before the handler runs."""
    user = await make_user(db_session)
    app = _build_app(db_session, user)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/governance/scopes/propose-from-description",
            json={"description": ""},
        )
    assert r.status_code == 422  # Pydantic validation error


async def test_propose_from_description_rejects_oversized_description(db_session):
    """Pydantic max_length cap fires before the LLM call. Saves Anthropic
    spend on accidental spec-PDF pastes into the textarea."""
    user = await make_user(db_session)
    app = _build_app(db_session, user)
    too_big = "x" * (MAX_DESCRIPTION_CHARS + 1)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/governance/scopes/propose-from-description",
            json={"description": too_big},
        )
    assert r.status_code == 422


async def test_propose_from_description_shares_rate_limit_with_upload(db_session):
    """Both routes must share the per-user rate limit — otherwise a user
    can drain Anthropic spend by alternating between them. Five calls
    across the two endpoints should hit the cap on the sixth."""
    user = await make_user(db_session)
    fake = Proposal(
        summary="x",
        scopes=[ProposedScope(
            name="x", description="",
            rules=[ProposedRule(action_type="x", permission="deny")],
        )],
        source_format="description",
        source_chars=5,
    )
    fake.catalog = {"tools": []}  # type: ignore[attr-defined]
    fake.uncovered_tools = []  # type: ignore[attr-defined]

    app = _build_app(db_session, user)
    with (
        patch("routes_scopes.propose_from_description", return_value=fake),
        patch("routes_scopes.propose_from_document", return_value=fake),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # Mix of both endpoints — limit is per-user, not per-route.
            for i in range(5):
                if i % 2 == 0:
                    r = await client.post(
                        "/api/governance/scopes/propose-from-description",
                        json={"description": f"call {i}"},
                    )
                else:
                    r = await client.post(
                        "/api/governance/scopes/propose-from-document",
                        files={"file": (f"s{i}.txt", b"x", "text/plain")},
                    )
                assert r.status_code == 200, f"call {i}: {r.text}"
            r = await client.post(
                "/api/governance/scopes/propose-from-description",
                json={"description": "should be rate-limited"},
            )
    assert r.status_code == 429
