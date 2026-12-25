// @ts-check
import { expect, test } from "@playwright/test";

/**
 * Why this test matters: only a real browser shows whether a person who opens
 * a saved walk sees what stood before them. The unit tests hold every rule
 * with a stand-in for the picture; here a made-up file goes through the page
 * under its own policy, and the picture must show the marker that stands
 * ahead. A line that is mirrored or turned by 30 degrees puts it elsewhere.
 *
 * What it cannot catch: how fast a phone draws it, or how a trained splat
 * looks.
 */

/**
 * Hands the page a made-up walk: 20 m along -z, then a corner to the left and
 * 40 m along -x, in two stretches of 30 m. Red stands ahead of the start and
 * green to its right; blue stands ahead of the last leg and magenta to its
 * right. `share` below 1 cuts the file off. With more than two `stretches` the
 * last leg goes on.
 * @param {import("@playwright/test").Page} page
 */
async function openWalk(page, share = 1, stretches = 2) {
  await page.evaluate(
    async ({ part, count }) => {
      const helper = "/src/checks/splat-view/tiny-package.ts";
      const { plyOf, tinyPackage } = await import(/* @vite-ignore */ helper);
      /** @param {number[]} at @param {number[]} colour */
      const marker = (at, colour) => ({ position: at, colour, radiusM: 0.4 });
      const splats = [
        marker([0, 1.5, -14], [1, 0, 0]),
        marker([4, 1.5, -14], [0, 1, 0]),
        marker([-50, 1.5, -20], [0, 0, 1]),
        marker([-50, 1.5, -24], [1, 0, 1]),
      ];
      const line = [
        Array.from({ length: count * 30 + 1 }, (_, atM) =>
          atM <= 20
            ? { atM, position: [0, 1.5, -atM], look: [0, 0, -1] }
            : { atM, position: [20 - atM, 1.5, -20], look: [-1, 0, 0] },
        ),
      ];
      const ply = plyOf(splats);
      const plys = Array.from({ length: count }, () => ply);
      const whole = await tinyPackage(plys, "gpu", line);
      const file = new File(
        [whole.slice(0, whole.size * part)],
        "made-up-splat.zip",
      );
      const input = /** @type {HTMLInputElement} */ (
        document.querySelector("#file")
      );
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event("change"));
    },
    { part: share, count: stretches },
  );
}

/**
 * Where the picture shows each marker's colour, 0 to 1 from the left; null
 * for one that is not there.
 * @param {import("@playwright/test").Page} page
 */
async function markers(page) {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes]));
    const copy = new OffscreenCanvas(picture.width, picture.height);
    const ctx = copy.getContext("2d");
    if (ctx === null) throw new Error("no 2D context");
    ctx.drawImage(picture, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, copy.width, copy.height);
    /** @param {(r: number, g: number, b: number) => boolean} is */
    const middle = (is) => {
      let [count, sum] = [0, 0];
      for (let i = 0; i < px.length / 4; i++) {
        if (!is(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])) continue;
        count++;
        sum += (i % copy.width) + 0.5;
      }
      return count < 20 ? null : sum / count / copy.width;
    };
    return {
      red: middle((r, g, b) => r > 170 && g < 70 && b < 70),
      green: middle((r, g, b) => g > 170 && r < 70 && b < 70),
      blue: middle((r, g, b) => b > 170 && r < 70 && g < 70),
      magenta: middle((r, g, b) => r > 170 && b > 170 && g < 70),
    };
  }, png);
}

/** Where a camera that looks straight ahead sees what stands `right` m beside
 *  its way and `ahead` m before it, 0 to 1 from the left.
 *  @param {import("@playwright/test").Page} page
 *  @param {number} right @param {number} ahead */
function seenAt(page, right, ahead) {
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  const half = Math.tan((28 * Math.PI) / 180) * (width / height);
  return 0.5 + right / ahead / half / 2;
}

/** @param {import("@playwright/test").Page} page @param {string} name */
const phase = (page, name) =>
  expect(page.locator("#viewer-root")).toHaveAttribute("data-phase", name, {
    timeout: 60_000,
  });
/** The cover is open and nothing moves any more.
 *  @param {import("@playwright/test").Page} page */
async function still(page) {
  await expect(page.locator("#veil")).toHaveCSS("opacity", "0", {
    timeout: 30_000,
  });
  await expect(page.locator("#viewer-root")).not.toHaveClass(/moving/);
}

test.beforeEach(async ({ page }) => {
  // Nothing leaves the machine: every other host is refused.
  await page.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => route.abort(),
  );
});

test("a saved walk is opened, walked to its end, and a damaged one refused @pr", async ({
  page,
}) => {
  test.setTimeout(120_000);
  /** @type {string[]} */
  const faults = [];
  page.on("pageerror", (error) => faults.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") faults.push(message.text());
  });
  await page.goto("/splat/view/");
  await expect(
    page.getByRole("button", { name: "Open a saved walk" }),
  ).toBeVisible();
  await openWalk(page);
  await phase(page, "view");
  await still(page);

  const start = await markers(page);
  expect(start.red).toBeCloseTo(seenAt(page, 0, 14), 1);
  expect(start.green).toBeCloseTo(seenAt(page, 4, 14), 1);
  expect(start.green ?? 0).toBeGreaterThan((start.red ?? 1) + 0.05);
  expect(start.blue).toBeNull();

  // Round the corner, 40 m along: the other two stand ahead now.
  const line = page.getByRole("slider");
  const box = await page.locator("#stretches").boundingBox();
  if (box === null) throw new Error("the line is not there");
  await page.mouse.click(box.x + (box.width * 40) / 60, box.y + box.height / 2);
  await expect(line).toHaveAttribute("aria-valuenow", "40");
  await still(page);
  await expect(page.locator("#here")).toHaveText("Stretch 2 of 2: sharp");
  const later = await markers(page);
  expect(later.blue).toBeCloseTo(seenAt(page, 0, 30), 1);
  expect(later.magenta ?? 0).toBeGreaterThan((later.blue ?? 1) + 0.03);
  expect(later.red).toBeNull();

  // By itself to the end, from a little before it.
  await line.focus();
  for (let i = 0; i < 17; i++) await page.keyboard.press("ArrowRight");
  await expect(line).toHaveAttribute("aria-valuenow", "57");
  await still(page);
  await page.getByRole("button", { name: "Walk", exact: true }).click();
  await expect(page.locator("#say")).toHaveText("Your walk ends here.", {
    timeout: 60_000,
  });
  await expect(line).toHaveAttribute("aria-valuenow", "60");
  await expect(
    page.getByRole("button", { name: "Back to the start" }),
  ).toBeVisible();
  // The page's own policy refused nothing.
  expect(faults).toEqual([]);

  await openWalk(page, 0.6);
  await phase(page, "trouble");
  await expect(
    page.getByRole("heading", { name: "This file is damaged" }),
  ).toBeVisible();
  await openWalk(page);
  await phase(page, "view");
});

/**
 * Why: the trainer page's stretches reach this page as Blobs over a channel
 * of the browser's, which no unit test has.
 */
test("a walk another page hands over opens at the stretch asked for", async ({
  context,
  page,
}) => {
  test.setTimeout(90_000);
  const maker = await context.newPage();
  await maker.goto("/splat/view/");
  await maker.evaluate(async () => {
    const [tiny, hand, read] = [
      "/src/checks/splat-view/tiny-package.ts",
      "/src/splat-viewer/hand-over.ts",
      "/src/splat-view/read-splat-package.ts",
    ];
    const { plyOf, tinyPackage } = await import(/* @vite-ignore */ tiny);
    const { offerWalk } = await import(/* @vite-ignore */ hand);
    const { readSplatPackage } = await import(/* @vite-ignore */ read);
    const ply = plyOf([
      { position: [0, 1.5, -5], colour: [1, 0, 0], radiusM: 0.4 },
    ]);
    const { manifest } = await readSplatPackage(await tinyPackage([ply, ply]));
    offerWalk("ab12", () => ({
      manifest,
      splats: new Map([1, 2].map((n) => [n, new Blob([ply])])),
    }));
  });
  await page.goto("/splat/view/?from=ab12&stretch=2");
  await phase(page, "view");
  await expect(page.locator("#here")).toHaveText("Stretch 2 of 2: sharp");
});

/**
 * Why: the page that made the walk is often gone when the link is opened again.
 * A phone can drop no file, so without a button of its own here the saved walk
 * cannot be opened; only a browser lays the page out and opens its file dialog.
 */
test("a phone can open the saved file when the page that made it is gone", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await page.goto("/splat/view/?from=ab12&stretch=2");
    await phase(page, "trouble");
    await expect(
      page.getByRole("heading", {
        name: "The page that made this walk does not answer",
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    const open = page.getByRole("button", { name: "Open a saved walk" });
    await expect(open).toBeInViewport({ ratio: 1 });
    const box = await open.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    const [dialog] = await Promise.all([
      page.waitForEvent("filechooser"),
      open.tap(),
    ]);
    await dialog.setFiles({
      name: "holiday.zip",
      mimeType: "application/zip",
      buffer: Buffer.from("no zip"),
    });
    await expect(
      page.getByRole("heading", { name: "This is not a saved walk" }),
    ).toBeVisible();
    await openWalk(page);
    await phase(page, "view");
  } finally {
    await context.close();
  }
});

/**
 * Why: a long walk has more stretches than a phone's line has room for. Where
 * the marks stand on another scale than the taps, a tap on one opens another
 * stretch, and the last ones lie outside the screen. Only a browser lays the
 * line out.
 */
test("on a phone each of 60 stretches is where a tap finds it", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await page.goto("/splat/view/");
    await openWalk(page, 1, 60);
    await phase(page, "view");
    await still(page);
    const track = await page.locator("#stretches").boundingBox();
    const marks = await page.locator("#stretches .stretch").evaluateAll((all) =>
      all.map((mark) => {
        const { left, right, top, height } = mark.getBoundingClientRect();
        return { left, right, middle: top + height / 2 };
      }),
    );
    if (track === null) throw new Error("the line is not there");
    expect(marks).toHaveLength(60);
    for (const [i, mark] of marks.entries()) {
      // A sixtieth of the line each, and seen.
      const from = track.x + (track.width * i) / 60;
      expect(mark.left).toBeGreaterThan(from - 1);
      expect(mark.right).toBeLessThan(from + track.width / 60 + 1);
      expect(mark.right - mark.left).toBeGreaterThan(2);
    }
    for (const number of [60, 31, 2]) {
      const { left, right, middle } = marks[number - 1];
      await page.touchscreen.tap((left + right) / 2, middle);
      await expect(page.locator("#here")).toHaveText(
        `Stretch ${number} of 60: sharp`,
      );
      await still(page);
    }
  } finally {
    await context.close();
  }
});

/**
 * Why: where a page's policy refuses the renderer's workers a load never ends
 * and nobody says so. Only a browser enforces a policy.
 */
test("a policy that refuses the workers is said, not waited on", async ({
  page,
}) => {
  await page.route("**/splat/view/", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const without = html.replace("worker-src blob:", "worker-src 'none'");
    expect(without).not.toBe(html);
    await route.fulfill({ response, body: without });
  });
  await page.goto("/splat/view/");
  await openWalk(page);
  await phase(page, "trouble");
  await expect(
    page.getByRole("heading", { name: "The picture does not come" }),
  ).toBeVisible();
});

// Why: off the walk the controls lie over the picture a person steers with
// their thumbs. One that covers another, or a way back that is not there,
// strands them; and only the real picture shows that a step moves it.
test("on a phone one moves freely and goes back to the walk", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/splat/view/");
  await openWalk(page);
  await phase(page, "view");
  await still(page);
  await page.getByRole("button", { name: "Move freely" }).click();
  const back = page.getByRole("button", { name: "Back to the walk" });
  await expect(back).toBeVisible();
  await expect(page.locator("#foot")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Two thumbs" }),
  ).toHaveAttribute("aria-pressed", "true");

  /** @param {string} id */
  const box = async (id) => {
    const found = await page.locator(id).boundingBox();
    if (found === null) throw new Error(`${id} is not there`);
    return found;
  };
  const [ways, log, say, act] = [
    await box("#ways"),
    await box("#log"),
    await box("#say"),
    await box("#act"),
  ];
  expect(ways.x).toBeGreaterThanOrEqual(0);
  expect(ways.x + ways.width).toBeLessThanOrEqual(412);
  expect(ways.y + ways.height).toBeLessThanOrEqual(log.y);
  expect(say.y + say.height).toBeLessThanOrEqual(act.y);
  expect(act.y + act.height).toBeLessThanOrEqual(915 - 20);

  // To the left: what stands ahead goes to the right in the picture.
  const before = (await markers(page)).red ?? 0;
  await page.keyboard.down("a");
  await expect
    .poll(async () => (await markers(page)).red ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(before + 0.05);
  await page.keyboard.up("a");

  await back.click();
  await still(page);
  await expect(page.locator("#foot")).toBeVisible();
  await expect(page.locator("#ways")).toBeHidden();
  expect(Math.abs(((await markers(page)).red ?? 0) - before)).toBeLessThan(
    0.02,
  );
});
