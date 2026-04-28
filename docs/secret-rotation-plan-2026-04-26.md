# Internal Secret Rotation Plan — 2026-04-26

Three remaining internal secrets need rotation. Each one has a different
risk profile, so each gets a different procedure. None of them is a
naive "put-secret-value + force-deploy" — that would either silently
break verifiers, invalidate ciphertexts, or lock out webhook callers.

The shared principle: **add the new key alongside the old, cut the
write/sign path over, then drop the old key after a soak window.** No
hard cutovers.

---

## 1. `STRYDA_ATTESTATION_PRIVATE_KEY_PEM` — Ed25519 attestation rollover

### State of the world

The multi-key infrastructure already exists:

- `backend/mcp/attestation_keys.py:135` reads `STRYDA_ATTESTATION_PREVIOUS_KEYS` (verify-only, format `kid1:PEM1;;kid2:PEM2`, **public PEM only**).
- `attestations.py:204-212` looks up the verifying key by `kid` from the JWT header, so old attestations keep verifying as long as their kid is in `all_keys()`.
- `public_jwks()` already publishes both active and previous pubkeys.

This means the rollover is **ops only — no code change**.

### Procedure

1. Generate a new Ed25519 keypair locally (private + public PEM).
2. Capture the OLD active key's public PEM and kid (read `/api/.well-known/jwks.json`).
3. Push new active key to Secrets Manager: `stryda/STRYDA_ATTESTATION_PRIVATE_KEY_PEM` ← new private PEM.
4. Push old pubkey to Secrets Manager: `stryda/STRYDA_ATTESTATION_PREVIOUS_KEYS` ← `<old_kid>:<old_public_pem>`.
5. Wire that second secret into the ECS task definition `secrets:` block (currently absent — that's a new task-def revision).
6. `aws ecs update-service --force-new-deployment`.
7. Verify: `/api/.well-known/jwks.json` returns BOTH kids; the OLD kid attestation `8567605e39b346849a41b1211d26b986` (Phase C row) still verifies; new attestations carry the NEW kid.

### Why it's safe

Old attestations remain verifiable because their kid is still in JWKS. New attestations are signed with the new key. The old private key is gone — never makes a new signature again. Only "drop the old kid from JWKS" is destructive, and we don't do that until well past attestation retention.

---

## 2. `STRYDA_WEBHOOK_SECRET` — HMAC dual-secret verifier

### State of the world

`routes_webhook_governance.py:177-182` does a single-secret HMAC compare. There is **no** dual-secret support today — a rotation hard-breaks every webhook caller until they re-key.

### Procedure

1. **Code change**: extend `routes_webhook_governance.py::_verify_webhook_signature` to accept EITHER the current secret OR an optional previous secret (`STRYDA_WEBHOOK_PREVIOUS_SECRET`). When the previous-secret match wins, log a structured `webhook.signature.using_previous_secret` warning with the caller IP/UA so we can see who hasn't cut over.
2. Push **new** secret to `stryda/STRYDA_WEBHOOK_SECRET`. Push **old** secret to a new secret `stryda/STRYDA_WEBHOOK_PREVIOUS_SECRET`. Wire the second into the task def.
3. `force-new-deployment`. Now the verifier accepts both.
4. Communicate the new secret to webhook integrators (we control all of them right now — there is no public webhook caller).
5. Soak for 7 days, watch the `using_previous_secret` log line drop to zero.
6. Remove `STRYDA_WEBHOOK_PREVIOUS_SECRET` from the task def, force-deploy.

### Why it's safe

No window where a legitimate caller is rejected. The old-secret usage is observable via logs, so we know exactly when it's safe to drop.

### Today's reality

Per `MISSION.md`: "Layer 2 webhook is compatibility-only — not the hero motion." No webhook callers in prod yet that we don't control. **We can rotate this NOW with negligible risk** — but the dual-secret support is still worth shipping because it's the right pattern when L2 grows.

---

## 3. `ENCRYPTION_KEY` — Fernet MultiFernet rotation

### State of the world

`encryption.py:82` returns a single `Fernet(key)`. Rotating the env var without code change makes every existing ciphertext (BYOK provider keys in `models.UserApiKey.encrypted_key`, OAuth tokens in `PlatformConnection.access_token_encrypted` / `refresh_token_encrypted`, `EncryptedConfig.encrypted_value`, `PlatformConnection.webhook_secret` if encrypted) **undecryptable**. Customers lose access to their own credentials.

### Procedure

1. **Code change**: switch `encryption._fernet()` to return `MultiFernet([new_fernet, old_fernet])`. `MultiFernet.decrypt` tries each key in order until one works; `.encrypt` always uses the first. New env var: `ENCRYPTION_PREVIOUS_KEY`. When unset (default), behavior is identical to today.
2. Push new key to `stryda/ENCRYPTION_KEY`. Push the OLD key (the current one, before rotation) to `stryda/ENCRYPTION_PREVIOUS_KEY`. Wire both into the task def.
3. `force-new-deployment`. New writes encrypt with the new key. Reads decrypt either-or.
4. **Lazy re-encrypt on read**: extend the read paths (`platform_connection_tokens.get_token`, `ai_service` byok lookup, `EncryptedConfig` access) so that when MultiFernet decrypts using the previous key, the row is rewritten with a fresh `MultiFernet.encrypt(...)` (which uses the new key). Over time, all rows migrate.
5. **Or** — bulk one-shot migration script that reads + re-encrypts every encrypted column in a single transaction. Smaller, more deterministic for our row counts (we have a small user base today). Recommended.
6. After bulk migration completes (verify count of "decrypted using previous key" log lines is zero for one full day), remove `ENCRYPTION_PREVIOUS_KEY` from the task def, force-deploy.

### Why it's safe

Decryption survives the rotation because both keys are in the ring. New ciphertexts use the new key. Legacy ciphertexts get re-encrypted, either lazily on read or eagerly via the migration script. Only after every legacy ciphertext is gone do we drop the old key from the ring.

### Tests gate the migration

Before pushing #1's secret, must have green tests for:
- MultiFernet path: read with previous key works, write uses new key, second read of same row uses new key.
- Bulk-migration script: idempotent (running twice doesn't corrupt rows).

---

## Execution order tonight

Smallest blast radius first:

1. **Attestation rollover (#1)** — ops only, no code change. ~10 min.
2. **Webhook dual-secret (#2)** — code change, but tiny + we control all callers. Ship code change, then rotate. ~30 min.
3. **Encryption MultiFernet (#3)** — biggest code change + bulk migration. ~60 min including verify.

After each step: verify `/api/health` 200, run a representative governance call, confirm the Phase C row still readable.
