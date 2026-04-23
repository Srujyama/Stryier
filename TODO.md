# TODO — ecosystem follow-ups after AGT compatibility

Not blocking the landed work; flagged so the next session can
prioritise. Ordered by urgency.

## Ecosystem / infra

- [ ] **AGT CLI in CI (optional).** If we want a second verifier to
      cross-check `tools/agt-verify.sh`, add
      `pip install agent-governance-toolkit` to a dedicated CI job
      and run `agt verify --evidence <translated-bundle> --strict`
      against the output of `to_agt_evidence_bundle`. Keep the
      Python-native verifier as the primary; AGT CLI as
      belt-and-suspenders.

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
