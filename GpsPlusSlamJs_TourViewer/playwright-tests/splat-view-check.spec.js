// @ts-check
import { expect, test } from "@playwright/test";

/**
 * Why this test matters: only a real browser shows whether a splat file is
 * drawn at all, and drawn the right way round. The unit tests pin the
 * reader and the layer's rules with a stand-in for Spark; here a package
 * from the trainer page's own writer goes through the real reader, the real
 * Spark (its WebAssembly, its worker and its shaders) and WebGL, under the
 * content security policy such a page needs. A software renderer is enough.
 *
 * What it cannot catch: how fast a graphics card draws a real stretch, or
 * how a trained splat looks.
 */

/** @typedef {{ count: number, x: number, y: number, wide: number, tall: number, tilt: number }} Blob */

/**
 * How many pixels of the picture are clearly red, green and blue, and of
 * each colour's pixels the middle, from the top left, 0 to 1, how many
 * pixels wide and tall the box round them is, and by how many degrees their
 * long axis is tilted, the right end up being positive. And the picture's
 * width for a height of 1. Read in a frame of the page's own, after the page
 * has drawn it.
 * @param {import("@playwright/test").Page} page
 * @returns {Promise<{ red: Blob, green: Blob, blue: Blob, aspect: number }>}
 */
function colours(page) {
  return page.locator("#view").evaluate(async (node) => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const view = /** @type {HTMLCanvasElement} */ (node);
    const copy = document.createElement("canvas");
    copy.width = view.width;
    copy.height = view.height;
    const ctx = copy.getContext("2d");
    if (ctx === null) throw new Error("no 2D context");
    ctx.drawImage(view, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    /** @param {(r: number, g: number, b: number) => boolean} is */
    const blob = (is) => {
      let count = 0;
      let x = 0;
      let y = 0;
      const xs = { from: Infinity, to: -Infinity };
      const ys = { from: Infinity, to: -Infinity };
      let xx = 0;
      let yy = 0;
      let xy = 0;
      for (let i = 0; i < data.length / 4; i++) {
        if (!is(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) continue;
        const column = i % copy.width;
        const row = Math.floor(i / copy.width);
        count++;
        x += column + 0.5;
        y += row + 0.5;
        xx += (column + 0.5) ** 2;
        yy += (row + 0.5) ** 2;
        xy += (column + 0.5) * (row + 0.5);
        xs.from = Math.min(xs.from, column);
        xs.to = Math.max(xs.to, column);
        ys.from = Math.min(ys.from, row);
        ys.to = Math.max(ys.to, row);
      }
      const spread = {
        x: xx / count - (x / count) ** 2,
        y: yy / count - (y / count) ** 2,
        both: xy / count - (x / count) * (y / count),
      };
      return {
        count,
        x: x / count / copy.width,
        y: y / count / copy.height,
        wide: count === 0 ? 0 : xs.to - xs.from + 1,
        tall: count === 0 ? 0 : ys.to - ys.from + 1,
        // Rows count downwards, hence the minus.
        tilt:
          (-Math.atan2(2 * spread.both, spread.x - spread.y) / 2) *
          (180 / Math.PI),
      };
    };
    return {
      red: blob((r, g, b) => r > 150 && g < 60 && b < 60),
      green: blob((r, g, b) => g > 150 && r < 60 && b < 60),
      blue: blob((r, g, b) => b > 150 && r < 60 && g < 60),
      aspect: copy.width / copy.height,
    };
  });
}

/**
 * Opens one of the page's own files, until all its stretches are drawn.
 * @param {import("@playwright/test").Page} page
 * @param {"#tiny" | "#thin"} button
 */
async function openMadeUp(page, button) {
  const drawn = button === "#tiny" ? " 1 2" : " 1 2 3";
  await page.locator(button).click();
  await expect(page.locator("#view")).toHaveAttribute("data-drawn", drawn, {
    timeout: 60_000,
  });
}

/** @param {import("@playwright/test").Page} page */
const openTiny = (page) => openMadeUp(page, "#tiny");

/** Where the camera (3 m back, 50 degrees high) sees a point, from the
 *  picture's top left, 0 to 1.
 *  @param {number} aspect @param {number} x @param {number} y
 *  @param {number} z */
function seenAt(aspect, x, y, z) {
  const half = (3 - z) * Math.tan((25 * Math.PI) / 180);
  return { x: 0.5 + x / (half * aspect) / 2, y: 0.5 - y / half / 2 };
}

test.beforeEach(async ({ page }) => {
  // Nothing leaves the machine: every other host is refused.
  await page.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => route.abort(),
  );
});

test("a saved splat package is drawn where its splats are @pr", async ({
  page,
}) => {
  /** @type {string[]} */
  const faults = [];
  page.on("pageerror", (error) => faults.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") faults.push(message.text());
  });
  /** @type {string[]} */
  const scripts = [];
  page.on("request", (request) => scripts.push(request.url()));
  await page.goto("/splat-view-check.html");
  await expect(page.locator("#tiny")).toBeVisible();
  await expect(page.locator("#state")).toHaveAttribute("data-state", "none");
  // Spark is fetched for a splat, never by opening the page.
  const spark = () => scripts.filter((url) => /spark/i.test(url));
  expect(spark()).toEqual([]);
  await openTiny(page);
  expect(spark().length).toBeGreaterThan(0);

  // A negated axis moves a cluster by at least a tenth of the picture.
  const seen = await colours(page);
  // The picture fills the window.
  const size = page.viewportSize() ?? { width: NaN, height: NaN };
  expect(await page.locator("#view").boundingBox()).toEqual({
    x: 0,
    y: 0,
    ...size,
  });
  expect(seen.aspect).toBeCloseTo(size.width / size.height, 2);
  for (const [blob, at] of /** @type {const} */ ([
    [seen.red, seenAt(seen.aspect, 1, 0.7, -1)],
    [seen.blue, seenAt(seen.aspect, -1.2, -0.5, -1)],
  ])) {
    expect(blob.count).toBeGreaterThan(200);
    expect(Math.abs(blob.x - at.x)).toBeLessThan(0.03);
    expect(Math.abs(blob.y - at.y)).toBeLessThan(0.03);
  }

  const stats = JSON.parse((await page.locator("#stats").textContent()) ?? "");
  expect(stats.splatsShown).toBe(600);
  expect(
    stats.stretches.map((/** @type {{ splats: number }} */ s) => s.splats),
  ).toEqual([300, 300]);
  const middle = [-0.1, 0.1, -1];
  const half = [1.3, 0.8, 0.2];
  for (const axis of [0, 1, 2]) {
    expect(stats.bounds.min[axis]).toBeCloseTo(middle[axis] - half[axis], 1);
    expect(stats.bounds.max[axis]).toBeCloseTo(middle[axis] + half[axis], 1);
  }
  // The page's policy refused nothing, and Spark reported nothing.
  expect(faults).toEqual([]);
});

test("a hidden stretch leaves the picture and comes back", async ({ page }) => {
  await page.goto("/splat-view-check.html");
  await openTiny(page);
  const redCount = async () => (await colours(page)).red.count;
  const box = page.getByLabel("Stretch 1");
  await box.uncheck();
  await expect.poll(redCount, { timeout: 30_000 }).toBe(0);
  expect((await colours(page)).blue.count).toBeGreaterThan(200);
  expect(await page.locator("#stats").textContent()).toContain(
    '"splatsShown": 300',
  );
  // The last one too: an empty picture is a picture.
  await page.getByLabel("Stretch 2").uncheck();
  await expect
    .poll(async () => (await colours(page)).blue.count, { timeout: 30_000 })
    .toBe(0);
  await box.check();
  await expect.poll(redCount, { timeout: 30_000 }).toBeGreaterThan(200);
});

/**
 * Why: every other splat here is round, and a round splat looks the same
 * however it is turned, so a wrong order of the quaternion's numbers or
 * swapped scales would pass unnoticed. A turn of 90 degrees about z is
 * stored as w, x, y, z = 0.71, 0, 0, 0.71. Read as x, y, z, w, the same four
 * numbers are a turn about x, the long splat's own axis: it would stay
 * lying. The unturned splat catches the scales: with x and y swapped it
 * would stand, with x and z swapped it would be a dot. A quarter turn looks
 * the same in either direction, so a third splat is turned by 30 degrees:
 * turned the wrong way its right end would be down.
 */
test("a long thin splat lies as its scale and turn say", async ({ page }) => {
  await page.goto("/splat-view-check.html");
  await openMadeUp(page, "#thin");
  const { red: lying, blue: turned, green: slanting } = await colours(page);
  expect(lying.wide).toBeGreaterThan(3 * lying.tall);
  expect(turned.tall).toBeGreaterThan(3 * turned.wide);
  expect(Math.abs(slanting.tilt - 30)).toBeLessThan(5);
});

/**
 * Why: this is how a phone is asked whether it can show a whole walk. The
 * numbers are worth nothing when more was loaded than the address asked
 * for, when the camera does not stand and turn where somebody walked, or
 * when the copied text is not what the page shows. The rate itself is the
 * test machine's and only has to be there.
 */
test("the page turns on the walked line and hands out its numbers", async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/splat-view-check.html?turn=1&stretches=1");
  await page.locator("#tiny").click();
  await expect(page.locator("#view")).toHaveAttribute("data-drawn", " 1", {
    timeout: 60_000,
  });
  const numbers = page.locator("#numbers");
  await expect(numbers).toContainText("splats shown: 300, ");
  await expect(numbers).toContainText("stretches loaded: 1 of 2");
  await expect(numbers).toContainText(
    "camera: on the line, at 15.0 m, turning",
  );
  await expect(page.getByLabel("Stretch 2")).toHaveCount(0);
  // The red cluster is beside the line's direction: it leaves the picture
  // and comes back once the camera has turned round.
  const redCount = async () => (await colours(page)).red.count;
  await expect.poll(redCount, { timeout: 40_000 }).toBe(0);
  await expect.poll(redCount, { timeout: 40_000 }).toBeGreaterThan(200);
  await expect(numbers).toContainText(
    /frames per second: [\d.]+ \(last 5 s\), [\d.]+ \(lowest 5 s\)\n/,
    { timeout: 30_000 },
  );
  await page.locator("#copy").click();
  await expect(page.locator("#copied")).toHaveText("Copied.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^Splat view check\n/);
  expect(copied).toMatch(
    /stretch 1: 300 splats, read in [\d.]+ s, in the picture after [\d.]+ s$/,
  );
});

/**
 * Why: Spark compiles its WebAssembly while its script loads, and where the
 * page's policy refuses that, a load never ends and nothing says so. Only a
 * browser enforces a policy, so only here is it seen to be reported.
 */
test("a policy without WebAssembly is reported, not waited on", async ({
  page,
}) => {
  await page.route("**/splat-view-check.html", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const without = html.replace("script-src 'self' 'wasm-unsafe-eval'", () => {
      return "script-src 'self'";
    });
    expect(without).not.toBe(html);
    await route.fulfill({ response, body: without });
  });
  await page.goto("/splat-view-check.html");
  await page.locator("#tiny").click();
  const state = page.locator("#state");
  await expect(state).toContainText("Stretch 1 could not be drawn: ", {
    timeout: 30_000,
  });
  await expect(state).toContainText("Stretch 2 could not be drawn: ");
});

test("a refused file leaves the page usable", async ({ page }) => {
  await page.goto("/splat-view-check.html");
  const state = page.locator("#state");
  await openTiny(page);
  await page.locator("#file").setInputFiles({
    name: "holiday.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("not a zip"),
  });
  await expect(state).toHaveAttribute("data-state", "refused");
  await expect(state).toHaveText("This file is not a splat file.");
  // The file before it is gone from the picture.
  await expect
    .poll(async () => (await colours(page)).red.count, { timeout: 30_000 })
    .toBe(0);
  await openTiny(page);
  await expect(state).toHaveAttribute("data-state", "open");
  expect((await colours(page)).red.count).toBeGreaterThan(200);
});
