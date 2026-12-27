// @ts-check
/**
 * The splat trainer page in a real browser: a synthetic recording through
 * the real reader and planner, the practice trainer from its address flag
 * (every print says it shows a drawing), and the page without the flag,
 * which offers the real trainer.
 * Why it matters: the unit tests run the view in jsdom, which has no
 * layout, no file picker and no CSS; this pins that the page loads as its
 * own entry, that a whole run reaches a saved file, that each refusal
 * shows, and that the page fits a phone in every state and a desktop.
 */
import { expect, test } from "@playwright/test";

/** @param {import("@playwright/test").Page} page */
async function refuseOtherHosts(page) {
  // Nothing leaves the machine: every other host is refused.
  await page.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => route.abort(),
  );
}

/**
 * Builds a synthetic recording in the page (the dev server serves the test
 * helper) and hands it to the page's file input.
 * @param {import("@playwright/test").Page} page
 * @param {Record<string, unknown>} options
 */
async function chooseRecording(page, options) {
  await page.evaluate(async (opts) => {
    const helper = "/src/test-support/synthetic-recording.ts";
    const m = await import(/* @vite-ignore */ helper);
    const { file } = await m.buildSyntheticRecording(opts);
    const { name = file.name } = /** @type {{ name?: string }} */ (opts);
    const input = /** @type {HTMLInputElement} */ (
      document.querySelector('[data-ref="fileInput"]')
    );
    const dt = new DataTransfer();
    dt.items.add(new File([file], name, { type: file.type }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change"));
  }, options);
}

/** A 240 m walk at walking pace: several stretches for the real planner. */
const WALK = { frames: 200, spacingM: 1.2, intervalMs: 1000 };

/**
 * A save dialog stand-in: records what was written, or fails the write.
 * @param {import("@playwright/test").Page} page
 * @param {{ failWrites?: number }} [opts]
 */
async function stubSaveDialog(page, opts = {}) {
  await page.addInitScript((failWrites) => {
    let fails = failWrites;
    /** @type {any} */ (window).__saved = [];
    /** @type {any} */ (window).showSaveFilePicker = async () => ({
      name: "walk-splat.zip",
      createWritable: async () => ({
        write: async (/** @type {Blob} */ blob) => {
          if (fails > 0) {
            fails -= 1;
            throw new Error("disk full");
          }
          /** @type {any} */ (window).__saved.push(blob.size);
        },
        close: async () => {},
        abort: async () => {},
      }),
    });
  }, opts.failWrites ?? 0);
}

const bar = (page) => page.locator('[data-ref="barLine"]');

test.beforeEach(async ({ page }) => {
  await refuseOtherHosts(page);
});

test("a practice run reads, trains, retries and saves a placeholder", async ({
  page,
}) => {
  await stubSaveDialog(page);
  await page.goto("/splat/?trainer=practice&pace=200");
  await expect(
    page.getByRole("heading", { name: "Make a splat" }),
  ).toBeVisible();
  await expect(page.getByText("Practice run")).toBeVisible();
  await chooseRecording(page, WALK);
  await expect(page.locator(".census-lead").first()).toContainText(
    "200 photos",
  );
  const prints = page.locator(".print");
  const count = await prints.count();
  expect(count).toBeGreaterThan(4);
  await expect(page.getByText("Practice: a drawing, not a splat")).toHaveCount(
    count,
  );

  await page.getByRole("button", { name: "Make the splat" }).click();
  // The practice script makes the fifth stretch not good enough.
  await expect(page.locator('[data-ref="barSub"]')).toContainText(
    "Stretch 5 is not good enough",
  );
  const fifth = prints.nth(4);
  await expect(fifth).toHaveAttribute("data-verdict", "poor");
  await fifth
    .getByRole("button", { name: "Train again with more time" })
    .click();
  await expect(fifth).toHaveAttribute("data-verdict", "weak");
  await expect(page.locator('[data-ref="barSub"]')).toContainText(
    `Ready to save: ${count} stretches go into the file.`,
  );

  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(
      "The file contains where it was recorded and the way that was walked.",
    ),
  ).toBeVisible();
  await expect(dialog.getByText("placeholder")).toBeVisible();
  await dialog.getByRole("button", { name: "Save to disk" }).click();
  await expect(bar(page)).toHaveText(
    `Saved. ${count} stretches are in the file.`,
  );
  const saved = await page.evaluate(() => /** @type {any} */ (window).__saved);
  expect(saved).toHaveLength(1);
});

test("a failed save says so, keeps everything and saves on Try again", async ({
  page,
}) => {
  await stubSaveDialog(page, { failWrites: 1 });
  await page.goto("/splat/?trainer=practice&pace=400");
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(bar(page)).toContainText("good");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save to disk" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Saving did not work");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(bar(page)).toContainText("Saved.");
});

test("stop asks first, stops the training stretch and continues it", async ({
  page,
}) => {
  await page.goto("/splat/?trainer=practice&pace=0.5");
  await chooseRecording(page, WALK);
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(bar(page)).toContainText("Training stretch 1 of");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Stretch 1 is");
  await expect(
    page.getByRole("button", { name: "Keep training" }),
  ).toBeFocused();
  await dialog.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(bar(page)).toContainText("Stopped. 0 of");
  await expect(page.locator(".print").first()).toHaveAttribute(
    "data-status",
    "stopped",
  );
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(bar(page)).toContainText("Training stretch 1 of");
});

test("a stretch that loses the graphics card is not good enough and trains again", async ({
  page,
}) => {
  // Why: losing the graphics card mid-stretch must end in a verdict the
  // person can act on, never a stuck print or a stopped run.
  await page.goto("/splat/?trainer=practice&pace=400&lost=2");
  await chooseRecording(page, WALK);
  const second = page.locator(".print").nth(1);
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(second).toHaveAttribute("data-verdict", "poor");
  await expect(second.locator(".print-reasons")).toContainText(
    "the graphics card stopped",
  );
  await expect(page.locator('[data-ref="barSub"]')).toContainText("Stretch 2");
  await second
    .getByRole("button", { name: "Train again with more time" })
    .click();
  await expect(second).toHaveAttribute("data-verdict", /good|weak/);
});

// Why: the stretches before and after a lost graphics card are what an hour
// on a phone made; they must be savable without training the lost one again.
test("the finished stretches can be saved after a later one lost the card", async ({
  page,
}) => {
  await stubSaveDialog(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/splat/?trainer=practice&pace=400&lost=2");
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(bar(page)).toContainText("1 good, 1 not good enough");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save to disk" })
    .click();
  await expect(bar(page)).toHaveText("Saved. 1 stretch is in the file.");
});

// Why: the whole offer in a real browser: a sharper version is asked for,
// compared by the slider and kept, while the first one stays savable. Only a
// browser has the slider's layout and the pictures under it.
test("a sharper version is made on request, compared, kept and saved", async ({
  page,
}) => {
  await stubSaveDialog(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/splat/?trainer=practice&pace=100");
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await page.getByRole("button", { name: "Make the splat" }).click();
  await page.getByRole("button", { name: "Make it sharper" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox")).toHaveCount(2);
  await expectFits(page, "offer");
  await dialog.getByRole("checkbox").nth(1).uncheck();
  await dialog.getByRole("button", { name: /^Make stretch 1 sharper/ }).click();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expectFits(page, "comparison");
  const slider = dialog.getByRole("slider");
  const box = await slider.boundingBox();
  if (box === null) throw new Error("no slider");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2);
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuenow", "25");
  const keep = dialog.getByRole("button", { name: "Keep the sharper one" });
  await expect(keep).toBeInViewport({ ratio: 1 });
  await keep.click();
  await expect(page.locator(".print-mark").first()).toHaveText("Sharper");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.getByRole("button", { name: "Save to disk" }).click();
  await expect(bar(page)).toHaveText("Saved. 2 stretches are in the file.");
});

test("built-in graphics warn before the start", async ({ page }) => {
  await page.goto("/splat/?trainer=practice&gpu=integrated");
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await expect(
    page.getByText("This computer seems to use its built-in graphics"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Make the splat" }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Use the built-in graphics anyway" })
    .click();
  await expect(
    page.getByRole("button", { name: "Make the splat" }),
  ).toBeEnabled();
});

test.describe("refusals", () => {
  test("no WebGPU refuses the page", async ({ page }) => {
    await page.goto("/splat/?trainer=practice&gpu=no-webgpu");
    await expect(
      page.getByRole("heading", { name: "This browser cannot make splats" }),
    ).toBeVisible();
  });

  test("a recording without camera positions is refused, and another can be chosen", async ({
    page,
  }) => {
    await page.goto("/splat/?trainer=practice");
    await chooseRecording(page, { era: 3 });
    await expect(
      page.getByRole("heading", { name: "This recording cannot be used" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Choose another recording" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Drop a recording here" }),
    ).toBeVisible();
  });
});

test("without the practice flag the page offers the real trainer", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: async () => ({ info: { vendor: "nvidia" } }) },
    });
  });
  await page.goto("/splat/");
  await expect(page.getByText("Practice run")).toBeHidden();
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await expect(
    page.getByRole("button", { name: "Make the splat" }),
  ).toBeEnabled();
  await expect(page.locator(".print-practice")).toHaveCount(0);
});

const PHONE_UA =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";

/** The browser offers `adapter`, or no WebGPU at all.
 *  @param {import("@playwright/test").Page} page
 *  @param {object | undefined} adapter */
const pretendGpu = (page, adapter) =>
  page.addInitScript((found) => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value:
        found === undefined ? undefined : { requestAdapter: async () => found },
    });
  }, adapter);

/** The settings line of the run's log, once a recording was read.
 *  @param {import("@playwright/test").Page} page */
async function settingsLine(page) {
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await expect(
    page.getByRole("button", { name: "Make the splat" }),
  ).toBeEnabled();
  const log = await page.evaluate(() =>
    localStorage.getItem("splat-trainer.run-log"),
  );
  return /settings: [^\n]*/.exec(log ?? "")?.[0] ?? "";
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 412, height: 915 }, userAgent: PHONE_UA });

  // Why: only the page's entry reads the device and picks the settings, so
  // only a browser shows that the plain address runs on a phone, and with
  // what a phone's memory holds. Built-in graphics are all a phone has.
  test("the plain address runs with the phone's settings, and no warning about built-in graphics", async ({
    page,
  }) => {
    await pretendGpu(page, { info: { vendor: "intel" } });
    await page.goto("/splat/?steps=500");
    expect(await settingsLine(page)).toContain("settings: phone; steps 3000,");
    await expect(page.getByText("Graphics card ready")).toBeVisible();
    await expect(page.locator('[data-ref="gpuWarn"]')).toBeHidden();
  });

  // Why: what stops a phone is said as it is, never as "a phone".
  test("no WebGPU is the reason a phone is refused", async ({ page }) => {
    await pretendGpu(page, undefined);
    await page.goto("/splat/");
    await expect(
      page.getByRole("heading", { name: "This browser cannot make splats" }),
    ).toBeVisible();
    await expect(page.locator('[data-ref="refusal"]')).toContainText("WebGPU");
    await expect(page.locator("body")).not.toContainText(/desktop/i);
  });

  test("no graphics adapter is told apart from no WebGPU", async ({ page }) => {
    await page.goto("/splat/?trainer=practice&gpu=no-adapter");
    await expect(
      page.getByRole("heading", { name: "This page gets no graphics card" }),
    ).toBeVisible();
  });
});

// Why: a tablet asking for desktop pages names itself a Linux computer with a
// touch screen, as a Linux touch laptop does. Only the coarse pointer tells
// them apart, and only the page's entry asks for it. A narrow window is still
// a computer.
for (const [device, hasTouch, width, profile] of /** @type {const} */ ([
  ["a tablet that names itself a Linux computer", true, 1280, "phone"],
  ["a Linux touch laptop with a touchpad", false, 1280, "computer"],
  ["a computer's narrow window", false, 412, "computer"],
])) {
  test.describe(device, () => {
    test.use({
      hasTouch,
      isMobile: hasTouch,
      viewport: { width, height: 800 },
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    });

    test(`trains with a ${profile}'s settings`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "maxTouchPoints", { value: 5 });
        Object.defineProperty(navigator, "userAgentData", { value: undefined });
      });
      await pretendGpu(page, { info: {} });
      await page.goto("/splat/");
      expect(await settingsLine(page)).toContain(`settings: ${profile};`);
    });
  });
}

/**
 * Nothing wider than the window, every shown button and link inside it, and
 * the bar's words wide enough to read.
 * @param {import("@playwright/test").Page} page
 * @param {string} state
 */
async function expectFits(page, state) {
  const found = await page.evaluate(() => {
    const root = document.documentElement;
    const out = [
      ...document.querySelectorAll(
        "button, a, .chip, h1, h2, .bar-text, .bar-strip, .modal, .print",
      ),
    ]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0)
      .filter(({ r }) => r.left < 0 || r.right > innerWidth + 0.5)
      .map(({ el }) => `${el.className}: ${el.textContent?.trim() ?? ""}`);
    const words = document.querySelector(".bar-text");
    return {
      sideways: root.scrollWidth - root.clientWidth,
      out,
      words: words === null ? 0 : words.getBoundingClientRect().width,
    };
  });
  expect(found, state).toMatchObject({ sideways: 0, out: [] });
  // Hidden, the bar is 0 wide; squeezed to a sliver it cannot be read.
  if (found.words > 0) expect(found.words, state).toBeGreaterThan(150);
}

// Why: the page runs on phones, upright and on their side. A state whose
// buttons lie outside the screen can be neither saved nor continued from.
for (const [width, height] of [
  [360, 740],
  [412, 915],
  [844, 390],
]) {
  test(`every state fits ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await stubSaveDialog(page);
    await page.goto("/splat/?trainer=practice&pace=20");
    await expect(
      page.getByRole("button", { name: "Choose recording" }),
    ).toBeVisible();
    await expectFits(page, "start");
    await expect(
      page.getByRole("button", { name: "Choose recording" }),
    ).toBeInViewport({ ratio: 1 });
    await chooseRecording(page, {
      ...WALK,
      name: `recording-${"2026-01-01-".repeat(6)}long.zip`,
    });
    await expect(
      page.getByRole("button", { name: "Make the splat" }),
    ).toBeEnabled();
    await expectFits(page, "recording read");
    await page.getByRole("button", { name: "Make the splat" }).click();
    await expect(bar(page)).toContainText("Training stretch 3 of");
    await expectFits(page, "training");
    // Most of a low window stays for the prints.
    const box = await page.locator('[data-ref="bar"]').boundingBox();
    expect(box?.height ?? 999).toBeLessThan(height * 0.4);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expectFits(page, "stop question");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Stop", exact: true })
      .click();
    await expect(bar(page)).toContainText("Stopped. 2 of");
    await expectFits(page, "stopped");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator('[data-ref="barSub"]')).toContainText(
      "Stretch 5 is not good enough",
      { timeout: 30_000 },
    );
    await expectFits(page, "poor result");
    // The practice note and the verdict share a corner of the picture.
    const [note, mark] = await Promise.all(
      [".print-practice", ".print-mark"].map((part) =>
        page.locator(".print").nth(4).locator(part).boundingBox(),
      ),
    );
    expect(mark?.y ?? 0).toBeGreaterThan(
      (note?.y ?? 0) + (note?.height ?? 999) - 2,
    );
    await page.locator(".print-frame").nth(4).click();
    await expectFits(page, "closer look");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expectFits(page, "save");
    await page.getByRole("button", { name: "Save to disk" }).click();
    await expect(bar(page)).toContainText("Saved.");
    await expectFits(page, "saved");
    for (const gpu of ["no-webgpu", "no-adapter"]) {
      await page.goto(`/splat/?trainer=practice&gpu=${gpu}`);
      await expect(
        page.getByRole("button", { name: "Copy this page's link" }),
        gpu,
      ).toBeInViewport({ ratio: 1 });
      await expectFits(page, `refusal ${gpu}`);
    }
  });
}

for (const [width, height, columns] of [
  [1024, 768, 3],
  [1280, 800, 4],
  [1440, 900, 4],
]) {
  test(`layout at ${width}x${height}: ${columns} columns, 16 px gaps, the bar at the bottom`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/splat/?trainer=practice&pace=400");
    await chooseRecording(page, WALK);
    await page.getByRole("button", { name: "Make the splat" }).click();
    await expect(page.locator('[data-ref="barSub"]')).toContainText(
      "not good enough",
    );
    const boxes = await page.locator(".print").evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    );
    const firstRow = boxes.filter(
      (b) => Math.abs(b.y - (boxes[0]?.y ?? 0)) < 1,
    );
    expect(firstRow).toHaveLength(columns);
    for (let i = 1; i < firstRow.length; i++) {
      const prev = firstRow[i - 1];
      const cur = firstRow[i];
      if (prev === undefined || cur === undefined) continue;
      expect(Math.round(cur.x - (prev.x + prev.w))).toBe(16);
    }
    const second = boxes[columns];
    const first = boxes[0];
    if (second !== undefined && first !== undefined) {
      expect(second.y - (first.y + first.h)).toBeGreaterThanOrEqual(16);
    }
    const barBox = await page.locator('[data-ref="bar"]').boundingBox();
    expect(Math.round((barBox?.y ?? 0) + (barBox?.height ?? 0))).toBe(height);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
