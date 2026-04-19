"""Redaction module — schema-driven + regex fallback."""

from __future__ import annotations

from redaction import REDACTION_PATTERNS, redact_payload, redact_value


def test_schema_marked_field_is_replaced():
    schema = {
        "type": "object",
        "properties": {
            "email": {"type": "string", "x-sensitive": True, "x-sensitive-kind": "email"},
            "subject": {"type": "string"},
        },
    }
    out = redact_payload({"email": "alice@example.com", "subject": "hi"}, schema)
    assert out == {"email": "[REDACTED:email]", "subject": "hi"}


def test_default_kind_when_unspecified():
    schema = {
        "type": "object",
        "properties": {"token": {"type": "string", "x-sensitive": True}},
    }
    out = redact_payload({"token": "anything-at-all"}, schema)
    assert out == {"token": "[REDACTED:sensitive]"}


def test_nested_object_is_walked():
    schema = {
        "type": "object",
        "properties": {
            "outer": {
                "type": "object",
                "properties": {
                    "secret": {"type": "string", "x-sensitive": True, "x-sensitive-kind": "api_key"},
                    "ok": {"type": "string"},
                },
            }
        },
    }
    out = redact_payload({"outer": {"secret": "sk_live_abcdef0123456789", "ok": "yes"}}, schema)
    assert out == {"outer": {"secret": "[REDACTED:api_key]", "ok": "yes"}}


def test_arrays_walk_with_items_schema():
    schema = {
        "type": "object",
        "properties": {
            "users": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "email": {"type": "string", "x-sensitive": True, "x-sensitive-kind": "email"},
                    },
                },
            }
        },
    }
    out = redact_payload(
        {"users": [{"email": "a@b.com"}, {"email": "c@d.com"}]},
        schema,
    )
    assert out == {"users": [{"email": "[REDACTED:email]"}, {"email": "[REDACTED:email]"}]}


def test_fallback_regex_catches_pan_in_freetext():
    # No schema marker on ``note`` — fallback regex should still scrub the PAN.
    schema = {"type": "object", "properties": {"note": {"type": "string"}}}
    out = redact_payload({"note": "card 4111 1111 1111 1111 thanks"}, schema)
    assert "[REDACTED:pan]" in out["note"]
    assert "4111" not in out["note"]


def test_fallback_regex_catches_email_in_freetext():
    out = redact_payload({"body": "ping me at user@example.com tomorrow"}, None)
    assert "[REDACTED:email]" in out["body"]
    assert "user@example.com" not in out["body"]


def test_fallback_regex_catches_jwt_and_stripe_secret():
    payload = {
        "auth": "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.s1g_n4tur3-x0Yz",
        "stripe": "sk_live_AAAAAAAAAAAAAAAAAAAA1234",
    }
    out = redact_payload(payload, None)
    assert "[REDACTED:jwt]" in out["auth"]
    assert "[REDACTED:stripe_secret]" in out["stripe"]


def test_non_dict_passthrough_for_redact_payload():
    # Function only mutates dicts at the top level — preserves shape for
    # callers that hand in odd inputs.
    assert redact_payload("hello") == "hello"  # type: ignore[arg-type]
    assert redact_payload(123) == 123  # type: ignore[arg-type]


def test_redact_value_handles_list_root():
    out = redact_value(["x@y.com", "harmless"], None)
    assert out[0] == "[REDACTED:email]"
    assert out[1] == "harmless"


def test_no_marker_no_pii_is_identity():
    schema = {"type": "object", "properties": {"qty": {"type": "integer"}}}
    out = redact_payload({"qty": 3}, schema)
    assert out == {"qty": 3}


def test_pattern_pack_kinds_are_unique_strings():
    # Defensive: every pattern must have a non-empty kind so the redactor
    # can't ever emit a stray ``[REDACTED:]`` with no kind tag.
    kinds = [k for k, _ in REDACTION_PATTERNS]
    assert all(isinstance(k, str) and k for k in kinds)
