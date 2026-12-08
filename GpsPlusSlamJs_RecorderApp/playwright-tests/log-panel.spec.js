import { test, expect } from './e2e-test.js';

/**
 * Log Panel E2E Tests
 *
 * These tests verify the expandable log panel that appears when users tap
 * the status area. The session summary's way to the panel is held in
 * session-summary.spec.js.
 *
 * Why this test matters: field testing needs a way to view detailed logs
 * on-device to verify recording and tracking are working.
 */

test.describe('Log Panel', () => {
  test('clicking status area shows log panel', async ({ page }) => {
    await page.goto('/');
    // Wait for log panel to exist (hidden by default)
    await page.locator('#log-panel').waitFor({ state: 'attached' });

    // Hide the setup modal so it does not cover the status area.
    await page.evaluate(() => {
      document.getElementById('setup-modal')?.classList.add('hidden');
    });
    const panel = page.locator('#log-panel');

    await page.locator('#status').click();

    await expect(panel).not.toHaveClass(/hidden/);
    await expect(panel).toBeVisible();
  });
});
