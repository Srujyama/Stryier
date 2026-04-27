"""BYOK (Bring Your Own Key) proxy — lets users route AI calls through Stryda's
governance layer using their own provider API keys.

Endpoints:
- POST /api/byok/chat       — Proxy a chat completion using the user's stored key
- POST /api/byok/validate    — Test if a stored key works for a provider
- GET  /api/byok/usage       — Return usage stats for BYOK calls
"""

import hashlib
import logging
import time
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user, get_current_user_or_api_key
from database import get_db
from encryption import decrypt_value
from models import User, UserProviderKey, AccountabilityLedger, new_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/byok", tags=["byok"])

VALID_PROVIDERS = {"anthropic", "openai", "google"}

# ── Simple in-memory rate limiter ──
# Tracks (user_id -> list of request timestamps) for a sliding window.
_rate_limits: dict[str, list[float]] = {}
RATE_LIMIT_WINDOW = 60  # seconds
RATE_LIMIT_MAX = 30     # requests per window


def _check_rate_limit(user_id: str) -> None:
    """Enforce a per-user rate limit. Raises 429 if exceeded."""
    now = time.time()
    window_start = now - RATE_LIMIT_WINDOW

    timestamps = _rate_limits.get(user_id, [])
    # Prune old entries
    timestamps = [t for t in timestamps if t > window_start]

    if len(timestamps) >= RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded. Max {RATE_LIMIT_MAX} requests per {RATE_LIMIT_WINDOW}s.",
        )

    timestamps.append(now)
    _rate_limits[user_id] = timestamps


# ── Request / Response schemas ──

class ChatMessage(BaseModel):
    role: str
    content: str


class BYOKChatRequest(BaseModel):
    provider: str
    model: str
    messages: list[ChatMessage]
    max_tokens: Optional[int] = Field(default=2048, ge=1, le=128_000)
    temperature: Optional[float] = Field(default=None, ge=0.0, le=2.0)


class BYOKValidateRequest(BaseModel):
    provider: str


# ── Helpers ──

async def _get_user_key(user_id: str, provider: str, db: AsyncSession) -> str:
    """Look up and decrypt the user's stored API key for a provider.

    Raises HTTPException if no key is found or decryption fails.
    """
    result = await db.execute(
        select(UserProviderKey).where(
            UserProviderKey.user_id == user_id,
            UserProviderKey.provider == provider,
        )
    )
    key_record = result.scalar_one_or_none()

    if not key_record:
        raise HTTPException(
            status_code=404,
            detail=f"No API key saved for provider '{provider}'. "
                   f"Add one in Settings → API Keys.",
        )

    try:
        return decrypt_value(key_record.encrypted_key)
    except Exception:
        logger.error("Failed to decrypt %s key for user %s", provider, user_id)
        raise HTTPException(
            status_code=500,
            detail="Failed to decrypt stored API key. Please re-save your key.",
        )


async def _log_byok_call(
    db: AsyncSession,
    user_id: str,
    provider: str,
    model: str,
    input_tokens: int,
    output_tokens: int,
    cost: float,
    duration_ms: int,
    success: bool,
) -> None:
    """Record the BYOK call in the accountability ledger for governance tracking.

    F8 fix (2026-04-26): routes through ``governance_engine.append_observation``
    so the row lands on the user's per-user hash chain with the canonical
    chain-hash math (previous_hash + integrity_hash + per-user advisory lock).
    The previous direct AccountabilityLedger() construction here computed a
    bogus hash that didn't include previous_hash and silently broke
    /api/ledger/verify for every BYOK user.
    """
    from governance_engine import append_observation
    try:
        await append_observation(
            db,
            user_id=user_id,
            agent_id="byok-proxy",
            agent_name="BYOK Proxy",
            action_type="api_call",
            action_detail={
                "provider": provider,
                "model": model,
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
                "byok": True,
                "success": success,
            },
            source_platform="byok",
            authorization_reason="User's own API key (BYOK)",
            cost_usd=cost,
            tokens_used=input_tokens + output_tokens,
            model_used=model,
            duration_ms=duration_ms,
        )
        await db.commit()
    except Exception as e:
        logger.warning("Failed to log BYOK call to ledger: %s", e)
        # Don't fail the user request over a logging error
        await db.rollback()


# ── Endpoints ──

@router.post("/chat")
async def byok_chat(
    body: BYOKChatRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Proxy a chat completion request using the user's own API key.

    This routes the call through Stryda's governance layer (logging, rate limiting,
    policy enforcement) while using the user's stored provider key.
    """
    if body.provider not in VALID_PROVIDERS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid provider '{body.provider}'. Must be one of: {sorted(VALID_PROVIDERS)}",
        )

    if not body.messages:
        raise HTTPException(status_code=400, detail="messages list cannot be empty")

    _check_rate_limit(user.id)

    api_key = await _get_user_key(user.id, body.provider, db)
    start_time = time.time()

    try:
        from ai_service import call_claude, call_openai, call_gemini, calculate_cost

        # Build the prompt from messages.
        # Separate system messages from user/assistant messages.
        system_parts = []
        conversation = []
        for msg in body.messages:
            if msg.role == "system":
                system_parts.append(msg.content)
            else:
                conversation.append({"role": msg.role, "content": msg.content})

        system_prompt = "\n".join(system_parts) if system_parts else ""

        # Use the last user message as the primary message; earlier ones become
        # part of the system context for single-turn provider calls.
        if not conversation:
            raise HTTPException(status_code=400, detail="At least one non-system message is required")

        # For multi-turn: prepend earlier turns into the system prompt
        if len(conversation) > 1:
            history_lines = []
            for turn in conversation[:-1]:
                history_lines.append(f"[{turn['role']}]: {turn['content']}")
            if system_prompt:
                system_prompt += "\n\n--- Conversation history ---\n" + "\n".join(history_lines)
            else:
                system_prompt = "--- Conversation history ---\n" + "\n".join(history_lines)

        user_message = conversation[-1]["content"]

        kwargs = {
            "system_prompt": system_prompt,
            "user_message": user_message,
            "model": body.model,
            "max_tokens": body.max_tokens or 2048,
            "user_api_key": api_key,
        }
        if body.temperature is not None:
            kwargs["temperature"] = body.temperature

        if body.provider == "anthropic":
            result = await call_claude(**kwargs)
        elif body.provider == "openai":
            result = await call_openai(**kwargs)
        elif body.provider == "google":
            result = await call_gemini(**kwargs)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported provider: {body.provider}")

        duration_ms = int((time.time() - start_time) * 1000)

        # Log to governance ledger
        await _log_byok_call(
            db=db,
            user_id=user.id,
            provider=body.provider,
            model=body.model,
            input_tokens=result.get("input_tokens", 0),
            output_tokens=result.get("output_tokens", 0),
            cost=result.get("cost", 0.0),
            duration_ms=duration_ms,
            success=True,
        )

        return {
            "text": result["text"],
            "model": result["model"],
            "provider": result["provider"],
            "input_tokens": result.get("input_tokens", 0),
            "output_tokens": result.get("output_tokens", 0),
            "cost": result.get("cost", 0.0),
            "duration_ms": duration_ms,
            "used_user_key": True,
        }

    except HTTPException:
        raise
    except ValueError as e:
        # Provider SDK config errors (missing key, bad model, etc.)
        duration_ms = int((time.time() - start_time) * 1000)
        await _log_byok_call(db, user.id, body.provider, body.model, 0, 0, 0, duration_ms, False)
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        duration_ms = int((time.time() - start_time) * 1000)
        await _log_byok_call(db, user.id, body.provider, body.model, 0, 0, 0, duration_ms, False)
        logger.error("BYOK chat error for user %s: %s", user.id, e, exc_info=True)
        raise HTTPException(status_code=502, detail=f"Provider API error: {e}")


@router.post("/validate")
async def byok_validate(
    body: BYOKValidateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Test whether the user's stored key works for a given provider.

    Makes a minimal API call to verify the key is valid and has permissions.
    """
    if body.provider not in VALID_PROVIDERS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid provider '{body.provider}'. Must be one of: {sorted(VALID_PROVIDERS)}",
        )

    _check_rate_limit(user.id)

    api_key = await _get_user_key(user.id, body.provider, db)
    is_valid = False
    error_msg = ""

    try:
        import httpx
        async with httpx.AsyncClient(timeout=15) as client:
            if body.provider == "anthropic":
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": api_key,
                        "anthropic-version": "2023-06-01",
                        "content-type": "application/json",
                    },
                    json={
                        "model": "claude-sonnet-4-20250514",
                        "max_tokens": 1,
                        "messages": [{"role": "user", "content": "hi"}],
                    },
                )
                is_valid = resp.status_code == 200
                if not is_valid:
                    try:
                        detail = resp.json().get("error", {}).get("message", resp.text[:200])
                    except Exception:
                        detail = resp.text[:200]
                    error_msg = f"Anthropic API {resp.status_code}: {detail}"

            elif body.provider == "openai":
                resp = await client.get(
                    "https://api.openai.com/v1/models",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
                is_valid = resp.status_code == 200
                if not is_valid:
                    error_msg = f"OpenAI API {resp.status_code}: {resp.text[:200]}"

            elif body.provider == "google":
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}",
                    json={
                        "contents": [{"parts": [{"text": "hi"}]}],
                        "generationConfig": {"maxOutputTokens": 1},
                    },
                    headers={"content-type": "application/json"},
                )
                is_valid = resp.status_code == 200
                if not is_valid:
                    try:
                        detail = resp.json().get("error", {}).get("message", resp.text[:200])
                    except Exception:
                        detail = resp.text[:200]
                    error_msg = f"Google API {resp.status_code}: {detail}"

    except Exception as e:
        error_msg = f"Connection error: {e}"

    # Update the key record's validity
    result = await db.execute(
        select(UserProviderKey).where(
            UserProviderKey.user_id == user.id,
            UserProviderKey.provider == body.provider,
        )
    )
    key_record = result.scalar_one_or_none()
    if key_record:
        key_record.is_valid = is_valid
        key_record.last_tested_at = datetime.now(timezone.utc)
        await db.commit()

    return {
        "provider": body.provider,
        "valid": is_valid,
        "error": error_msg or None,
        "tested_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/usage")
async def byok_usage(
    days: int = 30,
    request: Request = None,
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Return usage statistics for the user's BYOK calls from the accountability ledger.

    Aggregates token counts, costs, and call counts broken down by provider and model.
    """
    if days < 1 or days > 365:
        raise HTTPException(status_code=400, detail="days must be between 1 and 365")

    since = datetime.now(timezone.utc) - timedelta(days=days)

    # Base filter: user's BYOK calls
    base_filter = [
        AccountabilityLedger.user_id == user.id,
        AccountabilityLedger.source_platform == "byok",
        AccountabilityLedger.created_at >= since,
    ]

    # Total stats
    totals_q = await db.execute(
        select(
            func.count(AccountabilityLedger.id).label("total_calls"),
            func.coalesce(func.sum(AccountabilityLedger.tokens_used), 0).label("total_tokens"),
            func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0).label("total_cost"),
        ).where(*base_filter)
    )
    totals = totals_q.first()
    total_calls = (totals.total_calls if totals else 0) or 0
    total_tokens = (totals.total_tokens if totals else 0) or 0
    total_cost = float((totals.total_cost if totals else 0) or 0)

    # Per-model breakdown (also used to derive per-provider stats)
    model_q = await db.execute(
        select(
            AccountabilityLedger.model_used.label("model"),
            func.count(AccountabilityLedger.id).label("calls"),
            func.coalesce(func.sum(AccountabilityLedger.tokens_used), 0).label("tokens"),
            func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0).label("cost"),
        ).where(*base_filter)
        .group_by(AccountabilityLedger.model_used)
    )
    by_model = [
        {"model": row.model, "calls": row.calls, "tokens": row.tokens, "cost": round(row.cost, 6)}
        for row in model_q.all()
        if row.model  # skip empty
    ]

    # Derive per-provider breakdown from model names
    provider_map: dict[str, dict] = {}
    for m in by_model:
        model_name = m["model"]
        if model_name.startswith("claude") or model_name.startswith("anthropic"):
            prov = "anthropic"
        elif model_name.startswith("gpt") or model_name.startswith("o1") or model_name.startswith("o3") or model_name.startswith("o4"):
            prov = "openai"
        elif model_name.startswith("gemini"):
            prov = "google"
        else:
            prov = "other"
        if prov not in provider_map:
            provider_map[prov] = {"provider": prov, "calls": 0, "tokens": 0, "cost": 0.0}
        provider_map[prov]["calls"] += m["calls"]
        provider_map[prov]["tokens"] += m["tokens"]
        provider_map[prov]["cost"] = round(provider_map[prov]["cost"] + m["cost"], 6)
    by_provider = list(provider_map.values())

    # Daily usage for the period (for charts)
    # Use date extraction compatible with SQLite
    daily_q = await db.execute(
        select(
            func.date(AccountabilityLedger.created_at).label("date"),
            func.count(AccountabilityLedger.id).label("calls"),
            func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0).label("cost"),
            func.coalesce(func.sum(AccountabilityLedger.tokens_used), 0).label("tokens"),
        ).where(*base_filter)
        .group_by(func.date(AccountabilityLedger.created_at))
        .order_by(func.date(AccountabilityLedger.created_at))
    )
    daily = [
        {"date": str(row.date), "calls": row.calls, "cost": round(row.cost, 6), "tokens": row.tokens}
        for row in daily_q.all()
    ]

    return {
        "period_days": days,
        "total_calls": total_calls,
        "total_tokens": total_tokens,
        "total_cost": round(total_cost, 6),
        "by_provider": by_provider,
        "by_model": by_model,
        "daily": daily,
    }
