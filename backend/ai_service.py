"""AI service — wraps Anthropic Claude (primary) and OpenAI (fallback).

Supports BYOK (Bring Your Own Key): if a user_api_key is provided,
it's used instead of the platform's default key.
"""

import logging
from functools import lru_cache
import anthropic
import openai
from config import ANTHROPIC_API_KEY, OPENAI_API_KEY

logger = logging.getLogger(__name__)

# Pricing per 1M tokens (as of 2024-2025, approximate)
PRICING = {
    "claude-sonnet-4-20250514": {"input": 3.00, "output": 15.00},
    "claude-3-5-sonnet-20241022": {"input": 3.00, "output": 15.00},
    "claude-3-5-haiku-20241022": {"input": 0.80, "output": 4.00},
    "claude-3-haiku-20240307": {"input": 0.25, "output": 1.25},
    "gpt-4o": {"input": 2.50, "output": 10.00},
    "gpt-4o-mini": {"input": 0.15, "output": 0.60},
}

DEFAULT_MODEL = "claude-sonnet-4-20250514"


# Singleton clients — reuse connections, avoid TLS handshake per call
@lru_cache(maxsize=8)
def _get_anthropic_client(api_key: str) -> anthropic.AsyncAnthropic:
    return anthropic.AsyncAnthropic(api_key=api_key)


@lru_cache(maxsize=8)
def _get_openai_client(api_key: str) -> openai.AsyncOpenAI:
    return openai.AsyncOpenAI(api_key=api_key)


def calculate_cost(model: str, input_tokens: int, output_tokens: int) -> float:
    """Calculate USD cost for a given model and token counts."""
    pricing = PRICING.get(model, {"input": 3.00, "output": 15.00})
    cost = (input_tokens * pricing["input"] / 1_000_000) + (output_tokens * pricing["output"] / 1_000_000)
    return round(cost, 6)


def estimate_node_cost(model: str, prompt_length: int) -> float:
    """Rough estimate of what a node will cost before running. Used for canvas cost preview."""
    # Approximate: 1 char ≈ 0.25 tokens for input, assume output ≈ 500 tokens
    est_input_tokens = int(prompt_length * 0.25)
    est_output_tokens = 500
    return calculate_cost(model, est_input_tokens, est_output_tokens)


async def call_claude(
    system_prompt: str,
    user_message: str,
    model: str = DEFAULT_MODEL,
    max_tokens: int = 2048,
    temperature: float | None = None,
    top_p: float | None = None,
    user_api_key: str | None = None,
) -> dict:
    """Call Anthropic Claude API. Returns dict with response text, token counts, cost."""
    api_key = user_api_key or ANTHROPIC_API_KEY
    if not api_key:
        raise ValueError(
            "No Anthropic API key available. "
            "Set ANTHROPIC_API_KEY in backend/.env or save your key in Settings > API Keys."
        )

    client = _get_anthropic_client(api_key)
    kwargs: dict = {
        "model": model,
        "max_tokens": max_tokens,
        "system": system_prompt,
        "messages": [{"role": "user", "content": user_message}],
    }
    if temperature is not None:
        kwargs["temperature"] = temperature
    if top_p is not None:
        kwargs["top_p"] = top_p

    response = await client.messages.create(**kwargs)

    input_tokens = response.usage.input_tokens
    output_tokens = response.usage.output_tokens
    text = response.content[0].text if response.content else ""
    cost = calculate_cost(model, input_tokens, output_tokens)

    return {
        "text": text,
        "model": model,
        "provider": "anthropic",
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "cost": cost,
        "used_user_key": bool(user_api_key),
    }


async def call_openai(
    system_prompt: str,
    user_message: str,
    model: str = "gpt-4o-mini",
    max_tokens: int = 2048,
    temperature: float | None = None,
    top_p: float | None = None,
    user_api_key: str | None = None,
) -> dict:
    """Call OpenAI API. Returns dict with response text, token counts, cost."""
    api_key = user_api_key or OPENAI_API_KEY
    if not api_key:
        raise ValueError(
            "No OpenAI API key available. "
            "Set OPENAI_API_KEY in backend/.env or save your key in Settings > API Keys."
        )

    client = _get_openai_client(api_key)
    kwargs: dict = {
        "model": model,
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
    }
    if temperature is not None:
        kwargs["temperature"] = temperature
    if top_p is not None:
        kwargs["top_p"] = top_p

    response = await client.chat.completions.create(**kwargs)

    usage = response.usage
    input_tokens = usage.prompt_tokens if usage else 0
    output_tokens = usage.completion_tokens if usage else 0
    text = response.choices[0].message.content or ""
    cost = calculate_cost(model, input_tokens, output_tokens)

    return {
        "text": text,
        "model": model,
        "provider": "openai",
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "cost": cost,
        "used_user_key": bool(user_api_key),
    }


async def call_ai(
    system_prompt: str,
    user_message: str,
    model: str = DEFAULT_MODEL,
    max_tokens: int = 2048,
    temperature: float | None = None,
    top_p: float | None = None,
    user_api_key: str | None = None,
) -> dict:
    """Unified AI call. Routes to the correct provider based on model name.

    If user_api_key is provided, it's used instead of the platform default.
    """
    if model.startswith("claude") or model.startswith("anthropic"):
        return await call_claude(system_prompt, user_message, model, max_tokens, temperature, top_p, user_api_key)
    elif model.startswith("gpt"):
        return await call_openai(system_prompt, user_message, model, max_tokens, temperature, top_p, user_api_key)
    else:
        # Default to Claude
        return await call_claude(system_prompt, user_message, model, max_tokens, temperature, top_p, user_api_key)
