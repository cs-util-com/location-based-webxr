import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/**
 * A scan for a splat, opened by its link, on a phone's screen.
 *
 * Why this test matters: the mode hides most of the recorder by CSS rules
 * against ids and classes that the scripts switch too, and only a real page
 * shows which of them win. A person who came to scan must see one line, one
 * button and the way back, and must find their own settings as they were.
 */

const KEY = 'gps-plus-slam-recorder-options';
const OWN = JSON.stringify({ images: { enabled: false }, old: 1 });

test.use({ viewport: { width: 390, height: 844 } });

test('one line and Done while scanning, then the way back to the splat page @pr', async ({
  page,
}) => {
  await fakeWebXRSupport(page);
  await page.addInitScript(
    ([key, own]) => {
      localStorage.setItem(key, own);
      window.showSaveFilePicker = async () =>
        (await navigator.storage.getDirectory()).getFileHandle('scan.zip', {
          create: true,
        });
    },
    [KEY, OWN]
  );
  // A recording cannot start before the browser's storage is open.
  const storageOpen = () =>
    page.waitForEvent('console', (message) =>
      message.text().includes('[Recorder] OPFS storage initialized')
    );
  const firstOpen = storageOpen();
  await page.goto('/?for=splat');
  await waitForTestHooks(page);
  await firstOpen;

  await test.step('setup asks only for what a scan needs', async () => {
    await expect(page.locator('#permission-section')).toBeVisible();
    await expect(page.locator('#btn-choose-save')).toBeVisible();
    for (const id of [
      'btn-settings',
      'help-section',
      'scenario-section',
      'folder-import-section',
    ]) {
      await expect(page.locator(`#${id}`)).toBeHidden();
    }
  });

  await test.step('a scan shows one line and one button', async () => {
    await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
    await expect(page.locator('#splat-scan-line')).toHaveText(
      'Move slowly and look at everything from several sides.'
    );
    await expect(page.locator('#splat-scan-line')).toBeInViewport();
    await expect(page.locator('#controls button:visible')).toHaveText(['Done']);
    await expect(page.locator('#hud-pill')).toBeHidden();
    await page.evaluate(() => window.testHooks.stopRecordingWithoutAr());
    await expect(page.locator('#splat-scan-line')).toBeHidden();
  });

  await test.step('a whole recording ends on the page with the way back', async () => {
    // Starts from the setup screen, as a person would.
    const openAgain = storageOpen();
    await page.reload();
    await waitForTestHooks(page);
    await openAgain;
    await page.evaluate(() => window.testHooks.recordWalkWithoutAr(3));
    await expect(page.locator('#session-summary-panel')).toBeVisible();
    await expect(page.locator('#summary-images')).toBeVisible();
    const back = page.getByRole('link', { name: 'Back to the splat page' });
    await expect(back).toHaveAttribute('href', '/splat/');
    await back.scrollIntoViewIfNeeded();
    await expect(back).toBeInViewport();
    await expect(page.locator('#splat-scan-reason')).toBeHidden();
  });

  // The visit neither used nor changed the person's own settings.
  const settings = await page.evaluate((key) => localStorage.getItem(key), KEY);
  expect(settings).toBe(OWN);
});
