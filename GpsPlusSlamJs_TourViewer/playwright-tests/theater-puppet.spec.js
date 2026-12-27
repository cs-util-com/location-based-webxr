// @ts-check
import { expect, test } from "@playwright/test";

/**
 * Why this test matters: the way of the figure has unit tests, but only a
 * browser shows that a pointer and a wheel arrive at it, that the page draws
 * its room, and that the one button plays again what was just led.
 */

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {[number, number, number]} Point */

const SEAT_M = 0.45;

/** @param {Page} page */
const figure = (page) =>
  page.evaluate(() => /** @type {any} */ (window).__puppet?.state());

/** The hand goes there within `ms`, softly at both ends. In the page: a swing
 *  is judged by its speed, and the way from here to there is too slow.
 * @param {Page} page @param {Point} from @param {Point} to @param {number} ms */
const lead = (page, from, to, ms) =>
  page.evaluate(async ([a, b, lasts]) => {
    const { lead: go } = /** @type {any} */ (window).__puppet;
    const start = performance.now();
    for (let k = 0; k < 1;) {
      await new Promise(requestAnimationFrame);
      k = Math.min(1, (performance.now() - start) / lasts);
      const soft = k * k * (3 - 2 * k);
      go(a.map((v, i) => v + ((b[i] ?? 0) - v) * soft));
    }
  }, /** @type {const} */ ([from, to, ms]));

test("@pr leads over the floor, ducks, jumps onto the chair and replays", async ({
  page,
}) => {
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/theater-puppet.html?jump=quick");
  // This browser has no AR.
  await page.getByRole("button", { name: "Try it in a made room" }).click();
  await expect.poll(() => figure(page)).toMatchObject({ doing: "standing" });

  // The pointer leads it over the floor.
  const spot = await page.evaluate(() =>
    /** @type {any} */ (window).__puppet.onPage([0.47, 0.2, 0.3]),
  );
  await page.mouse.move(spot.x, spot.y);
  await expect
    .poll(async () => (await figure(page)).feet[0])
    .toBeCloseTo(0.47, 1);
  expect(await figure(page)).toMatchObject({ doing: "standing", groundY: 0 });

  // The wheel presses it down.
  await page.mouse.wheel(0, 420);
  await expect.poll(() => figure(page)).toMatchObject({ doing: "ducked" });

  await lead(page, [0.47, -0.12, 0.2], [0.47, 0.75, -0.37], 350);
  await expect
    .poll(() => figure(page))
    .toMatchObject({ doing: "standing", squash: 0 });
  expect((await figure(page)).feet[1]).toBeCloseTo(SEAT_M, 2);

  await page.getByRole("button", { name: "Replay the last" }).click();
  // The whole of it again, twice. Watched in the page: a duck is short.
  const played = await page.evaluate(async () => {
    const { state } = /** @type {any} */ (window).__puppet;
    /** @type {string[]} */
    const seen = [];
    for (const start = performance.now(); performance.now() - start < 25_000;) {
      await new Promise(requestAnimationFrame);
      const { doing, feet } = state();
      const now =
        doing === "standing" && feet[1] > 0.4 ? "on the chair" : doing;
      if (seen.at(-1) !== now) seen.push(now);
      if (seen.filter((one) => one === "on the chair").length === 2) break;
    }
    return seen.filter((one) => one !== "carried");
  });
  const once = ["standing", "ducked", "flying", "on the chair"];
  expect(played).toEqual([...once, ...once]);
  await page.getByRole("button", { name: "Lead it again" }).click();
  await expect(page.getByLabel("How far in front")).toBeVisible();

  // The values, and what was not taken of the address.
  await page.getByText("Values in use").click();
  await expect(page.locator("#values")).toContainText("jump=1 ");
  await expect(page.locator("#values")).toContainText("jump=quick");
  for (const target of await page
    .locator("button:visible, summary:visible, input:visible")
    .all()) {
    const box = await target.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  expect(errors).toEqual([]);
});
