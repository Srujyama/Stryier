# Notification channels

Stryda sends escalation messages — "this tool call is awaiting your approval" — to whatever channels you wire up. Each customer brings their own credentials; we never hold them.

This guide walks per-channel through (1) what the user-facing config is, (2) what the provider (Slack, Twilio, etc.) needs from you, and (3) how to verify the channel before pointing real escalations at it.

The dashboard surface is at **Settings → Integrations** (`/settings?tab=channels`). Everything here is also accessible via the `/api/governance/channels` REST endpoints if you'd rather wire it up programmatically.

---

## Pricing tiers

| Plan        | Email | Slack | Telegram / WhatsApp / SMS / Discord / Webhook | Max channels |
|-------------|-------|-------|-----------------------------------------------|--------------|
| Free        | ✓     | —     | —                                             | 1            |
| Starter     | ✓     | —     | —                                             | 1            |
| Governance  | ✓     | ✓     | ✓                                             | 5            |
| Compliance  | ✓     | ✓     | ✓                                             | unlimited    |

Trying to add a channel beyond your plan returns a structured error at `/api/governance/channels` POST; the SPA grays out the option.

---

## Email

The default channel — works on every plan. We send a signed magic-link email that lets the approver click **Approve** / **Deny** without logging into Stryda.

**Config (Settings → Integrations → Email):**

```json
{
  "to": "approvals@yourcompany.com"
}
```

**Provider setup (operator side, one-time):**

- Set `RESEND_API_KEY` in your Stryda secrets (already required for the existing approval emails — same key).
- No customer-side action needed.

**Testing:** click **Send test** in the channel row. You should receive a test email within seconds with a clearly-marked "(test)" subject and an ignore-able Approve / Deny link.

**Common failures:**

- Email lands in spam — check your domain's SPF/DKIM. Resend's docs cover this.
- 429 from Resend — your account hit the per-day cap. Free Resend accounts are 100/day; upgrade or wait.

---

## Slack

Available on Governance + Compliance. Sends an escalation as a Slack message with **Approve** / **Deny** interactive buttons.

**Config:**

```json
{
  "webhook_url": "https://hooks.slack.com/services/T.../B.../...",
  "channel": "#approvals"
}
```

`channel` is informational — Slack incoming webhooks post to whatever channel they were created against, not whatever you put here. We surface the field for your own bookkeeping.

**Provider setup:**

1. In your Slack workspace, **Apps → Manage → Custom Integrations → Incoming Webhooks** (or via a Slack App you control — we recommend the latter for production).
2. Pick the channel approvals should land in.
3. Copy the webhook URL. Paste it into the Stryda config above.
4. **For interactive Approve/Deny buttons:** you need a Slack App (not just a webhook) with the `chat:write` scope and a configured **Interactive Components** request URL pointed at `https://mcp.stryda.ai/api/governance/slack/interact`. The shared signing secret (`SLACK_SIGNING_SECRET`) lives in our backend env — it's the same secret that's verified on every interactive callback.

**Testing:** **Send test** posts a "(test) Stryda escalation" message to the configured channel. The Approve/Deny buttons resolve to a `cancelled` outcome (since there's no real escalation behind them).

**Common failures:**

- `404 Not Found` on send → webhook URL is wrong or revoked.
- Message sends but buttons don't work → Interactive Components URL not configured, or `SLACK_SIGNING_SECRET` mismatch.
- Buttons click but nothing happens → browser console error in your Slack app's redirect — usually a CSP issue on a corporate Slack workspace.

---

## Telegram

Available on Governance + Compliance. Sends an escalation as a Telegram message via your bot, with inline-keyboard Approve/Deny.

**Config:**

```json
{
  "bot_token": "1234567890:AAA...",
  "chat_id": "-1001234567890"
}
```

**Provider setup:**

1. Talk to **@BotFather** on Telegram, run `/newbot`, copy the bot token. This is yours; we encrypt it at rest.
2. Add the bot to the chat (group or channel) where escalations should land.
3. Get the chat ID — easiest way: send a message in the chat, then `curl https://api.telegram.org/bot<TOKEN>/getUpdates` and read `result[0].message.chat.id`.
4. Paste both into the Stryda config.
5. **For inline-keyboard responses:** Telegram sends button presses to the bot's webhook URL. Set the bot's webhook to `https://mcp.stryda.ai/api/governance/channels/webhooks/telegram` via `setWebhook` once: `curl https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://mcp.stryda.ai/api/governance/channels/webhooks/telegram`.

**Testing:** **Send test** posts to the configured chat. The buttons resolve as a no-op test outcome.

**Common failures:**

- `Unauthorized` from Telegram → bot token is wrong or revoked.
- Bot can send but buttons silently fail → `setWebhook` wasn't run, or it returned an error (check via `curl https://api.telegram.org/bot<TOKEN>/getWebhookInfo`).
- Bot can't reach the chat → bot wasn't added to the chat, or chat is a private group with restrictive permissions.

---

## WhatsApp (Twilio)

Available on Governance + Compliance. Uses Twilio's WhatsApp Business API. Approval is via SMS-style reply (`APPROVE` / `DENY`) since WhatsApp doesn't have native buttons in the same way.

**Config:**

```json
{
  "account_sid": "ACxxxxxxxx",
  "auth_token": "your-twilio-auth-token",
  "from_number": "whatsapp:+14155238886",
  "to_number": "whatsapp:+15551234567"
}
```

**Provider setup:**

1. Twilio account with WhatsApp Business enabled. The sandbox `+14155238886` works for testing.
2. Approver opts into the Twilio sandbox by texting your join code from the target WhatsApp number.
3. For production: register a real WhatsApp sender and complete Meta's business verification.
4. Twilio webhook for incoming messages: point at `https://mcp.stryda.ai/api/governance/channels/webhooks/twilio`. Twilio sends both SMS and WhatsApp through the same webhook URL — distinguish in the payload.

**Testing:** **Send test** sends a "(test) Stryda escalation" template message. Reply `APPROVE` or `DENY` from the target WhatsApp number — Stryda receives the inbound and resolves to a no-op test outcome.

**Common failures:**

- Twilio 21408 error → the destination number hasn't opted into your sandbox.
- Inbound replies don't arrive → Twilio webhook URL not set, or Twilio request signature verification is failing (check `TWILIO_AUTH_TOKEN` matches what's in our env).

---

## SMS (Twilio)

Same shape as WhatsApp but over plain SMS. Approval is via reply (`APPROVE` / `DENY`).

**Config:**

```json
{
  "account_sid": "ACxxxxxxxx",
  "auth_token": "your-twilio-auth-token",
  "from_number": "+14155551234",
  "to_number": "+15551234567"
}
```

**Provider setup:** Same as WhatsApp minus the WhatsApp-specific opt-in. Use a real Twilio number you own. Inbound webhook same: `https://mcp.stryda.ai/api/governance/channels/webhooks/twilio`.

**Cost note:** Twilio bills you for each SMS sent, including tests. Stryda does not.

---

## Discord

Available on Governance + Compliance. Posts to a Discord channel via webhook, with optional app buttons.

**Config:**

```json
{
  "webhook_url": "https://discord.com/api/webhooks/.../...",
  "use_app_buttons": false
}
```

**Provider setup:**

1. In Discord, server settings → **Integrations → Webhooks → New Webhook**. Pick the channel.
2. Copy the webhook URL. Paste into Stryda.
3. **For app buttons (use_app_buttons: true):** you need a Discord application registered. Set its **Interactions Endpoint URL** to `https://mcp.stryda.ai/api/governance/channels/webhooks/discord`. Discord verifies a signature on every interaction — make sure your app's public key is mirrored in our env (`DISCORD_PUBLIC_KEY_<channel_id>`). Without app buttons, Stryda posts a message with a clickable Stryda-hosted Approve link (no Discord-native interaction).

**Testing:** **Send test** posts a "(test)" message. Click the Approve link / button — resolves to a no-op test outcome.

---

## Generic webhook

Available on Governance + Compliance. For pipelines we don't ship a first-class adapter for: PagerDuty, Opsgenie, your in-house ops bot, etc.

**Config:**

```json
{
  "url": "https://your-server.example/stryda-escalation",
  "secret": "shared-hmac-secret-32-chars-min"
}
```

We POST a JSON body to your URL with the escalation details and an `X-Stryda-Signature` HMAC header (`sha256=<hex>`) computed over the body using your shared secret.

**Provider setup:**

- Your server needs to verify the HMAC before trusting the request.
- If you want to support Approve/Deny replies, your server can POST back to `https://mcp.stryda.ai/api/governance/escalations/<escalation_id>/{approve|deny}` with a Stryda API key. No interactive UI on Stryda's side — your server is doing the work.

**Testing:** **Send test** sends a real test request to your URL. Inspect your server's logs to confirm the body shape + that your signature verifier accepts it.

---

## Severity filters and approver routing

When you create a channel, you can also set:

- **`severity_filters`** — only route escalations matching these severities to this channel. Useful for "page me on critical, email me on the rest." Values: `critical`, `high`, `medium`, `low`.
- **`approver_user_ids`** — restrict the Approve/Deny buttons to specific Stryda users. Defaults to all account members. The user IDs are visible at `/settings?tab=team`.

Both are optional. Leaving severity_filters empty means "all severities."

---

## What happens when a channel is failing

Stryda doesn't retry channel sends — if your Slack webhook 500s, the message is lost and a `ChannelMessage` row is left in `state="failed"` with the error message. The original escalation is unaffected: it's still in `/approvals` and you can act on it from there.

A worker retry queue is on the roadmap. Until then, if you suspect a channel is dead, **Send test** is the fastest way to confirm.

---

## See also

- [Architecture](https://stryda.ai/architecture) — where channels fit in the escalation flow.
- [Your first policy](./guides/first-policy.md) — what kinds of policies trigger escalations.
- [Handling denials](./guides/handling-denials.md) — what your code should do when an escalation is in flight.
