# marketing/CLAUDE.md — copy-specific guardrails

**This file is loaded in addition to the repo-root `CLAUDE.md` whenever work happens under `marketing/`.** Read the root file and `MISSION.md` first — they define the product. This file governs the website.

## Positioning rules (copy)

1. **Hero is MCP-native.** Every hero/tagline leads with "MCP-native runtime control plane for AI agent tool calls."
2. **Trust-bar hierarchy.** Primary logos: Claude Desktop, Cursor, Anthropic, OpenAI. No automation-platform logos.
3. **"Two enforcement layers" — MCP-native (hero) and SDK wrapper (fallback).** The pipeline is the product; MCP is the hero transport; SDK is the compatibility transport for non-MCP agents.
4. **Metering unit.** Copy must say "tool calls/month" or "MCP server connections." Never "connected agents."
5. **ICP-voiced copy.** The reader is a founder/eng lead at an AI-native startup or a platform eng at a Series A–B regulated company. Not a no-code builder.

## Claim discipline

- Every capability claim must cite a backend file path in a code comment inside `src/content/landing.ts`.
- Aspirational items go under `NOT_CLAIMED` only — never in the body copy.
- If you add a new section, check the backend first. If the code doesn't exist, don't write the copy.

## Files to touch, in order of priority

1. `src/content/landing.ts` — all homepage copy
2. `src/content/pricing.ts` — all pricing copy
3. `src/pages/index.astro` — section ordering
4. `src/components/sections/*.astro` — components (keep zero-JS except the explicitly-named React islands)

## Do not

- Do not add new landing sections without a corresponding `NOT_CLAIMED` review.
- Do not re-introduce automation-platform / no-code-agency framing.
- Do not add unshipped features to the comparison table.
