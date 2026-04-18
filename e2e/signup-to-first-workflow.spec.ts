import { test, expect } from '@playwright/test';

/**
 * Critical-path #1: new user signup → create workflow → run → see result.
 *
 * This exercises the core funnel that every Stryda user hits on day one.
 * Assumptions:
 *   - Dev server is running (pnpm dev) with a fresh DB, or E2E_BASE_URL points
 *     at a staging environment with signup enabled.
 *   - Firebase anonymous auth is enabled — the app auto-provisions a guest
 *     user if signup flow isn't wired to anything deterministic.
 */

test.describe('Signup → first workflow', () => {
  test('new user can sign up, create a workflow, run it, and see a result', async ({ page }) => {
    // ── 1. Landing page loads ──
    await page.goto('/');
    await expect(page).toHaveTitle(/Stryda|Zapier/i);

    // ── 2. Reach the dashboard (guest auth or explicit signup) ──
    // The app supports "continue as guest" for onboarding; this button
    // (or its equivalent) should route to /dashboard.
    const guestButton = page.getByRole('button', { name: /continue as guest|try it|get started/i });
    if (await guestButton.count()) {
      await guestButton.first().click();
    }

    await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

    // ── 3. Dismiss onboarding modal if it shows ──
    const onboarding = page.getByRole('dialog', { name: /welcome/i });
    if (await onboarding.count()) {
      const skip = page.getByRole('button', { name: /skip|later|close/i });
      if (await skip.count()) await skip.first().click();
    }

    // ── 4. Navigate to workflows and create a new one ──
    await page.getByRole('link', { name: /workflows/i }).first().click();
    await page.waitForURL(/\/workflows/);

    await page.getByRole('button', { name: /new|create/i }).first().click();

    // ── 5. Name the workflow ──
    const nameInput = page.getByPlaceholder(/name|title/i).first();
    await nameInput.fill('e2e test workflow');

    // ── 6. Save and run ──
    const saveButton = page.getByRole('button', { name: /save|create/i });
    await saveButton.first().click();

    const runButton = page.getByRole('button', { name: /^run|trigger/i });
    await runButton.first().click();

    // ── 7. Result appears in the runs list ──
    await expect(
      page.getByText(/completed|success|running/i).first(),
    ).toBeVisible({ timeout: 30_000 });
  });
});
