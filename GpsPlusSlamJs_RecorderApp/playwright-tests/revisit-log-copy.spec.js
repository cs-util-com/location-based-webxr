import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/**
 * Revisit correction log copy button (settings modal).
 *
 * Why this test matters: the log is how a field tester hands over what the
 * revisit correction did in a session, and the copy is async clipboard I/O
 * that can fail. Only a browser shows that the real button in the real
 * modal is wired to the session's log, says it is busy, then says how it
 * went, and stays usable. Playwright has no AR session, so the log is
 * injected through a test hook and the clipboard write is replaced, once
 * succeeding and once rejecting.
 */

const LOG =
  '12:00:01.000 switch 1 (segment 0): jump 0.42 m, 5 of 6 edges kept, 3 nodes';

async function openSettingsWithLog(page, { failClipboard }) {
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
  await page.evaluate((text) => window.testHooks?.setRevisitLog(text), LOG);
  await page.locator('#btn-settings').click();
  await expect(page.locator('#settings-modal')).toBeVisible();
  const button = page.locator('#btn-copy-revisit-log');
  await button.scrollIntoViewIfNeeded();
  return button;
}

test.describe('Revisit correction log copy', () => {
  test('copies the session log and says so', async ({ page }) => {
    const button = await openSettingsWithLog(page, { failClipboard: false });
    await expect(page.locator('#revisit-correction-enabled')).not.toBeChecked();
    await expect(button).toHaveText('Copy revisit correction log');
    await button.click();
    await expect(button).toHaveText('Log copied');
    await expect(button).toBeEnabled();
    expect(await page.evaluate(() => window.__copiedText)).toBe(LOG);
  });

  test('a failed copy says so and the button stays usable', async ({
    page,
  }) => {
    const button = await openSettingsWithLog(page, { failClipboard: true });
    await button.click();
    await expect(button).toHaveText('Copy failed, try again');
    await expect(button).toBeEnabled();
  });
});
