// @ts-check
/**
 * Why these tests matter: a voice is tried at one word again and again, with
 * the settings and the strip on the screen at once. Whether both find room
 * below the room, whether each part can be reached by a finger, and whether
 * the browser leaves that finger to the strip, only a browser can say.
 */
import { expect, test } from "@playwright/test";
import { onEveryScreen } from "./every-screen.js";
import { handOn, putCompany } from "./theater-phone.js";
import { openTheRoom } from "./theater-room.js";

test.use({ hasTouch: true });

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("./theater-phone.js").Player} Player */

/** Six of them, who speak one after the other.
 * @type {Player[]} */
const COMPANY = ["Squirrel", "King", "Jester", "Fox", "Wolf", "Owl"].map(
  (name, i) => ({
    actorId: name.toLowerCase(),
    libraryId: `builtin:${i < 3 ? name.toLowerCase() : "jester"}`,
    name,
    at: [0.6 * i, 0],
    speaks: [
      [2 * i, 2 * i + 1.5],
      [16 + i, 17 + i],
    ],
  }),
);
const LENGTH_S = 30;

/** The squirrel's sheet is open, and it plays.
 * @param {Page} page
 * @param {number} count how many are in the scene */
async function openSheet(page, count) {
  await openTheRoom(page);
  await putCompany(page, COMPANY.slice(0, count), LENGTH_S);
  await page.goto("/theater.html");
  const { button, isIn, tap } = handOn(page);
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "takes");
  await expect(async () => {
    // It may have opened after the last look. A click waits for a few frames,
    // and one of six figures on a large page takes long without a GPU.
    if (await page.locator(".sheet").isVisible()) return;
    const isAtHand = await button("Voice").isVisible();
    if (!isAtHand) await button("Select the Squirrel").click({ timeout: 3000 });
    await button("Voice").click({ timeout: 3000 });
    await expect(page.locator(".sheet")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
  await expect(button("Pause")).toBeVisible();
  // Every recording was read, and each of them says two things.
  await expect(page.locator(".desk .speech svg")).toHaveCount(2 * count);
  // Every second of the scene is in reach of one tap.
  await page.getByRole("button", { name: "Whole play" }).click();
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
}

/** The second at which the play head stands.
 * @param {Page} page */
const headS = async (page) => {
  const text = (await page.locator(".head b").textContent()) ?? "";
  const [minutes = NaN, seconds = NaN] = text.split(":").map(Number);
  return 60 * minutes + seconds;
};

const PHONE = [
  { width: 360, height: 740 },
  { width: 740, height: 360 },
];
const UNFOLDED = [{ width: 840, height: 900 }];
// The fewest and the most: what is between fits when both do.
// Six figures are drawn slowly without a graphics card: two visits.
for (const { count, where, screens } of [
  { count: 1, where: "every screen", screens: [...PHONE, ...UNFOLDED] },
  { count: 6, where: "a phone, upright and sideways", screens: PHONE },
  { count: 6, where: "an unfolded phone", screens: UNFOLDED },
]) {
  test(`the sheet, ${count} lanes and the room fit ${where}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await page.setViewportSize(screens[0]);
    await openSheet(page, count);
    await onEveryScreen(page, screens, async ({ width, height }) => {
      const path = testInfo.outputPath(`sheet-${width}x${height}.png`);
      await page.screenshot({ path });
      const boxOf = async (/** @type {string} */ selector) => {
        const box = await page.locator(selector).boundingBox();
        if (box === null) throw new Error(`there is no ${selector}`);
        return box;
      };
      const sheet = await boxOf(".sheet");
      const strip = await boxOf(".strip");
      const isSideways = height <= 480;
      // A third of the page is the room's: above both, or beside the sheet.
      expect(strip.y).toBeGreaterThanOrEqual(height / 3 - 1);
      if (isSideways) {
        expect(sheet.x).toBeGreaterThanOrEqual(width / 3);
        expect(strip.x + strip.width).toBeLessThanOrEqual(sheet.x);
      } else {
        expect(sheet.y).toBeGreaterThanOrEqual(height / 3 - 1);
        expect(sheet.y + sheet.height).toBeLessThanOrEqual(strip.y);
      }
      expect(strip.y + strip.height).toBeLessThanOrEqual(height);

      // All of the settings and every mute button come into reach, none
      // smaller than a finger.
      const parts = page.locator(".sheet .slider, .sheet .btn:not(.chips *)");
      for (const part of await parts.all()) {
        await part.scrollIntoViewIfNeeded();
        await expect(part).toBeInViewport({ ratio: 0.99 });
      }
      const mutes = page.locator(".mute");
      await expect(mutes).toHaveCount(count);
      for (const mute of await mutes.all()) {
        await mute.scrollIntoViewIfNeeded();
        await expect(mute).toBeInViewport({ ratio: 0.99 });
        const { width: w = 0, height: h = 0 } =
          (await mute.boundingBox()) ?? {};
        expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
      }
    });
  });
}

test("a finger jumps to a word again and again, and lets others in", async ({
  page,
}) => {
  test.setTimeout(90_000);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 360, height: 740 });
  await openSheet(page, 3);
  const sheet = page.locator(".sheet");
  const mute = (/** @type {string} */ name) =>
    page.getByRole("button", { name: `Mute ${name}` });
  await expect(mute("Squirrel")).toHaveAttribute("aria-pressed", "false");
  await expect(mute("King")).toHaveAttribute("aria-pressed", "true");

  const blocks = page.locator(".desk .block");
  // Onto the squirrel's take, and onto that of another one.
  for (const [lane, second] of [
    [0, 16],
    [2, 5],
    [1, 20],
  ]) {
    const box = await blocks.nth(lane ?? 0).boundingBox();
    if (box === null) throw new Error("there is no take");
    const x = box.x + (box.width * ((second ?? 0) + 0.5)) / LENGTH_S;
    await page.touchscreen.tap(x, box.y + box.height / 2);
    await expect
      .poll(() => headS(page), { intervals: [20] })
      .toBeGreaterThanOrEqual(second ?? 0);
    expect(await headS(page)).toBeLessThan((second ?? 0) + 4);
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(sheet).toContainText("The Squirrel");
  }

  // The browser leaves a finger that goes sideways to the strip: on the time
  // marks it moves the play head.
  const box = await blocks.first().boundingBox();
  if (box === null) throw new Error("there is no take");
  const glass = await page.context().newCDPSession(page);
  const marks = await page.locator(".ruler").boundingBox();
  if (marks === null) throw new Error("there are no time marks");
  const y = marks.y + marks.height / 2;
  const touch = (
    /** @type {"touchStart" | "touchMove" | "touchEnd"} */ type,
    /** @type {number | null} */ second,
  ) =>
    glass.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        second === null
          ? []
          : [{ x: box.x + (box.width * second) / LENGTH_S, y }],
    });
  await touch("touchStart", 3);
  for (let s = 4; s <= 24; s += 2) await touch("touchMove", s + 0.5);
  await expect.poll(() => headS(page)).toBeGreaterThanOrEqual(24);
  await touch("touchEnd", null);
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();

  await mute("King").tap();
  await expect(mute("King")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Way A" }).tap();
  await expect(page.getByRole("button", { name: "Way A" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Done", exact: true }).tap();
  await expect(sheet).toBeHidden();
  for (const name of ["Squirrel", "King", "Jester"]) {
    await expect(mute(name)).toHaveAttribute("aria-pressed", "false");
  }
  expect(errors).toEqual([]);
});
