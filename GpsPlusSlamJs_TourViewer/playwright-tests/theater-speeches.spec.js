// @ts-check
/**
 * Why this test matters: a finger that pulls a speech is on glass, and the
 * browser has its own ideas of what it wants there. Only in a browser is seen
 * whether it leaves the finger, and two of them, to the strip, and whether
 * the changed play is heard afterwards.
 */
import { expect, test } from "@playwright/test";
import { handOn, putCompany } from "./theater-phone.js";
import { openTheRoom } from "./theater-room.js";

test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

/** @typedef {import("@playwright/test").Page} Page */

/** @type {import("./theater-phone.js").Player[]} */
const TWO = [
  { actorId: "king", name: "King", at: [-0.5, 0], speaks: [[1, 3]] },
  {
    ...{ actorId: "jester", name: "Jester", at: [0.5, 0] },
    speaks: [
      [5, 7],
      [9, 10],
    ],
  },
];

/** Fingers on the glass.
 * @param {Page} page */
async function touchOf(page) {
  const glass = await page.context().newCDPSession(page);
  return (
    /** @type {"touchStart" | "touchMove" | "touchEnd"} */ type,
    /** @type {[number, number][]} */ ...points
  ) =>
    glass.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
}

/** @param {Page} page
 *  @param {number} n */
async function boxOf(page, n) {
  const box = await page.locator(".speech").nth(n).boundingBox();
  if (box === null) throw new Error("there is no such speech");
  return box;
}

test("a speech is moved by touch, heard, and undone", async ({ page }) => {
  test.setTimeout(60_000);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openTheRoom(page);
  await putCompany(page, TWO, 14);
  await page.goto("/theater.html");
  const { button, isIn, tap } = handOn(page);
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "takes");
  await expect(page.locator(".speech")).toHaveCount(3);
  const touch = await touchOf(page);

  // Two fingers zoom in on the jester's first speech.
  const before = await boxOf(page, 1);
  const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];
  await touch("touchStart", [x - 15, y], [x + 15, y]);
  for (let i = 1; i <= 5; i++) {
    await touch("touchMove", [x - 15 - 2 * i, y], [x + 15 + 2 * i, y]);
  }
  await touch("touchEnd");
  await expect
    .poll(async () => (await boxOf(page, 1)).width)
    .toBeGreaterThan(1.5 * before.width);

  // One finger pulls it to the king's last word, by its grip.
  const now = await boxOf(page, 1);
  const last = await boxOf(page, 2);
  const grip = [now.x - 13, y];
  const at = (/** @type {number} */ by) =>
    /** @type {[number, number]} */ ([(grip[0] ?? 0) + by, y]);
  await touch("touchStart", at(0));
  for (let by = -5; by >= -45; by -= 5) await touch("touchMove", at(by));
  await expect(page.locator(".pull")).toBeVisible();
  await expect(page.locator(".pull")).toHaveText(/^[\d.]+\ss/);
  await expect(button("Play the scene")).toBeVisible();
  const pulled = await boxOf(page, 1);
  expect(now.x - pulled.x).toBeCloseTo(40, -1);
  // What comes after it goes along.
  expect(last.x - (await boxOf(page, 2)).x).toBeCloseTo(now.x - pulled.x, 0);
  await touch("touchEnd");

  // It plays by itself, from before the gap, and goes on.
  await expect(button("Pause")).toBeVisible();
  await expect(page.locator(".pull")).toBeHidden();
  const time = () => page.locator(".time").textContent();
  const first = await time();
  await expect.poll(time).not.toBe(first);

  await button("Pause").click();
  await button("Undo move Jester").click();
  await expect(button("Pause")).toBeVisible();
  await button("Pause").click();
  await expect(button("Redo move Jester")).toBeVisible();
  expect(errors).toEqual([]);
});

test("pauses are tidied by touch: shown, left, kept and undone", async ({
  page,
}) => {
  test.setTimeout(60_000);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openTheRoom(page);
  await putCompany(page, TWO, 14);
  await page.goto("/theater.html");
  const { button, isIn, tap } = handOn(page);
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "takes");
  await expect(page.locator(".speech")).toHaveCount(3);
  // The jester comes in 2 s after the king, and rests for 2 s himself.
  const offer = button("Tidy up 2 pauses");
  await expect(offer).toBeVisible();
  const { height = 0 } = (await offer.boundingBox()) ?? {};
  expect(height).toBeGreaterThanOrEqual(44);
  await expect(page.locator(".acts .btn--accent")).toHaveCount(1);
  // How far the last speech is from the first, in seconds: the size of the
  // lanes may change.
  const apartS = async () => {
    const [first, last] = [await boxOf(page, 0), await boxOf(page, 2)];
    return (2 * (last.x - first.x)) / first.width;
  };
  const before = await apartS();

  await offer.tap();
  await expect(button("Pause")).toBeVisible();
  await expect(page.locator(".short-numbers span")).toHaveCount(2);
  await expect(page.locator(".short-numbers span").first()).toBeVisible();
  await expect(page.locator(".acts .btn--accent")).toHaveText("Keep");
  await expect.poll(apartS).toBeLessThan(before - 2);

  await expect(async () => {
    const leave = button("Leave it as it was");
    if (await leave.isVisible()) await leave.tap();
    await expect(leave).toBeHidden({ timeout: 500 });
  }).toPass();
  await expect(page.locator(".short-numbers span")).toHaveCount(0);
  await expect(button("Play the scene")).toBeVisible();
  await expect.poll(apartS).toBeCloseTo(before, 1);

  // A tap right after a change of the dock is not meant for what is new there.
  await expect(async () => {
    if (await offer.isVisible()) await offer.tap();
    await expect(button("Keep")).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(async () => {
    if (await button("Keep").isVisible()) await button("Keep").tap();
    await expect(button("Undo tidying up")).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(offer).toBeHidden();
  await expect.poll(apartS).toBeLessThan(before - 2);
  await expect(async () => {
    const undo = button("Undo tidying up");
    if (await undo.isVisible()) await undo.tap();
    await expect(undo).toBeHidden({ timeout: 500 });
  }).toPass();
  await expect.poll(apartS).toBeCloseTo(before, 1);
  await expect(offer).toBeVisible();
  expect(errors).toEqual([]);
});
