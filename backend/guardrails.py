"""Guardrails engine -- input/output validation, PII detection, content filtering."""
import re
import logging
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)


@dataclass
class PIIMatch:
    type: str  # ssn, email, phone, credit_card, ip_address
    value: str  # redacted version
    start: int
    end: int


@dataclass
class GuardrailResult:
    passed: bool
    violations: list[str] = field(default_factory=list)
    pii_matches: list[PIIMatch] = field(default_factory=list)
    redacted_text: str = ""


PII_PATTERNS = {
    "ssn": r'\b\d{3}-\d{2}-\d{4}\b',
    "email": r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b',
    "phone": r'\b(?:\+1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b',
    "credit_card": r'\b(?:\d{4}[-\s]?){3}\d{4}\b',
    "ip_address": r'\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b',
    "api_key": r'\b(?:sk-|key-|api[_-]?key[=:]\s*)[A-Za-z0-9_-]{20,}\b',
}


def detect_pii(text: str) -> list[PIIMatch]:
    """Scan text for PII patterns."""
    matches = []
    for pii_type, pattern in PII_PATTERNS.items():
        for m in re.finditer(pattern, text, re.IGNORECASE):
            redacted = m.group()[:4] + "***" + m.group()[-2:] if len(m.group()) > 6 else "***"
            matches.append(PIIMatch(type=pii_type, value=redacted, start=m.start(), end=m.end()))
    return matches


def redact_pii(text: str) -> str:
    """Replace PII in text with [REDACTED_TYPE]."""
    result = text
    for pii_type, pattern in PII_PATTERNS.items():
        result = re.sub(pattern, f"[REDACTED_{pii_type.upper()}]", result, flags=re.IGNORECASE)
    return result


def validate_input(input_data: dict, config: dict) -> GuardrailResult:
    """Validate agent input against guardrails config."""
    violations = []
    pii_matches = []

    # PII detection on input
    if config.get("pii_detection"):
        input_str = str(input_data)
        pii_matches = detect_pii(input_str)
        if pii_matches:
            pii_action = config.get("pii_action", "warn")
            if pii_action == "block":
                violations.append(f"PII detected in input: {[m.type for m in pii_matches]}")

    # Content filter keywords
    blocked_keywords = config.get("content_filter_keywords", [])
    if blocked_keywords:
        input_str = str(input_data).lower()
        found = [kw for kw in blocked_keywords if kw.lower() in input_str]
        if found:
            violations.append(f"Blocked keywords found: {found}")

    return GuardrailResult(passed=len(violations) == 0, violations=violations, pii_matches=pii_matches)


def validate_output(output_text: str, config: dict) -> GuardrailResult:
    """Validate agent output against guardrails config."""
    violations = []
    pii_matches = []
    redacted = output_text

    # PII in output
    if config.get("pii_detection"):
        pii_matches = detect_pii(output_text)
        pii_action = config.get("pii_action", "warn")
        if pii_matches and pii_action in ("redact", "block"):
            redacted = redact_pii(output_text)
            if pii_action == "block":
                violations.append(f"PII detected in output: {[m.type for m in pii_matches]}")

    # Content filter on output
    blocked_keywords = config.get("content_filter_keywords", [])
    if blocked_keywords:
        found = [kw for kw in blocked_keywords if kw.lower() in output_text.lower()]
        if found:
            violations.append(f"Blocked content in output: {found}")

    return GuardrailResult(passed=len(violations) == 0, violations=violations, pii_matches=pii_matches, redacted_text=redacted)


def check_permission_scope(tool_name: str, action: str, scopes: list[str]) -> bool:
    """Check if a tool action is permitted by the agent's permission scopes."""
    if not scopes:  # Empty = everything allowed (backward compat)
        return True
    # Check exact match and wildcard
    full_scope = f"{tool_name}:{action}"
    wildcard = f"{tool_name}:*"
    return full_scope in scopes or wildcard in scopes or "*:*" in scopes
