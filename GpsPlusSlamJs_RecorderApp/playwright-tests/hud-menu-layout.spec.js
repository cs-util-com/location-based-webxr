// @ts-check
/**
 * Where the HUD menu sits, at a phone, a phone in landscape and a desktop.
 *
 * Why this spec matters: the menu's whole promise is spatial. It opens in
 * the status pill without moving the dots, it never covers Stop, Mark Point,
 * the map pill or the recording dot, the debug panel it opens leaves the map
 * pill free, and over the session summary the card starts under the pill.
 * The height cap is unit-tested against made-up rectangles; only a browser
 * lays out the real HUD, so only a browser proves the rectangles it is given
 * are the right ones.
 *
 * Tolerance: 1 px on every edge comparison, for sub-pixel rounding. The gaps
 * are the module's own (8 px to a control, 16 px to the viewport's bottom).
 */
import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

const EPS = 1;
const KEEP_OUT_GAP_PX = 8;
const VIEWPORT_GAP_PX = 16;
const SUMMARY_GAP_PX = 12;

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'phone landscape', width: 844, height: 390 },
  { name: 'desktop', width: 1440, height: 900 },
];

const CONTROL_IDS = [
  'btn-stop',
  'recording-indicator',
  'btn-ref-point',
  'btn-new-ref-point',
  'map-pill',
];

/** @param {import('@playwright/test').Page} page */
const box = async (page, selector) => {
  const b = await page.locator(selector).boundingBox();
  if (!b) throw new Error(`${selector} has no box`);
  return b;
};

/** The visible controls' boxes, by id. @param {import('@playwright/test').Page} page */
const visibleControls = (page) =>
  page.evaluate((ids) => {
    /** @type {{ id: string, left: number, right: number, top: number, bottom: number }[]} */
    const out = [];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el || el.offsetParent === null) continue;
      const r = el.getBoundingClientRect();
      out.push({
        id,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
      });
    }
    return out;
  }, CONTROL_IDS);

/** @param {{x:number,y:number,width:number,height:number}} a @param {{left:number,right:number,top:number,bottom:number}} b */
const overlaps = (a, b) =>
  a.x < b.right - EPS &&
  a.x + a.width > b.left + EPS &&
  a.y < b.bottom - EPS &&
  a.y + a.height > b.top + EPS;

/** Waits until no CSS transition runs (the drawer unfolds over 220 ms). @param {import('@playwright/test').Page} page */
const transitionsDone = (page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((a) => !(a instanceof CSSTransition))
  );

for (const vp of VIEWPORTS) {
  test(`at ${vp.width}x${vp.height} (${vp.name}) the open menu keeps its width and clears every control`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await fakeWebXRSupport(page);
    // A clipboard that refuses, so Copy log ends on the manual-copy sheet.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('refused')) },
      });
    });
    await page.goto('/?debug=1');
    await waitForTestHooks(page);
    await page.evaluate(() => window.testHooks.startRecordingWithoutAr());

    const more = page.locator('#btn-hud-more');
    await more.waitFor({ state: 'visible' });
    const closedPill = await box(page, '#hud-pill');
    const closedDots = await box(page, '#btn-hud-more');

    await test.step('opening keeps the pill width and the dots in place', async () => {
      await more.click();
      await expect(page.locator('[data-item="copy-log"]')).toBeVisible();
      const openPill = await box(page, '#hud-pill');
      const openDots = await box(page, '#btn-hud-more');
      expect(Math.abs(openPill.width - closedPill.width)).toBeLessThanOrEqual(
        EPS
      );
      expect(Math.abs(openDots.x - closedDots.x)).toBeLessThanOrEqual(EPS);
      expect(Math.abs(openDots.y - closedDots.y)).toBeLessThanOrEqual(EPS);
    });

    await test.step('the open pill stops above every control in its band and the viewport bottom', async () => {
      const pill = await box(page, '#hud-pill');
      const pillBottom = pill.y + pill.height;
      expect(pillBottom).toBeLessThanOrEqual(vp.height - VIEWPORT_GAP_PX + EPS);
      const controls = await visibleControls(page);
      expect(controls.map((c) => c.id)).toEqual(
        expect.arrayContaining(['btn-stop', 'recording-indicator', 'map-pill'])
      );
      for (const c of controls) {
        const inBand = c.right > pill.x && c.left < pill.x + pill.width;
        if (!inBand) continue;
        expect(
          pillBottom,
          `${c.id} needs ${KEEP_OUT_GAP_PX} px under the pill`
        ).toBeLessThanOrEqual(c.top - KEEP_OUT_GAP_PX + EPS);
      }
      // The recording dot is not covered: everything the menu draws is
      // inside the pill (it clips), so no overlap with the pill is enough.
      // (A hit test cannot say it: the dot takes no taps.)
      const dot = controls.find((c) => c.id === 'recording-indicator');
      expect(!!dot && overlaps(pill, dot), 'the pill covers the dot').toBe(
        false
      );
    });

    await test.step('a tap outside closes it', async () => {
      await page.mouse.click(vp.width / 2, vp.height / 2);
      await expect(more).toHaveAttribute('aria-expanded', 'false');
    });

    // Why: after a refused copy the sheet's buttons sit lowest in the pill,
    // where the full-width controls row floats. A tap on Done must reach
    // Done (Playwright's click fails when another element would take it).
    await test.step('after a refused copy, the sheet takes its own taps', async () => {
      await more.click();
      await page.locator('[data-item="copy-log"]').click();
      const done = page.locator('#hud-menu-sheet-done');
      await expect(done).toBeVisible();
      // The sheet keeps the pill's width, so the X sits where the dots were.
      const sheetDots = await box(page, '#btn-hud-more');
      expect(Math.abs(sheetDots.x - closedDots.x)).toBeLessThanOrEqual(EPS);
      await done.click();
      await expect(more).toHaveAttribute('aria-expanded', 'false');
    });

    await test.step('the debug panel it opens leaves the map pill and Stop free', async () => {
      await more.click();
      await page.locator('[data-item="alignment-debug"]').click();
      const panel = await box(page, '#debug-wheel-panel');
      const controls = await visibleControls(page);
      for (const id of ['map-pill', 'btn-stop']) {
        const c = controls.find((x) => x.id === id);
        expect(c, `${id} is shown`).toBeTruthy();
        expect(!!c && overlaps(panel, c), `the panel covers ${id}`).toBe(false);
      }
      expect(panel.y).toBeGreaterThanOrEqual(-EPS);
      // Opening the menu again closes the panel, so the two never stack.
      await more.click();
      await expect(page.locator('#debug-wheel-panel')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
    });

    await test.step('over the summary, the card starts under the pill and the menu still opens', async () => {
      await page.evaluate(() => window.testHooks.stopRecordingWithoutAr());
      const card = page.locator('#session-summary-panel > div').first();
      await card.waitFor({ state: 'visible' });
      const pill = await box(page, '#hud-pill');
      const cardBox = await box(page, '#session-summary-panel > div');
      expect(cardBox.y).toBeGreaterThanOrEqual(
        pill.y + pill.height + SUMMARY_GAP_PX - EPS
      );
      await more.click();
      const row = page.locator('[data-item="copy-log"]');
      await expect(row).toBeVisible();
      // Copy log is on top of the summary once the drawer has unfolded
      // (it unfolds over 220 ms, hence the poll).
      await expect
        .poll(() =>
          row.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2
            );
            return hit !== null && el.contains(hit);
          })
        )
        .toBe(true);
    });

    // Why: a tap outside closes the menu at pointerdown and the same tap's
    // click lands a moment later. If closing moved the summary card (its top
    // padding follows the pill's folded bottom), that click would hit
    // whatever slid under the finger instead of the button the user aimed at.
    await test.step('closing the menu over the summary leaves the card in place for the same tap', async () => {
      await page.keyboard.press('Escape');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      const target = page.locator('#btn-view-logs');
      await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await transitionsDone(page);
      const cardBefore = await box(page, '#session-summary-panel > div');
      await more.click();
      await expect(page.locator('[data-item="copy-log"]')).toBeVisible();
      await transitionsDone(page);
      const aim = await box(page, '#btn-view-logs');
      await page.mouse.click(aim.x + aim.width / 2, aim.y + aim.height / 2);
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#log-panel')).toBeVisible();
      await transitionsDone(page);
      const cardAfter = await box(page, '#session-summary-panel > div');
      expect(Math.abs(cardAfter.y - cardBefore.y)).toBeLessThanOrEqual(EPS);
      // The folded bottom the summary reads is the folded pill's real bottom.
      const pill = await box(page, '#hud-pill');
      const folded = await page.evaluate(() =>
        parseFloat(
          document.documentElement.style.getPropertyValue('--hud-pill-bottom')
        )
      );
      expect(Math.abs(folded - (pill.y + pill.height))).toBeLessThanOrEqual(
        EPS
      );
    });
  });
}

// Why: the height cap only matters when the open pill would reach Stop.
// With the status rows hidden the drawer fits anyway, and "never covers
// Stop" would pass with no cap at all. So the rows are shown, one at a time,
// until the open pill would reach past Stop but still fit the viewport:
// there only Stop's keep-out (and the folding of the rows it triggers)
// keeps the pill off Stop.
test('in landscape with the status rows shown, the open pill folds its rows and stays above Stop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await fakeWebXRSupport(page);
  await page.goto('/?debug=1');
  await waitForTestHooks(page);
  await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
  const more = page.locator('#btn-hud-more');
  await more.waitFor({ state: 'visible' });
  const stop = await box(page, '#btn-stop');

  // The drawer's own height, read once open (its rows render at opening).
  await more.click();
  await expect(page.locator('[data-item="copy-log"]')).toBeVisible();
  const drawerHeight = await page
    .locator('.hud-drawer-inner')
    .evaluate((el) => el.scrollHeight);
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');

  const infoBottom = await page.evaluate(
    ({ drawer, stopTop, gap }) => {
      const rows = [
        // Wider than the pill's minimum, so folding the rows could narrow it.
        [
          'gps-info',
          'gps-accuracy',
          '3.2 m, fused from 14 satellites, HDOP 0.8, walking at 1.2 m/s',
        ],
        ['ar-info', 'ar-tracking', 'Tracking'],
        ['frame-count-info', 'frame-count', '1234'],
        ['sync-info', 'sync-status', 'Synced'],
        ['qr-info', 'qr-status', 'QR code found'],
        ['tracking-quality', 'tq-state', 'Converged'],
        ['abs-compass-info', 'abs-compass-status', 'Calibrated'],
      ];
      const info = /** @type {HTMLElement} */ (
        document.getElementById('hud-info')
      );
      for (const [rowId, valueId, text] of rows) {
        const value = document.getElementById(valueId);
        if (value) value.textContent = text;
        document.getElementById(rowId)?.classList.remove('hidden');
        if (info.getBoundingClientRect().bottom + drawer > stopTop - gap) break;
      }
      return info.getBoundingClientRect().bottom;
    },
    { drawer: drawerHeight, stopTop: stop.y, gap: KEEP_OUT_GAP_PX }
  );
  // The case discriminates: open with its rows the pill would reach past
  // Stop, yet it would still fit above the viewport's bottom gap.
  const natural = infoBottom + drawerHeight;
  expect(natural, 'the rows plus the drawer reach Stop').toBeGreaterThan(
    stop.y - KEEP_OUT_GAP_PX
  );
  expect(natural, 'the viewport alone would not stop it').toBeLessThanOrEqual(
    390 - VIEWPORT_GAP_PX
  );
  const foldedDots = await box(page, '#btn-hud-more');

  await more.click();
  const row = page.locator('[data-item="copy-log"]');
  await expect(row).toBeVisible();
  await transitionsDone(page);
  await expect(page.locator('#hud-pill')).toHaveClass(/\bcompact\b/);
  // Folding the rows keeps the pill's width, so the X sits where the dots were.
  const openDots = await box(page, '#btn-hud-more');
  expect(Math.abs(openDots.x - foldedDots.x)).toBeLessThanOrEqual(EPS);
  const pill = await box(page, '#hud-pill');
  expect(pill.y + pill.height).toBeLessThanOrEqual(
    stop.y - KEEP_OUT_GAP_PX + EPS
  );
  const onTop = await row.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2
    );
    return hit !== null && el.contains(hit);
  });
  expect(onTop, 'Copy log takes its own tap').toBe(true);
});

// Why: the open pill keeps its folded width so the X stays put, but a width
// taken in landscape must not outlast a rotation: pinned in pixels it would
// push the X and the sheet's Done past a portrait screen's edge.
test('turning the phone while the menu is open keeps the pill and its X on screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await fakeWebXRSupport(page);
  await page.goto('/?debug=1');
  await waitForTestHooks(page);
  await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
  const more = page.locator('#btn-hud-more');
  await more.waitFor({ state: 'visible' });
  // A row wider than a portrait screen, so the folded landscape pill is too.
  await page.evaluate(() => {
    const value = document.getElementById('gps-accuracy');
    if (value)
      value.textContent =
        '3.2 m, fused from 14 satellites, HDOP 0.8, walking at 1.2 m/s, heading 271 degrees';
    document.getElementById('gps-info')?.classList.remove('hidden');
  });
  const folded = await box(page, '#hud-pill');
  expect(
    folded.width,
    'the landscape pill is wider than portrait'
  ).toBeGreaterThan(390);

  await more.click();
  await expect(page.locator('[data-item="copy-log"]')).toBeVisible();
  await transitionsDone(page);
  // The open pill keeps the width taken at the click, so it must still be
  // wider than portrait: a status update that narrowed the row before the
  // click would let a width pinned in pixels pass.
  const open = await box(page, '#hud-pill');
  expect(open.width, 'the open pill keeps the landscape width').toBeGreaterThan(
    390
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await transitionsDone(page);

  const pill = await box(page, '#hud-pill');
  expect(pill.x + pill.width).toBeLessThanOrEqual(390 + EPS);
  const x = await box(page, '#btn-hud-more');
  expect(x.x).toBeGreaterThanOrEqual(-EPS);
  expect(x.x + x.width).toBeLessThanOrEqual(390 + EPS);
});

// Why: the height cap holds with the menu closed too, so the folded pill
// never reaches Stop or the other bottom controls. In landscape the status
// rows plus the expanded tracking details are taller than that cap; the
// pill must not then hide its lowest rows where no one can reach them.
// The folded info scrolls inside the cap instead.
test('in landscape with the menu closed, info rows past the cap scroll and the pill stays clear of the controls', async ({
  page,
}) => {
  // A common Android landscape size, where the rows pass the cap clearly.
  await page.setViewportSize({ width: 800, height: 360 });
  await fakeWebXRSupport(page);
  await page.goto('/?debug=1');
  await waitForTestHooks(page);
  await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
  await page.locator('#btn-hud-more').waitFor({ state: 'visible' });

  await page.evaluate(() => {
    const rows = [
      ['gps-info', 'gps-accuracy', '3.2 m'],
      ['ar-info', 'ar-tracking', 'Tracking'],
      ['sync-info', 'sync-status', 'Synced'],
      ['abs-compass-info', 'abs-compass-status', 'Calibrated'],
      ['qr-info', 'qr-status', 'QR code found'],
      ['frame-count-info', 'frame-count', '1234'],
      ['tracking-quality', 'tq-state', 'Converged'],
    ];
    for (const [rowId, valueId, text] of rows) {
      const value = document.getElementById(valueId);
      if (value) value.textContent = text;
      document.getElementById(rowId)?.classList.remove('hidden');
    }
    const details = ['convergence', 'sum-rot', 'sum-pos', 'residual'];
    for (const id of [...details, 'gps-accuracy', 'coverage']) {
      const el = document.getElementById(`tq-${id}`);
      if (el) el.textContent = `${id}: 0.93`;
    }
    document
      .getElementById('tracking-quality-details')
      ?.classList.remove('hidden');
  });
  await transitionsDone(page);

  // The case discriminates: the rows are taller than the cap.
  const natural = await page.evaluate(() => {
    const pill = /** @type {HTMLElement} */ (
      document.getElementById('hud-pill')
    );
    const head = /** @type {HTMLElement} */ (
      pill.querySelector('.hud-pill-head')
    );
    const info = /** @type {HTMLElement} */ (
      document.getElementById('hud-info')
    );
    return {
      content: head.offsetHeight + info.scrollHeight,
      cap: parseFloat(pill.style.maxHeight),
    };
  });
  expect(natural.content, 'the rows are taller than the cap').toBeGreaterThan(
    natural.cap
  );

  const pill = await box(page, '#hud-pill');
  for (const c of await visibleControls(page)) {
    expect(overlaps(pill, c), `the folded pill covers ${c.id}`).toBe(false);
  }

  // The lowest row is reachable: scrolled into view, it is inside the pill.
  await page
    .locator('#hud-info')
    .evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  const last = await box(page, '#tq-coverage');
  expect(last.y).toBeGreaterThanOrEqual(pill.y - EPS);
  expect(last.y + last.height).toBeLessThanOrEqual(pill.y + pill.height + EPS);
});

// Why: closing drops the folded rows' fold at once while the drawer still
// has its open height for its 220 ms transition. If the rows took part of
// that squeeze, the folded bottom read at the close would be too high, and
// the summary card, whose top follows it, would jump under the tap that
// closed the menu.
test('in landscape over the summary, closing a folded menu leaves the card where it was', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await fakeWebXRSupport(page);
  await page.goto('/?debug=1');
  await waitForTestHooks(page);
  await page.evaluate(() => window.testHooks.startRecordingWithoutAr());
  const more = page.locator('#btn-hud-more');
  await more.waitFor({ state: 'visible' });
  await page.evaluate(() => window.testHooks.stopRecordingWithoutAr());
  const card = page.locator('#session-summary-panel > div').first();
  await card.waitFor({ state: 'visible' });
  await page.evaluate(() => {
    const rows = [
      ['gps-info', 'gps-accuracy', '3.2 m'],
      ['ar-info', 'ar-tracking', 'Tracking'],
      ['sync-info', 'sync-status', 'Synced'],
      ['abs-compass-info', 'abs-compass-status', 'Calibrated'],
      ['qr-info', 'qr-status', 'QR code found'],
      ['frame-count-info', 'frame-count', '1234'],
      ['tracking-quality', 'tq-state', 'Converged'],
    ];
    for (const [rowId, valueId, text] of rows) {
      const value = document.getElementById(valueId);
      if (value) value.textContent = text;
      document.getElementById(rowId)?.classList.remove('hidden');
    }
  });
  await transitionsDone(page);
  const pillBottom = () =>
    page.evaluate(() =>
      parseFloat(
        document.documentElement.style.getPropertyValue('--hud-pill-bottom')
      )
    );
  // Re-measured by a close, so the value compared is one the module wrote.
  await more.click();
  await page.keyboard.press('Escape');
  await transitionsDone(page);
  const before = await pillBottom();
  const cardBefore = await box(page, '#session-summary-panel > div');

  await more.click();
  await expect(page.locator('[data-item="copy-log"]')).toBeVisible();
  await transitionsDone(page);
  // The case discriminates: the open menu folds the rows.
  await expect(page.locator('#hud-pill')).toHaveClass(/\bcompact\b/);
  // Every value written during the close, not one read after it: once the
  // drawer has folded, the resize handler corrects a wrong value, so a read
  // that comes late on a slow runner would miss the jump.
  await page.evaluate(() => {
    const written = /** @type {string[]} */ ([]);
    const observer = new MutationObserver((records) => {
      for (const r of records) written.push(r.oldValue ?? '');
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
      attributeOldValue: true,
    });
    Object.assign(window, { pillBottomWrites: { observer, written } });
  });
  await page.keyboard.press('Escape');
  await transitionsDone(page);
  const writes = await page.evaluate(() => {
    const { observer, written } = /** @type {any} */ (window).pillBottomWrites;
    written.push(...observer.takeRecords().map((r) => r.oldValue ?? ''));
    observer.disconnect();
    written.push(document.documentElement.getAttribute('style') ?? '');
    return written.map((style) => {
      const m = /--hud-pill-bottom:\s*([\d.]+)px/.exec(style);
      return m ? parseFloat(m[1]) : NaN;
    });
  });

  for (const value of writes) {
    expect(Math.abs(value - before)).toBeLessThanOrEqual(EPS);
  }
  const cardAfter = await box(page, '#session-summary-panel > div');
  expect(Math.abs(cardAfter.y - cardBefore.y)).toBeLessThanOrEqual(EPS);
});
