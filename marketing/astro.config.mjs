import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

// Marketing sub-project. Builds static HTML into ./dist, which FastAPI
// (backend/main.py) serves at the marketing paths ("/", "/features",
// "/how-it-works", "/pricing", "/agencies"). Every other path falls
// through to the React SPA's index.html at the repo root /dist.
//
// site is used for absolute URLs in sitemap.xml + og tags. Override via
// ASTRO_SITE env var in non-prod environments.
export default defineConfig({
  site: process.env.ASTRO_SITE || 'https://stryda.ai',
  output: 'static',
  integrations: [react(), sitemap()],
  build: {
    // Keep asset URLs stable so FastAPI cache headers behave predictably.
    assets: 'assets',
  },
  vite: {
    // The React SPA's assets live under /dist/assets (served by FastAPI
    // with a 1-year immutable cache header). The Astro build also writes
    // to /assets inside its own dist — FastAPI resolves marketing-first,
    // so collisions aren't possible as long as filenames stay content-
    // hashed (Astro default).
    build: {
      sourcemap: false,
    },
  },
});
