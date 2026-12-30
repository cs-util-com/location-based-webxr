// @ts-check
/**
 * `/splat/` with a saved splat, in a real browser and under the page's own
 * policy.
 *
 * Why it matters: the unit tests have no picture and no layout. Only a browser
 * shows that a browser without WebGPU draws a saved splat here, that the
 * policy lets the renderer work, and that nothing over the picture covers
 * another thing on a phone, held upright or sideways, or on a computer.
 */
import { expect, test } from "@playwright/test";

import { chooseWalk, fakeWorker, makeSplat, tap } from "./splat-run.js";

/** @typedef {import("@playwright/test").Page} Page */

/** @param {Page} page @param {string} name */
const button = (page, name) => page.getByRole("button", { name, exact: true });

/**
 * Hands the page a made-up walk of three splats, 30 m each along -z, with a
 * red ball 12 m ahead of the start.
 * @param {Page} page
 */
const openSaved = (page) =>
  page.evaluate(async () => {
    const helper = "/src/checks/splat-view/tiny-package.ts";
    const { plyOf, tinyPackage } = await import(/* @vite-ignore */ helper);
    const line = [
      Array.from({ length: 91 }, (_, atM) => ({
        ...{ atM, position: [0, 1.5, -atM], look: [0, 0, -1] },
      })),
    ];
    const plys = [0, 1, 2].map((i) =>
      plyOf(
        [-12, -42, -72, -100].map((z, k) => ({
          position: [k === i ? 0 : 3, 1.5, z],
          ...{ colour: k === i ? [1, 0, 0] : [0, 0.6, 1], radiusM: 0.5 },
        })),
      ),
    );
    const input = /** @type {HTMLInputElement} */ (
      document.querySelector('[data-ref="file"]')
    );
    const dt = new DataTransfer();
    dt.items.add(
      new File([await tinyPackage(plys, "gpu", line)], "made-up-splat.zip"),
    );
    input.files = dt.files;
    input.dispatchEvent(new Event("change"));
  });

/** The share of the picture's middle that is red.
 *  @param {Page} page */
async function redAhead(page) {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes]));
    const ctx = new OffscreenCanvas(40, 40).getContext("2d");
    if (ctx === null) throw new Error("no 2D context");
    const [x, y] = [picture.width / 2 - 20, picture.height / 2 - 20];
    ctx.drawImage(picture, -x, -y);
    const { data: px } = ctx.getImageData(0, 0, 40, 40);
    let red = 0;
    for (let i = 0; i < px.length; i += 4)
      if (px[i] > 150 && px[i + 1] < 90 && px[i + 2] < 90) red++;
    return red / 1600;
  }, png);
}

/** @param {Page} page @param {string} name */
const phase = (page, name) =>
  expect(page.locator("#viewer-root")).toHaveAttribute("data-phase", name, {
    timeout: 60_000,
  });
/** @param {Page} page */
const uncovered = (page) =>
  expect(page.locator("#veil")).toHaveCSS("opacity", "0", { timeout: 30_000 });

test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => route.abort(),
  );
});

test("a saved splat opens without WebGPU, and can be left @pr", async ({
  page,
}) => {
  test.setTimeout(120_000);
  /** @type {string[]} */
  const faults = [];
  page.on("pageerror", (error) => faults.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") faults.push(message.text());
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", { value: undefined });
  });
  // The trainer, its worker and the calculation of the positions are large, and
  // a saved splat needs none of them.
  /** @type {string[]} */
  const calculates = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (
      /live-making|live-run\.|trainer\.worker|splat-js\/|gpu-trainer|photo-poses|piece-positions/.test(
        pathname,
      )
    )
      calculates.push(pathname);
  });
  await page.goto("/splat/");
  await expect(button(page, "Open a zip file")).toBeVisible();
  await openSaved(page);
  await phase(page, "view");
  await uncovered(page);
  await expect.poll(() => redAhead(page)).toBeGreaterThan(0.05);

  // One finger looks round: what stood ahead is at the side.
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width / 2 + 250, height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => redAhead(page)).toBe(0);

  await button(page, "Back to start").click();
  await phase(page, "empty");
  await expect(button(page, "Open a zip file")).toBeVisible();
  expect(calculates).toEqual([]);
  expect(faults).toEqual([]);
});

const SIZES = [
  { width: 393, height: 800 },
  { width: 800, height: 393 },
  { width: 1280, height: 800 },
];

/**
 * What lies over the picture at the bottom is on the screen, and nothing of
 * it over another.
 * @param {Page} page @param {readonly string[]} names those that are there
 */
async function apart(page, names) {
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  // All at one moment, and once the control has stopped growing.
  const boxes = await page.evaluate(
    async (all) => {
      const still = document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition);
      await Promise.allSettled(still.map((a) => a.finished));
      return all.map((name) => {
        const el = document.querySelector(`[data-ref="${name}"]`);
        const {
          x,
          y,
          width: w,
          height: h,
        } = el?.getBoundingClientRect() ?? new DOMRect();
        return { name, x, y, width: w, height: h };
      });
    },
    [...names, "home", "log"],
  );
  for (const { name, ...box } of boxes) {
    expect(box.width, `${name} is there`).toBeGreaterThan(0);
    expect(box.x, name).toBeGreaterThanOrEqual(0);
    expect(box.y, name).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, name).toBeLessThanOrEqual(width);
    expect(box.y + box.height, name).toBeLessThanOrEqual(height);
  }
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) {
      const beside =
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y;
      expect(beside, `${a.name} beside ${b.name}`).toBe(true);
    }
}

/** @param {Page} page */
const metres = async (page) =>
  parseInt((await page.locator('[data-ref="metres"]').textContent()) ?? "", 10);

/** A picture of the page, where somebody asked for it.
 *  @param {Page} page @param {string} name */
async function look(page, name) {
  const dir = process.env.SPLAT_LOOKS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

test("the line of the walk plays, is dragged, and works with keys", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]);
  await page.goto("/splat/");
  await expect(button(page, "Open a zip file")).toBeVisible();
  await look(page, "start");
  await openSaved(page);
  await phase(page, "view");
  await uncovered(page);
  const slider = page.getByRole("slider");
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await apart(page, ["walk"]);
    await look(page, `saved-${size.width}`);
  }
  await page.setViewportSize(SIZES[0]);

  await button(page, "Walk along").click();
  await expect.poll(() => metres(page), { timeout: 30_000 }).toBeGreaterThan(1);
  await look(page, "walking");
  // A touch stops it, and leaves the walk.
  await page.mouse.move(196, 300);
  await page.mouse.down();
  await page.mouse.move(330, 300, { steps: 4 });
  await page.mouse.up();
  await expect(button(page, "Walk along")).toBeVisible();
  await expect.poll(() => redAhead(page)).toBe(0);
  await look(page, "looked-round");

  // To the middle of the third splat, which no phone has loaded yet.
  const box = await slider.boundingBox();
  if (box === null) throw new Error("no slider");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 12, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => metres(page)).toBeGreaterThan(55);
  await uncovered(page);
  await expect.poll(() => redAhead(page)).toBeGreaterThan(0.02);
  await look(page, "dragged");
  // Whoever looks round from there stays there.
  await page.mouse.click(196, 300);
  await expect.poll(() => metres(page)).toBeGreaterThan(55);

  await slider.focus();
  await page.keyboard.press("Home");
  await expect.poll(() => metres(page)).toBe(0);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => metres(page)).toBeGreaterThan(0);
  await uncovered(page);
  await button(page, "Walk along").focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Stop walking")).toBeVisible();
});

/**
 * Why: a page-wide guard holds back what a finger does to a slider until it is
 * sure that it is no swipe. Only a real touch shows that the line still moves.
 */
test("on a phone a tap on the line goes there, and a finger drags it", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({
    ...{ baseURL, viewport: SIZES[0], hasTouch: true, isMobile: true },
  });
  try {
    const page = await context.newPage();
    await page.goto("/splat/");
    await expect(button(page, "Open a zip file")).toBeVisible();
    await openSaved(page);
    await phase(page, "view");
    await uncovered(page);
    const box = await page.getByRole("slider").boundingBox();
    if (box === null) throw new Error("no slider");
    const y = box.y + box.height / 2;
    await page.touchscreen.tap(box.x + box.width * 0.7, y);
    await expect.poll(() => metres(page)).toBeGreaterThan(55);
    await uncovered(page);

    // Along it with a finger, back to about a third.
    const cdp = await context.newCDPSession(page);
    /** @param {string} type @param {number} [share] */
    const touch = (type, share) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: /** @type {"touchStart"} */ (type),
        touchPoints:
          share === undefined ? [] : [{ x: box.x + box.width * share, y }],
      });
    await touch("touchStart", 0.7);
    for (const share of [0.6, 0.5, 0.4, 0.33]) await touch("touchMove", share);
    await touch("touchEnd");
    await expect.poll(() => metres(page)).toBeLessThan(35);
    await expect.poll(() => metres(page)).toBeGreaterThan(24);
  } finally {
    await context.close();
  }
});

/**
 * Why: at the end the words, the line and the control are all there at once,
 * and Save must stay in reach on the smallest of the three. That the picture
 * goes to the walk and back, on two graphics contexts in turn, only a browser
 * shows.
 */
test("a paused and an ended run have the line, and give the picture back", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: async () => ({ info: { vendor: "nvidia" } }) },
    });
  });
  let ply = "";
  await context.route("**/live-trainer.worker.ts*", (route) =>
    route.fulfill({ contentType: "text/javascript", body: fakeWorker(ply) }),
  );
  await page.setViewportSize(SIZES[0]);
  await page.goto("/splat/?positions=recorded&trainer=phone&metres=10");
  await expect(button(page, "Open a zip file")).toBeVisible();
  ply = await makeSplat(page);
  await chooseWalk(page, 1);
  const words = page.locator('[data-ref="words"]');
  await expect(words).toHaveText(/^This walk makes 2/, { timeout: 40_000 });
  await tap(page, "Make all");
  const line = page.locator('[data-ref="walk"]');
  // Its label goes on with the minutes that are left.
  const pause = page.getByRole("button", { name: /^Pause/ });

  await expect(pause).toBeVisible({ timeout: 30_000 });
  await expect(line).toBeHidden();
  await pause.click();
  await expect(button(page, "Continue")).toBeVisible();
  await expect(line).toBeHidden();
  await page.locator('[data-ref="second"]').click({ delay: 700 });
  await expect(words).toHaveText("Getting sharper by itself", {
    timeout: 40_000,
  });
  await expect(line).toBeHidden();

  // Paused, with the first of the two finished.
  await pause.click();
  await expect(line).toBeVisible();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await apart(page, ["say", "walk", "knob"]);
    await look(page, `paused-${size.width}`);
  }
  await button(page, "Walk along").click();
  await expect.poll(() => metres(page), { timeout: 30_000 }).toBeGreaterThan(0);
  await uncovered(page);
  await look(page, "paused-walking");
  await button(page, "Continue").click();
  await expect(line).toBeHidden();
  await expect(page.locator("#view canvas")).toHaveCount(1);

  await pause.click();
  await expect(button(page, "Continue")).toBeVisible();
  await page.locator('[data-ref="second"]').click({ delay: 700 });
  await expect(words).toHaveText("Your 2 splats are ready", {
    timeout: 30_000,
  });
  await expect(button(page, "Save")).toBeVisible();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await apart(page, ["say", "walk", "knob"]);
    await look(page, `ended-${size.width}`);
  }
  await page.getByRole("slider").focus();
  await page.keyboard.press("End");
  await expect.poll(() => metres(page)).toBeGreaterThan(10);
  await uncovered(page);
  await expect(button(page, "Save")).toBeVisible();
  await button(page, "Back to start").click();
  await expect.poll(() => metres(page)).toBe(0);
  await expect(page.locator("#view canvas")).toHaveCount(1);
});
