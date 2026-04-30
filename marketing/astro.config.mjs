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
  integrations: [
    react(),
    // Unlisted pages (currently /pitch, /pitch/*, /manifesto,
    // /manifesto/*) are share-by-link only — they exist on disk so
    // anyone with the URL can load them, but they must never appear
    // in sitemap.xml or be discoverable via crawl. robots.txt and
    // per-page <meta name="robots"> back this up.
    //
    // The regex is anchored to the start of the path so it only
    // excludes the unlisted pages themselves, not any legitimate
    // sub-paths that happen to share a substring. If you add another
    // unlisted top-level path, extend the alternation here.
    sitemap({
      filter: (page) =>
        !/^https?:\/\/[^/]+\/(pitch|manifesto)(\/|$)/.test(page),
    }),
  ],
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
