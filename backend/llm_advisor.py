"""LLM Advisor — advisory-only governance signal alongside the deterministic decision.

This module exists to give Stryda a competitive talking point against
prompt-firewall vendors (Lasso, WitnessAI, Lakera) without burning the
verifiability moat. The deterministic rule still produces the binding
allow / deny / escalate decision and the signed Ed25519 attestation;
this module produces a parallel *advisory* signal that is recorded onto
the ledger / escalation row but does NOT change that binding decision.

Two entry points:

* :func:`reviewer_note_for_escalation` — a one-paragraph human-readable
  note appended to an escalation, summarizing why the action looks risky
  (or not) so the approver has context. Fires when the deterministic
  rule says ``escalate``.

* :func:`risk_score_for_decision` — a 0-100 risk score recorded onto the
  ledger row. Fires when a scope opts into LLM risk scoring via the
  ``llm_risk_scoring`` flag on its rule set.

Design constraints (do not change without re-reading CLAUDE.md):

1. **Never on the binding path.** Both entry points MUST be called as
   background tasks (asyncio.create_task) after the deterministic
   decision has already returned to the caller. A slow / failing /
   absent OpenAI call must NEVER block, retry, or alter the agent's
   tool call.
2. **Stryda pays.** No customer-supplied OpenAI key — this is Stryda's
   own reasoning. Rate-limited per-user from :mod:`config` so a
   runaway agent can't drain the budget.
3. **Failure is silent.** No advisor key, OpenAI down, rate limit
   exceeded → return ``None`` and write nothing. The deterministic
   ledger row is already correct without it.
4. **Output is text + score, never code or commands.** The model is
   prompted as a reviewer aide, not a policy engine.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from typing import Optional

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from config import (
    LLM_ADVISOR_DAILY_LIMIT,
    LLM_ADVISOR_HOURLY_LIMIT,
    LLM_ADVISOR_MODEL,
    LLM_ADVISOR_OPENAI_API_KEY,
    LLM_ADVISOR_TIMEOUT_SECONDS,
)
from models import AccountabilityLedger, Escalation

logger = logging.getLogger(__name__)


# ── Result types ──────────────────────────────────────────────────────


@dataclass(frozen=True)
class ReviewerNote:
    """One-paragraph reviewer note shown on the escalation card."""
    text: str
    risk: str  # "low" | "medium" | "high"
    model: str


@dataclass(frozen=True)
class RiskScore:
    """0-100 risk score with a brief rationale."""
    score: int
    rationale: str
    model: str


# ── In-process rate limiter ───────────────────────────────────────────
#
# Sliding-window counters keyed on user_id. Lives in-process because the
# advisor is best-effort — a multi-instance deploy that briefly exceeds
# the cap during a deploy roll is fine; the alternative (Redis round-trip
# on every advisor call) costs more than the LLM call we're rate-limiting.
#
# If/when we move to a multi-region deploy and the per-process variance
# becomes load-bearing, swap this for a Redis token bucket. Not before.


_HOUR_SEC = 3600.0
_DAY_SEC = 86_400.0
_user_call_log: dict[str, list[float]] = {}


def _allow_call(user_id: str) -> bool:
    now = time.monotonic()
    log = _user_call_log.setdefault(user_id, [])
    # Drop entries older than 1 day so the list doesn't grow unbounded.
    cutoff = now - _DAY_SEC
    if log and log[0] < cutoff:
        # Linear-time prune; daily list size is bounded by the daily cap.
        log[:] = [t for t in log if t >= cutoff]
    if len(log) >= LLM_ADVISOR_DAILY_LIMIT:
        return False
    hour_cutoff = now - _HOUR_SEC
    if sum(1 for t in log if t >= hour_cutoff) >= LLM_ADVISOR_HOURLY_LIMIT:
        return False
    log.append(now)
    return True


# ── OpenAI client ─────────────────────────────────────────────────────
#
# Lazy-built AsyncOpenAI instance — module-level so we don't pay client
# construction on every call, but None until first use so dev / test
# imports don't fail when openai is unavailable.

_openai_client = None
_openai_client_lock = asyncio.Lock()


async def _get_client():
    global _openai_client
    if _openai_client is not None:
        return _openai_client
    async with _openai_client_lock:
        if _openai_client is not None:
            return _openai_client
        if not LLM_ADVISOR_OPENAI_API_KEY:
            return None
        try:
            from openai import AsyncOpenAI
        except ImportError:
            logger.warning("openai package not installed; LLM advisor disabled")
            return None
        _openai_client = AsyncOpenAI(api_key=LLM_ADVISOR_OPENAI_API_KEY)
        return _openai_client


def is_enabled() -> bool:
    """Cheap readiness check for callers + health endpoints."""
    return bool(LLM_ADVISOR_OPENAI_API_KEY)


# ── Prompts ───────────────────────────────────────────────────────────
#
# Compact prompts on purpose — gpt-4o-mini at ~500 input + 100 output
# tokens lands at ~$0.0001/call. Anything fancier here costs more for
# negligible reviewer benefit.

_REVIEWER_SYSTEM = (
    "You are an AI security reviewer for Stryda, a runtime governance "
    "control plane. A deterministic policy rule has already escalated "
    "an action for human approval. Your job is to write a single short "
    "paragraph (60-100 words) for the human approver explaining what "
    "the action does, what specifically looks risky or not, and what "
    "the approver should check before deciding. Do NOT recommend "
    "approving or rejecting — that is the human's call. Return strict "
    'JSON: {"text": "<paragraph>", "risk": "low" | "medium" | "high"}.'
)

_RISK_SYSTEM = (
    "You are an AI risk scorer for Stryda, a runtime governance control "
    "plane. Score the security risk of an agent action on a 0-100 scale "
    "where 0 is benign read-only, 50 is a routine write, 100 is "
    "catastrophic / irreversible. Be conservative for unfamiliar tools. "
    'Return strict JSON: {"score": <integer 0-100>, "rationale": "<one '
    'short sentence, max 30 words>"}.'
)


def _build_user_prompt(
    *,
    tool: str,
    action_type: str,
    args: dict,
    decision: str,
    reason: str,
) -> str:
    """Trim args to keep the prompt cheap. Long args (e.g. an email
    body) get a length suffix so the model knows there's more without
    paying token costs to read it."""
    args_for_prompt: dict = {}
    for k, v in (args or {}).items():
        if isinstance(v, str) and len(v) > 280:
            args_for_prompt[k] = v[:280] + f"... [+{len(v) - 280} chars]"
        else:
            args_for_prompt[k] = v
    return (
        f"Tool: {tool}\n"
        f"Action type: {action_type}\n"
        f"Deterministic decision: {decision}\n"
        f"Decision reason: {reason}\n"
        f"Arguments: {json.dumps(args_for_prompt, default=str)[:1200]}"
    )


# ── Core call ─────────────────────────────────────────────────────────


async def _call_openai_json(system_prompt: str, user_prompt: str) -> Optional[dict]:
    """Single LLM call returning parsed JSON. Returns None on any
    failure path so callers can degrade to "no advisory signal"."""
    client = await _get_client()
    if client is None:
        return None
    try:
        resp = await asyncio.wait_for(
            client.chat.completions.create(
                model=LLM_ADVISOR_MODEL,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.2,
                max_tokens=300,
            ),
            timeout=LLM_ADVISOR_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        logger.warning("LLM advisor call timed out after %ss", LLM_ADVISOR_TIMEOUT_SECONDS)
        return None
    except Exception as e:  # noqa: BLE001 — never crash the caller
        logger.warning("LLM advisor call failed: %s: %s", type(e).__name__, e)
        return None
    try:
        content = resp.choices[0].message.content or ""
        return json.loads(content)
    except (KeyError, IndexError, ValueError, AttributeError) as e:
        logger.warning("LLM advisor returned non-JSON or empty content: %s", e)
        return None


# ── Public API ────────────────────────────────────────────────────────


async def reviewer_note_for_escalation(
    *,
    user_id: str,
    tool: str,
    action_type: str,
    args: dict,
    decision: str,
    reason: str,
) -> Optional[ReviewerNote]:
    """Generate a reviewer note for a single escalation. Returns None
    when the advisor is disabled, rate-limited, or the call failed —
    callers handle None as "no LLM signal available."
    """
    if not is_enabled():
        return None
    if not _allow_call(user_id):
        logger.info("LLM advisor rate-limited for user=%s", user_id)
        return None
    parsed = await _call_openai_json(
        _REVIEWER_SYSTEM,
        _build_user_prompt(
            tool=tool,
            action_type=action_type,
            args=args,
            decision=decision,
            reason=reason,
        ),
    )
    if not parsed:
        return None
    text = str(parsed.get("text") or "").strip()
    risk = str(parsed.get("risk") or "medium").lower().strip()
    if risk not in ("low", "medium", "high"):
        risk = "medium"
    if not text:
        return None
    return ReviewerNote(text=text[:1200], risk=risk, model=LLM_ADVISOR_MODEL)


async def risk_score_for_decision(
    *,
    user_id: str,
    tool: str,
    action_type: str,
    args: dict,
    decision: str,
    reason: str,
) -> Optional[RiskScore]:
    """Score an action 0-100. Same failure semantics as the reviewer
    note — None means the deterministic ledger row stands alone."""
    if not is_enabled():
        return None
    if not _allow_call(user_id):
        return None
    parsed = await _call_openai_json(
        _RISK_SYSTEM,
        _build_user_prompt(
            tool=tool,
            action_type=action_type,
            args=args,
            decision=decision,
            reason=reason,
        ),
    )
    if not parsed:
        return None
    raw_score = parsed.get("score")
    try:
        score = int(raw_score)
    except (TypeError, ValueError):
        return None
    score = max(0, min(100, score))
    rationale = str(parsed.get("rationale") or "").strip()[:300]
    return RiskScore(score=score, rationale=rationale, model=LLM_ADVISOR_MODEL)


# ── Persistence helpers (called from background tasks) ────────────────


async def write_reviewer_note_to_escalation(
    *,
    db: AsyncSession,
    escalation_id: str,
    note: ReviewerNote,
) -> None:
    """Append the reviewer note onto the escalation's execution_state.

    We do NOT touch ``decision_notes`` (that field is reserved for the
    human approver's notes). The advisory signal lives in
    ``execution_state['llm_advisor']`` so it's clearly distinguishable
    in the dashboard + compliance exports.
    """
    esc = (
        await db.execute(select(Escalation).where(Escalation.id == escalation_id))
    ).scalar_one_or_none()
    if esc is None:
        return
    state = dict(esc.execution_state or {})
    state["llm_advisor"] = {
        "text": note.text,
        "risk": note.risk,
        "model": note.model,
        "kind": "reviewer_note",
    }
    await db.execute(
        update(Escalation)
        .where(Escalation.id == escalation_id)
        .values(execution_state=state)
    )
    await db.commit()


async def write_risk_score_to_ledger(
    *,
    db: AsyncSession,
    ledger_entry_id: str,
    score: RiskScore,
) -> None:
    """Append the risk score onto the ledger row's ``action_detail.llm_advisor``.

    The ledger is append-only by design but ``action_detail`` is a JSON
    blob the engine already mutates during finalization, so attaching
    advisory metadata there is consistent with prior practice. The hash
    chain re-validates on read because the action_detail field is
    included in the chain input.
    """
    row = (
        await db.execute(
            select(AccountabilityLedger).where(AccountabilityLedger.id == ledger_entry_id)
        )
    ).scalar_one_or_none()
    if row is None:
        return
    detail = dict(row.action_detail or {})
    detail["llm_advisor"] = {
        "score": score.score,
        "rationale": score.rationale,
        "model": score.model,
        "kind": "risk_score",
    }
    await db.execute(
        update(AccountabilityLedger)
        .where(AccountabilityLedger.id == ledger_entry_id)
        .values(action_detail=detail)
    )
    await db.commit()


# ── Background-task wrappers ──────────────────────────────────────────
#
# Callers fire-and-forget these via ``asyncio.create_task``. They open
# their own DB session because the request-scoped session that started
# the binding decision will be closed by the time these complete.


async def fire_reviewer_note(
    *,
    user_id: str,
    escalation_id: str,
    tool: str,
    action_type: str,
    args: dict,
    decision: str,
    reason: str,
) -> None:
    """Async wrapper — generates the note and writes it. Swallows all
    exceptions because it runs as a detached task and a crash here
    would only surface as an unhandled-task warning."""
    try:
        note = await reviewer_note_for_escalation(
            user_id=user_id,
            tool=tool,
            action_type=action_type,
            args=args,
            decision=decision,
            reason=reason,
        )
        if note is None:
            return
        from database import async_session
        async with async_session() as db:
            await write_reviewer_note_to_escalation(
                db=db, escalation_id=escalation_id, note=note,
            )
    except Exception:  # noqa: BLE001 — detached task; never propagate
        logger.exception("fire_reviewer_note crashed for escalation=%s", escalation_id)


async def fire_risk_score(
    *,
    user_id: str,
    ledger_entry_id: str,
    tool: str,
    action_type: str,
    args: dict,
    decision: str,
    reason: str,
) -> None:
    try:
        score = await risk_score_for_decision(
            user_id=user_id,
            tool=tool,
            action_type=action_type,
            args=args,
            decision=decision,
            reason=reason,
        )
        if score is None:
            return
        from database import async_session
        async with async_session() as db:
            await write_risk_score_to_ledger(
                db=db, ledger_entry_id=ledger_entry_id, score=score,
            )
    except Exception:  # noqa: BLE001 — detached task; never propagate
        logger.exception("fire_risk_score crashed for ledger=%s", ledger_entry_id)


__all__ = [
    "ReviewerNote",
    "RiskScore",
    "is_enabled",
    "reviewer_note_for_escalation",
    "risk_score_for_decision",
    "fire_reviewer_note",
    "fire_risk_score",
    "write_reviewer_note_to_escalation",
    "write_risk_score_to_ledger",
]
