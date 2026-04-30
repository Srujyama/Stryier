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

## Unlisted pages (share-by-link only)

Some pages exist at known paths but **must never be linked, indexed, or
listed**. They are pitch / verification artifacts the founder shares
manually. Treat them as private even though they are technically static
HTML.

Currently unlisted:

- `/manifesto` — `src/pages/manifesto.astro`. The share artifact —
  product manifesto voice. Self-contained: a reader who never
  opens `/pitch` should still understand the worldview, the
  competitive picture, and the technical posture. Links once to
  the full pitch book at `/pitch`.
- `/pitch` — `src/pages/pitch.astro`. The long-form pitch book —
  full L0–L5 landscape (16 named companies) in depth, the
  pipeline broken open layer by layer, receipts/JWKS deep dive,
  end-to-end worked example, AGT compatibility, ICP & GTM,
  live pricing tiers, unit economics, objection handling, risk
  slide, year-by-year 3-year bet, glossary, reproducible
  verifier snippet.

Both are covered by the `^/(pitch|manifesto)(/|$)` sitemap filter
in `astro.config.mjs` and the `Disallow: /pitch` +
`Disallow: /manifesto` rules in `robots.txt`. Both ship without
the shared `Base.astro` layout so they read as self-contained
artifacts when shared.

**Forbidden content on either page** (per `MISSION.md`,
internal-only framings):
- "Palantir for AI agents" — internal compass only.
- "Why now (legal ground)" / *Amazon v. Perplexity* ruling —
  internal positioning ground only on `/manifesto`. The founder
  has explicitly opted into including it on `/pitch` as an
  investor-facing artifact.

Rules for any unlisted page:

1. **No internal links.** Do not add it to `src/components/ui/Nav.astro`,
   `src/components/ui/Footer.astro`, the homepage, or any other page on
   the site. No "see also" cross-links from `/security`, `/platform`,
   etc.
2. **Sitemap exclusion is non-negotiable.** The
   `sitemap({ filter })` block in `astro.config.mjs` filters
   `/pitch` (and `/pitch/*`) out of `sitemap-index.xml`. If you add
   another unlisted page, extend that filter — do not delete or weaken
   it.
3. **`robots.txt` must list it as `Disallow:`.** See
   `public/robots.txt`. Add the new path; do not remove existing ones.
4. **`<meta name="robots" content="noindex,nofollow,noarchive,nosnippet,noimageindex">` on the page itself.**
   Plus `noai, noimageai` for AI-scraper opt-outs. Never set a
   `<link rel="canonical">` that points back at the unlisted URL —
   that re-advertises it.
5. **Do not use the shared `Base.astro` layout** if the page should
   render without the site Nav/Footer. Inline the minimal HTML shell
   (see `pitch.astro`) so the artifact is self-contained when shared.
6. **Do not add it to OpenGraph crawlable surfaces.** No `og:image`
   override that publishes to a public CDN keyed off the unlisted
   path; no Twitter card preview campaigns; no link-preview pre-warming.
7. If a teammate / future-Claude says "let's surface this from the
   nav so people can find it" — that is the bug, not the feature.
   Refuse and re-read the comment block at the top of `pitch.astro`.
