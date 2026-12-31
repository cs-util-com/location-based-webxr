import { test, expect } from './e2e-test.js';
import {
  fakeWebXRSupport,
  openIncomplete,
  waitForTestHooks,
} from './test-helpers.js';

/**
 * Background packaging, and the start screen's page of incomplete zips.
 *
 * Why this test matters: Stop shows the summary at once and builds the zip
 * after it, and a recording whose zip is not known to be complete blocks the
 * next one until it is completed or its loss accepted. Unit tests pin the
 * slices, the actions and the views one by one; only a real page shows that
 * the store reaches the buttons, that the list survives a reload, and that
 * the next recording really waits.
 *
 * Only the sheet's cancel and loss path is in the per-PR tier: it is the
 * safety net against a lost recording. The summary tests, the sheet's
 * success path, the chain from a failed final save to the blocked next
 * start, and the sheet's phone layout run on the full set.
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

test.describe('start screen: incomplete zips', () => {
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
  const unsafe = (page) => page.locator('[data-row="unfinished"]');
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

  /** Nothing but the incomplete recordings can be reached from the start. */
  async function expectHeld(page) {
    await expect(page.locator('#start-hint')).toHaveText(
      'A new recording can start once each one has a decision.'
    );
    await expect(unsafe(page)).toBeVisible();
    await expect(unsafe(page)).toContainText('not safe yet');
    await expect(page.locator('#start-go')).toHaveText(/^Look at/);
  }

  // Why this test matters: this is the safety net against a lost recording.
  // They must hold the next recording, a closed dialog must keep the card and
  // say the zip is unchanged, and a loss must need the tick and survive a
  // reload. A status-unknown folder is not counted as incomplete.
  test('blocks a new recording, keeps the card on a cancel, and accepts a loss only after the tick @pr', async ({
    page,
  }) => {
    await expectHeld(page);
    await openIncomplete(page);
    await expect(sheet(page).locator('h2#uz-title')).toHaveText(
      '1 zip on your phone is incomplete'
    );
    await expect(card(page, ENTRY.fileName)).toBeVisible();
    await expect(card(page, UNLISTED)).toContainText('Status unknown');
    await expect(sheet(page).locator('h2.group-title')).toHaveText([
      /^Zip incomplete/,
      /^Status unknown, maybe complete/,
    ]);
    await expect(card(page, ENTRY.fileName)).toContainText(
      'in the browser copy'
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
    await expect(sheet(page).locator('h2#uz-title')).toHaveText(
      '1 zip on your phone is incomplete'
    );
    await expect(sheet(page)).toContainText('1 of 2 decided');

    // After a reload only the undecided recording is left, still blocking.
    await page.reload();
    await waitForTestHooks(page);
    await expectHeld(page);
    await openIncomplete(page);
    await expect(card(page, ENTRY.fileName)).toBeVisible();
    await expect(sheet(page).locator('article.card')).toHaveCount(1);
  });

  // Why this test matters: the success path on a real page: the recording
  // is written into a new file with its reference points, the size read
  // back proves it, the browser copy is deleted, and once every card is
  // decided the sheet lets the user on to setup.
  test('saves a complete zip as a new file and unblocks once all are decided', async ({
    page,
  }) => {
    // The new file's suggested name, beside the old zip's.
    const newName = `out-${ENTRY.fileName.replace(/\.zip$/, '')}-complete.zip`;
    await page.evaluate(() => {
      window.showSaveFilePicker = async ({ suggestedName }) => {
        const root = await navigator.storage.getDirectory();
        return root.getFileHandle(`out-${suggestedName}`, { create: true });
      };
    });
    await openIncomplete(page);
    await card(page, ENTRY.fileName)
      .getByRole('button', { name: /Save a new complete file/ })
      .click();
    await expect(card(page, ENTRY.fileName)).toContainText(
      `Complete zip saved as ${newName}.`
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
    }, newName);
    expect(names).toEqual(['session.json', 'refPoints/rp-1.json']);

    // The one card left: its loss, from the foot.
    await sheet(page)
      .getByRole('button', { name: 'Accept loss…', exact: true })
      .click();
    await dialog(page).getByRole('checkbox').check();
    await dialog(page)
      .getByRole('button', { name: 'Delete and accept the loss' })
      .click();
    await expect(sheet(page).locator('h2#uz-title')).toHaveText(
      'No incomplete zips left'
    );
    await expect(sheet(page)).toBeVisible();
    await sheet(page).getByRole('button', { name: 'Continue' }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('#start-go')).toHaveText('Allow access');
    await expect(unsafe(page)).toBeHidden();
  });

  // Why this test matters: leaving a summary swaps in a fresh store, which
  // must load the list again (the seeded entry stands for the one a failed
  // Stop leaves; the unit tests of the stop path prove it stays) and keep
  // the next recording closed until the cards are decided.
  test('keeps a new recording closed after a summary whose final save failed', async ({
    page,
  }) => {
    await expectHeld(page);
    await page.evaluate(() => {
      window.testHooks.startRecordingWithoutAr();
      window.testHooks.stopRecordingWithoutAr([
        'The last writes could not be finished, so the end of the recording may be missing from the zip',
      ]);
      window.testHooks.packageRecordingWithoutAr();
      window.testHooks.finishPackagingWithoutAr(false);
    });
    await newRecording(page).click();
    // A failed zip asks before leaving.
    await page.getByRole('button', { name: 'Leave' }).click();
    await expectHeld(page);
    await openIncomplete(page);
    await expect(card(page, ENTRY.fileName)).toBeVisible();
  });

  // Why this test matters: the sheet is the first thing a user sees after
  // a lost save, on a phone. Its parts must stack without overlap, with
  // the same gap between the cards, every button inside the screen's
  // width, and the foot with "Complete all" in view without scrolling.
  test('lays the sheet out on a phone without overlap', async ({ page }) => {
    await openIncomplete(page);
    await expect(card(page, UNLISTED)).toBeVisible();
    // The sheet rises in; boxes read mid-animation would not line up.
    // Only the sheet's own, finite animations: the page and a busy card
    // run endless ones (spinners) that never finish.
    await sheet(page).evaluate((el) =>
      Promise.all(
        el
          .getAnimations({ subtree: true })
          .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
          .map((a) => a.finished)
      )
    );
    const box = async (locator) => {
      const b = await locator.boundingBox();
      if (b === null) throw new Error('not laid out');
      return b;
    };
    const head = await box(sheet(page).locator('.start-head'));
    const body = await box(sheet(page).locator('.body'));
    const foot = await box(sheet(page).locator('.foot'));
    expect(head.y + head.height).toBeLessThanOrEqual(body.y + 1);
    expect(body.y + body.height).toBeLessThanOrEqual(foot.y + 1);
    expect(foot.y + foot.height).toBeLessThanOrEqual(PHONE.height + 1);
    await expect(
      sheet(page).getByRole('button', { name: /Complete (all|the last)/ })
    ).toBeInViewport();

    const cards = sheet(page).locator('article.card');
    const first = await box(cards.nth(0));
    const second = await box(cards.nth(1));
    const gap = second.y - (first.y + first.height);
    // The second card sits under its own group title, so the gap holds it.
    expect(gap).toBeGreaterThanOrEqual(8);
    for (const b of [first, second]) {
      expect(b.x).toBeGreaterThanOrEqual(8);
      expect(b.x + b.width).toBeLessThanOrEqual(PHONE.width - 8);
    }

    // The two buttons of a card share a row and do not overlap.
    const row = card(page, ENTRY.fileName).locator('.actions button');
    const left = await box(row.nth(0));
    const right = await box(row.nth(1));
    expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    expect(right.x + right.width).toBeLessThanOrEqual(PHONE.width - 8);
  });
});
