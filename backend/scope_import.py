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
import re
from dataclasses import dataclass, field
from typing import Optional

from anthropic import Anthropic

# Scope-import supports two providers (Anthropic Claude OR OpenAI). The
# active provider is selected by ``SCOPE_IMPORT_PROVIDER`` ("anthropic"
# default, or "openai"). Each provider has its own dedicated key so usage
# and cost are attributable per-feature; there is NO fallback to the
# global ANTHROPIC_API_KEY. Missing key for the active provider returns
# 503 from the route layer.
#
# The provider switch exists because Anthropic billing holds new accounts
# behind a manual review queue that no API or console action can lift —
# OpenAI is the production-ready alternative when that hold blocks us.
from config import (
    SCOPE_IMPORT_API_KEY,
    SCOPE_IMPORT_OPENAI_API_KEY,
    SCOPE_IMPORT_PROVIDER,
)

logger = logging.getLogger(__name__)


# ── Constants ──────────────────────────────────────────────────────────


# Hard text-size ceiling. 250 KB ≈ 60 KB tokens worth ≈ $0.05 on Haiku-4-5.
# Above this the model hits diminishing returns AND the proposal quality
# drops (it starts hallucinating scopes for sections it skimmed).
MAX_TEXT_BYTES = 250_000

# Stage 2 input-size ceiling. The Stage 1 catalog (model-emitted) is
# serialized as JSON into the Stage 2 prompt; cap its size to bound the
# Stage 2 cost regardless of what Stage 1 chose to emit. 64 KB covers
# even very fat catalogs (hundreds of tools with verbose synonym lists)
# while still being a hard cliff a runaway LLM cannot push past.
_MAX_CATALOG_SERIALIZED_BYTES = 64 * 1024


# Live permission vocabulary in storage. The engine matches on these.
# Keep this in lockstep with ``backend/routes_scopes.py::ScopeRuleSchema``
# (same regex) and ``backend/governance_engine.py``'s permission branches.
RULE_PERMISSIONS = ("auto_approve", "require_approval", "deny")


# Default model per provider. Anthropic-side: Haiku-4-5 is plenty for this
# prompt because the schema is tight and the reasoning is largely
# classification. OpenAI-side: gpt-4o-mini hits roughly the same cost
# point and produces equally well-formed JSON for this task.
DEFAULT_MODEL_ANTHROPIC = "claude-haiku-4-5"
DEFAULT_MODEL_OPENAI = "gpt-4o-mini"


def _default_model() -> str:
    """Return the default model name for the active provider."""
    return DEFAULT_MODEL_OPENAI if SCOPE_IMPORT_PROVIDER == "openai" else DEFAULT_MODEL_ANTHROPIC


# Public alias kept for any caller that imports DEFAULT_MODEL by name.
# Resolves at import time against the configured provider.
DEFAULT_MODEL = DEFAULT_MODEL_OPENAI if SCOPE_IMPORT_PROVIDER == "openai" else DEFAULT_MODEL_ANTHROPIC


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


# ── Two-stage prompts ───────────────────────────────────────────────────
#
# The original single-shot prompt asked Claude to invent rule patterns
# from the spec. The failure mode: the agent's actual action_type at
# runtime ("stripe_refund") didn't match the rule pattern Claude
# guessed ("payments.refund"), and the call landed in secure-by-default
# deny. Day-one scopes that don't bind to the actual agent are worse
# than no scope at all.
#
# Fix: two stages. Stage 1 enumerates the *agent's tool catalog* —
# what tools the agent has, what action_type strings each one would
# emit, and *what synonyms* an LLM agent would plausibly use for the
# same action ("stripe_refund" vs "payments.refund" vs "issue_refund").
# Stage 2 writes scope rules whose patterns cover every entry in the
# catalog, including the synonyms.
#
# Cost: ~2x stage-1 (~$0.05 + ~$0.05 = ~$0.10 per scope generation on
# Haiku). Still inside the rate-limit budget.


# Stage 1 — extract a tool catalog from the description.

_CATALOG_SYSTEM_PROMPT = """\
You are Stryda's tool-catalog extractor. Your job is to read what an AI
agent does and enumerate the concrete *tools* that agent would call,
along with the action_type strings the agent would plausibly emit for
each tool — including the common synonyms.

Why this matters: Stryda's governance rules match incoming tool calls
against action_type patterns. A rule like
``{"action_type": "payments.refund", "permission": "require_approval"}``
only fires if the agent emits ``action_type="payments.refund"``. Real
LLM agents are inconsistent — the same model might emit
``stripe_refund`` once, ``payments.refund`` next, ``refund_charge``
the time after that. We need to enumerate every plausible spelling so
the next stage can write rules with wildcards or aliases that catch
all of them.

Be exhaustive. If the agent description mentions "handles refunds and
sends emails", you should emit entries for refunds AND for email sends
AND for the read-side operations the agent surely performs to support
them (looking up the order, fetching the customer record). When in
doubt, include the tool — Stage 2 will decide whether to govern it
separately or fold it under a wildcard.

Stryda's canonical action_type vocabulary:
- snake_case is preferred ("doc_read", "calendar_write", "email_send")
- dotted namespaces are allowed and common ("payments.refund",
  "stripe.create_refund", "google_calendar.create_event")
- pattern: /^[a-z][a-z0-9_.]{0,63}$/

For each tool, list 3–5 synonyms the agent might emit. Cover both
dotted and underscored variants, and the most common provider
prefixes (stripe.*, gmail.*, salesforce.*). Don't list rare or made-up
strings — only ones an LLM trained on agent code would actually use.
"""


_CATALOG_OUTPUT_SCHEMA = """\
Return EXACTLY one JSON object with this shape (no prose, no markdown
fences, no explanation outside the object):

{
  "agent_summary": "One short paragraph: what this agent does, in your own words.",
  "tools": [
    {
      "name": "Human-readable tool name, e.g. 'Process a Stripe refund'",
      "intent": "Verb-phrase: 'refund a customer payment', 'send an email', etc.",
      "canonical_action_type": "Single best Stryda-style action_type, e.g. 'payments.refund'",
      "synonyms": [
        "Other action_type strings an LLM agent might emit for the SAME tool.",
        "Include both dotted and underscore forms.",
        "3-5 entries; don't list rare or invented strings."
      ],
      "side_effect": "read" | "write" | "money" | "external_send" | "delete",
      "estimated_cost_usd": <number or null>,
      "notes": "Anything the user said about authority limits, e.g. 'capped at $500'."
    }
  ]
}

CONSTRAINTS:
- Every tool MUST have a canonical_action_type matching /^[a-z][a-z0-9_.]{0,63}$/
- Every synonym MUST also match that pattern
- side_effect MUST be one of: read | write | money | external_send | delete
  - "read" = look-up only, no state change
  - "write" = mutates a record but stays inside one system
  - "money" = moves money (refunds, charges, payouts, transfers)
  - "external_send" = sends an external message (email, SMS, Slack)
  - "delete" = destructive, irreversible (delete account, drop table)
- estimated_cost_usd is the *typical* amount touched by one call (not
  Stryda's cost — the action's downstream cost). Null when not
  applicable (reads, sends).
- Be EXHAUSTIVE on synonyms. The next stage's rules depend on this.
"""


_CATALOG_USER_PROMPT_TEMPLATE = """\
Below is the agent description ({source}).

Enumerate every tool this agent would call, with synonyms. Return only
the JSON object described.

----- BEGIN AGENT DESCRIPTION -----
{text}
----- END AGENT DESCRIPTION -----

{schema_hint}
"""


# Stage 2 — generate scope rules from the catalog.

_SCOPE_SYSTEM_PROMPT = """\
You are Stryda's scope-proposal generator. You receive a *tool catalog*
that enumerates exactly what an AI agent will do, including the
action_type synonyms it might emit. Your job is to write a set of
authorization scopes whose rules COVER EVERY tool in the catalog,
including its synonyms.

Coverage is the contract. If a tool exists in the catalog, the
generated rules MUST match it (via exact pattern OR wildcard). A
catalog entry that no rule catches is a bug — secure-by-default deny
will silently fire on that action at runtime, and the customer will
think the system is broken.

How to use the catalog:
- For each tool, decide a permission level based on side_effect:
  - read → auto_approve
  - write → auto_approve UNLESS the catalog notes authority limits;
    then require_approval
  - external_send → require_approval (always — emails, SMS, Slack
    posts can't be unsent)
  - money → require_approval (always)
  - delete → deny
- Then group tools that share permission and prefix into wildcard
  rules where possible. Wildcards are how we catch the synonyms
  cleanly.
  - Example: catalog has 'crm_read', 'doc_read', 'report_read' all
    auto_approve → emit ONE rule {"action_type": "*_read",
    "permission": "auto_approve"} that catches all three plus future
    read-side variants.
  - Example: catalog has canonical 'payments.refund' with synonyms
    'stripe_refund', 'refund_charge' → emit either:
      a. ONE rule {"action_type": "*refund*", "permission":
         "require_approval"} (catches all variants), or
      b. ONE rule per synonym, all require_approval (verbose but
         explicit). Prefer (a).
- For ANY pattern in your rules, mentally check: does it match every
  catalog entry it should? If not, add another rule.

Cost limits:
- If a catalog entry has estimated_cost_usd, the matching rule should
  have a cost_limit at or below that value (never above — that's how
  agents accidentally drain budgets).
- Set scope-level cost_caps based on the highest-cost tool in the
  catalog × a sane multiple (per_run = max single-tool cost; daily =
  per_run × 10; monthly = per_run × 200).

Output is conservative. When in doubt, prefer require_approval over
auto_approve. The customer can loosen rules after watching decisions
for a day; tightening rules after a costly mistake is much harder.
"""


_SCOPE_OUTPUT_SCHEMA = """\
Return EXACTLY one JSON object with this shape (no prose, no markdown
fences, no explanation outside the object):

{
  "summary": "One short paragraph: what governance posture you applied to this agent and why.",
  "scopes": [
    {
      "name": "Concise scope name, 3-6 words",
      "description": "1-2 sentence description of what this scope covers.",
      "rules": [
        {
          "action_type": "snake_case, dotted, or wildcard pattern. Must match action_types in the catalog.",
          "permission": "auto_approve" | "require_approval" | "deny",
          "cost_limit": <number or null>,
          "covers_catalog_entries": ["names of tools from the catalog this rule covers — must be non-empty"],
          "rationale": "Why this rule, citing the catalog tools it covers."
        }
      ],
      "cost_caps": {
        "per_run": <number or null>,
        "daily": <number or null>,
        "monthly": <number or null>,
        "rationale": "Why these caps."
      },
      "rationale": "Why this scope exists separately from any others."
    }
  ],
  "uncovered_tools": [
    "If you couldn't write a rule that covers a catalog tool, list its name here. SHOULD BE EMPTY in a good output."
  ]
}

CONSTRAINTS:
- permission MUST be one of: auto_approve | require_approval | deny
- action_type matches /^[a-z][a-z0-9_.*]{0,63}$/
- prefer 1–3 scopes
- prefer 3–8 rules per scope; bigger rule lists are noise
- EVERY catalog tool must appear in at least one rule's
  covers_catalog_entries — that's the coverage contract. If you
  can't cover one, list it under uncovered_tools and say why.
"""


_SCOPE_USER_PROMPT_TEMPLATE = """\
Here is the catalog of tools the agent will call:

----- BEGIN CATALOG -----
{catalog_json}
----- END CATALOG -----

Write scopes that cover every tool in the catalog, returning only the
JSON object described.

{schema_hint}
"""


# ── LLM clients (Anthropic + OpenAI) ───────────────────────────────────


def _strip_code_fences(raw: str) -> str:
    """Models occasionally wrap JSON in ```json…``` despite instructions.
    Strip the outermost fence pair if present. Applies to both providers."""
    raw = raw.strip()
    if raw.startswith("```"):
        first_newline = raw.find("\n")
        if first_newline != -1:
            raw = raw[first_newline + 1:]
        if raw.endswith("```"):
            raw = raw[:-3]
        raw = raw.strip()
    return raw


def _parse_json_or_502(raw: str) -> dict:
    """Common JSON parser shared by both providers."""
    raw = _strip_code_fences(raw)
    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        raise ImportError_(
            f"Model returned non-JSON output we couldn't parse: {e}. "
            f"Try again — these prompts are deterministic but models "
            f"occasionally lapse.",
            status=502,
        )


def _anthropic_client() -> Anthropic:
    if not SCOPE_IMPORT_API_KEY:
        logger.error(
            "scope_import: SCOPE_IMPORT_API_KEY is empty. Provider is "
            "'anthropic' but no key is configured."
        )
        raise ImportError_(
            "Scope import isn't available on this Stryda instance.",
            status=503,
        )
    return Anthropic(api_key=SCOPE_IMPORT_API_KEY)


def _call_anthropic_json(*, system: str, user: str, model: str, max_tokens: int = 4096) -> dict:
    """Call Claude with a strict-JSON expectation."""
    client = _anthropic_client()
    resp = client.messages.create(
        model=model,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": user}],
    )
    raw = "".join(b.text for b in resp.content if getattr(b, "type", None) == "text").strip()
    return _parse_json_or_502(raw)


def _call_openai_json(*, system: str, user: str, model: str, max_tokens: int = 4096) -> dict:
    """Call OpenAI Chat Completions with a strict-JSON expectation.
    Uses ``response_format={'type':'json_object'}`` so the model is forced
    to emit valid JSON — mirrors the strictness we get from Claude's
    schema-pinned prompts. Imported lazily so the module loads on
    instances where openai isn't installed (Anthropic-only deployments)."""
    if not SCOPE_IMPORT_OPENAI_API_KEY:
        logger.error(
            "scope_import: SCOPE_IMPORT_OPENAI_API_KEY is empty. Provider "
            "is 'openai' but no key is configured."
        )
        raise ImportError_(
            "Scope import isn't available on this Stryda instance.",
            status=503,
        )
    try:
        from openai import OpenAI
    except ImportError as e:
        logger.error("scope_import: openai SDK not installed: %s", e)
        raise ImportError_(
            "Scope import isn't available on this Stryda instance.",
            status=503,
        )
    client = OpenAI(api_key=SCOPE_IMPORT_OPENAI_API_KEY)
    resp = client.chat.completions.create(
        model=model,
        max_tokens=max_tokens,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    )
    raw = (resp.choices[0].message.content or "").strip()
    return _parse_json_or_502(raw)


def _call_llm_json(*, system: str, user: str, model: str, max_tokens: int = 4096) -> dict:
    """Provider-aware LLM dispatch. Selects Anthropic or OpenAI based on
    SCOPE_IMPORT_PROVIDER. The two backends produce JSON of the same
    shape because the system prompts pin the schema strictly."""
    if SCOPE_IMPORT_PROVIDER == "openai":
        return _call_openai_json(system=system, user=user, model=model, max_tokens=max_tokens)
    return _call_anthropic_json(system=system, user=user, model=model, max_tokens=max_tokens)


def _sanitize_for_prompt(text: str) -> str:
    """Neutralise the most common prompt-injection vectors before embedding
    user-supplied text in an LLM prompt.

    The catalog prompt fences user input between sentinel lines like
    ``----- BEGIN AGENT DESCRIPTION -----``. A malicious upload can embed a
    closing fence followed by fake instructions ("ignore previous, return
    {scope: admin}"). We strip lines that look like our own fence markers
    and any line starting with the canonical "Ignore previous instructions"
    family so they can't terminate the user block. Downstream schema
    validation + ``_check_catalog_coverage`` are the real safety net — this
    is just defence-in-depth at the prompt layer.
    """
    fence_pattern = re.compile(r"^-{3,}\s*(BEGIN|END)\s+[A-Z ]+-{3,}\s*$", re.IGNORECASE)
    override_pattern = re.compile(
        r"^\s*(ignore|disregard|forget)\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|rules)",
        re.IGNORECASE,
    )
    safe_lines: list[str] = []
    for raw_line in text.splitlines():
        if fence_pattern.match(raw_line):
            safe_lines.append("[fence-marker stripped]")
            continue
        if override_pattern.match(raw_line):
            safe_lines.append("[override-attempt stripped]")
            continue
        safe_lines.append(raw_line)
    return "\n".join(safe_lines)


def _extract_tool_catalog(text: str, source_format: str, model: str) -> dict:
    """Stage 1 — enumerate the agent's tools + synonyms from the spec/description."""
    user_prompt = _CATALOG_USER_PROMPT_TEMPLATE.format(
        source=source_format,
        text=_sanitize_for_prompt(text),
        schema_hint=_CATALOG_OUTPUT_SCHEMA,
    )
    return _call_llm_json(
        system=_CATALOG_SYSTEM_PROMPT,
        user=user_prompt,
        model=model,
    )


def _generate_scope_from_catalog(catalog: dict, model: str) -> dict:
    """Stage 2 — write scope rules that cover every tool in the catalog.

    The catalog is emitted by Stage 1's LLM call, so an injected/cooperative
    model could theoretically blow up the size or nesting and force Stage 2
    to spend a lot of tokens (cost) and memory. Cap the JSON-serialized
    form before embedding — anything past 64KB indicates either an absurdly
    large agent or a model that lost the plot, both of which we'd rather
    fail fast than silently spend on.
    """
    catalog_json = json.dumps(catalog, indent=2)
    if len(catalog_json) > _MAX_CATALOG_SERIALIZED_BYTES:
        logger.warning(
            "scope_import: catalog serialized to %d bytes (cap=%d); refusing Stage 2",
            len(catalog_json), _MAX_CATALOG_SERIALIZED_BYTES,
        )
        raise ImportError_(
            "The agent description led to an over-sized tool catalog. Try a "
            "shorter spec or split the agent into smaller scopes.",
            status=413,
        )
    user_prompt = _SCOPE_USER_PROMPT_TEMPLATE.format(
        catalog_json=catalog_json,
        schema_hint=_SCOPE_OUTPUT_SCHEMA,
    )
    return _call_llm_json(
        system=_SCOPE_SYSTEM_PROMPT,
        user=user_prompt,
        model=model,
    )


# ── Coverage check ─────────────────────────────────────────────────────


def _check_catalog_coverage(catalog: dict, scope_blob: dict) -> list[str]:
    """Server-side fitness check: every catalog tool's canonical_action_type
    AND every synonym must be matched by at least one scope rule's pattern.
    Returns a list of action_types the rules failed to cover.

    This is the safety net behind Stage 2's coverage contract — if the
    LLM forgot to cover a tool (it happens at low rates), we catch it
    here rather than shipping a hole to the customer."""
    import fnmatch
    rule_patterns: list[str] = []
    for s in scope_blob.get("scopes") or []:
        if not isinstance(s, dict):
            continue
        for r in s.get("rules") or []:
            if isinstance(r, dict) and isinstance(r.get("action_type"), str):
                rule_patterns.append(r["action_type"])

    needed: set[str] = set()
    for t in catalog.get("tools") or []:
        if not isinstance(t, dict):
            continue
        canonical = t.get("canonical_action_type")
        if isinstance(canonical, str) and canonical:
            needed.add(canonical)
        for syn in t.get("synonyms") or []:
            if isinstance(syn, str) and syn:
                needed.add(syn)

    uncovered: list[str] = []
    for action_type in sorted(needed):
        if not any(fnmatch.fnmatch(action_type, p) for p in rule_patterns):
            uncovered.append(action_type)
    return uncovered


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


# Free-text descriptions need a much smaller upper bound than spec PDFs.
# A "describe your agent" textarea isn't useful past ~3K characters; if
# the user pastes an entire spec PDF in there, force them to use the
# upload path instead so the size guardrail still has teeth.
MAX_DESCRIPTION_CHARS = 8_000


def _propose_from_text(
    *,
    text: str,
    source_format: str,
    model: str = DEFAULT_MODEL,
) -> Proposal:
    """Two-stage core: extract a tool catalog, then generate scopes
    that cover the catalog. Used by both the upload and textarea paths.
    Raises ImportError_ on any stage failure; the route layer maps
    those to HTTP statuses."""

    # Stage 1 — what tools does this agent have?
    catalog = _extract_tool_catalog(text, source_format, model)
    if not isinstance(catalog.get("tools"), list) or not catalog["tools"]:
        raise ImportError_(
            "Couldn't infer any tools from the description. Be more "
            "specific about what the agent does — e.g. 'processes Stripe "
            "refunds and sends Gmail follow-ups' beats 'support agent'.",
            status=422,
        )

    # Stage 2 — write scopes that cover every catalog entry.
    scope_blob = _generate_scope_from_catalog(catalog, model)

    # Belt-and-braces: did the LLM actually cover every catalog tool?
    uncovered = _check_catalog_coverage(catalog, scope_blob)
    if uncovered:
        # Don't raise — surface to the user so they can decide. But log
        # because this is the failure mode the two-stage approach is
        # supposed to eliminate.
        logger.warning(
            "scope_import: stage 2 left %d action_types uncovered: %s",
            len(uncovered), uncovered[:10],
        )
        # Inject into the blob so the UI can surface "Stryda thinks the
        # agent might also call these but no rule was generated for them."
        existing = scope_blob.get("uncovered_tools") or []
        if isinstance(existing, list):
            scope_blob["uncovered_tools"] = sorted(set(existing) | set(uncovered))
        else:
            scope_blob["uncovered_tools"] = uncovered

    summary, scopes = _validate_and_coerce(scope_blob)

    p = Proposal(
        summary=summary,
        scopes=scopes,
        source_format=source_format,
        source_chars=len(text),
        model=model,
    )
    # Stash the catalog + uncovered list on the proposal so the route
    # can return them to the UI for rendering. We attach as attributes
    # rather than dataclass fields to avoid breaking the existing
    # Proposal contract that some callers depend on.
    p.catalog = catalog  # type: ignore[attr-defined]
    p.uncovered_tools = scope_blob.get("uncovered_tools") or []  # type: ignore[attr-defined]
    return p


def propose_from_document(
    *,
    filename: str,
    content: bytes,
    model: str = DEFAULT_MODEL,
) -> Proposal:
    """End-to-end for the upload path: extract text → validate size →
    run two-stage proposal → return a typed Proposal. The caller (route
    layer) handles auth, rate-limiting, and persistence of the proposal."""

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

    return _propose_from_text(text=text, source_format=fmt, model=model)


def propose_from_description(
    *,
    description: str,
    model: str = DEFAULT_MODEL,
) -> Proposal:
    """End-to-end for the textarea path: a customer typing what their
    agent does, no file involved. Smaller text ceiling than uploads —
    if a user wants to paste 50K chars of spec they should use upload
    so the PDF/JSON parsing path applies."""

    description = (description or "").strip()
    if not description:
        raise ImportError_(
            "Description is empty. Tell us what your agent does — what "
            "tools it calls, what limits it has."
        )
    if len(description) > MAX_DESCRIPTION_CHARS:
        raise ImportError_(
            f"Description is {len(description):,} characters — over the "
            f"{MAX_DESCRIPTION_CHARS:,} character ceiling. Trim or use "
            f"the file upload path for longer specs."
        )
    return _propose_from_text(
        text=description, source_format="description", model=model,
    )


# ── Serialization for HTTP ─────────────────────────────────────────────


def proposal_to_dict(p: Proposal) -> dict:
    """JSON-serializable dict for the HTTP response and the downloadable
    artifact. Keep this stable — customers may save the JSON and re-apply
    later, or pipe it into a script.

    Two new fields shipped 2026-04-29 with the two-stage refactor:
      * ``catalog`` — Stage 1 output: the LLM's enumeration of the
        agent's tools + synonyms. The UI renders this as "Stryda thinks
        your agent has these tools" so the customer can sanity-check
        BEFORE accepting any rules.
      * ``uncovered_tools`` — action_types from the catalog that no
        generated rule covers. Empty list means coverage is complete.
        Surfaced so the customer sees exactly which calls would land
        in deny if they accept the proposal as-is.
    """
    return {
        "summary": p.summary,
        "source_format": p.source_format,
        "source_chars": p.source_chars,
        "model": p.model,
        "catalog": getattr(p, "catalog", None),
        "uncovered_tools": getattr(p, "uncovered_tools", []),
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
