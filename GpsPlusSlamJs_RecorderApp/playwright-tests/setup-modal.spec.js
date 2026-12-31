import { test, expect } from './e2e-test.js';
import {
  fakeWebXRSupport,
  setPermissions,
  startScreen,
  waitForStartScreen,
} from './test-helpers.js';

/**
 * The start screen: one calm list, one main button, and pages for the rest.
 * One test per state of the screen, because every test pays a boot.
 *
 * Why this test matters: it is the first thing a person meets, and whether
 * the button is on the screen, a folded row is out of reach and a page covers
 * the list shows only in a real browser.
 */

const go = (page) => page.locator('#start-go');
const row = (page, key) => page.locator(`#start-rows [data-row="${key}"]`);

test.beforeEach(async ({ page }) => {
  // Fake WebXR so app stays in recording mode (Playwright has no WebXR)
  await fakeWebXRSupport(page);
  await page.goto('/');
  await waitForStartScreen(page);
});

test.describe('Start screen', () => {
  test('the first open: over the controls, permissions first, the quiet rows below @pr', async ({
    page,
  }) => {
    await test.step('it covers the main controls', async () => {
      await expect(page.locator('#setup-modal')).toBeVisible();
      await expect(page.locator('#btn-start')).toBeAttached();
      await expect(page.locator('#btn-map')).toBeAttached();
      const zIndex = await page
        .locator('#setup-modal')
        .evaluate((el) => window.getComputedStyle(el).zIndex);
      expect(parseInt(zIndex)).toBeGreaterThanOrEqual(50);
    });

    await test.step('title and status line', async () => {
      await expect(
        page.getByRole('heading', { name: 'Record a walk' })
      ).toBeVisible();
      await expect(page.locator('#status-text')).not.toHaveText('');
    });

    await test.step('what is asked comes first, then the file, then the rest', async () => {
      const tops = [];
      for (const key of [
        'ar',
        'camera',
        'place',
        'file',
        'older',
        'scenario',
        'settings',
      ]) {
        await expect(row(page, key)).toBeVisible();
        tops.push((await row(page, key).boundingBox()).y);
      }
      expect(tops).toEqual(tops.toSorted((a, b) => a - b));
    });

    await test.step('one main button, for the step that is due', async () => {
      await expect(go(page)).toHaveText('Allow access');
      await expect(go(page)).toBeEnabled();
      await setPermissions(page);
      await expect(go(page)).toHaveText('Choose where to save');
      // Settled needs fold into signs; a tap brings the rows back.
      await expect(row(page, 'camera')).toBeHidden();
      await expect(page.locator('#start-signs [role="img"]')).toHaveCount(3);
      await page.locator('#start-head-button').click();
      await expect(row(page, 'camera')).toBeVisible();
    });
  });

  // Why: people who come to look at older walks need no permission and no
  // place for a file, also on a phone that could record.
  test('older recordings open before anything is allowed: progress, what came of it, a failure @pr', async ({
    page,
  }) => {
    const older = page.locator('#start-older');
    await row(page, 'older').getByRole('button').click();
    await expect(older).toBeVisible();
    const open = page.getByTestId('older-go');
    await expect(open).toHaveText('Open recordings folder');

    await test.step('reading reference points shows how far it is, and stays readable after', async () => {
      await startScreen(page, 'folderReading', 'Walks');
      await expect(open).toBeDisabled();
      await expect(older).toContainText('Reading the folder');
      await startScreen(page, 'folderRead');
      await startScreen(page, 'pointsImportMoved', {
        kind: 'running',
        done: 1,
        total: 3,
      });
      await expect(older).toContainText(
        'Reading reference points, 1 of 3 recordings'
      );
      await startScreen(page, 'pointsImportMoved', {
        kind: 'done',
        points: 5,
        zips: 3,
      });
      await expect(older).toContainText(
        '5 reference points read from 3 recordings'
      );
    });

    await test.step('an empty folder, then one that cannot be read', async () => {
      await expect(older).toContainText('No recording in this folder');
      await startScreen(page, 'folderFailed', 'It is gone.');
      await expect(older).toContainText('It is gone.');
      await expect(open).toBeEnabled();
    });

    await test.step('a browser without a folder dialog says so and does not crash', async () => {
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.evaluate(() => {
        window.showDirectoryPicker = () =>
          Promise.reject(new Error('no folders here'));
      });
      await open.click();
      await expect(older).toContainText('no folders here');
      expect(pageErrors).toEqual([]);
    });
  });
});

test.describe('Scenario and notes', () => {
  const page_ = (page) => page.locator('#start-scenario');
  const use = (page) => page_(page).getByRole('button', { name: 'Use this' });

  // Why: the name decides where a recording is filed, and the notes go into
  // its zip. A name that is typed but not taken would file it elsewhere.
  test('an existing one hides the name field; a new one needs a name; both reach the row @pr', async ({
    page,
  }) => {
    await startScreen(page, 'scenariosFound', ['Existing Scenario']);
    await row(page, 'scenario').getByRole('button').click();
    const name = page.locator('#start-scenario-name');

    await page_(page).getByRole('radio', { name: 'New scenario' }).click();
    await expect(name).toBeFocused();
    await expect(use(page)).toBeDisabled();
    await page_(page).getByRole('radio', { name: 'Existing Scenario' }).click();
    await expect(name).toBeHidden();
    await expect(use(page)).toBeEnabled();

    await page_(page).getByRole('radio', { name: 'New scenario' }).click();
    await name.fill('Quay');
    await page.locator('#session-notes').fill('windy');
    await use(page).click();
    await expect(page_(page)).toBeHidden();
    await expect(row(page, 'scenario')).toContainText('Scenario: Quay');
    await expect(row(page, 'scenario')).toContainText('with notes');
  });
});

// Why: with the list longer than the screen, a button that scrolled with it
// would be out of sight, and nobody would know that there is one.
test.describe('The main button stays on the screen', () => {
  for (const [width, height] of [
    [412, 915],
    [360, 740],
    [915, 412],
    [1280, 800],
  ]) {
    test(`at ${width} by ${height}, with its hint, on the longest list`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await setPermissions(page);
      await startScreen(page, 'arFailed', 'The camera is used elsewhere.');
      await startScreen(page, 'needsUnfolded', true);
      await expect(row(page, 'ar-failed')).toBeVisible();
      await expect(go(page)).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#start-hint')).toBeInViewport({ ratio: 1 });
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('#start-main button, #start-main a')]
          .filter(
            (el) =>
              el.checkVisibility({ visibilityProperty: true }) &&
              el.getBoundingClientRect().height < 44
          )
          .map((el) => el.textContent)
      );
      expect(small).toEqual([]);
    });
  }
});
