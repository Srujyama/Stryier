"""AI service — wraps Anthropic Claude, OpenAI GPT, and Google Gemini.

Supports BYOK (Bring Your Own Key): if a user_api_key is provided,
it's used instead of the platform's default key.
"""

import os
import logging
from functools import lru_cache
import anthropic
import openai
from config import ANTHROPIC_API_KEY, OPENAI_API_KEY

logger = logging.getLogger(__name__)

GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "")

# ── Pricing per 1M tokens (updated April 2026) ──
PRICING = {
    # Anthropic Claude
    "claude-opus-4-20250514":       {"input": 15.00, "output": 75.00},
    "claude-sonnet-4-20250514":     {"input": 3.00,  "output": 15.00},
    "claude-sonnet-4.5-20260301":   {"input": 3.00,  "output": 15.00},
    "claude-haiku-4.5-20260301":    {"input": 1.00,  "output": 5.00},
    "claude-3-5-sonnet-20241022":   {"input": 3.00,  "output": 15.00},
    "claude-3-5-haiku-20241022":    {"input": 0.80,  "output": 4.00},
    "claude-3-haiku-20240307":      {"input": 0.25,  "output": 1.25},
    "claude-3-opus-20240229":       {"input": 15.00, "output": 75.00},
    # OpenAI GPT
    "gpt-4.1":          {"input": 2.00,  "output": 8.00},
    "gpt-4.1-mini":     {"input": 0.40,  "output": 1.60},
    "gpt-4.1-nano":     {"input": 0.10,  "output": 0.40},
    "gpt-4o":           {"input": 2.50,  "output": 10.00},
    "gpt-4o-mini":      {"input": 0.15,  "output": 0.60},
    "gpt-4-turbo":      {"input": 10.00, "output": 30.00},
    "o1":               {"input": 15.00, "output": 60.00},
    "o1-mini":          {"input": 1.10,  "output": 4.40},
    "o3":               {"input": 2.00,  "output": 8.00},
    "o3-mini":          {"input": 1.10,  "output": 4.40},
    "o4-mini":          {"input": 1.10,  "output": 4.40},
    # Google Gemini
    "gemini-2.5-pro":       {"input": 1.25,  "output": 10.00},
    "gemini-2.5-flash":     {"input": 0.15,  "output": 0.60},
    "gemini-2.5-flash-lite": {"input": 0.10, "output": 0.40},
    "gemini-2.0-flash":     {"input": 0.10,  "output": 0.40},
    "gemini-1.5-pro":       {"input": 1.25,  "output": 5.00},
    "gemini-1.5-flash":     {"input": 0.075, "output": 0.30},
}

DEFAULT_MODEL = "claude-sonnet-4-20250514"

# ── Model metadata for frontend display ──
MODEL_INFO = [
    # Anthropic
    {"id": "claude-sonnet-4-20250514",   "name": "Claude Sonnet 4",      "provider": "anthropic", "cost_per_call": 0.015},
    {"id": "claude-sonnet-4.5-20260301", "name": "Claude Sonnet 4.5",    "provider": "anthropic", "cost_per_call": 0.015},
    {"id": "claude-haiku-4.5-20260301",  "name": "Claude Haiku 4.5",     "provider": "anthropic", "cost_per_call": 0.005},
    {"id": "claude-opus-4-20250514",     "name": "Claude Opus 4",        "provider": "anthropic", "cost_per_call": 0.075},
    {"id": "claude-3-5-sonnet-20241022", "name": "Claude 3.5 Sonnet",    "provider": "anthropic", "cost_per_call": 0.015},
    {"id": "claude-3-5-haiku-20241022",  "name": "Claude 3.5 Haiku",     "provider": "anthropic", "cost_per_call": 0.004},
    {"id": "claude-3-haiku-20240307",    "name": "Claude 3 Haiku",       "provider": "anthropic", "cost_per_call": 0.002},
    # OpenAI
    {"id": "gpt-4.1",      "name": "GPT-4.1",       "provider": "openai", "cost_per_call": 0.008},
    {"id": "gpt-4.1-mini", "name": "GPT-4.1 Mini",   "provider": "openai", "cost_per_call": 0.002},
    {"id": "gpt-4.1-nano", "name": "GPT-4.1 Nano",   "provider": "openai", "cost_per_call": 0.001},
    {"id": "gpt-4o",       "name": "GPT-4o",          "provider": "openai", "cost_per_call": 0.012},
    {"id": "gpt-4o-mini",  "name": "GPT-4o Mini",     "provider": "openai", "cost_per_call": 0.001},
    {"id": "o1",           "name": "o1 (reasoning)",    "provider": "openai", "cost_per_call": 0.060},
    {"id": "o1-mini",      "name": "o1 Mini",           "provider": "openai", "cost_per_call": 0.004},
    {"id": "o3",           "name": "o3 (reasoning)",    "provider": "openai", "cost_per_call": 0.008},
    {"id": "o3-mini",      "name": "o3 Mini",           "provider": "openai", "cost_per_call": 0.004},
    {"id": "o4-mini",      "name": "o4 Mini",          "provider": "openai", "cost_per_call": 0.004},
    # Google Gemini
    {"id": "gemini-2.5-pro",        "name": "Gemini 2.5 Pro",        "provider": "google", "cost_per_call": 0.010},
    {"id": "gemini-2.5-flash",      "name": "Gemini 2.5 Flash",      "provider": "google", "cost_per_call": 0.002},
    {"id": "gemini-2.5-flash-lite", "name": "Gemini 2.5 Flash Lite", "provider": "google", "cost_per_call": 0.001},
    {"id": "gemini-2.0-flash",      "name": "Gemini 2.0 Flash",      "provider": "google", "cost_per_call": 0.001},
    {"id": "gemini-1.5-pro",        "name": "Gemini 1.5 Pro",        "provider": "google", "cost_per_call": 0.005},
    {"id": "gemini-1.5-flash",      "name": "Gemini 1.5 Flash",      "provider": "google", "cost_per_call": 0.001},
]


# ── Free plan API key gate ──

async def check_ai_access(user_id: str, model: str, db) -> str | None:
    """Check if a user can access AI features. Returns the user's API key if they have one.

    Rules:
    - Paid plan users (cloud, self-hosted, enterprise) or trialing users: allowed, use platform key as fallback
    - Free plan users: MUST have their own API key (BYOK), otherwise blocked
    - Guest/anonymous users: allowed (demo data, platform key)

    Returns the user's own key if available, or None (meaning use platform key).
    Raises ValueError if the user is on a free plan and has no key.
    """
    from models import User, UserProviderKey
    from sqlalchemy import select

    # Look up user plan
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if not user:
        return None  # Unknown user — let it proceed (will fail on auth anyway)

    # Guest/anonymous users get platform key (for demo)
    if user.email and user.email.endswith("@stryda.app"):
        return None

    # Check for user's own API key
    from encryption import decrypt_value
    if model.startswith("claude") or model.startswith("anthropic"):
        provider = "anthropic"
    elif model.startswith("gpt") or model.startswith("o1") or model.startswith("o3") or model.startswith("o4"):
        provider = "openai"
    elif model.startswith("gemini"):
        provider = "google"
    else:
        provider = "anthropic"

    key_result = await db.execute(
        select(UserProviderKey).where(
            UserProviderKey.user_id == user_id,
            UserProviderKey.provider == provider,
            UserProviderKey.is_valid == True,
        )
    )
    key_record = key_result.scalar_one_or_none()

    if key_record:
        try:
            return decrypt_value(key_record.encrypted_key)
        except Exception:
            pass  # Fall through to plan check

    # Paid users can use platform key
    paid_plans = {"cloud", "self-hosted", "enterprise", "pro", "team", "business"}
    if user.plan in paid_plans:
        return None

    # Check if user is on a trial
    if user.trial_ends_at:
        from datetime import datetime, timezone
        trial_dt = user.trial_ends_at if user.trial_ends_at.tzinfo else user.trial_ends_at.replace(tzinfo=timezone.utc)
        if trial_dt > datetime.now(timezone.utc):
            return None  # Trial active — allow platform key

    # Free plan, no key — block
    raise ValueError(
        "API key required. Add your AI provider key in Settings → API Keys to use AI features, "
        "or upgrade to a paid plan."
    )


# ── Singleton clients ──

@lru_cache(maxsize=8)
def _get_anthropic_client(api_key: str) -> anthropic.AsyncAnthropic:
    return anthropic.AsyncAnthropic(api_key=api_key)

@lru_cache(maxsize=8)
def _get_openai_client(api_key: str) -> openai.AsyncOpenAI:
    return openai.AsyncOpenAI(api_key=api_key)


def calculate_cost(model: str, input_tokens: int, output_tokens: int) -> float:
    pricing = PRICING.get(model, {"input": 3.00, "output": 15.00})
    cost = (input_tokens * pricing["input"] / 1_000_000) + (output_tokens * pricing["output"] / 1_000_000)
    return round(cost, 6)


def estimate_node_cost(model: str, prompt_length: int) -> float:
    est_input_tokens = int(prompt_length * 0.25)
    est_output_tokens = 500
    return calculate_cost(model, est_input_tokens, est_output_tokens)


# ── Provider calls ──

async def call_claude(
    system_prompt: str, user_message: str, model: str = DEFAULT_MODEL,
    max_tokens: int = 2048, temperature: float | None = None,
    top_p: float | None = None, user_api_key: str | None = None,
) -> dict:
    api_key = user_api_key or ANTHROPIC_API_KEY
    if not api_key:
        raise ValueError("No Anthropic API key available. Set ANTHROPIC_API_KEY or save your key in Settings.")

    client = _get_anthropic_client(api_key)
    kwargs: dict = {"model": model, "max_tokens": max_tokens, "system": system_prompt,
                    "messages": [{"role": "user", "content": user_message}]}
    if temperature is not None: kwargs["temperature"] = temperature
    if top_p is not None: kwargs["top_p"] = top_p

    response = await client.messages.create(**kwargs)
    input_tokens = response.usage.input_tokens
    output_tokens = response.usage.output_tokens
    text = response.content[0].text if response.content else ""

    return {"text": text, "model": model, "provider": "anthropic",
            "input_tokens": input_tokens, "output_tokens": output_tokens,
            "cost": calculate_cost(model, input_tokens, output_tokens),
            "used_user_key": bool(user_api_key)}


async def call_openai(
    system_prompt: str, user_message: str, model: str = "gpt-4o-mini",
    max_tokens: int = 2048, temperature: float | None = None,
    top_p: float | None = None, user_api_key: str | None = None,
) -> dict:
    api_key = user_api_key or OPENAI_API_KEY
    if not api_key:
        raise ValueError("No OpenAI API key available. Set OPENAI_API_KEY or save your key in Settings.")

    client = _get_openai_client(api_key)
    kwargs: dict = {"model": model, "max_tokens": max_tokens,
                    "messages": [{"role": "system", "content": system_prompt},
                                 {"role": "user", "content": user_message}]}
    if temperature is not None: kwargs["temperature"] = temperature
    if top_p is not None: kwargs["top_p"] = top_p

    response = await client.chat.completions.create(**kwargs)
    usage = response.usage
    input_tokens = usage.prompt_tokens if usage else 0
    output_tokens = usage.completion_tokens if usage else 0
    text = response.choices[0].message.content or ""

    return {"text": text, "model": model, "provider": "openai",
            "input_tokens": input_tokens, "output_tokens": output_tokens,
            "cost": calculate_cost(model, input_tokens, output_tokens),
            "used_user_key": bool(user_api_key)}


async def call_gemini(
    system_prompt: str, user_message: str, model: str = "gemini-2.5-flash",
    max_tokens: int = 2048, temperature: float | None = None,
    top_p: float | None = None, user_api_key: str | None = None,
) -> dict:
    """Call Google Gemini API via the google-genai SDK."""
    api_key = user_api_key or GOOGLE_API_KEY
    if not api_key:
        raise ValueError("No Google API key available. Set GOOGLE_API_KEY or save your key in Settings.")

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=api_key)

    config = types.GenerateContentConfig(
        system_instruction=system_prompt,
        max_output_tokens=max_tokens,
    )
    if temperature is not None:
        config.temperature = temperature
    if top_p is not None:
        config.top_p = top_p

    response = await client.aio.models.generate_content(
        model=model,
        contents=user_message,
        config=config,
    )

    text = response.text or ""

    # Token counting — Gemini returns usage metadata
    input_tokens = 0
    output_tokens = 0
    if response.usage_metadata:
        input_tokens = response.usage_metadata.prompt_token_count or 0
        output_tokens = response.usage_metadata.candidates_token_count or 0

    return {"text": text, "model": model, "provider": "google",
            "input_tokens": input_tokens, "output_tokens": output_tokens,
            "cost": calculate_cost(model, input_tokens, output_tokens),
            "used_user_key": bool(user_api_key)}


# ── Unified router ──

async def call_ai(
    system_prompt: str, user_message: str, model: str = DEFAULT_MODEL,
    max_tokens: int = 2048, temperature: float | None = None,
    top_p: float | None = None, user_api_key: str | None = None,
) -> dict:
    """Unified AI call. Routes to the correct provider based on model name."""
    if model.startswith("claude") or model.startswith("anthropic"):
        return await call_claude(system_prompt, user_message, model, max_tokens, temperature, top_p, user_api_key)
    elif model.startswith("gpt") or model.startswith("o1") or model.startswith("o3") or model.startswith("o4"):
        return await call_openai(system_prompt, user_message, model, max_tokens, temperature, top_p, user_api_key)
    elif model.startswith("gemini"):
        return await call_gemini(system_prompt, user_message, model, max_tokens, temperature, top_p, user_api_key)
    else:
        return await call_claude(system_prompt, user_message, model, max_tokens, temperature, top_p, user_api_key)
