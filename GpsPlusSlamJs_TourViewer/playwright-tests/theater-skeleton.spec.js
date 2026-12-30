// @ts-check
import { expect, test } from "@playwright/test";

import { makeCharacter } from "./character-sheet.js";

/**
 * Why this test matters: the rules of the skeleton have unit tests, but only a
 * browser shows that a finger on a zoomed picture arrives at the point it is
 * on, that the names can be read on a phone, and that a copy follows.
 */

/** @typedef {import("@playwright/test").Page} Page */

/** @template T @param {Page} page @param {(probe: any) => T} what */
const ask = (page, what) =>
  page.evaluate(`(${what.toString()})(/** @type {any} */ (window).__skeleton)`);
/** @param {Page} page */
async function isReady(page) {
  await page.waitForFunction(() => "__skeleton" in window);
  await expect
    .poll(() => ask(page, (p) => p.isReady()), { timeout: 20_000 })
    .toBe(true);
}

/** @param {Page} page @param {{x: number, y: number}} from
 *  @param {{x: number, y: number}} to */
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
}

test("names, a point after zooming in, a copy beside, and a setting @pr", async ({
  page,
}) => {
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "Ada, arms apart" }).click();
  await expect(page.locator("#figure")).toHaveText("Ada, arms apart");
  await isReady(page);

  // All fifteen names, none over another one.
  const names = page.locator(".name:visible");
  await expect(names).toHaveCount(15);
  const boxes = await names.evaluateAll((all) =>
    all.map((one) => one.getBoundingClientRect().toJSON()),
  );
  boxes.forEach((a, i) => {
    expect(a.left).toBeGreaterThanOrEqual(0);
    expect(a.right).toBeLessThanOrEqual(390);
    for (const b of boxes.slice(i + 1)) {
      const isApart =
        a.right <= b.left ||
        b.right <= a.left ||
        a.bottom <= b.top + 0.5 ||
        b.bottom <= a.top + 0.5;
      expect(isApart).toBe(true);
    }
  });

  // Zoomed in on a hand, which then goes as far as the finger does.
  const far = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  const before = /** @type {any} */ (await ask(page, (p) => p.state().view));
  // A wheel tells whole pixels only.
  const wheel = { x: Math.round(far.x), y: Math.round(far.y) };
  await page.mouse.move(wheel.x, wheel.y);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -240);
  await expect
    .poll(() => ask(page, (p) => p.state().view.px))
    .toBeGreaterThan(2000);
  const hand = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  const { px } = /** @type {any} */ (await ask(page, (p) => p.state().view));
  const times = px / before.px;
  expect(hand.x).toBeCloseTo(wheel.x + (far.x - wheel.x) * times, 0);
  expect(hand.y).toBeCloseTo(wheel.y + (far.y - wheel.y) * times, 0);
  await drag(
    page,
    { x: hand.x + 6, y: hand.y + 6 },
    { x: hand.x + 66, y: hand.y + 86 },
  );
  await expect(page.locator('[data-point="handR"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(async () => {
      const at = /** @type {any} */ (
        await ask(page, (p) => p.pointAt("handR"))
      );
      return Math.hypot(at.x - hand.x - 60, at.y - hand.y - 80);
    })
    .toBeLessThan(1);
  await page.mouse.up();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  // Everything, then the figure again, and a copy right beside it.
  await page.getByRole("button", { name: "Show everything" }).click();
  await page.getByRole("button", { name: "Show the figure" }).click();
  await expect(page.locator(".name:visible")).toHaveCount(15);
  const copy = /** @type {any} */ (await ask(page, (p) => p.copyAt("turning")));
  const beside = { x: 330, y: 340 };
  // By its chest: its middle is at the edge of what the card leaves free.
  await drag(page, { x: copy.x, y: copy.y - 40 }, { x: 330, y: 300 });
  await page.mouse.up();
  const now = /** @type {any} */ (await ask(page, (p) => p.copyAt("turning")));
  expect(Math.hypot(now.x - beside.x, now.y - beside.y)).toBeLessThan(1);
  // Its ring turns it.
  const knob = /** @type {any} */ (await ask(page, (p) => p.knobAt()));
  await drag(page, knob, { x: knob.x - 60, y: knob.y - 10 });
  await page.mouse.up();
  await expect
    .poll(() => ask(page, (p) => p.state().moved.turning.turnDeg))
    .toBeGreaterThan(180);

  // The walk of an arm that is held still.
  const swing = () =>
    ask(page, (p) => {
      const all = [0, 0.2, 0.4, 0.6].map(
        (part) => p.momentOf("walking", part).limbs.armR.upper,
      );
      return Math.max(...all) - Math.min(...all);
    });
  await expect.poll(swing).toBeGreaterThan(0.1);
  await page.locator('[data-point="elbowR"]').click();
  await page.getByRole("button", { name: "is held still" }).click();
  await expect.poll(swing).toBe(0);

  // Something stiff in the other hand, and one end of it dragged.
  await page.locator('[data-point="handL"]').click();
  await page.getByRole("button", { name: "something stiff" }).click();
  await expect(page.locator('[data-point="tipL"]')).toBeVisible();
  const tip = /** @type {any} */ (await ask(page, (p) => p.pointAt("tipL")));
  await drag(page, tip, { x: tip.x + 12, y: tip.y - 20 });
  await page.mouse.up();
  const held = () => ask(page, (p) => p.state().skeleton.held.L.tip);
  const dragged = await held();
  await expect(page.locator('[data-point="tipL"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(errors).toEqual([]);

  // All of it is there again.
  await page.reload();
  await isReady(page);
  expect(
    await ask(page, (p) => p.state().moved.turning.turnDeg),
  ).toBeGreaterThan(180);
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "Ada, arms apart" }).click();
  await expect(page.locator("#figure")).toHaveText("Ada, arms apart");
  await isReady(page);
  expect(await held()).toEqual(dragged);
});

// Why: the skeleton is kept by one page, put into a file and taken away by
// another, and read again by the first. Only a browser has all of them, with
// the storage that they share.
test("a corrected point goes with the character's file and comes back with it", async ({
  page,
}) => {
  const kept = () =>
    page.evaluate(() =>
      Object.entries(localStorage).filter(([key]) =>
        key.startsWith("theater-skeleton.saved:"),
      ),
    );
  const openRita = async () => {
    await page.goto("/theater-skeleton.html");
    await isReady(page);
    await page.locator("#figure").click();
    await page
      .locator("#who")
      .getByRole("button", { name: "Ranger Rita" })
      .click();
    await expect(page.locator("#figure")).toHaveText("Ranger Rita");
    await isReady(page);
  };
  const hand = () => ask(page, (p) => p.state().skeleton.points.handR);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/characters.html");
  await page.locator("#makeBtn").click();
  await makeCharacter(page, page, "Ranger Rita");

  await openRita();
  const guessed = await hand();
  const at = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  await drag(page, at, { x: at.x + 14, y: at.y - 24 });
  await page.mouse.up();
  const corrected = await hand();
  expect(corrected).not.toEqual(guessed);
  const [[oldKey, text]] = await kept();

  await page.goto("/characters.html");
  const row = page.locator("#libList li", { hasText: "Ranger Rita" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    row.locator('[data-act="file"]').click(),
  ]);
  const file = await download.path();
  await row.locator('[data-act="delete"]').click();
  await row.locator("[data-ok]").click();
  await expect(row).toHaveCount(0);
  expect(await kept()).toEqual([]);

  await page.locator("#impFile").setInputFiles(file);
  await expect(row).toBeVisible();
  const [[newKey, again]] = await kept();
  expect(newKey).not.toBe(oldKey);
  expect(JSON.parse(again)).toEqual(JSON.parse(text));
  await openRita();
  expect(await hand()).toEqual(corrected);
});
