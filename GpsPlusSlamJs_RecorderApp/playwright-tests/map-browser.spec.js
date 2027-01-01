import { test, expect } from './e2e-test.js';
import {
  fakeWebXRSupport,
  setPermissions,
  startScreen,
  waitForStartScreen,
} from './test-helpers.js';

/**
 * The map of the older recordings, on their page, with fixture recordings
 * (GPS ways reduced to map cells), so no real folder is needed.
 *
 * Why these tests matter: the map is a Leaflet component. Whether its tiles
 * can be tapped, and what lies over what, shows only in a real browser.
 */

// Two tours in the same area; one shares a point so they can co-occur on a tile.
const FIXTURE = [
  {
    filename: 'Paris-session-2026-03-01_09-00-00utc.zip',
    scenario: 'Paris',
    path: [
      { lat: 50.7495, lng: 6.4793 },
      { lat: 50.7475, lng: 6.4812 },
    ],
  },
  {
    filename: 'Tokyo-session-2026-03-02_09-00-00utc.zip',
    scenario: 'Tokyo',
    path: [
      { lat: 50.7475, lng: 6.4812 },
      { lat: 50.7451, lng: 6.4804 },
    ],
  },
];

const list = (page) => page.locator('[data-filename]');
const map = (page) => page.getByTestId('recordings-map');
const go = (page) => page.getByTestId('older-go');

async function openOlder(page) {
  await page.goto('/');
  await waitForStartScreen(page);
  await page.locator('[data-row="older"] button').click();
  await expect(page.locator('#start-older')).toBeVisible();
}

for (const phone of [false, true]) {
  test(`${phone ? 'a phone with AR' : 'a computer'}: the list, the map, search, a place, playback and the way back @pr`, async ({
    page,
  }) => {
    if (phone) {
      await page.setViewportSize({ width: 412, height: 915 });
      await fakeWebXRSupport(page);
    }
    await openOlder(page);
    if (phone) await setPermissions(page);
    await page.evaluate(
      (tours) => window.testHooks.listRecordings(tours),
      FIXTURE
    );

    await test.step('the map and all recordings, the newest chosen', async () => {
      await expect(map(page)).toHaveClass(/leaflet-container/);
      await expect(map(page)).toBeInViewport();
      const box = await map(page).boundingBox();
      expect(box.height).toBeGreaterThan(100);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
      await expect(list(page)).toHaveCount(2);
      await expect(go(page)).toBeInViewport();
      await expect(go(page)).toHaveText(/^Replay Jan \d, 2026/);
    });

    await test.step('the search filters, case-insensitive', async () => {
      const search = page.getByTestId('older-find');
      await search.fill('paris');
      await expect(list(page)).toHaveCount(1);
      await expect(list(page)).toHaveAttribute('data-filename', /^Paris/);
      await search.fill('');
      await expect(list(page)).toHaveCount(2);
    });

    await test.step('a tapped place narrows the list, and tapped again shows all', async () => {
      // A place that only one of the two crosses.
      const single = page
        .locator('.start-map-count')
        .filter({ hasText: /^1$/ })
        .first();
      const { x, y, width, height } = await single.boundingBox();
      await page.mouse.click(x + width / 2, y + height / 2);
      await expect(list(page)).toHaveCount(1);
      await page.mouse.click(x + width / 2, y + height / 2);
      await expect(list(page)).toHaveCount(2);
    });

    await test.step('a chosen recording is the one that is replayed', async () => {
      const problems = [];
      page.on('pageerror', (error) => problems.push(error.message));
      await list(page).nth(1).click();
      await expect(list(page).nth(1)).toHaveAttribute('aria-checked', 'true');
      // The fixture has no file, so the replay is refused in words.
      await go(page).click();
      await expect(page.locator('#start-older')).toContainText(
        'This recording is no longer there'
      );
      expect(problems).toEqual([]);
    });

    await test.step('Back leads to the list', async () => {
      await page.keyboard.press('Escape');
      await expect(page.locator('#start-older')).toBeHidden();
      await expect(page.locator('[data-row="older"]')).toContainText(
        '2 recordings'
      );
    });
  });
}

// Why: the first read of a folder with old zips takes long. What is read so
// far has to be usable at once, with the count beside it.
test('recordings and places stream in while the folder is read @pr', async ({
  page,
}) => {
  await openOlder(page);
  const older = page.locator('#start-older');
  await startScreen(page, 'folderReading', 'Walks');
  await startScreen(page, 'recordingsCounted', 2);
  await expect(older).toContainText('Read 0 of 2 recordings');
  await expect(list(page)).toHaveCount(0);

  const read = (id) =>
    startScreen(page, 'recordingRead', {
      id,
      filename: FIXTURE[id].filename,
      recordedAt: Date.UTC(2026, 2, 1 + id),
      scenario: FIXTURE[id].scenario,
      cells: [['8b1fa1849a6bfff'], ['8b1fa1849a69fff']][id],
      lacksMapData: false,
    });
  await read(0);
  await expect(list(page)).toHaveCount(1);
  await expect(older).toContainText('Read 1 of 2 recordings');
  await expect(page.locator('.start-map-count')).toHaveCount(1);
  await read(1);
  await startScreen(page, 'folderRead');
  await expect(list(page)).toHaveCount(2);
  await expect(older).toContainText('2 recordings, 2 scenarios');
  await expect(older).not.toContainText('Read 1 of');
});

// Why: writing map data changes a person's zips, so it is offered and never
// done unasked, and a refused right leaves another try.
test('map data for older zips: offered, running, refused with another try, done @pr', async ({
  page,
}) => {
  await openOlder(page);
  await page.evaluate(
    (tours) => window.testHooks.listRecordings(tours),
    FIXTURE.map((tour) => ({ ...tour, lacksMapData: true }))
  );
  const box = page.getByTestId('older-map-data');
  await expect(box).toContainText('into 2 older zips');
  await expect(box.getByRole('button')).toBeEnabled();
  await startScreen(page, 'mapDataMoved', { kind: 'running' });
  await expect(box).toContainText('Writing map data');
  await expect(box.getByRole('button')).toHaveCount(0);
  await startScreen(page, 'mapDataMoved', { kind: 'refused' });
  await expect(box).toContainText('Write access denied');
  await expect(box.getByRole('button')).toBeEnabled();
  await startScreen(page, 'mapDataMoved', {
    kind: 'done',
    written: 2,
    failed: 0,
  });
  await expect(box).toContainText('Map data written');
  await expect(box.getByRole('button')).toHaveCount(0);
});
