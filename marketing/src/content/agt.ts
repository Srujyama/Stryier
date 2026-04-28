/**
 * Source-of-truth copy for /agt-compatibility.
 *
 * Every claim cites a backend file in a comment. If the code is not
 * shipped, the copy doesn't ship either. Per marketing/CLAUDE.md and
 * the seed-honesty rules in the root CLAUDE.md.
 *
 * AGT (Microsoft Agent Governance Toolkit) is MIT-licensed and lives
 * at github.com/microsoft/agent-governance-toolkit. Stryda is an
 * AGT-compatible **hosted SaaS** — never a fork of AGT.
 *
 * Field naming (t/d/sub/tag/headline) matches src/content/security.ts
 * so the page can reuse Base + PageHero + the standard refuse/keep/iso
 * section patterns without component changes.
 */

export const agtMeta = {
  title: 'AGT-compatible — Stryda',
  description:
    'Stryda speaks the Microsoft Agent Governance Toolkit shape natively. Import AGT policies, export AGT-format evidence bundles, run the AGT CLI verifier on what we produce. No AGT SDK in your runtime.',
};

export const agtHero = {
  tag: 'AGT compatibility',
  // Headline cited in: backend/agt_compatibility.py:1-30 — module docstring
  headline: 'Stryda speaks AGT.',
  // Sub cited in: backend/agt_compatibility.py — four public entry points
  sub:
    "We translate AGT policies in, emit AGT evidence bundles out, and the AGT CLI verifier runs cleanly on what we ship. You keep your existing AGT-shape governance authoring; we host the data plane.",
};

// Three "what this means" cards.
// Cited in: backend/agt_compatibility.py public surface.
export const meansFor = {
  eyebrow: 'In one sentence',
  title: 'A managed governance data plane that reads and writes the AGT shape.',
  sub: 'Three places the AGT shape touches Stryda. Nothing more, nothing less.',
  items: [
    {
      // Cited: backend/agt_compatibility.py:from_agt_policy + to_agt_policy
      t: 'AGT policies in.',
      d: 'Drop your AGT policy document into the dashboard. We translate every rule into a Stryda policy row, preserving operator, action, and priority. The reverse direction is lossless for policies we created from AGT, and best-effort for hand-authored Stryda policies.',
    },
    {
      // Cited: backend/agt_compatibility.py:to_agt_evidence_bundle
      t: 'AGT evidence out.',
      d: "Every compliance export from Stryda translates to an agt-runtime-evidence/v1 JSON bundle. Hand it to the AGT CLI verifier in your CI pipeline — same artifact your AGT-internal teams already validate.",
    },
    {
      // Cited: backend/agt_compatibility.py:agt_verify_result + 43-test suite
      t: 'AGT verifier inside Stryda.',
      d: "We reimplemented the narrow slice of AGT's strict-mode verifier you would run in CI — five checks, no AGT PyPI dependency in your install. Forty-three tests cover round-trip translation, evidence bundles, and all ten OWASP Agentic Top 10 vectors.",
    },
  ],
};

// What we are NOT — the deliberate non-claims.
// Cited in: CLAUDE.md "AGT compatibility" section.
export const notUs = {
  eyebrow: 'What we are not',
  title: 'A fork. A reimplementation. A runtime dependency.',
  sub: 'AGT-compatibility is a translator, not a copy. The narrow design is on purpose.',
  items: [
    {
      // Cited: CLAUDE.md — "Do not fork AGT" rule
      t: 'We do not fork AGT.',
      d: "AGT source is not in our repo. We do not pull agent-governance-toolkit into our requirements file. If AGT bumps a schema, we update one constant in one file (backend/agt_compatibility.py); your installed AGT version is whatever your team picked.",
    },
    {
      // Cited: CLAUDE.md — "Do not re-implement AGT's library surface" rule
      t: 'We do not re-implement AGT.',
      d: "AGT is a library you run inside your agent. We are a managed governance data plane outside it. The translator handles the narrow contract that matters for evidence and verification — not the agent-side runtime that AGT covers.",
    },
    {
      // Cited: backend/agt_compatibility.py — single entry point invariant
      t: 'AGT shapes live in one file.',
      d: 'All AGT-format translation runs through backend/agt_compatibility.py. Add a new AGT surface and the translator stays in one place — not scattered across the codebase.',
    },
  ],
};

// OWASP ASI vectors covered.
// Cited in: backend/tests/test_agt_compatibility.py — TestOWASPAgenticTop10 + TestOWASPAgenticTop10Adversarial (10 + 10 cases pass)
export const owaspCoverage = {
  eyebrow: 'OWASP Agentic Top 10',
  title: 'All ten vectors covered through the translator.',
  sub:
    'ASI-01 through ASI-10 each map to a Stryda policy shape. We test the round-trip on the canonical attack and on one adversarial variant per vector.',
  vectors: [
    { code: 'ASI-01', t: 'Goal hijack',           d: 'Blocks unauthorized goal-change tool calls.' },
    { code: 'ASI-02', t: 'Tool misuse',           d: 'Blocks shell.exec and sibling primitives.' },
    { code: 'ASI-03', t: 'Identity abuse',        d: 'Denies writes outside the agent’s declared scope.' },
    { code: 'ASI-04', t: 'Supply chain',          d: 'Denies unsigned package installs.' },
    { code: 'ASI-05', t: 'Code execution',        d: 'Blocks eval-style tool calls.' },
    { code: 'ASI-06', t: 'Memory poisoning',      d: 'Blocks writes to memory from untrusted sources.' },
    { code: 'ASI-07', t: 'A2A communication',     d: 'Requires encrypted transport on agent-to-agent calls.' },
    { code: 'ASI-08', t: 'Cascading failures',    d: 'Audits high-cost calls so a runaway loop is visible at row N+1.' },
    { code: 'ASI-09', t: 'Human trust',           d: 'Escalates high-value actions to human review.' },
    { code: 'ASI-10', t: 'Rogue agent',           d: 'Quarantines an agent on label-based revocation.' },
  ],
};

// Verifier — the contract buyers run in their CI.
// Cited in: tools/agt-verify.sh + backend/agt_compatibility.py:agt_verify_result
export const verifier = {
  eyebrow: 'The CI contract',
  title: 'tools/agt-verify.sh',
  sub:
    'A pure shell + Python verifier. No npm, no JVM, no AGT install. Runs against the evidence bundle our compliance export produces.',
  steps: [
    'Stryda emits a compliance export tarball — your existing audit artifact.',
    'tools/agt-verify.sh translates that tarball into an agt-runtime-evidence/v1 JSON bundle in process.',
    'The verifier runs the five strict-mode AGT checks: identity, audit sink, registered tools, packages, deny semantics.',
    'Exit 0 + a one-line PASS summary to stdout, full structured JSON to stderr. Non-zero on any failure with the failure list as JSON.',
  ],
};

// Honest non-claims — keeps the page audit-defensible.
export const honestyFooter = {
  eyebrow: 'Honest about scope',
  title: 'What we have not yet shipped.',
  sub: 'Vendor pages usually claim everything. Here is what we explicitly do not.',
  items: [
    {
      t: 'No AGT CLI parity beyond strict mode.',
      d: 'Our verifier covers the strict-mode checks AGT runs in CI. AGT’s broader CLI surface (interactive prompts, schema editors, scenario generators) is not in scope and will not be reimplemented.',
    },
    {
      t: 'No automatic AGT version detection.',
      d: 'Stryda mirrors the AGT schema constants by value. When AGT bumps a major version, we update one file by hand; you do not get hot-reload version negotiation.',
    },
    {
      t: 'AGT EdDSA ↔ AGT attestation mapping is open.',
      d: 'Our attestations are EdDSA JWTs against a published JWKS, which is shape-compatible with what AGT verifiers expect. The exact field-name mapping is documented in code (backend/agt_compatibility.py); a final mapping doc is on the docs subdomain backlog.',
    },
  ],
};
