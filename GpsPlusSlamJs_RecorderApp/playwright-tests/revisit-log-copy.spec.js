import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/**
 * The HUD menu's Copy revisit correction log entry.
 *
 * Why this test matters: the log is how a field tester hands over what the
 * revisit correction did in a session, and the copy is async clipboard I/O
 * that can fail. Only a browser shows that the real menu row is wired to the
 * session's log, appears only once there is one, says how the copy went, and
 * on a refusal still gets the text out through the manual-copy sheet.
 * Playwright has no AR session, so the log is injected through a test hook
 * and the clipboard write is replaced, once succeeding and once rejecting.
 */

const LOG =
  '12:00:01.000 switch 1 (segment 0): jump 0.42 m, 5 of 6 edges kept, 3 nodes';

async function openMenuWithLog(page, { failClipboard }) {
  await page.addInitScript((fail) => {
    window.__copiedText = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => {
          if (fail) return Promise.reject(new Error('denied (e2e)'));
          window.__copiedText = text;
          return Promise.resolve();
        },
      },
    });
  }, failClipboard);
  await fakeWebXRSupport(page);
  await page.goto('/');
  await waitForTestHooks(page);
  await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
  const more = page.locator('#btn-hud-more');
  await more.waitFor({ state: 'visible' });
  // Without a log the entry is not offered.
  await more.click();
  await expect(page.locator('[data-item="copy-log"]')).toBeVisible();
  await expect(page.locator('[data-item="revisit-log"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate((text) => window.testHooks.setRevisitLog(text), LOG);
  await more.click();
  const row = page.locator('[data-item="revisit-log"]');
  await expect(row).toBeVisible();
  return { more, row };
}

test.describe('Copy revisit correction log (HUD menu)', () => {
  test('copies the session log and says so', async ({ page }) => {
    const { more, row } = await openMenuWithLog(page, {
      failClipboard: false,
    });
    await expect(row).toContainText('Copy revisit correction log');
    await row.click();
    await expect(page.locator('#toast-container')).toContainText('Log copied');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => window.__copiedText)).toBe(LOG);
  });

  test('a refused copy shows the log in the manual-copy sheet', async ({
    page,
  }) => {
    const { more, row } = await openMenuWithLog(page, { failClipboard: true });
    await row.click();
    await expect(page.locator('#hud-menu-manual-text')).toHaveValue(LOG);
    await page.locator('#hud-menu-sheet-done').click();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
  });
});
