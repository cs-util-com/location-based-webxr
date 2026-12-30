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
