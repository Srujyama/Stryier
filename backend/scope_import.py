"""Scope-import-from-document — Claude proposes scope rules from a customer's
agent spec (PDF / plain text / JSON tool definitions).

Decision recap (2026-04-29):
  * Stryda pays for Anthropic — uses the server-side ``ANTHROPIC_API_KEY``
    and Haiku-4-5 by default to keep per-upload cost ~$0.05.
  * Review-first — this module returns a *proposal*, never writes scopes.
    The customer reviews per-rule (with rationale visible) and applies
    via the existing ``POST /api/governance/scopes`` endpoint.
  * BYO-key spirit — we don't keep the uploaded file. Extracted text goes
    to Claude, the proposal comes back, the source bytes are dropped.
  * Hard ceiling — 250 KB extracted text per upload. Above that we refuse
    rather than silently truncate; truncated agent specs produce
    half-formed scopes which is worse than asking the user to split.

Live storage vocabulary
-----------------------
``AuthorizationScope.rules[].permission`` is one of
``auto_approve | require_approval | deny``. The **decision API** uses
``allow | escalate | deny`` but the **storage** uses the older verbs and
the engine matches against those. The LLM must emit the storage verbs
or the proposed scopes won't apply at decision time. See the
``RULE_PERMISSIONS`` constant below.
"""

from __future__ import annotations

import io
import json
import logging
from dataclasses import dataclass, field
from typing import Optional

from anthropic import Anthropic

from config import ANTHROPIC_API_KEY

logger = logging.getLogger(__name__)


# ── Constants ──────────────────────────────────────────────────────────


# Hard text-size ceiling. 250 KB ≈ 60 KB tokens worth ≈ $0.05 on Haiku-4-5.
# Above this the model hits diminishing returns AND the proposal quality
# drops (it starts hallucinating scopes for sections it skimmed).
MAX_TEXT_BYTES = 250_000


# Live permission vocabulary in storage. The engine matches on these.
# Keep this in lockstep with ``backend/routes_scopes.py::ScopeRuleSchema``
# (same regex) and ``backend/governance_engine.py``'s permission branches.
RULE_PERMISSIONS = ("auto_approve", "require_approval", "deny")


# Default model. Sonnet is justified only if the customer flips to "deep
# review" (not yet wired) — Haiku is plenty for this prompt because the
# schema is tight and the reasoning is largely classification.
DEFAULT_MODEL = "claude-haiku-4-5"


# ── Data shapes ────────────────────────────────────────────────────────


@dataclass
class ProposedRule:
    """One rule inside one scope. Mirrors ``ScopeRuleSchema`` plus a
    ``rationale`` field carrying why Claude chose this rule. Rationale is
    the trust-building moment — the customer sees "we suggest deny on
    payment_create because the spec says 'never autonomous payments'"
    rather than a faceless rule list."""

    action_type: str
    permission: str             # auto_approve | require_approval | deny
    cost_limit: Optional[float] = None
    rationale: str = ""

    def to_storage_dict(self) -> dict:
        """Strip the rationale before storing — it's UI-only context.
        The audit trail captures the source proposal_id separately."""
        d: dict = {"action_type": self.action_type, "permission": self.permission}
        if self.cost_limit is not None:
            d["cost_limit"] = self.cost_limit
        return d


@dataclass
class ProposedCostCaps:
    per_run: Optional[float] = None
    daily: Optional[float] = None
    monthly: Optional[float] = None
    rationale: str = ""

    def to_storage_dict(self) -> dict:
        d: dict = {}
        if self.per_run is not None:
            d["per_run"] = self.per_run
        if self.daily is not None:
            d["daily"] = self.daily
        if self.monthly is not None:
            d["monthly"] = self.monthly
        return d


@dataclass
class ProposedScope:
    name: str
    description: str
    rules: list[ProposedRule] = field(default_factory=list)
    cost_caps: ProposedCostCaps = field(default_factory=ProposedCostCaps)
    rationale: str = ""


@dataclass
class Proposal:
    """The full draft a customer reviews. Includes Claude's overall summary
    so a reviewer can decide quickly whether the proposal is sane before
    drilling into individual rules."""

    summary: str
    scopes: list[ProposedScope] = field(default_factory=list)
    source_format: str = ""        # pdf | text | json
    source_chars: int = 0
    model: str = DEFAULT_MODEL


class ImportError_(Exception):
    """Module-local error — keeps things distinct from FastAPI's HTTPException
    so the route layer can decide the right HTTP status. (Underscore in name
    to avoid shadowing the builtin.)"""

    def __init__(self, message: str, *, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


# ── Document → text ────────────────────────────────────────────────────


def extract_text(filename: str, content: bytes) -> tuple[str, str]:
    """Extract plain text from a PDF / .txt / .json upload. Returns
    ``(text, source_format)`` where source_format is one of pdf|text|json.

    Format detection priority: extension → content-sniff. We accept
    common extensions (.pdf, .txt, .md, .json, .yaml, .yml). YAML is
    treated as text (the LLM can read it; we don't bring in PyYAML for a
    feature this scoped).

    Raises :class:`ImportError_` for unsupported formats or unreadable
    PDFs. We do NOT silently fall back to text on a corrupt PDF —
    customers get a clear error so they can re-export."""

    name_lower = (filename or "").lower()

    if name_lower.endswith(".pdf"):
        return _extract_pdf(content), "pdf"

    if name_lower.endswith(".json"):
        # Validate it's parseable JSON; we still send raw text to Claude
        # because keys/values are what matter, not the AST. If it's not
        # parseable, refuse — a half-broken JSON file isn't a useful spec.
        try:
            text = content.decode("utf-8")
            json.loads(text)
        except (UnicodeDecodeError, json.JSONDecodeError) as e:
            raise ImportError_(f"JSON file is not valid UTF-8 JSON: {e}")
        return text, "json"

    if name_lower.endswith((".txt", ".md", ".yaml", ".yml")) or not name_lower:
        try:
            return content.decode("utf-8"), "text"
        except UnicodeDecodeError as e:
            raise ImportError_(f"text file is not valid UTF-8: {e}")

    raise ImportError_(
        f"Unsupported file type {name_lower!r}. Upload PDF, plain text, "
        f"markdown, or JSON."
    )


def _extract_pdf(content: bytes) -> str:
    """Extract concatenated page text from a PDF. Pure-Python via pypdf
    so we don't drag a system dep (poppler) into the Docker image.
    Layout-heavy PDFs (figures, multi-column) extract poorly; we let
    Claude make sense of whatever we get and surface a low source_chars
    count so the customer sees the gap."""
    try:
        from pypdf import PdfReader
    except ImportError as e:  # pragma: no cover — requirements install path
        raise ImportError_(
            f"PDF extraction unavailable: {e}. Install pypdf.",
            status=500,
        )

    try:
        reader = PdfReader(io.BytesIO(content))
        pages = []
        for page in reader.pages:
            try:
                pages.append(page.extract_text() or "")
            except Exception as page_err:  # noqa: BLE001
                # One bad page shouldn't kill the whole extraction.
                logger.warning("pypdf page extract error: %s", page_err)
                pages.append("")
        text = "\n\n".join(pages).strip()
        if not text:
            raise ImportError_(
                "PDF contains no extractable text — likely a scanned image. "
                "Re-export as a text-layered PDF or paste the spec as text."
            )
        return text
    except ImportError_:
        raise
    except Exception as e:  # noqa: BLE001
        raise ImportError_(f"PDF parse failed: {e}")


# ── Prompt ─────────────────────────────────────────────────────────────


# The schema we ask Claude for. Defining the JSON-shape contract here
# (rather than relying on the prose alone) means we can validate the
# response programmatically and surface a clean error if Claude returns
# garbage instead of silently producing a broken proposal.
_OUTPUT_SCHEMA_HINT = """\
Return EXACTLY one JSON object with this shape (no prose, no markdown
fences, no explanation outside the object):

{
  "summary": "One short paragraph: what this agent does and what governance posture you suggest.",
  "scopes": [
    {
      "name": "Concise scope name, 3-6 words",
      "description": "1-2 sentence description of what this scope covers.",
      "rules": [
        {
          "action_type": "snake_case_or_dotted, e.g. 'crm_read' or 'payments.refund'. Use wildcards (*_read, delete_*) for whole categories.",
          "permission": "auto_approve" | "require_approval" | "deny",
          "cost_limit": <number or null>,
          "rationale": "Why this rule. Cite the spec where possible."
        }
      ],
      "cost_caps": {
        "per_run": <number or null>,
        "daily": <number or null>,
        "monthly": <number or null>,
        "rationale": "Why these caps."
      },
      "rationale": "Why this whole scope exists separately from the others."
    }
  ]
}

CONSTRAINTS:
- permission MUST be one of: auto_approve | require_approval | deny
- action_type matches /^[a-z][a-z0-9_.*]{0,63}$/ (lowercase, snake_case,
  may include dots and shell-glob wildcards)
- cost_limit / cost_caps fields are USD; omit (null) when the spec
  doesn't justify a number — don't invent caps to look thorough
- prefer 1–3 scopes; only emit more if the agent has clearly distinct
  permission domains (e.g. read-only research vs. write-side actions)
- prefer 3–8 rules per scope; bigger rule lists are noise
- ALWAYS include rationale on every rule and cap — the customer reads
  these to decide whether to apply the rule
"""


_SYSTEM_PROMPT = """\
You are Stryda's scope-proposal assistant. The user uploaded a document
describing what their AI agent does. Your job is to propose
*authorization scopes* — Stryda's mechanism for declaring which
action_types an agent may perform without approval, which require human
review, and which are denied outright.

Stryda governs agent tool calls at runtime: every action the agent takes
flows through stryda_check_action which evaluates the user's scope
rules and returns allow / escalate / deny. Your proposal becomes those
rules.

Be conservative by default. When the spec is ambiguous, prefer
require_approval over auto_approve. Read-only operations are usually
safe to auto_approve; anything that mutates state, sends external
messages, or moves money should require_approval unless the spec is
explicit that the agent is authorized for it.

Action_type is a coarse category, not a specific function. A rule like
{"action_type": "*_read", "permission": "auto_approve"} covers every
read-side category (doc_read, crm_read, file_read, etc.). Use wildcards
when the spec describes a class of operations.

Cite the source spec in your rationale fields. "The spec says X →
therefore rule Y" is the framing. If you're inferring rather than
citing, say so ("the spec doesn't specify, so I'm defaulting to
require_approval").
"""


def _user_prompt(text: str, source_format: str) -> str:
    return f"""\
Below is the agent spec the customer uploaded ({source_format}).
Propose authorization scopes per the system instructions, returning only
the JSON object described.

----- BEGIN SPEC -----
{text}
----- END SPEC -----

{_OUTPUT_SCHEMA_HINT}
"""


# ── LLM call ───────────────────────────────────────────────────────────


def _client() -> Anthropic:
    if not ANTHROPIC_API_KEY:
        raise ImportError_(
            "Scope import isn't available: ANTHROPIC_API_KEY is not "
            "configured on this Stryda instance.",
            status=503,
        )
    return Anthropic(api_key=ANTHROPIC_API_KEY)


def _call_claude(text: str, source_format: str, model: str) -> dict:
    """Call Claude with the spec, expect strict JSON back. We use a low
    max_tokens because the proposal shape is bounded — runaway output
    means the model is hallucinating, and a hard cap saves us money +
    surfaces the issue instead of returning a giant unusable blob."""
    client = _client()
    resp = client.messages.create(
        model=model,
        max_tokens=4096,
        system=_SYSTEM_PROMPT,
        messages=[{"role": "user", "content": _user_prompt(text, source_format)}],
    )
    raw = "".join(b.text for b in resp.content if getattr(b, "type", None) == "text").strip()

    # Strip any accidental markdown code fences. We told the model not to
    # emit them, but Haiku occasionally wraps JSON in ```json…``` anyway.
    if raw.startswith("```"):
        first_newline = raw.find("\n")
        if first_newline != -1:
            raw = raw[first_newline + 1 :]
        if raw.endswith("```"):
            raw = raw[: -3]
        raw = raw.strip()

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as e:
        raise ImportError_(
            f"Claude returned non-JSON output we couldn't parse: {e}. "
            f"Try a cleaner version of the spec, or retry — Haiku is "
            f"deterministic on this prompt but not perfectly reliable.",
            status=502,
        )
    return parsed


# ── Validation ─────────────────────────────────────────────────────────


def _validate_and_coerce(blob: dict) -> tuple[str, list[ProposedScope]]:
    """Convert the LLM's raw dict into ``ProposedScope`` objects, dropping
    fields that don't conform. We are deliberately strict here: a malformed
    rule is silently dropped (with a warning log) rather than passed back
    to the customer to apply. Better to under-propose than to slip through
    a rule with permission='allow' (not in the enum) that the engine
    would interpret as auto_approve via the fallthrough.

    Returns (summary, scopes)."""
    summary = str(blob.get("summary", "")).strip()
    raw_scopes = blob.get("scopes") or []
    if not isinstance(raw_scopes, list):
        raise ImportError_("Claude's response had no 'scopes' list.", status=502)

    scopes: list[ProposedScope] = []
    for s in raw_scopes:
        if not isinstance(s, dict):
            continue
        name = str(s.get("name", "")).strip()
        if not name:
            continue
        description = str(s.get("description", "")).strip()
        rule_blobs = s.get("rules") or []
        rules: list[ProposedRule] = []
        for r in rule_blobs:
            if not isinstance(r, dict):
                continue
            action_type = str(r.get("action_type", "")).strip()
            permission = str(r.get("permission", "")).strip()
            if not action_type or permission not in RULE_PERMISSIONS:
                logger.warning(
                    "scope_import: dropping malformed rule %r (action_type=%r permission=%r)",
                    r, action_type, permission,
                )
                continue
            cost_limit_raw = r.get("cost_limit")
            cost_limit: Optional[float]
            try:
                cost_limit = float(cost_limit_raw) if cost_limit_raw is not None else None
            except (TypeError, ValueError):
                cost_limit = None
            rationale = str(r.get("rationale", "")).strip()
            rules.append(ProposedRule(
                action_type=action_type,
                permission=permission,
                cost_limit=cost_limit,
                rationale=rationale,
            ))

        caps_blob = s.get("cost_caps") or {}
        caps = ProposedCostCaps()
        for cap_name in ("per_run", "daily", "monthly"):
            v = caps_blob.get(cap_name) if isinstance(caps_blob, dict) else None
            try:
                if v is not None:
                    setattr(caps, cap_name, float(v))
            except (TypeError, ValueError):
                pass
        if isinstance(caps_blob, dict):
            caps.rationale = str(caps_blob.get("rationale", "")).strip()

        scopes.append(ProposedScope(
            name=name,
            description=description,
            rules=rules,
            cost_caps=caps,
            rationale=str(s.get("rationale", "")).strip(),
        ))

    if not scopes:
        raise ImportError_(
            "Claude couldn't extract any usable scopes from this spec. "
            "Try a more detailed document, or describe the agent's "
            "capabilities directly in plain text.",
            status=422,
        )
    return summary, scopes


# ── Public entry ───────────────────────────────────────────────────────


def propose_from_document(
    *,
    filename: str,
    content: bytes,
    model: str = DEFAULT_MODEL,
) -> Proposal:
    """End-to-end: extract text → validate size → call Claude → validate
    response → return a typed Proposal. The caller (route layer) handles
    auth, rate-limiting, and persistence of the proposal."""

    text, fmt = extract_text(filename, content)
    text_bytes = len(text.encode("utf-8"))
    if text_bytes > MAX_TEXT_BYTES:
        raise ImportError_(
            f"Extracted text is {text_bytes:,} bytes — over the {MAX_TEXT_BYTES:,} "
            f"byte ceiling. Split the document or strip non-essential "
            f"sections (templates, appendices) and retry."
        )
    if not text.strip():
        raise ImportError_("Document is empty after extraction.")

    blob = _call_claude(text, fmt, model)
    summary, scopes = _validate_and_coerce(blob)

    return Proposal(
        summary=summary,
        scopes=scopes,
        source_format=fmt,
        source_chars=len(text),
        model=model,
    )


# ── Serialization for HTTP ─────────────────────────────────────────────


def proposal_to_dict(p: Proposal) -> dict:
    """JSON-serializable dict for the HTTP response and the downloadable
    artifact. Keep this stable — customers may save the JSON and re-apply
    later, or pipe it into a script."""
    return {
        "summary": p.summary,
        "source_format": p.source_format,
        "source_chars": p.source_chars,
        "model": p.model,
        "scopes": [
            {
                "name": s.name,
                "description": s.description,
                "rationale": s.rationale,
                "rules": [
                    {
                        "action_type": r.action_type,
                        "permission": r.permission,
                        "cost_limit": r.cost_limit,
                        "rationale": r.rationale,
                    }
                    for r in s.rules
                ],
                "cost_caps": {
                    "per_run": s.cost_caps.per_run,
                    "daily": s.cost_caps.daily,
                    "monthly": s.cost_caps.monthly,
                    "rationale": s.cost_caps.rationale,
                },
            }
            for s in p.scopes
        ],
    }
