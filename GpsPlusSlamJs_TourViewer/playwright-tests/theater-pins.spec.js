// @ts-check
/**
 * Why these tests matter: a figure is put elsewhere by a finger on a picture
 * that covers the whole page. Whether the browser leaves that finger to the
 * page, and whether the bubble, the pad, the words and the strip find room
 * beside each other, only a browser can say; the unit tests pretend both.
 *
 * The finger is one of the browser's own touches, not a mouse: only a touch
 * can be taken away to scroll.
 */
import { expect, test } from "@playwright/test";
import {
  areApart,
  figureOn,
  handOn,
  replaceTheDevice,
  watch,
} from "./theater-phone.js";
import { onEveryScreen } from "./every-screen.js";

test.use({ hasTouch: true });

/** @typedef {import("@playwright/test").Page} Page */

/** One finger on the glass.
 * @param {Page} page */
async function fingerOn(page) {
  const glass = await page.context().newCDPSession(page);
  const send = (
    /** @type {"touchStart" | "touchMove" | "touchEnd"} */ type,
    /** @type {{ x: number, y: number }[]} */ touchPoints,
  ) => glass.send("Input.dispatchTouchEvent", { type, touchPoints });
  const self = {
    async tap(/** @type {{ x: number, y: number }} */ at) {
      await send("touchStart", [at]);
      await send("touchEnd", []);
    },
    /** Lands on `from` and goes to `to`, and stays there. */
    async drag(
      /** @type {{ x: number, y: number }} */ from,
      /** @type {{ x: number, y: number }} */ to,
      steps = 10,
    ) {
      await send("touchStart", [from]);
      await self.go(from, to, steps);
    },
    /** Goes on, from where it is. */
    async go(
      /** @type {{ x: number, y: number }} */ from,
      /** @type {{ x: number, y: number }} */ to,
      steps = 10,
    ) {
      for (let i = 1; i <= steps; i++) {
        const x = from.x + ((to.x - from.x) * i) / steps;
        const y = from.y + ((to.y - from.y) * i) / steps;
        await send("touchMove", [{ x, y }]);
        // The page hears of the fingers once in a frame.
        await page.evaluate(() => new Promise(requestAnimationFrame));
      }
    },
    lift: () => send("touchEnd", []),
  };
  return self;
}

/** Everything that is seen above the room, none of it on another or beyond
 *  the page.
 * @param {Page} page
 * @param {string} state */
async function expectRoomForAll(page, state) {
  const boxes = await page.evaluate(() =>
    [".held-back", ".dock p", ".acts button", ".bubble", ".strip"].flatMap(
      (selector) =>
        [...document.querySelectorAll(`#ar-overlay ${selector}`)].flatMap(
          (element) => {
            const { left, top, right, bottom } =
              element.getBoundingClientRect();
            const isSeen = right > left && bottom > top;
            const name = `${selector} "${element.textContent?.slice(0, 20)}"`;
            return isSeen ? [{ name, left, top, right, bottom }] : [];
          },
        ),
    ),
  );
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  for (const [i, a] of boxes.entries()) {
    const isOnPage =
      a.left >= 0 &&
      a.top >= 0 &&
      a.right <= size.width &&
      a.bottom <= size.height;
    expect(isOnPage, `${state}: ${a.name} is on the page`).toBe(true);
    for (const b of boxes.slice(i + 1)) {
      expect(areApart(a, b), `${state}: ${a.name} beside ${b.name}`).toBe(true);
    }
  }
}

const SCREENS = [
  { width: 412, height: 839 },
  { width: 915, height: 412 },
];

test("a figure is taken, dragged and tilted with a finger, with room for all upright and sideways", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize(SCREENS[0]);
  await replaceTheDevice(page);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const words = page.locator(".dock p");
  const bubble = page.locator(".bubble");
  const dots = page.locator(".strip .pin");
  const { button, isIn, tap, act, hold } = handOn(page);
  /** Nothing covers another, and a picture to look at. */
  const see = async (/** @type {string} */ state) => {
    await onEveryScreen(page, SCREENS, async (size) => {
      await expectRoomForAll(page, state);
      const name = `${size.width}-${state}.png`;
      await page.screenshot({ path: testInfo.outputPath(name) });
    });
    await page.setViewportSize(SCREENS[0]);
  };

  await page.goto("/theater.html");
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "choosing");
  await tap("Add the King", "ready");
  await act("King");
  await hold();
  await tap("Keep", "kept");
  await tap("Open the takes", "takes");
  await watch(page);
  const finger = await fingerOn(page);
  await expect(bubble).toBeHidden();

  await expect(async () => {
    await finger.tap(await figureOn(page));
    await expect(bubble).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(bubble).toHaveText("Pin here");
  await see("at-hand");

  const from = await figureOn(page);
  const feet = await figureOn(page, 0);
  // Downwards too: that is where a page would scroll.
  const start = { x: from.x + 10, y: from.y + 8 };
  const to = { x: start.x + 50, y: start.y + 30 };
  // The first bit only tells a drag from a tap, and moves nothing.
  await finger.drag(from, start, 1);
  await finger.go(start, to);
  await expect(async () => {
    const now = await figureOn(page, 0);
    expect(now.x - feet.x).toBeCloseTo(50, 0);
    expect(now.y - feet.y).toBeCloseTo(30, 0);
  }).toPass({ timeout: 5000 });
  await expect(dots).toHaveCount(0);
  await finger.lift();
  await expect(dots).toHaveCount(1);
  await expect(words).toContainText("Pinned.");
  await see("pinned");

  // With both ways through the changes there are more buttons than in any
  // other state. A tap that comes at once after a change is left out.
  for (const [name, count] of /** @type {const} */ ([
    ["Undo pin King", 0],
    ["Redo pin King", 1],
  ])) {
    await expect(async () => {
      if ((await dots.count()) !== count) await button(name).click();
      await expect(dots).toHaveCount(count, { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    if (count === 0) {
      await expect(page.locator(".acts button")).toHaveCount(4);
      await see("undone");
    }
  }

  await button("Tilt head").click();
  await expect(page.locator(".pad")).toBeVisible();
  await see("pad");
  expect(errors).toEqual([]);
});

// Why this test matters: three.js reads only the old ways to write a colour,
// and draws white for any other. Only a browser can turn the new ones over.
test("the stage is drawn in every colour that a style sheet can say", async ({
  page,
}) => {
  await page.goto("/theater.html");
  const colours = await page.evaluate(async () => {
    const path = "/src/theater/stage-colours.ts";
    const { stageColoursOf } = await import(path);
    /** @type {Record<string, string>} */
    const said = {
      "--theater-stage": "rgb(242 151 31)",
      "--theater-mark": "oklch(62.8% 0.2577 29.23)",
      "--theater-pin": "color-mix(in srgb, rgb(255 0 0), rgb(0 0 255))",
    };
    return stageColoursOf({
      getPropertyValue: (/** @type {string} */ name) => said[name] ?? "",
    });
  });
  expect(colours).toMatchObject({ stage: "#f2971f", free: "white" });
  // Both are rounded by the browser.
  expect(colours.mark).toMatch(/^#f[ef]0[0-4]0[0-4]$/);
  expect(colours.pin).toMatch(/^#(7f|80)00(7f|80)$/);
});
