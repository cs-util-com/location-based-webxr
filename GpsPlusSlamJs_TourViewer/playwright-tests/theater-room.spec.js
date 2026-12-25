// @ts-check
/**
 * Why these tests matter: a person who has just acted stands where the figure
 * stands. What they see of it, a finger has to find, on every screen and
 * however the phone is held; the other specs replace the camera and the hit
 * tests, so only here do the page's own ones run in a browser.
 */
import { expect, test } from "@playwright/test";
import { handOn } from "./theater-phone.js";
import { hold, openTheRoom, seenOf } from "./theater-room.js";

test.use({ hasTouch: true, viewport: { width: 412, height: 915 } });

/** A phone upright and sideways, and one that is unfolded. */
const SIZES = [
  { width: 412, height: 915 },
  { width: 915, height: 412 },
  { width: 832, height: 750 },
  { width: 750, height: 832 },
];
/** Of the king, metres. */
const TALL_M = 1.7;

/** @typedef {import("@playwright/test").Page} Page */

/** These act one after the other, all from the same spot, and the takes are
 *  open.
 * @param {Page} page
 * @param {string[]} names */
async function acted(page, names) {
  await openTheRoom(page);
  await page.goto("/theater.html");
  const { button, isIn, tap, act, hold: endTake } = handOn(page);
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "choosing");
  // From here on the stage's middle is right below the phone.
  await hold(page, { eye: [0, 1.2, 0] });
  for (const [i, name] of names.entries()) {
    if (i > 0) await tap("Next character", "choosing");
    await tap(`Add the ${name}`, "ready");
    await act(name);
    await endTake();
    await tap("Keep", "kept");
  }
  await tap("Open the takes", "takes");
}

test("whoever is seen is taken by a tap, however near and on every screen", async ({
  page,
}) => {
  test.setTimeout(240_000);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await acted(page, ["King"]);
  const overlay = page.locator("#ar-overlay");
  const isAtHand = async () =>
    (await overlay.getAttribute("data-hand")) !== null;
  /** @type {string[]} */
  const missed = [];
  let seen = 0;
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const far of [0.3, 0.7, 1.5]) {
      for (const pitch of [-30, 0, 30]) {
        await hold(page, { eye: [0, 1.2, far], pitch });
        const at = await seenOf(page, [0, 0, 0], TALL_M);
        if (at === null) continue;
        seen += 1;
        // A tap that comes at once after a change is left out.
        await expect(async () => {
          await page.touchscreen.tap(at.x, at.y);
          expect(await isAtHand()).toBe(true);
        })
          .toPass({ timeout: 3000 })
          .catch(() =>
            missed.push(`${size.width}x${size.height}, ${far} m, ${pitch}°`),
          );
        const done = page.getByRole("button", { name: "Done", exact: true });
        await expect(async () => {
          if (await isAtHand()) await done.click({ timeout: 3000 });
          expect(await isAtHand()).toBe(false);
        }).toPass({ timeout: 20_000 });
      }
    }
  }
  expect(missed).toEqual([]);
  expect(seen).toBeGreaterThan(25);
  expect(errors).toEqual([]);
});
