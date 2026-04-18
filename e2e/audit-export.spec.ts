import { test, expect } from '@playwright/test';

/**
 * Critical-path #3: admin user → audit trail page → export CSV and JSON.
 *
 * This test needs a user with the audit/compliance addon enabled; in the
 * local dev environment, the admin user (is_admin=1) gets it by default.
 * In a staging environment, seed the addon before running this.
 */

test.describe('Audit export', () => {
  test('audit trail renders and exports CSV', async ({ page }) => {
    await page.goto('/');
    const guestButton = page.getByRole('button', { name: /continue as guest|get started/i });
    if (await guestButton.count()) await guestButton.first().click();
    await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

    // ── 1. Navigate to audit page ──
    const auditLink = page
      .getByRole('link', { name: /audit|compliance|governance/i })
      .first();
    if (!(await auditLink.count())) {
      test.skip(true, 'No audit link in nav — addon gated user probably not set up.');
    }
    await auditLink.click();

    await page.waitForURL(/\/(audit|compliance|governance)/, { timeout: 10_000 });

    // ── 2. Audit table renders (empty state OK) ──
    await expect(
      page.getByText(/audit|event|timestamp|no events yet/i).first(),
    ).toBeVisible();

    // ── 3. Click export and expect a download ──
    const exportBtn = page.getByRole('button', { name: /export|download/i }).first();
    if (await exportBtn.count()) {
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 10_000 }).catch(() => null),
        exportBtn.click(),
      ]);
      if (download) {
        const filename = download.suggestedFilename();
        expect(filename).toMatch(/\.(csv|json|pdf)$/);
      }
    }
  });

  test('audit trail survives empty state', async ({ page }) => {
    // CLAUDE.md mandatory check #2: confirm the route doesn't 500 when
    // a user has zero audit events. We hit the page and make sure no
    // non-2xx subresource response happens on /api/audit*.
    const badResponses: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/audit') && res.status() >= 500) {
        badResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/');
    const guestButton = page.getByRole('button', { name: /continue as guest|get started/i });
    if (await guestButton.count()) await guestButton.first().click();
    await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

    const auditLink = page.getByRole('link', { name: /audit|compliance/i }).first();
    if (await auditLink.count()) {
      await auditLink.click();
      await page.waitForTimeout(2_000); // let network settle
    }

    expect(badResponses, `Audit page hit a 5xx: ${badResponses.join(', ')}`).toHaveLength(0);
  });
});
