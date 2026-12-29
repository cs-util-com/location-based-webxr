// @ts-check
/**
 * Why this test matters: a person speaks the lines of the squirrel and leads it
 * onto a chair in the same take. From the depth of the phone to the figure that
 * plays, each part is tested on its own; only here do they run together, with
 * the browser's recorder, disk and frames, as they come.
 */
import { expect, test } from "@playwright/test";
import { handOn } from "./theater-phone.js";
import { CHAIR, drawn, glide, hold, openTheRoom } from "./theater-room.js";

test.use({ hasTouch: true, viewport: { width: 412, height: 915 } });

/** The phone looks down like this, degrees; what it leads is 0.6 m before it.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {import("./theater-room.js").Held} */
function leading(x, y, z) {
  const pitch = -35;
  const down = (pitch * Math.PI) / 180;
  const eye = /** @type {[number, number, number]} */ ([
    x,
    y - 0.6 * Math.sin(down),
    z + 0.6 * Math.cos(down),
  ]);
  return { eye, pitch };
}
const FREE = leading(0, 0.2, -0.3);
const BEFORE = leading(CHAIR.x, 0.1, -0.45);
const PRESSED = leading(CHAIR.x, -0.13, -0.45);
const OVER = leading(CHAIR.x, CHAIR.topM + 0.35, CHAIR.z);
const ABOVE = leading(CHAIR.x, CHAIR.topM + 0.15, CHAIR.z);

/** How high the only figure comes within so many seconds, metres.
 * @param {import("@playwright/test").Page} page
 * @param {number} seconds */
const highest = (page, seconds) =>
  page.evaluate(async (lastsS) => {
    let most = -Infinity;
    const endsMs = performance.now() + 1000 * lastsS;
    while (performance.now() < endsMs) {
      await new Promise(requestAnimationFrame);
      const [feet] = window["__drawn"](false);
      most = Math.max(most, feet[1]);
    }
    return most;
  }, seconds);

/** What the log on the disk says of the led take.
 * @param {import("@playwright/test").Page} page */
const takeLedIn = (page) =>
  page.evaluate(async () => {
    const disk = await navigator.storage.getDirectory();
    const root = await disk.getDirectoryHandle("theater");
    for await (const folder of root.values()) {
      if (folder.kind !== "directory") continue;
      const file = await folder.getFileHandle("log.json");
      const { pages } = JSON.parse(await (await file.getFile()).text());
      return pages
        .flatMap((/** @type {{ entries: any[] }} */ one) => one.entries)
        .find((/** @type {any} */ entry) => entry.kind === "take led");
    }
  });

test("a squirrel is led onto a chair while its lines are recorded", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openTheRoom(page, { hasChair: true, hasDepth: true });
  await page.goto("/theater.html");
  const { button, isIn, tap, hold: endTake } = handOn(page);
  const shot = (/** @type {string} */ name) =>
    page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
  const feet = async () => {
    const all = await drawn(page, "figures");
    expect(all).toHaveLength(1);
    return /** @type {[number, number, number]} */ (all[0]);
  };
  const isOnChair = async () => {
    const [x, y, z] = await feet();
    expect(Math.abs(y - CHAIR.topM)).toBeLessThan(0.05);
    expect(Math.abs(x - CHAIR.x)).toBeLessThan(CHAIR.halfX);
    expect(Math.abs(z - CHAIR.z)).toBeLessThan(CHAIR.halfZ);
  };

  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "choosing");
  await hold(page, { eye: [0.3, 1.3, 0.3], pitch: -45 });
  await tap("Add the Squirrel", "ready");
  await tap("Record the Squirrel", "countdown");
  await expect(page.locator(".count")).toContainText(
    "Lead it with your phone: press down to duck, swing up to jump.",
  );
  await glide(page, [[0.8, FREE]]);
  // It is seen where it is led, and comes down to the floor.
  await expect.poll(async () => (await feet())[1]).toBeLessThan(0.05);
  await shot("count");

  await isIn("recording", 15_000);
  await glide(page, [[1, BEFORE]]);
  await shot("walk");
  await glide(page, [
    [0.4, PRESSED],
    [0.3, PRESSED],
  ]);
  await shot("duck");
  const [highestM] = await Promise.all([
    highest(page, 0.95),
    glide(page, [
      [0.35, OVER],
      [0.6, ABOVE],
    ]),
  ]);
  // Lifted by its strings alone it comes no higher than 0.05 m over the seat.
  expect(highestM).toBeGreaterThan(CHAIR.topM + 0.12);
  await expect(isOnChair).toPass({ timeout: 5000 });
  await shot("chair");
  await expect(page.locator(".rec")).toHaveText(/0:0[2-9]/, {
    timeout: 15_000,
  });
  const led = await feet();
  await endTake();
  await tap("Keep", "kept");
  // It did not only stand on what the hit test sees: the mesh was there.
  await expect
    .poll(() => takeLedIn(page))
    .toMatchObject({ meshAgeAtEndS: expect.any(Number) });

  // Played from its start on the floor, it ends where it was led to.
  expect((await feet())[1]).toBeLessThan(0.05);
  await button("Play the scene").click();
  await expect(isOnChair).toPass({ timeout: 15_000 });
  await expect(button("Play the scene")).toBeVisible({ timeout: 15_000 });
  const played = await feet();
  led.forEach((v, i) =>
    expect(Math.abs(v - (played[i] ?? 9))).toBeLessThan(0.05),
  );
  await shot("played");
  expect(errors).toEqual([]);
});
