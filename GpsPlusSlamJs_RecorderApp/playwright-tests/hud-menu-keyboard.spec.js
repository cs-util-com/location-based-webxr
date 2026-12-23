// @ts-check
/**
 * The HUD menu for the keyboard and a screen reader, open and closed.
 *
 * Why this spec matters: a closed menu is only folded to no height, so its
 * button keeps its box and its place in the page. Whether Tab stops on it and
 * whether a screen reader reads it is the browser's decision; jsdom has
 * neither a Tab order nor an accessibility tree.
 */
import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

const ENTRY = 'Alignment debug panel';

/** @param {import('@playwright/test').Page} page @param {string} url */
const openRecordingHud = async (page, url) => {
  await fakeWebXRSupport(page);
  await page.goto(url);
  await waitForTestHooks(page);
  await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
  await page.locator('#btn-stop').waitFor({ state: 'visible' });
};

/** Whether the focus is in the menu's drawer. @param {import('@playwright/test').Page} page */
const focusInDrawer = (page) =>
  page.evaluate(
    () => document.activeElement?.closest('#hud-menu-drawer') != null
  );

/**
 * The button names a screen reader is given, from the browser's own
 * accessibility tree.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>}
 */
const readButtons = async (page) => {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  await cdp.detach();
  return nodes
    .filter((n) => !n.ignored && n.role?.value === 'button')
    .map((n) => String(n.name?.value ?? ''));
};

test('Tab from the dots and a screen reader skip the closed menu, and the open one gives its button the focus @pr', async ({
  page,
}) => {
  await openRecordingHud(page, '/?debug=1');
  const more = page.locator('#btn-hud-more');
  await more.waitFor({ state: 'visible' });
  const entry = page.locator('[data-item="alignment-debug"]');

  const expectSkipped = async () => {
    await more.focus();
    await page.keyboard.press('Tab');
    await expect(more).not.toBeFocused();
    expect(await focusInDrawer(page), 'Tab reached the closed drawer').toBe(
      false
    );
    const buttons = await readButtons(page);
    // The tree is the real one: it holds the dots, so a miss means hidden.
    expect(buttons).toContain('More actions');
    expect(buttons).not.toContain(ENTRY);
  };

  await test.step('before the first opening', expectSkipped);

  await test.step('open, Enter on the dots moves the focus to the button', async () => {
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(entry).toBeFocused();
    expect(await readButtons(page)).toContain(ENTRY);
    // Tab reaches it from the dots too.
    await page.keyboard.press('Shift+Tab');
    await expect(more).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(entry).toBeFocused();
  });

  await test.step('after a close with Escape', async () => {
    await page.keyboard.press('Escape');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
    await expectSkipped();
  });

  // Why: the button that had the focus is gone for the keyboard once its
  // press closed the menu; without a new place the focus falls to the page
  // and the next Tab starts wherever the browser guesses.
  await test.step('after Enter on the button the focus is back on the dots', async () => {
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(entry).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#debug-wheel-panel')).toBeVisible();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
    await expectSkipped();
  });
});

// Why: the drawer leaves the Tab order at once, but the user must still see
// it fold; hiding it at the close would cut the animation off.
test('closing still folds the drawer over its transition', async ({ page }) => {
  await openRecordingHud(page, '/?debug=1');
  const more = page.locator('#btn-hud-more');
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => !(a instanceof CSSTransition))
  );
  const closing = await page.evaluate(() => {
    const drawer = /** @type {HTMLElement} */ (
      document.getElementById('hud-menu-drawer')
    );
    const openHeight = drawer.getBoundingClientRect().height;
    document.getElementById('btn-hud-more')?.click();
    const fold = drawer
      .getAnimations()
      .find(
        (a) =>
          a instanceof CSSTransition &&
          a.transitionProperty === 'grid-template-rows'
      );
    if (!fold) return null;
    // Held at its middle, so a slow machine measures the same moment.
    fold.pause();
    fold.currentTime = 110;
    const entry = /** @type {HTMLElement} */ (
      drawer.querySelector('[data-item="alignment-debug"]')
    );
    return {
      openHeight,
      height: drawer.getBoundingClientRect().height,
      visibility: getComputedStyle(entry).visibility,
    };
  });
  expect(closing, 'the close runs the fold transition').not.toBeNull();
  expect(closing?.height).toBeGreaterThan(0);
  expect(closing?.height).toBeLessThan(closing?.openHeight ?? 0);
  expect(closing?.visibility).toBe('visible');
});

// Why: an ordinary session has no debug panel and shows no dots, so nothing
// of the menu may be reachable either.
test('without ?debug=1 no Tab stop and nothing read out belongs to the menu @pr', async ({
  page,
}) => {
  await openRecordingHud(page, '/');
  await expect(page.locator('#btn-hud-more')).toBeHidden();
  const stops = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInDrawer(page)).toBe(false);
    stops.push(await page.evaluate(() => document.activeElement?.id ?? ''));
  }
  // The walk really went through the page's controls.
  expect(stops).toContain('btn-stop');
  const buttons = await readButtons(page);
  expect(buttons).not.toContain(ENTRY);
  expect(buttons).not.toContain('More actions');
});
