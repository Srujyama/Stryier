# Loop pause + ask — BYOK feature contradicts security.ts + architecture.ts

**When**: 2026-04-26 iteration 9, F9 (architecture/security audit).

## The contradiction

**`marketing/src/content/security.ts:46-48`** (live on production today):
> Your provider API keys.
> Stripe, Twilio, OpenAI, Anthropic, your internal services — none of
> those credentials live with us. Your agent host already has them;
> it executes the call. We authorize the decision and step out of the
> way.

**`marketing/src/content/architecture.ts:142-143`** (live):
> Your provider API keys.
> Stripe, Twilio, your CRM, your model provider — those credentials
> live in your environment. The agent calls those services directly
> using them. We are never on the wire for that call.

**`backend/models.py:332-340`**:
```python
class UserProviderKey(Base):
    __tablename__ = "user_provider_keys"
    ...
    provider: Mapped[str] = ...  # anthropic, openai
    encrypted_key: Mapped[str] = mapped_column(Text, nullable=False)
```

**`backend/routes_byok.py`** (live):
- Stores user-supplied Anthropic/OpenAI keys (Fernet-encrypted-at-rest)
- Exposes `POST /api/byok/chat` that PROXIES the chat completion using
  the stored key (we ARE on the wire for that call)

`MISSION.md:104` is even clearer:
> Hold provider credentials. Ever. BYO-key is a product-level guarantee.

So MISSION promises one thing, marketing promises one thing, the BYOK
feature does the opposite of both.

## Production impact

Buyers reading the security page or architecture page form a clear
expectation: "Stryda never holds my Anthropic key, never proxies my
chat completions." Then they hit the "Bring your own key" feature in
the UI and see they HAVE to give Stryda their key for it to work.

Whether or not that's a deal-breaker is buyer-specific, but the
contradiction is real and the buyer notices.

## Why I can't fix autonomously

The fix is one of:

**Option A — Sunset BYOK as a feature.** Match marketing literally.
Rip out the proxy, drop the `UserProviderKey` table, document the
removal. Loses a SHIPPED feature; need to know if anyone uses it
in production today.

**Option B — Re-scope marketing to acknowledge BYOK as opt-in.**
Update the "we never store provider keys" claim to say "we don't
store keys for the actions we govern; the optional BYOK proxy is
the one exception, and you control whether to enable it." Honest,
preserves the feature, weakens the marketing pitch.

**Option C — Move BYOK out of the L3 product.** Position it as a
separate product with its own security page. Keep the main pitch
clean. More work; requires repositioning.

I picked **none of the above** — these are real product decisions.
Captured here for the operator.

## Other F9 findings (no operator decision needed for these)

- **F9.7 — broken `/docs/integrations` link**: FIXED in this
  iteration. Updated `architecture.ts` link to `/docs/sdks` (which
  exists). Plus a regression test that catches future broken docs
  links from any marketing page.

- **F9.4 — chain-unbroken claim repeats F8**: `architecture.ts`
  ("Each record links to the one before it... You can detect
  tampering without trusting us") and `security.ts` ("There is no
  quiet edit path, including for us") both make claims that are
  FALSE for any user with BYOK or platform-import history (per
  F8). Resolves once the operator picks the F8 redesign and
  ships either A or B (which fixes the chain).

- **F9.5 — chain-write-on-failure-path claim VERIFIED**: PLAN #5
  atomicity work shipped earlier in the session backs it.
  ✅ correct as written.

## Operator queue

Pick the BYOK shape (option A / B / C above) when AWS is back and
the F8 redesign is also being decided — they interact (option C
would resolve both F8 and F9 at once if BYOK becomes a separate
product with its own ledger).
