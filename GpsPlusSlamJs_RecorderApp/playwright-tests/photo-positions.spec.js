import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BlobReader,
  Uint8ArrayWriter,
  ZipReader,
  configure,
} from '@zip.js/zip.js';

import { test as base, expect } from './e2e-test.js';
import {
  fakeWebXRSupport,
  openIncomplete,
  waitForTestHooks,
} from './test-helpers.js';

/**
 * The exact photo positions, added to the zip of a finished recording.
 *
 * Why this test matters: the second write goes into the only file that holds
 * the recording. Only a real browser has the copy it writes into and swaps in
 * at the end, and only a page that really dies shows what is left then. The
 * calculation itself is not the point, so a stand-in answers in its place, when
 * the test says so.
 */

configure({ useWebWorkers: false });

/**
 * A browser with a profile on the disk, as on a phone. The private context a
 * test gets by default ends the whole browser (Chromium 150 and later) when a
 * page reads a kept handle of a file in the browser's own storage, and the
 * recorder keeps the handle of the zip.
 */
const test = base.extend({
  context: async ({ playwright, launchOptions, baseURL }, use) => {
    // Not in the test's output folder: its long path plus the browser's own
    // names pass the 260 characters Windows allows, and writes then fail.
    const profile = await mkdtemp(join(tmpdir(), 'recorder-e2e-'));
    const context = await playwright.chromium.launchPersistentContext(profile, {
      ...launchOptions,
      baseURL,
    });
    await use(context);
    await context.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  },
});

const PHONE = { width: 360, height: 780 };
const ZIP = 'walk.zip';
const ADDED = 'photo-positions/1.json';
/** Two pieces of the walk. */
const PHOTOS = 90;

/** Waits for a word from the test, then moves every photo by 10 cm. */
const STAND_IN = `
const channel = new BroadcastChannel('stand-in');
self.onmessage = ({ data }) => {
  channel.onmessage = () => {
    self.postMessage({
      type: 'done',
      photos: data.photos.map((p) => ({
        index: p.index,
        position: [p.position[0] + 0.1, p.position[1], p.position[2]],
        rotation: [...p.rotation],
        heldOut: p.heldOut === true,
        carried: false,
      })),
      lens: { fx: 40, fy: 40, cx: 31.5, cy: 23.5, k: 0, k2: 0 },
      report: {},
    });
  };
  channel.postMessage('waiting');
};
`;

const line = (page) => page.locator('#summary-positions');
const lineText = (page) => page.locator('#summary-positions-text');
const share = (page) => page.locator('#btn-share-session');
const newRecording = (page) => page.locator('#btn-new-recording');

async function open(context, address) {
  const page = await context.newPage();
  await page.setViewportSize(PHONE);
  await fakeWebXRSupport(page);
  await page.addInitScript((name) => {
    window.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle(name, {
        create: true,
      });
    // How many pieces wait for the stand-in's answer, and the way to give it.
    const channel = new BroadcastChannel('stand-in');
    window.piecesAsked = 0;
    channel.onmessage = () => {
      window.piecesAsked += 1;
    };
    window.answerPiece = () => channel.postMessage('go');
  }, ZIP);
  // A new profile takes about a second to open its storage, and a recording
  // cannot start before that.
  const storageOpen = page.waitForEvent('console', (message) =>
    message.text().includes('[Recorder] OPFS storage initialized')
  );
  await page.goto(address);
  await waitForTestHooks(page);
  await storageOpen;
  return page;
}

/** Records and stops; resolves once the zip of Stop is in the chosen file. */
async function record(page) {
  await page.evaluate((n) => window.testHooks.recordWalkWithoutAr(n), PHOTOS);
  await expect(share(page)).toHaveText(/Share Session/, { timeout: 20_000 });
}

const pieceAsked = (page, n) =>
  page.waitForFunction((count) => window.piecesAsked === count, n);

/** The bytes of the chosen file, or of `file` beside it. */
async function fileBytes(page, file = ZIP) {
  const text = await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle(name)).getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(out);
  }, file);
  return Buffer.from(text, 'base64');
}

/** Each entry of the zip with its bytes. */
async function entriesOf(bytes) {
  const reader = new ZipReader(new BlobReader(new Blob([bytes])));
  const out = new Map();
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    const data = await entry.getData(new Uint8ArrayWriter());
    out.set(entry.filename, Buffer.from(data));
  }
  await reader.close();
  return out;
}

/** What the browser itself still holds of recordings: their folders, and the
 *  files beside them. */
const browserLeftovers = (page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const app = await root.getDirectoryHandle('gps-plus-slam');
    const scenarios = await app.getDirectoryHandle('scenarios');
    const names = [];
    for await (const scenario of scenarios.values()) {
      for await (const name of scenario.keys()) {
        if (name.startsWith('recording-')) names.push(name);
      }
    }
    return names;
  });

/** How many recordings the browser itself still holds. */
const browserCopies = async (page) =>
  (await browserLeftovers(page)).filter((name) => !name.endsWith('.zip-only'))
    .length;

/** Ends the page's process, as a phone does that needs the memory. */
async function kill(context, page) {
  const crashed = page.waitForEvent('crash');
  const devtools = await context.newCDPSession(page);
  devtools.send('Page.crash').catch(() => {});
  await crashed;
}

test.describe('exact photo positions after a recording', () => {
  let workers;

  test.beforeEach(async ({ context }) => {
    workers = [];
    await context.route(/photo-poses\.worker/, (route) => {
      workers.push(route.request().url());
      return route.fulfill({
        contentType: 'text/javascript',
        body: STAND_IN,
      });
    });
  });

  test('adds them to the zip and leaves every entry of the recording as it was @pr', async ({
    context,
  }) => {
    const page = await open(context, '/?positions=exact');
    await record(page);
    await pieceAsked(page, 1);
    await expect(lineText(page)).toHaveText(
      'Improving photo positions, piece 1 of 2'
    );
    // Everything can be tapped meanwhile.
    await expect(share(page)).toBeEnabled();
    await expect(newRecording(page)).toBeEnabled();
    const before = await entriesOf(await fileBytes(page));
    expect(await browserCopies(page)).toBe(1);

    await page.evaluate(() => window.answerPiece());
    await pieceAsked(page, 2);
    await expect(lineText(page)).toHaveText(/piece 2 of 2/);
    await page.evaluate(() => window.answerPiece());
    await expect(lineText(page)).toHaveText('Photo positions improved');

    const after = await entriesOf(await fileBytes(page));
    expect(before.size).toBeGreaterThan(3 * PHOTOS);
    expect([...after.keys()]).toEqual([...before.keys(), ADDED]);
    for (const [name, bytes] of before) {
      expect(after.get(name).equals(bytes), name).toBe(true);
    }
    const added = JSON.parse(after.get(ADDED).toString());
    expect(added.pieces).toHaveLength(2);
    expect(added.pieces[0].photos[1].position[0]).toBeCloseTo(1.7);
    // Only now the browser lets its own copy go.
    await expect.poll(() => browserCopies(page)).toBe(0);
    await expect(newRecording(page)).toBeEnabled();
  });

  test('a page that dies in the calculation leaves the zip whole and the recording offered', async ({
    context,
  }) => {
    const page = await open(context, '/?positions=exact');
    await record(page);
    await pieceAsked(page, 1);
    const before = await fileBytes(page);
    await kill(context, page);

    const next = await open(context, '/?positions=exact');
    expect((await fileBytes(next)).equals(before)).toBe(true);
    expect(await browserCopies(next)).toBe(1);
    await openIncomplete(next);
    await expect(next.locator('#unfinished-sheet')).toContainText(ZIP);
  });

  test('a page that is left in the calculation leaves the zip whole', async ({
    context,
  }) => {
    const page = await open(context, '/?positions=exact');
    await record(page);
    await pieceAsked(page, 1);
    const before = await fileBytes(page);
    await page.goto('about:blank');

    const next = await open(context, '/?positions=exact');
    expect((await fileBytes(next)).equals(before)).toBe(true);
  });

  // Why: the setup screen asks about every recording the browser still holds,
  // and lets nobody record before the answer. This one is safe in its zip.
  test('a new recording can begin during the calculation, and nothing asks about the last one @pr', async ({
    context,
  }) => {
    const page = await open(context, '/?positions=exact');
    await record(page);
    await pieceAsked(page, 1);
    const before = await fileBytes(page);
    // Hold the release up, as a slow phone does.
    await page.evaluate(() => {
      const real = FileSystemDirectoryHandle.prototype.removeEntry;
      FileSystemDirectoryHandle.prototype.removeEntry = async function (...a) {
        await new Promise((done) => setTimeout(done, 300));
        return real.apply(this, a);
      };
    });
    await newRecording(page).click();
    await expect(page.locator('#setup-modal')).toBeVisible();
    await expect(page.locator('#start-go')).toHaveText('Allow access');
    await expect(page.locator('[data-row="unfinished"]')).toBeHidden();
    await expect(page.locator('#unfinished-sheet')).toBeHidden();
    expect(await browserCopies(page)).toBe(0);
    expect((await fileBytes(page)).equals(before)).toBe(true);
  });

  test('a page that dies in the write leaves the zip whole and the recording offered @pr', async ({
    context,
  }) => {
    const page = await open(context, '/?positions=exact');
    await record(page);
    await pieceAsked(page, 1);
    const before = await fileBytes(page);
    // The next write into the chosen file stops half way.
    await page.evaluate((name) => {
      const real = FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable = async function (options) {
        const writable = await real.call(this, options);
        if (this.name !== name) return writable;
        const write = writable.write.bind(writable);
        writable.write = async (data) => {
          await write(data);
          window.halfWritten = true;
          return new Promise(() => {});
        };
        return writable;
      };
    }, ZIP);
    await page.evaluate(() => window.answerPiece());
    await pieceAsked(page, 2);
    await page.locator('#btn-skip-positions').click();
    await page.waitForFunction(() => window.halfWritten === true);

    // Nobody can start a recording or share beside the write, and each
    // button says why.
    for (const waiting of [share(page), newRecording(page)]) {
      await expect(waiting).toHaveText('Saving, a moment');
      await expect(waiting).toBeDisabled();
    }
    await expect(lineText(page)).toHaveText('Saving, a moment');
    await kill(context, page);

    const next = await open(context, '/?positions=exact');
    expect((await fileBytes(next)).equals(before)).toBe(true);
    expect(await browserCopies(next)).toBe(1);
    await openIncomplete(next);
    await expect(next.locator('#unfinished-sheet')).toContainText(ZIP);
  });

  // Why: the next start knows only that the browser still holds the recording.
  // It has to find the longer zip complete, and may free its copy only then.
  test('a page that dies right after the write is settled at the next start by looking at the zip', async ({
    context,
  }) => {
    const page = await open(context, '/?positions=exact');
    await record(page);
    await pieceAsked(page, 1);
    const before = await entriesOf(await fileBytes(page));
    // The write ends, and the page never hears of it.
    await page.evaluate((name) => {
      const real = FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable = async function (options) {
        const writable = await real.call(this, options);
        if (this.name !== name) return writable;
        const close = writable.close.bind(writable);
        writable.close = async () => {
          await close();
          window.written = true;
          return new Promise(() => {});
        };
        return writable;
      };
    }, ZIP);
    await page.evaluate(() => window.answerPiece());
    await pieceAsked(page, 2);
    await page.locator('#btn-skip-positions').click();
    await page.waitForFunction(() => window.written === true);
    await kill(context, page);

    const next = await open(context, '/?positions=exact');
    const after = await entriesOf(await fileBytes(next));
    expect([...after.keys()]).toEqual([...before.keys(), ADDED]);
    const sheet = next.locator('#unfinished-sheet');
    await openIncomplete(next);
    await expect(sheet).toContainText(ZIP);
    expect(await browserCopies(next)).toBe(1);
    await next.evaluate((name) => {
      window.showOpenFilePicker = async () => [
        await (await navigator.storage.getDirectory()).getFileHandle(name),
      ];
    }, ZIP);
    await sheet.getByRole('button', { name: /Pick zip files/ }).click();
    await expect.poll(() => browserCopies(next)).toBe(0);
    expect((await entriesOf(await fileBytes(next))).size).toBe(after.size);
  });

  // Why: on Android the browser puts a written file in place by copying it over
  // the old one, so a page that dies then leaves half of a zip, or an empty
  // file. The recording has to come back whole from the browser: what the
  // recording's folder holds, and what only the zip had.
  for (const [what, part] of [
    ['half of the zip', 0.5],
    ['an empty file', 0],
  ]) {
    test(`a page that dies while the write is put in place leaves ${what}, and the recording comes back whole`, async ({
      context,
    }) => {
      const page = await open(context, '/?positions=exact');
      await record(page);
      await pieceAsked(page, 1);
      const before = await entriesOf(await fileBytes(page));
      // Only the zip has these.
      expect([...before.keys()]).toEqual(
        expect.arrayContaining(['diagnostics/logs.txt'])
      );
      await page.evaluate(
        ({ name, part }) => {
          const real = FileSystemFileHandle.prototype.createWritable;
          FileSystemFileHandle.prototype.createWritable = async function (
            options
          ) {
            const writable = await real.call(this, options);
            if (this.name !== name) return writable;
            writable.close = async () => {
              await writable.abort();
              const old = await this.getFile();
              const left = await old
                .slice(0, Math.floor(old.size * part))
                .arrayBuffer();
              const over = await real.call(this);
              await over.write(left);
              await over.close();
              window.brokenOff = true;
              return new Promise(() => {});
            };
            return writable;
          };
        },
        { name: ZIP, part }
      );
      await page.evaluate(() => window.answerPiece());
      await pieceAsked(page, 2);
      await page.locator('#btn-skip-positions').click();
      await page.waitForFunction(() => window.brokenOff === true);
      await kill(context, page);

      const next = await open(context, '/?positions=exact');
      await expect(entriesOf(await fileBytes(next))).rejects.toThrow();
      const sheet = next.locator('#unfinished-sheet');
      await openIncomplete(next);
      await expect(sheet).toContainText(ZIP);
      const NEW = 'walk-again.zip';
      await next.evaluate((name) => {
        window.showSaveFilePicker = async () =>
          (await navigator.storage.getDirectory()).getFileHandle(name, {
            create: true,
          });
      }, NEW);
      await sheet.getByRole('button', { name: /new complete file/ }).click();
      // Writing and reading back every entry takes seconds on a busy machine.
      await expect(sheet).toContainText('Browser copy deleted', {
        timeout: 20_000,
      });

      const after = await entriesOf(await fileBytes(next, NEW));
      expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
      for (const [name, bytes] of before) {
        expect(after.get(name).equals(bytes), name).toBe(true);
      }
      // Nothing of the recording stays in the browser.
      expect(await browserLeftovers(next)).toEqual([]);
    });
  }

  // Why: an ordinary visit must not get any of it.
  test('without the key nothing is calculated and the browser copy goes at once', async ({
    context,
  }) => {
    const page = await open(context, '/');
    await record(page);
    await expect.poll(() => browserCopies(page)).toBe(0);
    await expect(line(page)).toBeHidden();
    expect(workers).toEqual([]);
    expect((await entriesOf(await fileBytes(page))).has(ADDED)).toBe(false);
  });
});
