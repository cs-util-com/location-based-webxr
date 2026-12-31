import { test, expect } from './e2e-test.js';
import {
  fakeWebXRSupport,
  setPermissions,
  startScreen,
  waitForStartScreen,
} from './test-helpers.js';

/**
 * From the first tap to AR, on the start screen's one main button.
 *
 * Why this test matters: a recording may only start once everything it needs
 * is there, and at every point the screen must say what is missing.
 */

const go = (page) => page.locator('#start-go');
const hint = (page) => page.locator('#start-hint');
const row = (page, key) => page.locator(`#start-rows [data-row="${key}"]`);
const chosen = { status: 'chosen', name: 'walk.zip' };

test.beforeEach(async ({ page }) => {
  // Fake WebXR so app stays in recording mode (Playwright has no WebXR)
  await fakeWebXRSupport(page);
  await page.goto('/');
  await waitForStartScreen(page);
});

// Why: a refused permission is the most common reason that a recording does
// not start, and the row has to say which one and what helps.
test('the permission rows: open, refused with the way out, missing, allowed', async ({
  page,
}) => {
  await test.step('what is asked, and nothing that needs no answer', async () => {
    await expect(row(page, 'ar')).toContainText('AR and depth');
    await expect(row(page, 'camera')).toBeVisible();
    await expect(row(page, 'place')).toBeVisible();
    // The compass is always allowed where a recording can run.
    await expect(row(page, 'orientation')).toHaveCount(0);
    // The browser's storage opens by itself; it is a row only when it fails.
    await expect(row(page, 'store')).toBeHidden();
  });

  await test.step('refused AR', async () => {
    await setPermissions(page, {
      webxr: { supported: true, granted: false, error: 'AR access denied' },
      allMandatoryReady: false,
    });
    await expect(row(page, 'ar')).toContainText('AR and depth is blocked');
    await expect(row(page, 'ar')).toContainText('allow it there');
    await expect(go(page)).toHaveText('Try again');
  });

  await test.step('AR that is not answered yet is asked', async () => {
    await setPermissions(page, {
      webxr: { supported: true, granted: null },
      allMandatoryReady: false,
    });
    await expect(go(page)).toHaveText('Allow access');
    await expect(hint(page)).toContainText('one short question');
  });

  await test.step('a storage that cannot be written to', async () => {
    await setPermissions(page, {
      fileSystem: {
        supported: true,
        granted: false,
        error: 'Folder is read-only.',
      },
      allMandatoryReady: false,
    });
    await expect(row(page, 'store')).toContainText('read-only');
    await expect(go(page)).toHaveText('Reload the page');
  });

  await test.step('all allowed', async () => {
    await setPermissions(page);
    await expect(row(page, 'store')).toBeHidden();
    await expect(row(page, 'ar')).toBeHidden();
    await expect(go(page)).toHaveText('Choose where to save');
  });
});

// Why: the file is asked for at every recording, and a dialog closed by
// mistake must not look like an error. No folder has to be opened first.
test('the file: cancelled, chosen, changed, and no folder is needed @pr', async ({
  page,
}) => {
  await setPermissions(page);
  await page.evaluate(() => {
    window.showSaveFilePicker = () =>
      Promise.reject(new DOMException('closed', 'AbortError'));
  });
  await go(page).click();
  await expect(row(page, 'file')).toContainText('No place chosen yet');
  await expect(go(page)).toHaveText('Choose where to save');

  await page.evaluate(() => {
    window.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle('walk.zip', {
        create: true,
      });
  });
  await go(page).click();
  await expect(row(page, 'file')).toContainText('walk.zip');
  await expect(go(page)).toHaveText('Open AR');
  await expect(go(page)).toBeEnabled();
  await expect(
    row(page, 'file').getByRole('button', { name: /Tap to change/ })
  ).toBeVisible();
});

// Why: AR that fails to open is a dead end unless the screen stays, says why
// and lets a person try again with the file they already chose.
test('AR that does not open leaves the start screen with the reason and another try @pr', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.arAsked = 0;
    navigator.xr.requestSession = () => {
      window.arAsked++;
      return Promise.reject(new Error('used elsewhere'));
    };
  });
  await setPermissions(page);
  await startScreen(page, 'saveFileSettled', chosen);
  await go(page).click();
  await expect(row(page, 'ar-failed')).toContainText('AR did not open');
  await expect(row(page, 'ar-failed')).toContainText(
    'Check device compatibility'
  );
  await expect(page.locator('#setup-modal')).toBeVisible();
  await expect(row(page, 'file')).toContainText('walk.zip');
  await expect(go(page)).toHaveText('Try again');
  await go(page).click();
  await expect.poll(() => page.evaluate(() => window.arAsked)).toBe(2);
});
