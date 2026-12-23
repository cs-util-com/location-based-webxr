// @ts-check
// The gesture page's desk view with real touches (the browser's own touch
// input, two fingers at once), at a phone's size.
//
// Why this test matters: the gestures' maths and the ring's layout have unit
// tests, but only a browser shows that a finger lands on the part that is
// drawn, that both fingers of a pinch arrive together, and that the value a
// person reads beside the item is the one the item gets.
import { expect, test } from "@playwright/test";

test.use({ hasTouch: true, viewport: { width: 412, height: 915 } });

/** @typedef {{ x: number, y: number }} Spot */
/** @typedef {{ x: number, z: number, liftM: number, headingDeg: number, sizeM: number }} Pose */

/** @param {import("@playwright/test").Page} page */
const state = (page) =>
  page.evaluate(() => /** @type {any} */ (window).__arGestures.state());

/**
 * @param {import("@playwright/test").Page} page
 * @param {string} id
 * @returns {Promise<Pose>}
 */
const pose = async (page, id) => (await state(page)).poses[id];

/**
 * Where a part or an item is drawn, after two more frames.
 * @param {import("@playwright/test").Page} page
 * @param {string} name
 * @returns {Promise<Spot>}
 */
const spot = (page, name) =>
  page.evaluate(
    (key) =>
      new Promise((done, fail) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const at = /** @type {any} */ (window).__arGestures.spots()[key];
            if (at) done(at);
            else fail(new Error(`${key} is not drawn`));
          }),
        );
      }),
    name,
  );

/** @param {import("@playwright/test").Page} page */
async function openDesk(page, query = "") {
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`/ar-gestures.html?view=desk${query}`);
  await expect(page.locator("#hint")).toContainText("Tap an item");
  const cdp = await page.context().newCDPSession(page);
  /**
   * @param {"touchStart" | "touchMove" | "touchEnd"} type
   * @param {Spot[]} at
   */
  const touch = (type, at) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map((p, id) => ({ ...p, id })),
    });
  /**
   * Puts fingers down at the paths' starts and moves them along; `letGo`
   * ends it.
   * @param {((share: number) => Spot)[]} paths - one per finger, 0 to 1
   */
  const drag = async (paths, steps = 12) => {
    await touch(
      "touchStart",
      paths.map((p) => p(0)),
    );
    for (let i = 1; i <= steps; i++) {
      await touch(
        "touchMove",
        paths.map((p) => p(i / steps)),
      );
    }
  };
  const letGo = () => touch("touchEnd", []);
  /** @param {string} name */
  const tap = async (name) => {
    const at = await spot(page, name);
    // Down and up in one go: a slow runner would make it a long press.
    await page.touchscreen.tap(at.x, at.y);
  };
  return { errors, drag, letGo, tap };
}

/** @param {Spot} from @param {Spot} by @returns {(share: number) => Spot} */
const along = (from, by) => (t) => ({
  x: from.x + by.x * t,
  y: from.y + by.y * t,
});

/** Two fingers round `at`: `r` px from it, turned by `deg`, spread to `grow`.
 * @param {Spot} at @param {number} r @param {number} deg @param {number} grow
 * @returns {((share: number) => Spot)[]} */
const pair = (at, r, deg, grow = 1) =>
  [0, 180].map((side) => (t) => {
    const angle = ((side + deg * t) * Math.PI) / 180;
    const reach = r * (1 + (grow - 1) * t);
    return {
      x: at.x + Math.cos(angle) * reach,
      y: at.y + Math.sin(angle) * reach,
    };
  });

test("selects, moves, turns, sizes and lifts an item with one and two fingers", async ({
  page,
}, info) => {
  test.slow();
  const { errors, drag, letGo, tap } = await openDesk(page);
  const shot = (/** @type {string} */ name) =>
    page.screenshot({ path: info.outputPath(`${name}.png`) });
  const value = page.locator("#value");
  await shot("1-start");

  // Nothing is selected yet, so a finger that wipes over an item only looks.
  const model = await spot(page, "model");
  const before = await pose(page, "model");
  await drag([along(model, { x: 80, y: 0 })]);
  await letGo();
  expect(await pose(page, "model")).toEqual(before);

  await tap("model");
  await expect(page.locator("#selected")).toContainText("Model");
  await expect(page.locator("#hint")).toBeHidden();
  await spot(page, "knob");
  await shot("2-selected");

  await drag([along(model, { x: 70, y: -40 })]);
  await expect(value).toHaveText(/^\d\.\d\d m$/);
  await shot("3-moving");
  await letGo();
  await expect(value).toBeHidden();
  const moved = await pose(page, "model");
  expect(moved.x).toBeGreaterThan(before.x + 0.2);
  expect(moved.z).toBeLessThan(before.z - 0.1);
  expect(moved).toMatchObject({ liftM: 0, headingDeg: 180, sizeM: 0.8 });

  await drag(pair(await spot(page, "model"), 70, 60));
  await expect(value).toHaveText(/^-?\d+°$/);
  await shot("4-twisting");
  await letGo();
  const twisted = await pose(page, "model");
  expect(Math.abs(twisted.headingDeg - 180)).toBeGreaterThan(15);
  expect(twisted).toEqual({ ...moved, headingDeg: twisted.headingDeg });

  await drag(pair(await spot(page, "model"), 60, 0, 1.6));
  await shot("5-pinching");
  await letGo();
  const pinched = await pose(page, "model");
  expect(pinched.sizeM).toBeGreaterThan(1);
  expect(pinched).toEqual({ ...twisted, sizeM: pinched.sizeM });

  const both = await spot(page, "model");
  await drag(
    [-60, 60].map((x) => along({ x: both.x + x, y: both.y }, { x: 0, y: -90 })),
  );
  await shot("6-two-finger-lift");
  await letGo();
  const lifted = await pose(page, "model");
  expect(lifted.liftM).toBeGreaterThan(0.1);
  expect(lifted).toEqual({ ...pinched, liftM: lifted.liftM });

  await page.getByRole("button", { name: "Done" }).tap();
  await expect(page.locator("#hint")).toHaveText("Tap an item");
  await expect(page.locator("#selected")).toBeHidden();
  await shot("7-done");
  expect(errors).toEqual([]);
});

for (const id of ["model", "picture", "pin"]) {
  test(`turns, sizes and lifts the ${id} by the parts drawn at it`, async ({
    page,
  }, info) => {
    test.slow();
    const { errors, drag, letGo, tap } = await openDesk(page);
    const shot = (/** @type {string} */ name) =>
      page.screenshot({ path: info.outputPath(`${id}-${name}.png`) });
    await tap(id);
    await expect(page.locator("#selected")).toBeVisible();
    const first = await pose(page, id);

    await drag([along(await spot(page, "handle"), { x: 0, y: -80 })]);
    await shot("lifting");
    await letGo();
    const lifted = await pose(page, id);
    expect(lifted.liftM).toBeGreaterThan(0.15);
    expect(lifted).toEqual({ ...first, liftM: lifted.liftM });

    await drag([along(await spot(page, "knob"), { x: 60, y: -20 })]);
    await shot("turning");
    await letGo();
    const turned = await pose(page, id);
    expect(turned.headingDeg).not.toBe(first.headingDeg);
    expect(turned).toEqual({ ...lifted, headingDeg: turned.headingDeg });

    const dot = await spot(page, "dot");
    const item = await spot(page, id);
    const out = { x: Math.sign(dot.x - item.x) * 40, y: 0 };
    await drag([along(dot, out)]);
    await shot("sizing");
    await letGo();
    const sized = await pose(page, id);
    expect(sized.sizeM).toBeGreaterThan(first.sizeM);
    expect(sized).toEqual({ ...turned, sizeM: sized.sizeM });
    await spot(page, id);
    await shot("after");
    expect(errors).toEqual([]);
  });
}

test("says which part of the address it does not know", async ({ page }) => {
  await page.goto("/ar-gestures.html?pan=fly&twist=soft");
  await expect(page.locator("#ignored")).toHaveText(
    "Not known, so left at the default: pan=fly.",
  );
  await expect(page.getByRole("button", { name: "Start AR" })).toBeEnabled();
});
