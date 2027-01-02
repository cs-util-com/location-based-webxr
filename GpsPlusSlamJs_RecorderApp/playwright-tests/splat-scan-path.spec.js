// @ts-check
/**
 * The whole way of a scan: recorded in the recorder, handed over by
 * "Create splat", made into a splat, reloaded, saved. The recorder and the splat
 * page are the real ones on one origin, as on the site; the walk is a
 * simulated recording and the trainer a stand-in, because there is no graphics
 * card here to train on.
 *
 * Why this test matters: the two pages share nothing but the browser's
 * storage, and each has only been tested against its own idea of what lies
 * there. Only this way shows that the page finds and opens what the recorder
 * wrote, starts with no tap, starts no second time after a reload, and leaves
 * nothing behind once the splat is saved. Back from there must lead to where
 * the scan began: in the recorder a person would stand before an ended scan.
 */
import { fileURLToPath } from 'node:url';

import { createServer } from 'vite';

import {
  fakeWorker,
  makeSplat,
  tap,
} from '../../GpsPlusSlamJs_TourViewer/playwright-tests/splat-run.js';
import { expect, test } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/** @type {import("vite").ViteDevServer[]} */
const servers = [];
let splatAt = '';
let recorderAt = '';

/** Serves an app of this repository, and says where.
 *  @param {string} config @param {import("vite").InlineConfig} [more] */
async function serve(config, more = {}) {
  const server = await createServer({
    configFile: fileURLToPath(new URL(config, import.meta.url)),
    logLevel: 'error',
    // One page asks through the other's address, which carries no live updates.
    server: { host: '127.0.0.1', port: 5199, strictPort: false, hmr: false },
    ...more,
  });
  servers.push(server);
  await server.listen();
  const at = server.httpServer?.address();
  if (!at || typeof at !== 'object') throw new Error('no server');
  return `http://127.0.0.1:${at.port}`;
}

test.beforeAll(async () => {
  splatAt = await serve('../../GpsPlusSlamJs_TourViewer/vite.config.ts', {
    root: fileURLToPath(
      new URL('../../GpsPlusSlamJs_TourViewer', import.meta.url)
    ),
    // Only this page is looked through for packages: others need parts of the
    // repository that are not built here. One found later reloads the page.
    optimizeDeps: { entries: ['splat/index.html'] },
    cacheDir: 'node_modules/.vite-splat-scan-path',
  });
  recorderAt = await serve('../config/vite.config.ts', {
    base: '/recorder/',
    // The suite's own server works in the usual one at the same time.
    cacheDir: 'node_modules/.vite-splat-scan-path',
  });
});

test.afterAll(() => Promise.all(servers.map((server) => server.close())));

/** @param {import("@playwright/test").Page} page @param {string} name */
const ref = (page, name) => page.locator(`[data-ref="${name}"]`);

/** The files a folder of the browser's storage holds.
 *  @param {import("@playwright/test").Page} page @param {string} folder */
const stored = (page, folder) =>
  page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const drafts = await root.getDirectoryHandle('drafts', { create: true });
    const dir = await drafts.getDirectoryHandle(name, { create: true });
    const names = [];
    // @ts-ignore - the DOM types lack the directory's iterator here.
    for await (const key of dir.keys()) names.push(key);
    return names.sort();
  }, folder);

test('a scan goes on to its splat by itself, once, and leaves nothing behind @pr', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await context.route(
    (url) => !['localhost', '127.0.0.1'].includes(url.hostname),
    (route) => route.abort()
  );
  // One origin for both pages, as on the site.
  await context.route('**/recorder/**', async (route) => {
    const { pathname, search } = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({ url: recorderAt + pathname + search }),
    });
  });
  await fakeWebXRSupport(page);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: { requestAdapter: async () => ({ info: { vendor: 'nvidia' } }) },
    });
    // The files a person chooses: real ones, in the browser's own storage.
    /** @type {any} */ (window).showSaveFilePicker = async (
      /** @type {{ suggestedName?: string }} */ { suggestedName = 'scan.zip' }
    ) =>
      (await navigator.storage.getDirectory()).getFileHandle(suggestedName, {
        create: true,
      });
  });
  let ply = '';
  await context.route('**/live-trainer.worker.ts*', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: fakeWorker(ply) })
  );
  // Told apart from the page that Create splat leads to, which has the same path.
  const began = `${splatAt}/splat/?from=start`;
  await page.goto(began);
  ply = await makeSplat(page);

  const storageOpen = page.waitForEvent('console', {
    predicate: (m) => m.text().includes('[Recorder] OPFS storage initialized'),
    timeout: 60_000,
  });
  await page.goto(`${splatAt}/recorder/?for=splat`);
  await storageOpen;
  await waitForTestHooks(page);
  await page.evaluate(() =>
    /** @type {any} */ (window).testHooks.recordWalkWithoutAr(8)
  );
  const onward = page.getByRole('button', { name: 'Create splat' });
  await expect(onward).toBeEnabled();
  const copy = await stored(page, 'splat-handover');
  const id = copy[0].split('.')[0];
  expect(copy).toEqual([`${id}.json.blob`, `${id}.zip.blob`]);

  await onward.click();
  await expect(page).toHaveURL(`${splatAt}/splat/?scan=${id}`);
  // Nothing is tapped here: the scan starts by itself.
  const log = () =>
    page.evaluate(() => localStorage.getItem('splat-live.run-log'));
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible({
    timeout: 60_000,
  });
  await expect.poll(log).toContain('stored the splat of step 500');
  expect(await log()).toMatch(/given .{0,3}\{.{0,4}photos.{0,4}:8/);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(log).toContain('stored the splat of step 3000');
  // The recording stays until its splat is saved.
  expect(await stored(page, 'splat-handover')).toHaveLength(2);

  await page.reload();
  await expect(ref(page, 'words')).toHaveText('Your splat is still here');
  expect(await stored(page, 'splat-handover')).toHaveLength(2);
  await tap(page, 'Go on');
  await expect(ref(page, 'words')).toHaveText('Your splat is ready', {
    timeout: 30_000,
  });
  await tap(page, 'Save');
  await expect(ref(page, 'words')).toHaveText('Saved', { timeout: 30_000 });
  await expect.poll(() => stored(page, 'splat-handover')).toEqual([]);
  await expect.poll(() => stored(page, 'splat-live')).toEqual([]);

  // Both files the person chose are still there.
  const files = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const sizes = [];
    // @ts-ignore - the DOM types lack the directory's iterator here.
    for await (const [name, handle] of root.entries())
      if (name.endsWith('.zip')) sizes.push((await handle.getFile()).size);
    return sizes;
  });
  expect(files).toHaveLength(2);
  expect(Math.min(...files)).toBeGreaterThan(0);

  await page.goBack();
  await expect(page).toHaveURL(began);
});
