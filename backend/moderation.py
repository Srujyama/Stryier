"""Content moderation for chatbot messages."""
import re
import logging
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

# Common profanity list (keep it small but effective)
PROFANITY_WORDS = {"fuck", "shit", "ass", "damn", "bitch", "bastard", "dick", "crap", "piss", "hell"}


@dataclass
class ModerationResult:
    passed: bool
    violations: list[dict] = field(default_factory=list)  # [{type, detail, confidence}]
    should_escalate: bool = False
    redacted_text: str = ""


def moderate_message(text: str, config: dict) -> ModerationResult:
    """Run all moderation checks on a message."""
    violations = []
    should_escalate = False
    redacted = text

    if not config:
        return ModerationResult(passed=True, redacted_text=text)

    # 1. Profanity check
    if config.get("block_profanity"):
        words = text.lower().split()
        found = [w for w in words if any(p in w for p in PROFANITY_WORDS)]
        if found:
            violations.append({"type": "profanity", "detail": "Profanity detected", "confidence": 1.0})
            # Redact profanity
            for word in PROFANITY_WORDS:
                redacted = re.sub(rf'\b{re.escape(word)}\w*\b', '***', redacted, flags=re.IGNORECASE)

    # 2. Blocked topics
    blocked_topics = config.get("block_topics", [])
    if blocked_topics:
        text_lower = text.lower()
        for topic in blocked_topics:
            if topic.lower() in text_lower:
                violations.append({"type": "blocked_topic", "detail": f"Blocked topic: {topic}", "confidence": 0.9})

    # 3. PII detection (reuse from guardrails if available)
    pii_patterns = {
        "ssn": r'\b\d{3}-\d{2}-\d{4}\b',
        "credit_card": r'\b(?:\d{4}[-\s]?){3}\d{4}\b',
        "phone": r'\b(?:\+1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b',
    }
    for pii_type, pattern in pii_patterns.items():
        if re.search(pattern, text):
            violations.append({"type": "pii", "detail": f"PII detected: {pii_type}", "confidence": 0.95})
            redacted = re.sub(pattern, f"[REDACTED_{pii_type.upper()}]", redacted)

    # 4. Escalation detection - user asking for human
    escalation_phrases = [
        "speak to a human", "talk to someone", "real person",
        "customer support", "speak to agent", "transfer me", "escalate",
    ]
    if any(phrase in text.lower() for phrase in escalation_phrases):
        should_escalate = True

    # 5. Check escalation threshold
    escalation_threshold = config.get("escalation_threshold", 0)
    if escalation_threshold > 0 and len(violations) >= escalation_threshold:
        should_escalate = True

    return ModerationResult(
        passed=len(violations) == 0,
        violations=violations,
        should_escalate=should_escalate,
        redacted_text=redacted,
    )
