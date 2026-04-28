# TODO — ecosystem follow-ups after AGT compatibility

Not blocking the landed work; flagged so the next session can
prioritise. Ordered by urgency.

## Ecosystem / infra

- [ ] ~~**AGT CLI in CI (optional).**~~ **Investigated 2026-04-28; deferred.**
      AGT 3.2.x's ``agt verify --evidence ... --strict`` is a
      system-wide OWASP ASI 2026 coverage check, not a bundle-shape
      validator. With only the base ``agent-governance-toolkit`` PyPI
      install (no ``[kernel]`` / ``[mesh]`` extras), ``agt verify``
      reports 9 of 10 ASI categories as "Module not installed" —
      regardless of bundle content. The premise of cross-checking
      ``tools/agt-verify.sh`` (which does bundle-only verification)
      against the upstream CLI no longer holds against AGT 3.2.x.

      Defer until either: (a) AGT publishes a bundle-only verifier
      command separate from the system check, or (b) we install the
      full AGT extras in a CI job (heavy, brings agent-os-kernel +
      agentmesh-platform deps). Both options re-evaluate when AGT
      drops the "Public Preview" label.

- [ ] **OWASP 2026 corpus licensing.** We cite
      `docs/OWASP-COMPLIANCE.md` (AGT-re-phrased) in test docstrings,
      not OWASP text verbatim. If marketing ever wants to quote the
      OWASP categories directly on the landing page, verify CC BY-SA
      4.0 attribution requirements first (NOTICES currently covers
      the re-phrased derivative use).

- [ ] **AGT schema drift watch.** `AGT_EVIDENCE_SCHEMA` and
      `AGT_ATTESTATION_SCHEMA` in `backend/agt_compatibility.py` are
      pinned by value to `v1`. When AGT ships `v2`, add the new
      version to `_SUPPORTED_EVIDENCE_SCHEMAS` and add a regression
      test that translation still produces `v1`-compatible output
      until customers upgrade. Recommend subscribing to the AGT repo
      releases via GitHub watch.

## Attestations

- [ ] **Map Stryda EdDSA attestations to AGT `governance-attestation/v1`.**
      AGT's attestation answers "was the policy engine present at
      verify time?" Stryda's answers "was this specific tool call
      authorized?" These are different questions — the translation
      requires a design decision, not a code change. Candidates:
      emit an AGT-shape attestation alongside the Stryda one at
      export time; or treat the Stryda attestation chain as an
      extension field on AGT's attestation. Pick one; document in
      `docs/session1-contract.md`.

## Test coverage

- [ ] **End-to-end: real export → AGT verify.** `test_compliance_export.py`
      builds a 100-row export with signed JWTs;
      `test_agt_compatibility.py::TestEvidenceBundle` builds a
      synthetic 3-row tarball. A combined path — seed real rows →
      `build_export_bytes` → `to_agt_evidence_bundle` →
      `agt_verify_result` — would catch translator drift against the
      canonical export builder. Cost: ~15s added to the suite.

- [ ] **OWASP corpus adversarial extension.** The ten
      `test_asi_01..10_*` tests verify one representative policy per
      vector. AGT's 9,500+ test corpus is claimed in the README;
      reproducing that is out of scope, but a per-vector adversarial
      scaling suite (5–10 cases per ASI ID) would harden the
      "AGT-compatible" claim. Would live under
      `backend/tests/harness/adversarial_agt.py` and fan out from
      the existing `tests/harness/adversarial.py` corpus.

## Marketing

- [ ] **Link `/agt-compatibility` from the homepage.** Currently only
      reachable via direct URL and the sitemap. Add a tile to the
      comparison section or to the `StackPosition.astro` layer
      diagram under Microsoft AGT. Decide copy placement first — the
      page exists, but giving it prime hero real estate signals more
      weight than AGT-compat deserves relative to the hero MCP
      pitch.

- [ ] **Pricing-page mention.** Compliance tier buyers are the ones
      who care about AGT-compat evidence bundles. A single line in
      the Compliance column citing `/agt-compatibility` would surface
      it to the right audience without leading with it.

## Documentation

- [ ] **Add `docs/AGT-COMPATIBILITY.md`** — auditor-facing walkthrough
      of the translation + verification, written in a register an
      external compliance reviewer can skim without reading code.
      Marketing page is sales copy; auditors need something drier.
      Source from `backend/agt_compatibility.py` docstrings +
      `SESSION_REPORT.md` § design decisions.

- [ ] **Update `docs/session1-contract.md`** to reference
      `backend/agt_compatibility.py` as the AGT translator surface so
      the contract doc reflects the real module list.

---

# TODO — Billing + Channels operator actions (2026-04-23)

One-off steps a human operator must take before the new
$79/$399/$899 checkout flow and multi-platform notification channels
fire end-to-end in production. Code is merged + tested but not
customer-facing until these are done.

## Stripe products + webhook

- [ ] Run `STRIPE_SECRET_KEY=sk_test_xxx python -m scripts.sync_stripe_prices`
      against the Stripe **test** account. Paste the printed
      `STRIPE_PRICE_*` exports into the ECS task env (non-secret) +
      `.env.local` for dev.
- [ ] Same against the **live** account once the test run verified.
- [ ] Stripe Dashboard → Developers → Webhooks → Add endpoint at
      `https://<api-host>/api/billing/webhook` listening for
      `checkout.session.completed`, `customer.subscription.{created,updated,deleted}`,
      `invoice.paid`, `invoice.payment_failed`, `charge.refunded`.
      Copy the signing secret into Secrets Manager as
      `stryda/STRIPE_WEBHOOK_SECRET`.
- [ ] (Optional) Add metered usage prices per plan and populate
      `STRIPE_PRICE_{STARTER,GOVERNANCE,COMPLIANCE}_OVERAGE`. Without
      these, overage is tracked in `tool_call_usage_snapshots` but
      the cron logs `no_overage_price_id` and doesn't bill.

## Alembic

- [ ] On deploy, run `alembic upgrade head` (applies
      `0004_escalation_channels_and_billing` — four new tables, no
      data migration). Rollback is a clean
      `alembic downgrade 0003_user_defaults_seeded_at`.

## Provider setup (per-customer, BYO — operator plumbing only)

- [ ] `SLACK_SIGNING_SECRET` in Secrets Manager (already used by
      `routes_slack`; reused by the new adapter).
- [ ] `RESEND_API_KEY` in Secrets Manager (already a dependency of
      existing escalation emails; also used by the email channel
      adapter).
- [ ] For Telegram / WhatsApp / SMS / Discord — nothing operator-side;
      customers paste their own creds through
      `/settings?tab=channels`. Telegram webhook registration and
      Twilio webhook configuration are on the customer, documented
      below in the SPA (not yet on a docs page — consider adding a
      `docs/channels.md` walkthrough).

## Verification before enabling publicly

- [ ] `stripe trigger checkout.session.completed` — confirm
      `stripe_webhook_events` has one row and the test Subscription
      was created (not duplicated).
- [ ] Email escalation — click the Approve link in the delivered
      email and confirm the escalation flips to `approved` and the
      pipeline replays.
- [ ] Slack escalation still works via the legacy
      `/api/governance/slack/interact` route.
- [ ] Settings → Integrations shows the right plan badge + cap
      (Starter: 1 email only; Governance: 5; Compliance: unlimited).
- [ ] Marketing `/pricing` and SPA Billing page show the same ladder
      ($79 / $399 / $899 annual).

## Monitoring

- [ ] CloudWatch / Grafana alerts on:
      - Stripe webhook rejection rate (signature verify failures)
      - Overage sweep errors (`billing_overage.logger.error`)
      - Channel fan-out failure rate (`channel send failed` warnings)

## Follow-up code

- [ ] Consolidate `getBackendUrl` / `authHeaders` / `getAuthToken`
      into `src/lib/authedFetch.ts` so BillingPage and the new
      NotificationChannelsPanel stop carrying duplicates.
- [ ] Add worker retry-queue for failed channel sends (today,
      `dispatch_escalation` logs and leaves a `ChannelMessage` in
      `state="failed"`; the worker doesn't retry — a manual
      "resend" button from the SPA would close the loop).
- [ ] Docs page at `docs/channels.md` — walkthrough per kind with
      provider setup screenshots.
