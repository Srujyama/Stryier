# Stryda marketing site (Astro)

Static marketing surface. Builds into `./dist`, which FastAPI (the
`backend/main.py` SPA fallback handler) serves **first** for marketing
paths — if a marketing file exists it wins; otherwise the request falls
through to the React SPA at the repo root.

## What this repo serves today

| Path | Served by | Notes |
|---|---|---|
| `/` | **Astro** (this repo, `src/pages/index.astro`) | Fully rewritten. System-aligned copy from `src/content/landing.ts`. |
| `/features` | React SPA (`../src/pages/landing/FeaturesPage.tsx`) | Port pending — see `.claude/ASTRO_MIGRATION_A2.md` Session A2-1. |
| `/how-it-works` | React SPA | Port pending — A2-2. |
| `/pricing` | React SPA | Port pending — A2-3. |
| `/agencies` | React SPA | Port pending — A2-4. |
| `/docs/*` | React SPA | Port pending — A2-5 (docs is its own session because of size). |
| `/login`, `/dashboard`, `/audit`, etc. | React SPA | Stays on React indefinitely (authed app). |

## Local development

```bash
cd marketing
npm install        # one-time
npm run dev        # http://localhost:4321
```

While developing Astro, the React SPA dev server runs at `http://localhost:5173`
as usual. They don't share routing until FastAPI stitches them together in
production.

## Production build

From the repo root:

```bash
# 1. Build React SPA → ./dist
npm install && npm run build

# 2. Build Astro marketing → ./marketing/dist
cd marketing && npm install && npm run build && cd ..

# 3. Start FastAPI — it serves marketing/dist first, then dist/ fallback.
uvicorn backend.main:app
```

The two build steps are independent; CI can run them in parallel. If you
need a single command the obvious wrapper is a repo-root script — not
added here because it would change the existing deploy contract.

## Content lives in `src/content/landing.ts`

Non-trivial rule: **every claim in `content/landing.ts` must cite the
backend file it comes from.** If you want to add a guarantee, add the
code first. The `NOT_CLAIMED` constant at the bottom of that file is the
honest-debt list — things tempting to say that aren't shipped yet.

## Design tokens

`src/styles/tokens.css` mirrors the CSS variables the React app's landing
pages inline (`--lp-bg`, `--lp-heading`, `--lp-border`, etc.). Changing a
token here alone will create a visible seam between Astro and React
pages — change both, or wait for the A2 migration to delete the React
landing pages entirely.

## Diagrams

Two diagram placeholders currently live as HTML comments in:

- `src/components/sections/LedgerPreview.astro` — ledger row hashing / chain
- `src/components/sections/Lifecycle.astro` — MCP request lifecycle

Each comment describes exactly what to draw. Replace with SVGs or
components when the visuals are ready.

## Adding a new page

1. Create `src/pages/<slug>.astro`.
2. Pull copy from a new export in `src/content/<slug>.ts`. Keep claims
   cited.
3. Rebuild; FastAPI picks it up automatically on next request if
   `marketing/dist/<slug>/index.html` exists.
