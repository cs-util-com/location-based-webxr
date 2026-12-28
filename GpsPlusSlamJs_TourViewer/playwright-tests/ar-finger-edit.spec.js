// @ts-check
// The creator moves, turns, sizes and lifts the selected item in AR with
// real touches (the browser's own touch input, two fingers at once), on the
// page itself over the AR fakes.
//
// Why these tests matter: the gestures' maths, the layer and the writing have
// unit tests, but only the composed page shows that a finger on the camera
// picture reaches the layer and one on the card does not, that the tour gets
// exactly one step per gesture, and that the one Undo beside the still
// selected item takes it back.
import { expect, test } from "@playwright/test";

import {
  enterArAndMeasure,
  installTourViewerArFakes,
  lookAtItem,
  openFixtureTour,
  seedAlignment,
} from "./ar-fakes.js";
import { E2E_QR_TEXT } from "./qr-fixture.mjs";

const ARCHIVES = "http://127.0.0.1:5197/ranges-ok";
const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 915, height: 412 },
];
/** Metres per degree at the tours' zero. */
const NORTH_M = 1 / 8.9832e-6;
const EAST_M = 1 / 1.32966e-5;

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ x: number, y: number }} Spot */

test.use({ hasTouch: true });

/**
 * A creator in AR with the tour's code measured, its items drawn.
 * @param {Page} page
 * @param {string} tour
 */
async function creatorInAr(page, tour) {
  await page.goto("/?nocache=1");
  await page.getByTestId("link-input").fill(`${ARCHIVES}/${tour}`);
  await page.getByTestId("open-button").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-tour-open",
    "settled",
    { timeout: 15000 },
  );
  await openMeasureStep(page);
  await enterArAndMeasure(page);
}

/** @param {Page} page */
async function openMeasureStep(page) {
  const step = page.getByTestId("step-measure");
  if (!(await step.evaluate((el) => /** @type {any} */ (el).open))) {
    await page.getByTestId("station-measure").click();
  }
}

/** @param {Page} page */
const layer = (page) => page.getByTestId("ar-gestures");
/** @param {Page} page */
const undo = (page) => page.getByTestId("setup-undo");
/** @param {Page} page */
const card = (page) =>
  page.locator('[data-testid="object-row"][data-selected="true"]');

/**
 * Selects a drawn item by a tap of the AR session, standing `back` metres
 * south of it, and waits for the fingers' layer.
 * @param {Page} page
 * @param {string} id
 * @param {{ back: number, eyeM?: number }} stand
 */
async function takeInHand(page, id, stand) {
  const drawn = await lookAtItem(page, id, stand);
  await page.evaluate((id) => {
    const t = /** @type {any} */ (window).__tourViewerTest;
    t.pickId = id;
    t.tapXr();
  }, id);
  await expect(card(page)).toHaveCount(1);
  await expect(layer(page)).toBeVisible({ timeout: 20000 });
  await frames(page);
  return drawn;
}

/** The item as the tour has it, in metres from the zero, and how many steps
 *  the tour took. */
const inTour = (/** @type {Page} */ page, /** @type {string} */ id) =>
  page.evaluate(
    async ({ id, NORTH_M, EAST_M }) => {
      const { documentObjects } = await import(
        // @ts-expect-error the dev server's path, no module of this folder
        /* @vite-ignore */ "/src/tour-document.ts"
      );
      const { tourDocument } = /** @type {any} */ (
        window
      ).__tourViewerTest.alignmentStore.getState();
      const { object } = documentObjects(tourDocument).find(
        (/** @type {any} */ o) => o.object.id === id,
      );
      const { lat, lon, alt, rotation } = object.geo;
      return {
        north: (lat - 47.5) * NORTH_M,
        east: (lon - 8.7) * EAST_M,
        up: alt,
        rotation: /** @type {number[]} */ ([...rotation]),
        sizeM: /** @type {number} */ (object.sizeM ?? object.widthM ?? 1),
        station: /** @type {string | undefined} */ (object.station),
        steps: /** @type {number} */ (tourDocument.revision),
      };
    },
    { id, NORTH_M, EAST_M },
  );
/** @typedef {Awaited<ReturnType<typeof inTour>>} InTour */

/** The angle between two rotations, in degrees.
 * @param {InTour} a @param {InTour} b */
const turnedDeg = (a, b) => {
  const dot = a.rotation.reduce((sum, c, i) => sum + c * b.rotation[i], 0);
  return (Math.acos(Math.min(1, Math.abs(dot))) * 360) / Math.PI;
};

/** Everything of the item but its steps is as in `was`, `except` one value.
 * @param {InTour} now @param {InTour} was
 * @param {"place" | "height" | "heading" | "size"} [except] */
function expectSame(now, was, except) {
  if (except !== "place") {
    expect(now.north).toBeCloseTo(was.north, 2);
    expect(now.east).toBeCloseTo(was.east, 2);
  }
  if (except !== "height") expect(now.up).toBeCloseTo(was.up, 2);
  if (except !== "heading") expect(turnedDeg(now, was)).toBeLessThan(0.2);
  if (except !== "size") expect(now.sizeM).toBeCloseTo(was.sizeM, 4);
}

/** Two of the page's frames: what was sent before has been read.
 * @param {Page} page */
const frames = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done(null)));
      }),
  );

/** @param {Page} page */
async function touches(page) {
  const cdp = await page.context().newCDPSession(page);
  /** @param {"touchStart" | "touchMove" | "touchEnd"} type
   *  @param {Spot[]} at */
  const touch = (type, at) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map((p, id) => ({ ...p, id })),
    });
  return {
    /**
     * Puts fingers down where `at` begins and takes them along, each step
     * read by the page before the next.
     * @param {readonly (readonly Spot[])[]} at - the fingers' spots, step by
     *   step
     */
    async drag(at) {
      const [first, ...rest] = at;
      // A finger that comes down on the card is the card's, and the test
      // would wait for nothing.
      for (const spot of first) {
        expect(
          await page.evaluate(({ x, y }) => {
            const on = document.elementFromPoint(x, y);
            return on?.closest("[data-testid]")?.getAttribute("data-testid");
          }, spot),
          `what is at ${String(spot.x)}, ${String(spot.y)}`,
        ).toBe("ar-gestures");
      }
      await touch("touchStart", [...first]);
      await frames(page);
      for (const spots of rest) {
        await touch("touchMove", [...spots]);
        await frames(page);
      }
    },
    letGo: () => touch("touchEnd", []),
  };
}

/** The fingers' way in `count` equal steps, each at `spotsAt(share)`.
 * @param {(share: number) => Spot[]} spotsAt */
const way = (spotsAt, count = 12) =>
  Array.from({ length: count + 1 }, (_, i) => spotsAt(i / count));

/** Two fingers level with `at`, `reach` px from it, turned by `deg`.
 * @param {Spot} at @param {number} reach @param {number} [deg]
 * @returns {Spot[]} */
const pair = (at, reach, deg = 0) =>
  [0, 180].map((side) => {
    const angle = ((side + deg) * Math.PI) / 180;
    return {
      x: at.x + Math.cos(angle) * reach,
      y: at.y + Math.sin(angle) * reach,
    };
  });

/** Where a point of the GPS world is drawn.
 * @param {Page} page @param {number[]} point @returns {Promise<Spot>} */
const screenOf = (page, point) =>
  page.evaluate(
    (p) => /** @type {any} */ (window).__tourViewerTest.screenOf(p),
    point,
  );

/** @param {Page} page @param {string} id */
const drawnAt = (page, id) =>
  page.evaluate(
    (key) => /** @type {any} */ (window).__tourViewerTest.drawnAt(key),
    id,
  );

/** Tap the Undo beside the selected item and wait until it is through.
 * @param {Page} page */
async function takeBack(page) {
  await expect(undo(page)).toBeEnabled();
  await expect(card(page)).toBeVisible();
  await undo(page).tap();
  await expect(undo(page)).toBeHidden();
}

for (const viewport of VIEWPORTS) {
  const size = `${String(viewport.width)}x${String(viewport.height)}`;

  test(`on ${size} one finger moves a model by 2 m in one step, the controls fade meanwhile, and one Undo takes it back`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(viewport);
    await installTourViewerArFakes(page, { camera: true });
    await creatorInAr(page, "blocks-tour.zip");
    const drawn = await takeInHand(page, "gate-arch", { back: 9, eyeM: 2.4 });
    const hint = page.getByTestId("ar-gestures-hint");
    await expect(hint).toHaveText("Drag with one finger to move it.");
    const before = await inTour(page, "gate-arch");

    // The finger is beside the item: with one selected, it may be anywhere.
    const [north, up, east] = drawn.at;
    const from = await screenOf(page, drawn.at);
    const to = await screenOf(page, [north, up, east + 2]);
    const start = { x: 24, y: from.y - 60 };
    // The item starts to follow where the finger is known to drag.
    const taken = { x: start.x + 14, y: start.y };
    const { drag, letGo } = await touches(page);
    await drag([
      [start],
      ...way((t) => [
        {
          x: taken.x + (to.x - from.x) * t,
          y: taken.y + (to.y - from.y) * t,
        },
      ]),
    ]);
    await expect(page.getByTestId("ar-gestures-value")).toHaveText(
      /^\d+\.\d+ m$/,
    );
    // The item is where the finger took it, and the tour is as it was.
    expect((await drawnAt(page, "gate-arch")).at[2]).toBeCloseTo(east + 2, 1);
    expect((await inTour(page, "gate-arch")).steps).toBe(before.steps);
    await expect
      .poll(() =>
        page
          .getByTestId("object-list")
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBeLessThan(0.2);
    await letGo();

    await expect
      .poll(async () => (await inTour(page, "gate-arch")).steps)
      .toBe(before.steps + 1);
    const moved = await inTour(page, "gate-arch");
    expect(moved.east - before.east).toBeCloseTo(2, 1);
    expect(moved.north).toBeCloseTo(before.north, 1);
    expectSame(moved, before, "place");
    await expect
      .poll(() =>
        page
          .getByTestId("object-list")
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBe(1);
    await expect(page.getByTestId("ar-gestures-value")).toBeHidden();
    // A hint is there until its gesture was used once.
    await expect(hint).toHaveText(/^Pinch|^Twist/);
    expect((await drawnAt(page, "gate-arch")).at[2]).toBeCloseTo(east + 2, 1);

    await expect(undo(page)).toHaveText("Undo: move the 3D model");
    await takeBack(page);
    expectSame(await inTour(page, "gate-arch"), before);
    await expect
      .poll(async () => (await drawnAt(page, "gate-arch"))?.at[2])
      .toBeCloseTo(east, 1);
  });

  test(`on ${size} two fingers turn a picture, pinch it to twice its width and lift it, one Undo each`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(viewport);
    await installTourViewerArFakes(page, { camera: true });
    await creatorInAr(page, "blocks-tour.zip");
    const drawn = await takeInHand(page, "gate-photo", { back: 6 });
    const middle = await screenOf(page, drawn.at);
    const before = await inTour(page, "gate-photo");
    const { drag, letGo } = await touches(page);
    const oneStep = () =>
      expect
        .poll(async () => (await inTour(page, "gate-photo")).steps)
        .toBeGreaterThan(before.steps);

    // By the arc: a straight way between two spots is a pinch as well.
    await drag(way((t) => pair(middle, 70, 50 * t)));
    await expect(page.getByTestId("ar-gestures-value")).toHaveText(/^-?\d+°$/);
    await letGo();
    await oneStep();
    const turned = await inTour(page, "gate-photo");
    expect(turned.steps).toBe(before.steps + 1);
    // Half of what the fingers turned once it was a twist.
    expect(turnedDeg(turned, before)).toBeGreaterThan(14);
    expect(turnedDeg(turned, before)).toBeLessThan(21);
    expectSame(turned, before, "heading");
    await takeBack(page);
    expectSame(await inTour(page, "gate-photo"), before);

    // The size counts from where the fingers were known to pinch.
    const spread = await inTour(page, "gate-photo");
    await drag([pair(middle, 40), ...way((t) => pair(middle, 44 + 44 * t))]);
    await letGo();
    await expect
      .poll(async () => (await inTour(page, "gate-photo")).steps)
      .toBe(spread.steps + 1);
    const sized = await inTour(page, "gate-photo");
    expect(sized.sizeM / before.sizeM).toBeCloseTo(2, 1);
    expectSame(sized, before, "size");
    await takeBack(page);
    expectSame(await inTour(page, "gate-photo"), before);

    const low = await inTour(page, "gate-photo");
    await drag(way((t) => pair({ x: middle.x, y: middle.y - 100 * t }, 60)));
    await letGo();
    await expect
      .poll(async () => (await inTour(page, "gate-photo")).steps)
      .toBe(low.steps + 1);
    const lifted = await inTour(page, "gate-photo");
    expect(lifted.up - before.up).toBeGreaterThan(0.3);
    expectSame(lifted, before, "height");
    await takeBack(page);
    expectSame(await inTour(page, "gate-photo"), before);
  });

  test(`on ${size} every control stays the finger's beside the layer, a tap takes another item or lets go, and the sheet has the screen for itself`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(viewport);
    await installTourViewerArFakes(page, { camera: true });
    await creatorInAr(page, "blocks-tour.zip");
    await takeInHand(page, "gate-arch", { back: 9, eyeM: 2.4 });

    /** The controls on the screen that something lies over. */
    const covered = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("#setup-panel button, #enter-ar")]
          .filter((el) => el.getClientRects().length > 0)
          .filter((el) => {
            const { left, top, width, height } = el.getBoundingClientRect();
            const on = document.elementFromPoint(
              left + width / 2,
              top + height / 2,
            );
            return on === null || !el.contains(on);
          })
          .map((el) => el.getAttribute("data-testid") ?? el.textContent),
      );
    await card(page).getByTestId("object-more").tap();
    await expect(card(page).getByTestId("object-delete")).toBeVisible();
    await expect(layer(page)).toBeVisible();
    expect(await covered()).toEqual([]);
    // The hint covers no control and stays on the screen.
    const hint = await page.getByTestId("ar-gestures-hint").boundingBox();
    const box = await page.getByTestId("object-list").boundingBox();
    const status = await page.getByTestId("setup-status").boundingBox();
    if (hint === null || box === null || status === null) {
      throw new Error("the hint, the card or the status has no box");
    }
    expect(hint.x).toBeGreaterThanOrEqual(0);
    expect(hint.x + hint.width).toBeLessThanOrEqual(viewport.width);
    expect(hint.y).toBeGreaterThanOrEqual(status.y + status.height);
    expect(hint.y + hint.height).toBeLessThanOrEqual(box.y);

    // The layer never shows while the sheet is there.
    await card(page).getByTestId("object-edit").tap();
    await expect(page.getByTestId("ar-sheet")).toBeVisible({ timeout: 20000 });
    await expect(layer(page)).toBeHidden();
    await frames(page);
    await expect(layer(page)).toBeHidden();
    await page.locator('.ar-sheet [data-act="close"]').tap();
    await expect(layer(page)).toBeVisible();

    const { steps } = await inTour(page, "gate-arch");
    const free = { x: 24, y: viewport.height / 2 - 40 };
    /** @param {string | null} id */
    const tapOn = async (id) => {
      await page.evaluate((picked) => {
        /** @type {any} */ (window).__tourViewerTest.pickId = picked;
      }, id);
      await page.touchscreen.tap(free.x, free.y);
    };
    const first = await card(page).getByTestId("object-title").textContent();
    await tapOn("gate-photo");
    await expect(card(page).getByTestId("object-title")).not.toHaveText(
      first ?? "",
    );
    await expect(layer(page)).toBeVisible();
    await tapOn(null);
    await expect(card(page)).toHaveCount(0);
    await expect(layer(page)).toBeHidden();
    expect((await inTour(page, "gate-arch")).steps).toBe(steps);
  });
}

for (const viewport of VIEWPORTS) {
  const size = `${String(viewport.width)}x${String(viewport.height)}`;

  test(`on ${size} a move into another station's circle asks above the layer, and both answers can be pressed`, async ({
    page,
  }) => {
    // Why: the question comes up under a finger that has just let go, while
    // the layer still covers the screen. An answer that the layer caught
    // would leave the item shown where the tour does not have it, and every
    // later gesture refused until somebody answers.
    test.slow();
    await page.setViewportSize(viewport);
    await installTourViewerArFakes(page, { camera: true });
    await creatorInAr(page, "blocks-tour.zip");
    await takeInHand(page, "gate-arch", { back: 9, eyeM: 2.4 });
    // To a spot in no station's circle, 8 m before that of the well: a
    // finger does not reach from one station to the other.
    const [WELL_NORTH, WELL_EAST] = [30, 0];
    await page.evaluate(
      (spot) => {
        /** @type {any} */ (window).__tourViewerTest.reticlePosition = spot;
      },
      [WELL_NORTH - 8, 400, WELL_EAST],
    );
    await card(page).getByTestId("object-more").tap();
    await card(page).getByTestId("object-move").tap();
    // Drawn there too: the camera is set down by the drawing.
    await expect
      .poll(async () => (await drawnAt(page, "gate-arch"))?.at[0])
      .toBeCloseTo(WELL_NORTH - 8, 1);
    const drawn = await lookAtItem(page, "gate-arch", { back: 9, eyeM: 4 });
    await expect(layer(page)).toBeVisible();
    await frames(page);
    const before = await inTour(page, "gate-arch");
    expect(before.station).toBe("gate");

    const [north, up, east] = drawn.at;
    const from = await screenOf(page, drawn.at);
    const to = await screenOf(page, [north + 6, up, east]);
    const { drag, letGo } = await touches(page);
    const question = page.getByTestId("object-question");
    for (const [answer, station] of [
      ["object-question-no", "gate"],
      ["object-question-yes", "well"],
    ]) {
      const { steps } = await inTour(page, "gate-arch");
      const start = { x: 24, y: from.y };
      await drag([
        [start],
        ...way((t) => [{ x: start.x, y: start.y - 14 + (to.y - from.y) * t }]),
      ]);
      await letGo();
      await expect(question).toHaveText(
        /^Change "The arch" from The gate to The well\?/,
      );
      await expect(layer(page)).toBeVisible();
      // Asked, not written; the item waits where the finger put it.
      expect(await inTour(page, "gate-arch")).toEqual({ ...before, steps });
      expect((await drawnAt(page, "gate-arch")).at[0]).toBeGreaterThan(
        north + 4,
      );
      // A tap by the screen's own coordinates: what lies over the button
      // gets it.
      const box = await page.getByTestId(answer).boundingBox();
      if (box === null) throw new Error(`${answer} is not on the screen`);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(question).toBeHidden();
      await expect
        .poll(async () => (await inTour(page, "gate-arch")).steps)
        .toBe(steps + 1);
      const moved = await inTour(page, "gate-arch");
      expect(moved.station).toBe(station);
      expect(moved.north).toBeGreaterThan(before.north + 4);
      await expect(card(page)).toHaveCount(1);
      await takeBack(page);
      const back = await inTour(page, "gate-arch");
      expectSame(back, before);
      expect(back.station).toBe("gate");
    }
  });
}

test("a twist on a text that always faces its reader changes nothing", async ({
  page,
}) => {
  // Why: such a text has no heading of its own. A twist that turned it on
  // the screen, or left a step in the tour, would be a change nobody sees
  // after the finger is up.
  test.slow();
  await page.setViewportSize(VIEWPORTS[0]);
  await installTourViewerArFakes(page, { camera: true });
  await creatorInAr(page, "long-text-tour.zip");
  const drawn = await takeInHand(page, "gate-essay", { back: 6 });
  const before = await inTour(page, "gate-essay");
  const middle = await screenOf(page, drawn.at);
  const { drag, letGo } = await touches(page);
  await drag(way((t) => pair(middle, 70, 50 * t)));
  await expect(page.getByTestId("ar-gestures-value")).toBeHidden();
  expect((await drawnAt(page, "gate-essay")).at).toEqual(drawn.at);
  await letGo();
  await frames(page);
  expect(await inTour(page, "gate-essay")).toEqual(before);
  await expect(undo(page)).toBeHidden();
  // The gesture it has not is not taught either.
  await expect(page.getByTestId("ar-gestures-hint")).not.toHaveText(/Twist/);
});

test("while the question about earlier unsaved work is open a gesture is refused in words, and the item is back where it stood", async ({
  page,
}) => {
  // Why: AR can run while the question is open, when the printed code opens
  // the tour there. An edit written then would be lost with the answer
  // "Restore", or would hide the earlier work.
  test.slow();
  await page.setViewportSize(VIEWPORTS[0]);
  await installTourViewerArFakes(page, { camera: true });
  await openFixtureTour(page);
  await enterArAndMeasure(page);
  await page.getByTestId("setup-pin").click();
  await page.getByTestId("pin-label").fill("Earlier work");
  await page.getByTestId("pin-save").click();
  await expect(page.getByTestId("setup-status")).toContainText(
    /1 object placed/,
  );

  await page.goto("/");
  await openMeasureStep(page);
  await page.getByTestId("enter-ar").click();
  await page.evaluate((text) => {
    /** @type {any} */ (window).__tourViewerTest.armQrDetection(text);
  }, E2E_QR_TEXT);
  await expect
    .poll(
      async () => {
        await page.evaluate(() => {
          /** @type {any} */ (window).__tourViewerTest.emitFrames(1);
        });
        return page.getByTestId("setup-status").textContent();
      },
      { timeout: 15000 },
    )
    .toMatch(/Tour: tour.zip/);
  await seedAlignment(page);
  const drawn = await takeInHand(page, "fixturepin01", { back: 4 });
  const before = await inTour(page, "fixturepin01");

  const { drag, letGo } = await touches(page);
  const at = await screenOf(page, drawn.at);
  await drag([
    [{ x: 24, y: at.y - 40 }],
    ...way((t) => [{ x: 40 + 80 * t, y: at.y - 40 }]),
  ]);
  const shown = await drawnAt(page, "fixturepin01");
  expect(shown.at[2]).toBeGreaterThan(drawn.at[2] + 0.2);
  await letGo();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /^Unsaved work for this tour is on this device\. Leave AR and choose/,
  );
  await expect
    .poll(async () => (await drawnAt(page, "fixturepin01"))?.at[2])
    .toBeCloseTo(drawn.at[2], 3);
  expect(await inTour(page, "fixturepin01")).toEqual(before);
});
