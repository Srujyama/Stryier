"""AI service — wraps Anthropic Claude (primary) and OpenAI (fallback)."""

import anthropic
import openai
from config import ANTHROPIC_API_KEY, OPENAI_API_KEY

# Pricing per 1M tokens (as of 2024-2025, approximate)
PRICING = {
    "claude-sonnet-4-20250514": {"input": 3.00, "output": 15.00},
    "claude-3-5-sonnet-20241022": {"input": 3.00, "output": 15.00},
    "claude-3-haiku-20240307": {"input": 0.25, "output": 1.25},
    "gpt-4o": {"input": 2.50, "output": 10.00},
    "gpt-4o-mini": {"input": 0.15, "output": 0.60},
}

DEFAULT_MODEL = "claude-sonnet-4-20250514"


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
) -> dict:
    """Call Anthropic Claude API. Returns dict with response text, token counts, cost."""
    if not ANTHROPIC_API_KEY:
        raise ValueError("ANTHROPIC_API_KEY not set. Add it to backend/.env")

    client = anthropic.AsyncAnthropic(api_key=ANTHROPIC_API_KEY)
    response = await client.messages.create(
        model=model,
        max_tokens=max_tokens,
        system=system_prompt,
        messages=[{"role": "user", "content": user_message}],
    )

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
    }


async def call_openai(
    system_prompt: str,
    user_message: str,
    model: str = "gpt-4o-mini",
    max_tokens: int = 2048,
) -> dict:
    """Call OpenAI API. Returns dict with response text, token counts, cost."""
    if not OPENAI_API_KEY:
        raise ValueError("OPENAI_API_KEY not set. Add it to backend/.env")

    client = openai.AsyncOpenAI(api_key=OPENAI_API_KEY)
    response = await client.chat.completions.create(
        model=model,
        max_tokens=max_tokens,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
    )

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
    }


async def call_ai(
    system_prompt: str,
    user_message: str,
    model: str = DEFAULT_MODEL,
    max_tokens: int = 2048,
) -> dict:
    """Unified AI call. Routes to the correct provider based on model name."""
    if model.startswith("claude") or model.startswith("anthropic"):
        return await call_claude(system_prompt, user_message, model, max_tokens)
    elif model.startswith("gpt"):
        return await call_openai(system_prompt, user_message, model, max_tokens)
    else:
        # Default to Claude
        return await call_claude(system_prompt, user_message, model, max_tokens)
