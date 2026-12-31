import { test, expect } from './e2e-test.js';
import {
  fakeWebXRSupport,
  setPermissions,
  waitForStartScreen,
  waitForTestHooks,
} from './test-helpers.js';

/**
 * A scan for a splat, opened by its link, on a phone's screen.
 *
 * Why this test matters: the mode hides most of the recorder by CSS rules
 * against ids and classes that the scripts switch too, and only a real page
 * shows which of them win. A person who came to scan must see one line, one
 * button and the way on, and must find their own settings as they were.
 */

const KEY = 'gps-plus-slam-recorder-options';
const OWN = JSON.stringify({ images: { enabled: false }, old: 1 });

test.use({ viewport: { width: 390, height: 844 } });

test('one line and Done while scanning, then the way on to the splat @pr', async ({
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
  await waitForStartScreen(page);
  await firstOpen;

  await test.step('the start asks only for what a scan needs', async () => {
    const row = (key) => page.locator(`#start-rows [data-row="${key}"]`);
    const go = page.locator('#start-go');
    await expect(go).toHaveText('Start scanning');
    await go.click();
    // Permissions first, and no picture of the camera before AR.
    await expect(go).toHaveText('Allow access');
    for (const key of ['ar', 'camera', 'place', 'file']) {
      await expect(row(key)).toBeVisible();
    }
    await expect(row('place')).toContainText('optional');
    await expect(page.locator('#setup-modal video')).toHaveCount(0);
    for (const key of ['older', 'scenario', 'settings']) {
      await expect(row(key)).toHaveCount(0);
    }
    await expect(page.locator('#start-about-link')).toBeHidden();

    // A refused location does not hold the scan.
    await setPermissions(page, {
      geolocation: { supported: true, granted: false },
      allMandatoryReady: false,
    });
    await expect(go).toHaveText('Choose where to save');
    await go.click();
    await expect(go).toHaveText('Open AR');
    await expect(go).toBeEnabled();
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

  await test.step('a whole recording ends on the page with the way on', async () => {
    // Starts from the setup screen, as a person would.
    const openAgain = storageOpen();
    await page.reload();
    await waitForTestHooks(page);
    await openAgain;
    await page.evaluate(() => window.testHooks.recordWalkWithoutAr(3));
    await expect(page.locator('#session-summary-panel')).toBeVisible();
    await expect(page.locator('#summary-images')).toBeVisible();
    // The way on opens once the zip lies in its file and is handed over.
    const onward = page.getByRole('link', { name: 'Continue' });
    await expect(onward).toHaveAttribute('href', /^\/splat\/\?scan=[\w-]+$/);
    const copy = await page.evaluate(async () => {
      let dir = await navigator.storage.getDirectory();
      for (const name of ['drafts', 'splat-handover'])
        dir = await dir.getDirectoryHandle(name);
      const names = [];
      for await (const name of dir.keys()) names.push(name);
      return names.sort();
    });
    const id = (await onward.getAttribute('href')).split('=')[1];
    expect(copy).toEqual([`${id}.json.blob`, `${id}.zip.blob`]);
    await onward.scrollIntoViewIfNeeded();
    await expect(onward).toBeInViewport();
    await expect(page.locator('#splat-scan-reason')).toBeHidden();
  });

  // The visit neither used nor changed the person's own settings.
  const settings = await page.evaluate((key) => localStorage.getItem(key), KEY);
  expect(settings).toBe(OWN);
});
