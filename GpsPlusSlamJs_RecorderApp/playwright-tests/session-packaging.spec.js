import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/**
 * Background packaging, and the setup screen's sheet of incomplete zips.
 *
 * Why this test matters: Stop shows the summary at once and builds the zip
 * after it, and a recording whose zip is not known to be complete blocks the
 * next one until it is completed or its loss accepted. Unit tests pin the
 * slices, the actions and the views one by one; only a real page shows that
 * the store reaches the buttons, that the list survives a reload, and that
 * Enter AR really waits.
 *
 * Only the sheet's cancel and loss path is in the per-PR tier: it is the
 * safety net against a lost recording. The summary tests and the sheet's
 * success path run on the full set.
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

test.describe('setup screen: incomplete zips', () => {
  test.use({ viewport: PHONE });

  const ENTRY = {
    sessionName: 'recording-never-packaged',
    scenarioName: 'Default',
    recordedAt: Date.UTC(2026, 0, 2, 10, 0),
    fileName: 'never-packaged.zip',
  };
  // A recording folder without a list entry: status unknown.
  const UNLISTED = 'recording-older';

  const sheet = (page) => page.locator('#unfinished-sheet');
  const dialog = (page) => page.locator('#unfinished-dialog');
  const card = (page, name) =>
    sheet(page).locator('article.card', { hasText: name });

  test.beforeEach(async ({ page }) => {
    await fakeWebXRSupport(page);
    await page.goto('/');
    await waitForTestHooks(page);
    // The list and the recording folders, as a Stop that never reached a
    // complete zip left them, plus a folder of an older version.
    await page.evaluate(
      async ({ entry, unlisted }) => {
        const root = await navigator.storage.getDirectory();
        const app = await root.getDirectoryHandle('gps-plus-slam', {
          create: true,
        });
        const put = async (dir, name, data) => {
          const w = await (
            await dir.getFileHandle(name, { create: true })
          ).createWritable();
          await w.write(JSON.stringify(data));
          await w.close();
        };
        await put(app, 'pending-exports.json', {
          version: 1,
          entries: [entry],
        });
        const scenario = await (
          await app.getDirectoryHandle('scenarios', { create: true })
        ).getDirectoryHandle(entry.scenarioName, { create: true });
        for (const name of [entry.sessionName, unlisted]) {
          const session = await scenario.getDirectoryHandle(name, {
            create: true,
          });
          await put(session, 'session.json', { version: 1, contextTag: 'e2e' });
        }
        const refPoints = await scenario.getDirectoryHandle('refPoints', {
          create: true,
        });
        await put(refPoints, 'rp-1.json', {
          id: 'rp-1',
          observations: [{ sessionId: entry.sessionName, t: 1 }],
        });
      },
      { entry: ENTRY, unlisted: UNLISTED }
    );
    await page.reload();
    await waitForTestHooks(page);
  });

  // Why this test matters: this is the safety net against a lost recording.
  // The sheet must block Enter AR, a closed dialog must leave the zip as it
  // was and keep the card, and a loss must need the tick and survive a
  // reload.
  test('blocks Enter AR, keeps the zip unchanged on a cancel, and accepts a loss only after the tick @pr', async ({
    page,
  }) => {
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).locator('h1')).toHaveText(
      '2 zips on your phone are incomplete'
    );
    await expect(card(page, ENTRY.fileName)).toBeVisible();
    await expect(card(page, UNLISTED)).toContainText('Status unknown');
    await expect(card(page, ENTRY.fileName)).toContainText(
      'in the browser copy'
    );
    await expect(page.locator('#btn-enter-ar')).toBeDisabled();
    await expect(page.locator('#enter-ar-hint')).toHaveText(
      'Decide about the incomplete zips first'
    );

    // The sheet fits a phone: no sideways scroll.
    const overflow = await sheet(page).evaluate(
      (el) => el.scrollWidth - el.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // A save dialog closed without a file: nothing written, card stays.
    await page.evaluate(() => {
      window.showSaveFilePicker = () =>
        Promise.reject(new DOMException('closed', 'AbortError'));
    });
    await card(page, ENTRY.fileName)
      .getByRole('button', { name: /Save a new complete file/ })
      .click();
    await expect(card(page, ENTRY.fileName)).toContainText(
      'The zip on your phone is unchanged, no worse than before.'
    );
    await expect(
      card(page, ENTRY.fileName).getByRole('button', {
        name: 'Try again: pick the zip',
      })
    ).toBeEnabled();

    // The loss needs the tick; Escape backs out and the sheet stays.
    await card(page, UNLISTED)
      .getByRole('button', { name: 'Accept loss' })
      .click();
    const confirm = dialog(page).getByRole('button', {
      name: 'Delete and accept the loss',
    });
    await expect(confirm).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(sheet(page)).toBeVisible();
    await card(page, UNLISTED)
      .getByRole('button', { name: 'Accept loss' })
      .click();
    await dialog(page).getByRole('checkbox').check();
    await confirm.click();
    await expect(card(page, UNLISTED)).toContainText('Loss accepted');
    await expect(sheet(page).locator('h1')).toHaveText(
      '1 zip on your phone is incomplete'
    );

    // After a reload only the undecided recording is left, still blocking.
    await page.reload();
    await waitForTestHooks(page);
    await expect(card(page, ENTRY.fileName)).toBeVisible();
    await expect(sheet(page).locator('article.card')).toHaveCount(1);
    await expect(page.locator('#btn-enter-ar')).toBeDisabled();
  });

  // Why this test matters: the success path on a real page: the recording
  // is written into a new file with its reference points, the size read
  // back proves it, the browser copy is deleted, and once every card is
  // decided the sheet lets the user on to setup.
  test('saves a complete zip as a new file and unblocks once all are decided', async ({
    page,
  }) => {
    await page.evaluate(() => {
      window.showSaveFilePicker = async ({ suggestedName }) => {
        const root = await navigator.storage.getDirectory();
        return root.getFileHandle(`out-${suggestedName}`, { create: true });
      };
    });
    await card(page, ENTRY.fileName)
      .getByRole('button', { name: /Save a new complete file/ })
      .click();
    await expect(card(page, ENTRY.fileName)).toContainText(
      `Complete zip saved as out-${ENTRY.fileName}.`
    );
    const names = await page.evaluate(async (fileName) => {
      const root = await navigator.storage.getDirectory();
      const file = await (await root.getFileHandle(fileName)).getFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      // The central directory's file names, read without a zip library.
      const text = new TextDecoder('latin1').decode(bytes);
      return ['session.json', 'refPoints/rp-1.json'].filter((n) =>
        text.includes(n)
      );
    }, `out-${ENTRY.fileName}`);
    expect(names).toEqual(['session.json', 'refPoints/rp-1.json']);

    // The one card left: its loss, from the foot.
    await sheet(page)
      .getByRole('button', { name: 'Accept loss for it…' })
      .click();
    await dialog(page).getByRole('checkbox').check();
    await dialog(page)
      .getByRole('button', { name: 'Delete and accept the loss' })
      .click();
    await expect(sheet(page).locator('h1')).toHaveText(
      'No incomplete zips left'
    );
    await sheet(page)
      .getByRole('button', { name: 'Continue to setup' })
      .click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('#enter-ar-hint')).not.toHaveText(
      'Decide about the incomplete zips first'
    );
  });
});
