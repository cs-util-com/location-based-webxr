// @ts-check
/**
 * Why this test matters: the page takes its layout from its prototype
 * (`public/prototypes/theater-flow-b-timeline/`), and a page can lose every
 * gap and still pass a test that asks only whether a button is there. This
 * one walks both through the same states and pins the strip, the dock and the
 * one main button, on a narrow phone, on a phone held sideways and on a
 * desktop.
 *
 * It leaves a picture of the page and one of the prototype of each state in
 * the test's output, to be looked at side by side. AR's picture is not in
 * them: the page has none here.
 *
 * The open strip is not that of this prototype as soon as there is a take: in
 * it speeches are moved and cropped, for which it has a zoomed view, the whole
 * play above that and its own row of what there is to do, after another
 * prototype (`public/prototypes/theater-timeline-2/`). It is higher, so in
 * these states its lower edge and both sides are compared, and the main button
 * by how far it stands above the strip.
 *
 * What the page says and the prototype does not, that the browser may clear
 * the recordings, is looked at in the page alone. That a figure can be moved
 * it says in most states: its words may need a line more.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { onEveryScreen } from "./every-screen.js";
import { areApart, handOn, replaceTheDevice } from "./theater-phone.js";

const SIZES = [
  { width: 360, height: 670 },
  { width: 800, height: 360 },
  { width: 1280, height: 800 },
];

/** Every state is looked at, also after one that is not in place. */
const check = expect.configure({ soft: true });

/** The prototype loads three from here: the copy of this package is given. */
const THREE = /^https:\/\/unpkg\.com\/three@[\d.]+\/build\/([\w.]+\.js)$/;
const THREE_HERE = fileURLToPath(
  new URL("../node_modules/three/build/", import.meta.url),
);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ left: number, top: number, right: number, bottom: number }} Box */
/** @typedef {{ strip: Box | null, words: Box | null, mains: Box[], others: Box[], zone: Box | null }} Look */

/** Where everything is; `null` for what is not to be seen.
 * @param {Page} page
 * @returns {Promise<Look>} */
const lookOf = (page) =>
  page.evaluate(() => {
    const boxes = (/** @type {string} */ selector) =>
      [...document.querySelectorAll(selector)]
        .map((element) => element.getBoundingClientRect())
        .filter(({ width, height }) => width > 0 && height > 0)
        .map(({ left, top, right, bottom }) => ({ left, top, right, bottom }));
    const one = (/** @type {string} */ selector) => boxes(selector)[0] ?? null;
    return {
      strip: one(".strip"),
      words: one(".dock p"),
      mains: boxes(".acts .main"),
      others: boxes(".acts button:not(.main)"),
      zone: one(".zone"),
    };
  });

/** Acts a scene of two up to a take that is picked, and calls `see` in each
 *  state on the way.
 * @param {Page} page
 * @param {string} root
 * @param {(state: string) => Promise<void>} see */
async function walk(page, root, see) {
  const { isIn, tap, act, hold } = handOn(page, root);
  await isIn("placing");
  await see("placing");
  await tap("Put the stage here", "choosing");
  await see("choosing");
  await tap("Add the King", "ready");
  await see("ready");
  await act("King");
  await see("recording");
  await hold();
  await see("reviewing");
  await tap("Keep", "kept");
  await see("kept");
  await tap("Next character", "choosing");
  await see("choosing-second");
  await tap("Add the Jester", "ready");
  await see("ready-second");
  await tap("Open the takes", "takes");
  await see("takes");
  await expect(async () => {
    const retake = page.getByRole("button", { name: "Retake", exact: true });
    if (!(await retake.isVisible())) {
      // In the middle of it lies what is said: the second tap means the take.
      const block = page.locator(".strip .block").first();
      await block.click({ timeout: 1000, force: true });
    }
    await expect(retake).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await see("picked");
}

const near = (/** @type {number} */ a, /** @type {number} */ b) =>
  Math.abs(a - b) <= 1.5;

/** What has to hold of the page by itself.
 * @param {string} state
 * @param {Look} look
 * @param {{ width: number, height: number }} size */
function expectInPlace(state, look, { width, height }) {
  const { strip, words, mains, others, zone } = look;
  // Everything a thumb needs is on the screen.
  const shown = [strip, words, ...mains, ...others].filter((b) => b !== null);
  for (const box of shown) {
    check(box.left, state).toBeGreaterThanOrEqual(0);
    check(box.right, state).toBeLessThanOrEqual(width);
    check(box.top, state).toBeGreaterThanOrEqual(0);
    check(box.bottom, state).toBeLessThanOrEqual(height);
  }
  shown.forEach((a, i) =>
    shown.slice(i + 1).forEach((b) => {
      check(areApart(a, b), `${state}: two things on one place`).toBe(true);
    }),
  );
  check(mains.length, `${state}: main buttons`).toBeLessThanOrEqual(1);
  // The strip lies along the lower edge, 8 px from it and from both sides.
  if (state === "placing") {
    check(strip).toBeNull();
  } else {
    check(strip, state).not.toBeNull();
    check(near(strip?.left ?? 0, 8), `${state}: left of the strip`).toBe(true);
    check(near(strip?.right ?? 0, width - 8), state).toBe(true);
    check(near(strip?.bottom ?? 0, height - 8), state).toBe(true);
  }
  check(zone !== null, `${state}: the thumb's place`).toBe(
    state === "recording",
  );
  const isSideways = height <= 480;
  // What the dock holds ends right above the strip, or above the edge while
  // there is none.
  const inDock = [words, ...mains, ...others].filter((b) => b !== null);
  if (inDock.length > 0) {
    const below = strip?.top ?? height - 8;
    const lowest = Math.max(...inDock.map((box) => box.bottom));
    check(below - lowest, `${state}: gap below the dock`).toBeCloseTo(
      isSideways ? 8 : 12,
      0,
    );
  }
  const [main] = mains;
  if (main === undefined) return;
  check(main.bottom - main.top, `${state}: its height`).toBeCloseTo(
    isSideways ? 48 : 56,
    0,
  );
  if (words === null) return;
  // The words stand above the button; sideways, where height is short, beside.
  if (isSideways) check(words.right, state).toBeLessThanOrEqual(main.left);
  else check(main.top - words.bottom, state).toBeCloseTo(10, 0);
}

/** Buttons of one row have their middles at one height.
 * @param {Look} look */
const rowsOf = ({ mains, others }) =>
  new Set(
    [...mains, ...others].map(({ top, bottom }) => Math.round(top + bottom)),
  ).size;

/** Where the page is not as its prototype. In a take that is picked it also
 *  offers to go on from there, and as soon as somebody stands on the stage to
 *  move that. */
const DIFFERS = {
  /** Buttons beside the main one that the prototype does not have.
   * @type {Record<string, number>} */
  moreButtons: { picked: 1, takes: 1, "choosing-second": 1 },
  /** Its words are shorter there, and the buttons may need a row less: the
   *  main one is then lower.
   * @type {readonly string[]} */
  mayNeedFewerRows: ["takes", "picked"],
  /** The strip is open and has a take in it: it is the one in which speeches
   *  are moved, and higher.
   * @type {readonly string[]} */
  otherStrip: ["choosing-second", "takes", "picked"],
};

/** What the zoomed view adds to the strip of this scene: the time marks, the
 *  whole play and its row of what there is to do; sideways that row is beside
 *  the whole play. Each px more pushes the dock further over the figure. */
const HIGHER_PX = { upright: 131, sideways: 43 };

/** The words of the two may differ, and with them the width of a button.
 * @param {string} state
 * @param {Look} page
 * @param {Look} prototype
 * @param {number} higherPx how much higher the other strip may be */
function expectAsInPrototype(state, page, prototype, higherPx) {
  const isOther = DIFFERS.otherStrip.includes(state);
  const tops = [page.strip?.top ?? 0, prototype.strip?.top ?? 0];
  // It is never lower, and everything above it stands as much further up.
  const upPx = isOther ? (tops[1] ?? 0) - (tops[0] ?? 0) : 0;
  check(upPx, `${state}: how much higher the strip is`).toBeGreaterThanOrEqual(
    0,
  );
  check(upPx, `${state}: a strip too high`).toBeLessThanOrEqual(higherPx + 4);
  const edges = (/** @type {Box | null | undefined} */ box) =>
    box && { top: Math.round(box.top), bottom: Math.round(box.bottom) };
  const { strip, mains } = page;
  check(mains.length, state).toBe(prototype.mains.length);
  const rows = [rowsOf(page), rowsOf(prototype)];
  if (DIFFERS.mayNeedFewerRows.includes(state)) {
    check(rows[0], `${state}: rows of buttons`).toBeLessThanOrEqual(rows[1]);
  } else {
    check(rows[0], `${state}: rows of buttons`).toBe(rows[1]);
  }
  check(page.others.length, `${state}: other buttons`).toBe(
    prototype.others.length + (DIFFERS.moreButtons[state] ?? 0),
  );
  const pairs = [[strip, prototype.strip]];
  if (rows[0] === rows[1]) pairs.push([mains[0], prototype.mains[0]]);
  for (const [mine, theirs] of pairs) {
    const [a, b] = [edges(mine), edges(theirs)];
    check(a === null, state).toBe(b === null);
    if (!a || !b) continue;
    const isStrip = mine === strip;
    check(near(a.top, b.top - upPx), `${state}: ${a.top} and ${b.top}`).toBe(
      true,
    );
    check(near(a.bottom, b.bottom - (isStrip ? 0 : upPx)), state).toBe(true);
  }
  check(near(strip?.left ?? 0, prototype.strip?.left ?? 0), state).toBe(true);
  check(near(strip?.right ?? 0, prototype.strip?.right ?? 0), state).toBe(true);
}

for (const size of SIZES) {
  const name = `${size.width}x${size.height}`;
  test(`the page is laid out as its prototype at ${name}`, async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(180_000);
    /** Looks at every state of one of the two, and takes a picture.
     * @param {Page} on
     * @param {string} root
     * @param {string} which */
    const seen = async (on, root, which) => {
      /** @type {Map<string, Look>} */
      const looks = new Map();
      await walk(on, root, async (state) => {
        looks.set(state, await lookOf(on));
        const number = String(looks.size).padStart(2, "0");
        const path = `${name}-${number}-${state}-${which}.png`;
        await on.screenshot({ path: testInfo.outputPath(path) });
      });
      return looks;
    };

    await page.setViewportSize(size);
    await replaceTheDevice(page);
    // The prototype never says that the browser may clear the recordings.
    await page.addInitScript(() => {
      navigator.storage.persist = () => Promise.resolve(true);
    });
    await page.goto("/theater.html");
    await page.getByRole("button", { name: "Start AR" }).click();
    const mine = await seen(page, "#ar-overlay", "page");
    await page.close();

    const prototype = await context.newPage();
    await prototype.setViewportSize(size);
    await prototype.route(THREE, (route) => {
      const file = THREE.exec(route.request().url())?.[1] ?? "";
      return route.fulfill({
        path: join(THREE_HERE, file),
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
      });
    });
    await prototype.goto("/prototypes/theater-flow-b-timeline/index.html");
    const theirs = await seen(prototype, "body", "prototype");

    expect([...mine.keys()]).toEqual([...theirs.keys()]);
    for (const [state, look] of mine) {
      await test.step(state, () => {
        expectInPlace(state, look, size);
        expectAsInPrototype(
          state,
          look,
          /** @type {Look} */ (theirs.get(state)),
          size.height <= 480 ? HIGHER_PX.sideways : HIGHER_PX.upright,
        );
      });
    }
  });
}

test("the word that recordings may be cleared has its room on every screen", async ({
  page,
}, testInfo) => {
  // Why this test matters: it is the longest text of the dock and brings a
  // second button. On a narrow phone they must not push each other out.
  test.setTimeout(90_000);
  await page.setViewportSize(SIZES[0]);
  await replaceTheDevice(page);
  await page.addInitScript(() => {
    navigator.storage.persist = () => Promise.resolve(false);
  });
  await page.goto("/theater.html");
  await page.getByRole("button", { name: "Start AR" }).click();
  const { button, isIn, tap, act, hold } = handOn(page);
  await isIn("placing");
  await tap("Put the stage here", "choosing");
  await tap("Add the King", "ready");
  await act("King");
  await hold();
  await tap("Keep", "kept");
  await expect(button("Export the scene")).toBeVisible();
  await onEveryScreen(page, SIZES, async (size) => {
    const look = await lookOf(page);
    const path = `${size.width}x${size.height}-kept-not-persisted-page.png`;
    await page.screenshot({ path: testInfo.outputPath(path) });
    expect(look.others).toHaveLength(1);
    expectInPlace("kept-not-persisted", look, size);
  });
});
