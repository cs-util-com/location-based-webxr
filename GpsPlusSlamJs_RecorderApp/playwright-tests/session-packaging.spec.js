import { readFile } from 'node:fs/promises';
import { BlobReader, ZipReader } from '@zip.js/zip.js';
import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/**
 * Background packaging and the "Not shared yet" list.
 *
 * Why this test matters: Stop shows the summary at once and builds the zip
 * after it, and a recording whose zip is not known to be complete is
 * offered again on the setup screen. Unit tests pin the slices, the job and the views one by
 * one; only a real page shows that the store reaches the summary's buttons,
 * that the durable list survives a reload, and that a failure on the setup
 * screen is actually seen (the HUD status line sits under it).
 *
 * Only the list's error path is in the per-PR tier: it is the safety net
 * against a lost recording. The summary tests and the list's success path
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
    // The durable list and the recording's folder, as a Stop that never
    // reached a finished zip left them. An entry whose folder is gone is
    // dropped when the list loads, so the folder is part of the setup.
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
      const session = await (
        await (
          await dir.getDirectoryHandle('scenarios', { create: true })
        ).getDirectoryHandle(entry.scenarioName, { create: true })
      ).getDirectoryHandle(entry.sessionName, { create: true });
      const meta = await (
        await session.getFileHandle('session.json', { create: true })
      ).createWritable();
      await meta.write(JSON.stringify({ version: 1, contextTag: 'e2e' }));
      await meta.close();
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

    // The recording's folder goes behind the page's back, so packaging
    // fails: the error must be seen over the setup screen, say the files are
    // gone, and the row must stay so it can be removed.
    await page.evaluate(async (entry) => {
      const root = await navigator.storage.getDirectory();
      const scenario = await (
        await (
          await root.getDirectoryHandle('gps-plus-slam')
        ).getDirectoryHandle('scenarios')
      ).getDirectoryHandle(entry.scenarioName);
      await scenario.removeEntry(entry.sessionName, { recursive: true });
    }, ENTRY);
    await row.getByRole('button', { name: '📦 Package zip' }).click();
    const toast = page.locator('#toast-container');
    await expect(toast).toContainText('no longer on this device');
    // The toast lets taps through (pointer-events: none), which hit tests
    // skip, so it takes them for this one stacking check only.
    const onTop = await toast.evaluate((el) => {
      const html = /** @type {HTMLElement} */ (el);
      const r = html.getBoundingClientRect();
      html.style.pointerEvents = 'auto';
      const hit = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2
      );
      html.style.pointerEvents = '';
      return hit !== null && html.contains(hit);
    });
    expect(onTop).toBe(true);
    await expect(
      row.getByRole('button', { name: '📦 Package zip' })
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

  // Why this test matters: the success path on a real page: the stored
  // recording is packaged with its reference points, the row turns into
  // Share for a fresh tap, and the zip leaves the page. A share proves
  // nothing reached a file, so the row stays, also after a reload: only a
  // verified write to a picked file or a confirmed loss releases it.
  test('packages a stored recording, shares it on a second tap, and keeps the row', async ({
    page,
  }) => {
    // The download route (no save picker), so the zip arrives as a download.
    await page.evaluate(() => {
      Object.defineProperty(window, 'showSaveFilePicker', {
        value: undefined,
        configurable: true,
      });
    });
    await page.evaluate(async (entry) => {
      const root = await navigator.storage.getDirectory();
      const app = await root.getDirectoryHandle('gps-plus-slam', {
        create: true,
      });
      const scenarios = await app.getDirectoryHandle('scenarios', {
        create: true,
      });
      const scenario = await scenarios.getDirectoryHandle(entry.scenarioName, {
        create: true,
      });
      const put = async (dir, name, data) => {
        const w = await (
          await dir.getFileHandle(name, { create: true })
        ).createWritable();
        await w.write(JSON.stringify(data));
        await w.close();
      };
      const session = await scenario.getDirectoryHandle(entry.sessionName, {
        create: true,
      });
      await put(session, 'session.json', { version: 1, contextTag: 'e2e' });
      const refPoints = await scenario.getDirectoryHandle('refPoints', {
        create: true,
      });
      await put(refPoints, 'rp-1.json', {
        id: 'rp-1',
        observations: [{ sessionId: entry.sessionName, t: 1 }],
      });
    }, ENTRY);

    const section = page.locator('#pending-exports');
    const row = section.locator('li', { hasText: ENTRY.sessionName });
    await expect(row).toContainText('reference points');
    await row.getByRole('button', { name: '📦 Package zip' }).click();
    const shareZip = row.getByRole('button', { name: '📤 Share zip' });
    await expect(shareZip).toBeEnabled();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      shareZip.click(),
    ]);
    expect(download.suggestedFilename()).toBe(`${ENTRY.sessionName}.zip`);
    const bytes = await readFile(await download.path());
    const reader = new ZipReader(new BlobReader(new Blob([bytes])));
    const names = (await reader.getEntries()).map((e) => e.filename);
    await reader.close();
    expect(names).toContain('session.json');
    expect(names).toContain('refPoints/rp-1.json');

    await expect(row).toBeVisible();
    await expect(shareZip).toBeEnabled();
    await page.reload();
    await waitForTestHooks(page);
    await expect(row).toBeVisible();
  });
});
