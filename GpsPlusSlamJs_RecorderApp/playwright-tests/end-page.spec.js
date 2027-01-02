// @ts-check
import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

/**
 * The page after a recording, and the ways on from it.
 *
 * Why this test matters: the recording on this page may be the person's only
 * one. The 3D view draws into the same page and plays a recording of its own,
 * so only a real browser shows that the way there and back leads to the same
 * page with the same numbers, and that the next recording still starts after
 * it. And only a real layout shows that both ways on are in view without
 * scrolling.
 */

const SIZES = [
  { width: 320, height: 400 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
];

const show = (page) => page.locator('#btn-show-3d');
const splat = (page) => page.locator('#btn-create-splat');
const panel = (page) => page.locator('#session-summary-panel');

/** Opens the page on a phone with AR, whose save dialog picks a real file. */
async function open(page) {
  await fakeWebXRSupport(page);
  await page.addInitScript(() => {
    window.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle('walk.zip', {
        create: true,
      });
  });
  const storageOpen = page.waitForEvent('console', (message) =>
    message.text().includes('[Recorder] OPFS storage initialized')
  );
  await page.goto('/');
  await waitForTestHooks(page);
  await storageOpen;
}

/** What the splat page would find. */
const handedOver = (page) =>
  page.evaluate(async () => {
    let dir = await navigator.storage.getDirectory();
    for (const name of ['drafts', 'splat-handover']) {
      dir = await dir.getDirectoryHandle(name, { create: true });
    }
    const names = [];
    for await (const name of dir.keys()) names.push(name);
    return names.sort();
  });

test('shows the recording in 3D and comes back to the same page @pr', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page);
  await page.evaluate(() => window.testHooks.recordWalkWithoutAr(4));
  // The zip is proven in the chosen file: the 3D view is the next step.
  await expect(page.locator('#summary-main button')).toHaveText(
    'Show recording in 3D'
  );
  await expect(page.locator('#summary-zip-files')).toHaveText(/^\d+$/);
  const numbers = () =>
    page.locator('.end-facts, #summary-details dl').allTextContents();
  const before = await numbers();

  for (const back of ['button', 'browser']) {
    await test.step(`there, and back by the ${back}`, async () => {
      await show(page).click();
      await expect(page.locator('#replay-controls')).toBeVisible();
      await expect(panel(page)).toBeHidden();
      if (back === 'button') await page.locator('#btn-replay-back').click();
      else await page.goBack();
      await expect(panel(page)).toBeVisible();
      await expect(page.locator('#replay-controls')).toBeHidden();
      await expect(page.locator('#btn-replay-back')).toBeHidden();
      await expect(page.locator('#setup-modal')).toBeHidden();
      expect(await numbers()).toEqual(before);
      await expect(show(page)).toBeEnabled();
    });
  }

  await test.step('a new recording starts after it', async () => {
    await page.locator('#btn-new-recording').click();
    await expect(page.locator('#setup-modal')).toBeVisible();
    await expect(panel(page)).toBeHidden();
    await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
    await expect(page.locator('#btn-stop')).toBeVisible();
  });
});

// Why: the map's own layers lie in the same box. Under them the button that
// closes the full-size map cannot be seen, and the map covers the whole page.
test('shows the buttons of the map above its tiles', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.testHooks.recordWalkWithoutAr(4));
  await expect(show(page)).toBeEnabled();
  // A walk without AR has no path, and without a path there is no map.
  await page.evaluate(() => {
    const path = [
      { lat: 0.01, lng: 0.02 },
      { lat: 0.0102, lng: 0.0201 },
    ];
    window.testHooks.showSessionSummary({
      duration: { startTime: 0, endTime: 60_000 },
      gpsEventCount: 2,
      refPointCount: 0,
      imageCount: 0,
      depthSampleCount: 0,
      errors: [],
      qrAnchors: [],
      firstGps: path[0],
      lastGps: path[1],
      totalDistanceMeters: 25,
      rawGpsPath: path,
    });
  });
  const box = page.locator('#summary-map-container');
  const layer = (locator) =>
    locator.evaluate((element) => Number(getComputedStyle(element).zIndex));
  const tiles = await layer(box.locator('.leaflet-map-pane'));
  for (const [way, full] of [
    ['expand', true],
    ['collapse', false],
  ]) {
    const button = page.getByTestId(`btn-map-${way}`);
    await expect(button).toBeVisible();
    expect(await layer(button)).toBeGreaterThan(tiles);
    await button.click();
    await expect(box).toHaveClass(full ? /is-full/ : /^(?!.*is-full)/);
  }
});

// Why: the copy takes the room of a second zip, so it is only made when the
// person asks for the splat.
test('hands a normal recording to the splat page on the tap, not before', async ({
  page,
}) => {
  await open(page);
  await page.route('**/splat/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>splat page</h1>' })
  );
  await page.evaluate(() => window.testHooks.recordWalkWithoutAr(4));
  await expect(splat(page)).toBeEnabled();
  expect(await handedOver(page)).toEqual([]);
  await splat(page).click();
  await expect(page).toHaveURL(/\/splat\/\?scan=[\w-]+$/);
  const id = new URL(page.url()).searchParams.get('scan');
  expect(await handedOver(page)).toEqual([`${id}.json.blob`, `${id}.zip.blob`]);
});

test('keeps both ways on in view at every window size, with their reasons', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    window.testHooks.startRecordingWithoutAr();
    window.testHooks.stopRecordingWithoutAr(['Something was lost']);
    window.testHooks.packageRecordingWithoutAr();
  });
  await expect(show(page)).toContainText('Ready once the zip is packed');
  await expect(splat(page)).toContainText('It has no photos');
  for (const ready of [false, true]) {
    if (ready) {
      await page.evaluate(() =>
        window.testHooks.finishPackagingWithoutAr(true)
      );
      await expect(show(page)).toBeEnabled();
    }
    for (const size of SIZES) {
      await page.setViewportSize(size);
      const foot = await page.locator('.end-foot').boundingBox();
      for (const button of [show(page), splat(page)]) {
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = await button.boundingBox();
        if (!box || !foot) throw new Error('not laid out');
        const apart =
          box.y + box.height <= foot.y + 1 || box.x + box.width <= foot.x;
        expect(apart, `${size.width}x${size.height}`).toBe(true);
      }
      await expect(page.locator('#summary-main button')).toBeInViewport({
        ratio: 1,
      });
    }
  }
  await expect(page.locator('#summary-errors')).toBeVisible();
  await expect(page.locator('#summary-details dl')).toBeHidden();
});
