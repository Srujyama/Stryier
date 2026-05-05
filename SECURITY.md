# Security

## Reporting a vulnerability

If you believe you've found a security issue in Stryda, please report it by
emailing **bobbyzli@berkeley.edu** with the subject line `SECURITY:` and a
description of the issue. Please do **not** open a public GitHub issue for
suspected vulnerabilities.

We aim to acknowledge reports within 72 hours.

## What's in this repo (and what isn't)

- **No production secrets are committed.** The `.env` and `backend/.env`
  files are gitignored. All real secrets (JWT signing key, Stripe secret /
  webhook secret, Anthropic / OpenAI API keys, Ed25519 attestation private
  key, encryption key, Firebase service-account JSON) live in AWS Secrets
  Manager in production.
- **Public-by-design values** that appear in source: the Stripe
  publishable key (`pk_*`) and the Firebase web config (API key, project
  ID, sender ID, app ID). Both are intended to ship in client bundles —
  Stripe publishable keys cannot charge anything, and Firebase access is
  gated by Firebase Auth + Security Rules, not key secrecy.
- **Test fixtures** in `backend/tests/` use obviously-fake secret-shaped
  strings (`sk_live_deadbeef...`, `sk-ant-api03-very-secret-key-1234567890`,
  etc.) to exercise the redaction layer. These match the patterns of real
  keys deliberately so the redaction tests are meaningful — they are not
  real credentials.

## Verifying attestations

Every governance decision Stryda emits is signed with a rotating Ed25519
key. Public verification keys are published as a JWKS at
`https://stryda.ai/api/.well-known/jwks.json`. Attestation JWTs can be
verified offline with any standard JWT library — see
`packages/stryda-sdk-js/README.md` and `backend/mcp/attestations.py`.
