import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/**
 * Background packaging and the "Not packaged yet" list.
 *
 * Why this test matters: Stop shows the summary at once and builds the zip
 * after it, and a recording whose zip was never finished is offered again on
 * the setup screen. Unit tests pin the slices, the job and the views one by
 * one; only a real page shows that the store reaches the summary's buttons,
 * that the durable list survives a reload, and that a failure on the setup
 * screen is actually seen (the HUD status line sits under it).
 *
 * Only the not-packaged list is in the per-PR tier: it is the safety net
 * against a lost recording and a known error path. The two summary tests
 * run on the full set; unit tests cover the same states per module.
 */

const PHONE = { width: 390, height: 844 };

const share = (page) => page.locator('#btn-share-session');
const footnote = (page) => page.locator('#summary-footnote');
const newRecording = (page) => page.locator('#btn-new-recording');

test.describe('summary while the zip packages', () => {
  test.use({ viewport: PHONE });

  test.beforeEach(async ({ page }) => {
    await fakeWebXRSupport(page);
    await page.goto('/');
    await waitForTestHooks(page);
    await page.evaluate(() => {
      window.testHooks.startRecordingWithoutAr();
      window.testHooks.stopRecordingWithoutAr();
      window.testHooks.packageRecordingWithoutAr();
    });
    await expect(page.locator('#session-summary-panel')).toBeVisible();
    // In progress: the label counts files, Share and New recording wait.
    await expect(share(page)).toHaveText('Packaging 1 / 3 files…');
    await expect(share(page)).toBeDisabled();
    await expect(share(page)).toHaveAttribute('aria-busy', 'true');
    await expect(newRecording(page)).toBeDisabled();
    await expect(footnote(page)).toContainText('Keep this page open');
  });

  test('enables Share once the zip is ready', async ({ page }) => {
    await page.evaluate(() => window.testHooks.finishPackagingWithoutAr(true));
    await expect(share(page)).toBeEnabled();
    await expect(share(page)).toHaveAttribute('aria-busy', 'false');
    await expect(share(page)).not.toHaveText(/Packaging/);
    await expect(newRecording(page)).toBeEnabled();
    await expect(footnote(page)).toContainText('Zip ready');
  });

  test('offers a retry and says the recording is kept when packaging fails', async ({
    page,
  }) => {
    await page.evaluate(() => window.testHooks.finishPackagingWithoutAr(false));
    await expect(share(page)).toHaveText('🔁 Retry packaging');
    await expect(share(page)).toBeEnabled();
    await expect(footnote(page)).toContainText('disk full');
    await expect(footnote(page)).toContainText('still stored on this device');
  });
});

test.describe('setup screen: not packaged yet', () => {
  test.use({ viewport: PHONE });

  const ENTRY = {
    sessionName: 'recording-never-packaged',
    scenarioName: 'Default',
    recordedAt: Date.UTC(2026, 0, 2, 10, 0),
  };

  test.beforeEach(async ({ page }) => {
    await fakeWebXRSupport(page);
    await page.goto('/');
    await waitForTestHooks(page);
    // The durable list, as a Stop that never reached a finished zip left it.
    await page.evaluate(async (entry) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('gps-plus-slam', {
        create: true,
      });
      const file = await dir.getFileHandle('pending-exports.json', {
        create: true,
      });
      const w = await file.createWritable();
      await w.write(JSON.stringify({ version: 1, entries: [entry] }));
      await w.close();
    }, ENTRY);
    await page.reload();
    await waitForTestHooks(page);
  });

  test('lists the recording, shows a failed packaging, and removes it only after confirmation @pr', async ({
    page,
  }) => {
    const section = page.locator('#pending-exports');
    const row = section.locator('li', { hasText: ENTRY.sessionName });
    await expect(section).toBeVisible();
    await expect(row).toBeVisible();
    await expect(row).toContainText('Default');

    // The section fits a phone: no sideways scroll.
    const overflow = await section.evaluate(
      (el) => el.scrollWidth - el.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // The recording's folder does not exist here, so packaging fails: the
    // error must be seen over the setup screen, and the row must stay.
    await row.getByRole('button', { name: '📤 Package & share' }).click();
    const toast = page.locator('#toast-container');
    await expect(toast).toContainText('still stored on this device');
    const onTop = await toast.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2
      );
      return hit !== null && el.contains(hit);
    });
    expect(onTop).toBe(true);
    await expect(
      row.getByRole('button', { name: '📤 Package & share' })
    ).toBeEnabled();

    // Keep: nothing changes.
    await row.getByRole('button', { name: 'Remove from list' }).click();
    await page.getByTestId('confirm-dialog-cancel').click();
    await expect(row).toBeVisible();

    // Remove: gone, and still gone after a reload (the file was updated).
    await row.getByRole('button', { name: 'Remove from list' }).click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(section).toBeHidden();
    await page.reload();
    await waitForTestHooks(page);
    await expect(page.locator('#setup-modal')).toBeVisible();
    await expect(section).toBeHidden();
  });
});
