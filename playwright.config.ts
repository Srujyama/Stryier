import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for Stryda's E2E suite.
 *
 * These specs target a running dev server — the assumption is that both
 * the FastAPI backend (``uvicorn backend.main:app --port 8000``) and the
 * Vite dev server (``pnpm dev`` on :5173) are already up. See e2e/README.md
 * for the full run-book. Playwright is intentionally NOT configured to
 * boot either server itself: the dev servers have enough side effects
 * (auth, Firebase) that local/CI setups differ, and webServer would hide
 * those differences.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html', { open: 'never' }], ['list']],

  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
  ],
});
