// @ts-check
/**
 * Why these tests matter: a person who has just acted stands where the figure
 * stands. What they see of it, a finger has to find, on every screen and
 * however the phone is held; the other specs replace the camera and the hit
 * tests, so only here do the page's own ones run in a browser. And everybody who
 * acts at the same spot stands in the others: each has to be in reach.
 */
import { expect, test } from "@playwright/test";
import { handOn, putCompany } from "./theater-phone.js";
import {
  drawn,
  fingersOn,
  hold,
  onPage,
  openTheRoom,
  partOn,
  ringOf,
  seenOf,
} from "./theater-room.js";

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

/** A finger from `at`, straight by so much, px.
 * @param {{ x: number, y: number }} at
 * @param {number} dx
 * @param {number} dy */
const straight = (at, dx, dy) => (/** @type {number} */ share) => ({
  x: at.x + dx * share,
  y: at.y + dy * share,
});

/** What has to be there.
 * @template T
 * @param {T | null} it
 * @returns {T} */
function sure(it) {
  if (it === null) throw new Error("it is not in the picture");
  return it;
}

/** Taps until `who` is at hand: a tap that comes at once after a change is
 *  left out.
 * @param {Page} page
 * @param {() => Promise<void>} tap
 * @param {string} who */
const tapFor = (page, tap, who) =>
  expect(async () => {
    const name = page.locator(".badge");
    if ((await name.textContent()) !== who) await tap();
    await expect(name).toHaveText(who, { timeout: 1000 });
  }).toPass({ timeout: 15_000 });

for (const size of [SIZES[0], SIZES[2]]) {
  test(`three who stand in one another are each taken and moved, ${size.width} px wide`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(size);
    await acted(page, ["King", "Jester", "Squirrel"]);
    await hold(page, { eye: [0.3, 1.5, 2.6], yaw: 5, pitch: -22 });
    const fingers = await fingersOn(page);
    const name = page.locator(".badge");
    const words = page.locator(".dock p");

    await expect(words).toContainText("Tap a figure or its name to move it");
    const chest = sure(await onPage(page, [0, 1, 0]));
    const tapChest = () => page.touchscreen.tap(chest.x, chest.y);
    await tapFor(page, tapChest, "King");
    await expect(words).toContainText("Tap again for the next one");
    await tapFor(page, tapChest, "Jester");
    await tapFor(page, tapChest, "King");
    for (const who of ["Squirrel", "King"]) {
      const called = page.getByRole("button", { name: `Select the ${who}` });
      await tapFor(page, () => called.tap({ timeout: 3000 }), who);
      await expect(words).toContainText(`Drag anywhere to move the ${who}.`);
    }

    // One finger, beside everybody.
    const open = { x: size.width * 0.2, y: size.height * 0.2 };
    const before = sure(await ringOf(page));
    await fingers.go([straight(open, 60, 20)]);
    await expect(page.locator(".deck")).toHaveClass(/away/);
    await fingers.lift();
    await expect(words).toContainText("The whole path of the King moved along");
    const after = sure(await ringOf(page));
    expect(after.x).toBeGreaterThan(before.x + 0.08);
    // It stands on the floor as before.
    expect(after.y).toBeCloseTo(before.y, 2);

    // Two fingers.
    const right = { x: open.x + 80, y: open.y };
    await fingers.go([straight(open, -20, 0), straight(right, 20, 0)]);
    await expect(name).toHaveText(/^1[2-6]\d %$/);
    await fingers.lift();
    await expect(words).toHaveText("The size is held by the pin at 0:00.");

    // The parts that are drawn.
    /** @type {["knob" | "dot" | "handle", number, number, RegExp, string][]} */
    const PARTS = [
      ["knob", 50, -10, /^\d+°$/, "turn"],
      ["dot", 30, 0, /^\d+ %$/, "size"],
      ["handle", 0, -60, /^\+0\.\d\d m$/, "height"],
    ];
    for (const [part, dx, dy, value, what] of PARTS) {
      const at = sure(await partOn(page, part));
      await fingers.go([straight(at, dx, dy)]);
      await expect(name).toHaveText(value);
      await fingers.lift();
      await expect(words).toHaveText(`The ${what} is held by the pin at 0:00.`);
    }
    // Its ring goes up with it: that is the level on which it is moved next.
    expect(sure(await ringOf(page)).y).toBeGreaterThan(before.y + 0.05);
  });
}

test("a scene is seen where it will stand, put down there and moved", async ({
  page,
}, testInfo) => {
  // Why this test matters: whoever confirms has only the ghosts to go by. A
  // unit test pretends the ring and the room; here they are the framework's.
  test.setTimeout(90_000);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openTheRoom(page);
  // They acted far from where their stage was.
  const cast = [
    ["king", "King", 4],
    ["jester", "Jester", 5],
  ].map(([actorId, name, x], i) => ({
    ...{ actorId: String(actorId), name: String(name) },
    at: /** @type {[number, number]} */ ([Number(x), -3]),
    speaks: /** @type {[number, number][]} */ ([[i, i + 1]]),
  }));
  await putCompany(page, cast, 4);
  await page.goto("/theater.html");
  const { button, isIn, tap } = handOn(page);
  const EYE_M = 1.4;
  /** The phone looks 45 degrees down, so the ring lies `EYE_M` ahead of it.
   *  Gives the ghosts once they have come to rest around it.
   * @param {[number, number]} from
   * @param {number} [yaw] */
  const walk = async ([x, z], yaw = 0) => {
    await hold(page, { eye: [x, EYE_M, z], yaw, pitch: -45 });
    const turn = (yaw * Math.PI) / 180;
    const ring = [x - EYE_M * Math.sin(turn), 0, z - EYE_M * Math.cos(turn)];
    await expect
      .poll(async () => {
        const [a, b] = await drawn(page, "ghosts");
        if (a === undefined || b === undefined) return Infinity;
        const off = ring.map((v, i) => ((a[i] ?? 0) + (b[i] ?? 0)) / 2 - v);
        // Both beside the ring as it is seen from here.
        const ahead = Math.sin(turn) * ((b[0] ?? 0) - (a[0] ?? 0));
        const side = Math.cos(turn) * ((b[2] ?? 0) - (a[2] ?? 0));
        return Math.hypot(...off, ahead + side);
      })
      .toBeLessThan(0.0005);
    return drawn(page, "ghosts");
  };
  const farthest = (/** @type {number[][]} */ a, /** @type {number[][]} */ b) =>
    Math.max(...a.flat().map((v, i) => Math.abs(v - (b.flat()[i] ?? 9))));
  const figures = async () => {
    await expect
      .poll(async () => (await drawn(page, "figures")).length)
      .toBe(2);
    return drawn(page, "figures");
  };

  await button("Start AR").click();
  await isIn("placing");
  const ahead = await walk([0, 0]);
  const aside = await walk([1.4, -1.4], 90);
  // The scene has turned with the person, about the same spot.
  expect(farthest(ahead, aside)).toBeGreaterThan(0.4);
  await page.screenshot({ path: testInfo.outputPath("ghosts.png") });
  await tap("Put the stage here", "takes");
  const placed = await figures();
  expect(farthest(placed, aside)).toBeLessThan(0.001);
  expect(await drawn(page, "ghosts")).toEqual([]);

  // Back again, and it stands where it was.
  await tap("Move the stage", "placing");
  await walk([-1, 1]);
  await tap("Leave it where it was", "takes");
  expect(farthest(await figures(), placed)).toBeLessThan(1e-6);

  await tap("Move the stage", "placing");
  await walk([-1, 1]);
  // No floor: nobody is seen, and nothing can be confirmed.
  await hold(page, { eye: [-1, EYE_M, 1], pitch: 20 });
  await expect(button("Put the stage here")).toBeDisabled();
  expect(await drawn(page, "ghosts")).toEqual([]);
  const elsewhere = await walk([-1, 1]);
  await tap("Put the stage here", "takes");
  expect(farthest(await figures(), elsewhere)).toBeLessThan(0.001);
  expect(errors).toEqual([]);
});
