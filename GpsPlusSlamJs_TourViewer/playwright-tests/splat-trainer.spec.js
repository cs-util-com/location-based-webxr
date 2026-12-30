// @ts-check
/**
 * The splat trainer page in a real browser: a synthetic recording through
 * the real reader and planner, the practice trainer from its address flag
 * (the picture says it shows a drawing), and the page without the flag,
 * which offers the real trainer.
 * Why it matters: the unit tests run the view in jsdom, which has no
 * layout, no file picker and no CSS; this pins that the page loads as its
 * own entry, that a whole run reaches a saved file, that each refusal
 * shows, and that the page fits a phone in every state and a desktop.
 */
import { expect, test } from "@playwright/test";
import { onEveryScreen } from "./every-screen.js";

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

/** A 240 m walk at walking pace: three pieces for the real planner. */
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

/** @param {import("@playwright/test").Page} page @param {string} name */
const ref = (page, name) => page.locator(`[data-ref="${name}"]`);
const bar = (page) => ref(page, "barLine");

test.beforeEach(async ({ page }) => {
  await refuseOtherHosts(page);
});

test("a practice run gives one splat of a walk in three pieces, and saves a placeholder", async ({
  page,
}) => {
  await stubSaveDialog(page);
  await page.goto("/splat/old/?trainer=practice&pace=100");
  await expect(
    page.getByRole("heading", { name: "Make a splat" }),
  ).toBeVisible();
  await expect(page.getByText("Practice run")).toBeVisible();
  await chooseRecording(page, WALK);
  await expect(page.locator(".census-lead")).toContainText(
    "Your walk is 239 m long and has 200 photos. It becomes one splat.",
  );
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(ref(page, "head")).toHaveText("Your splat is ready");
  await expect(page.locator(".print")).toHaveCount(1);
  await expect(ref(page, "mark")).toHaveText("Good");
  await expect(
    page.getByText("Practice: a drawing, not a splat"),
  ).toBeVisible();
  // The practice script makes the third piece weak.
  await expect(ref(page, "weaker")).toHaveText(
    /^It is softer between 18\d and 239 m\.$/,
  );
  await expect(page.locator("body")).not.toContainText(/stretch/i);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(
      "The file contains where it was recorded and the way that was walked.",
    ),
  ).toBeVisible();
  await expect(dialog.getByText("placeholder")).toBeVisible();
  await dialog.getByRole("button", { name: "Save to disk" }).click();
  await expect(bar(page)).toHaveText("Saved");
  const saved = await page.evaluate(() => /** @type {any} */ (window).__saved);
  expect(saved).toHaveLength(1);
});

test("a failed save says so, keeps everything and saves on Try again", async ({
  page,
}) => {
  await stubSaveDialog(page, { failWrites: 1 });
  await page.goto("/splat/old/?trainer=practice&pace=400");
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(bar(page)).toContainText("One file");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save to disk" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Saving did not work");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(bar(page)).toHaveText("Saved");
});

test("stop asks first, keeps what is finished and goes on", async ({
  page,
}) => {
  await page.goto("/splat/old/?trainer=practice&pace=0.5");
  await chooseRecording(page, WALK);
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(bar(page)).toHaveText("Making your splat");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Nothing is finished yet.");
  await expect(page.getByRole("button", { name: "Keep going" })).toBeFocused();
  await dialog.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(ref(page, "haltHead")).toHaveText("Stopped");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(bar(page)).toHaveText("Making your splat");
});

// Why: losing the graphics card in the middle must cost one more try of that
// place, never a stuck picture, a stopped run or a question.
test("a piece that loses the graphics card once is tried again by itself", async ({
  page,
}) => {
  await page.goto("/splat/old/?trainer=practice&pace=20&lost=2");
  await chooseRecording(page, WALK);
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(ref(page, "live")).toHaveText(
    "Trying this place again with less memory",
  );
  await expect(ref(page, "head")).toHaveText("Your splat is ready");
  await expect(ref(page, "missing")).toBeHidden();
});

// Why: the pieces before and after one that never works are what an hour on a
// phone made; they are the splat, and the hole can be filled later.
test("a piece that runs out of memory twice is missing, can be saved without, and tried again", async ({
  page,
}) => {
  await stubSaveDialog(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/splat/old/?trainer=practice&pace=100&memory=3");
  await chooseRecording(page, WALK);
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(ref(page, "missingText")).toHaveText(
    /^The last 5\d m are missing\. This device ran out of memory there, two times\.$/,
  );
  await expectFits(page, "missing part");
  // Dots, where the finished part is a line.
  await expect(page.locator('[data-ref="result"] .way-lost')).toHaveCSS(
    "stroke-dasharray",
    /^0\.1px, 10px$/,
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save to disk" })
    .click();
  await expect(bar(page)).toHaveText("Saved");
  await page.getByRole("button", { name: /^Try the missing/ }).click();
  await expect(ref(page, "wayText")).toHaveText("Your whole walk, 239 m");
  await expect(bar(page)).toHaveText("One file, without a splat");
});

// Why: the whole offer in a real browser: a sharper version is asked for,
// compared by the slider and kept, while the first one stays savable. Only a
// browser has the slider's layout and the pictures under it.
test("a sharper version is made on request, compared, kept and saved", async ({
  page,
}) => {
  await stubSaveDialog(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/splat/old/?trainer=practice&pace=100&sharpermemory=1");
  await chooseRecording(page, WALK);
  await page.getByRole("button", { name: "Make the splat" }).click();
  await page.getByRole("button", { name: "Make it sharper" }).click();
  await page.getByRole("button", { name: "Compare and choose" }).click();
  const dialog = page.getByRole("dialog");
  await expectFits(page, "comparison");
  await expect(dialog).toContainText("there is no sharper version");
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
  await expect(ref(page, "mark")).toHaveText("Sharper");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.getByRole("button", { name: "Save to disk" }).click();
  await expect(bar(page)).toHaveText("Saved");
});

test("built-in graphics warn before the start", async ({ page }) => {
  await page.goto("/splat/old/?trainer=practice&gpu=integrated");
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
    await page.goto("/splat/old/?trainer=practice&gpu=no-webgpu");
    await expect(
      page.getByRole("heading", { name: "This browser cannot make splats" }),
    ).toBeVisible();
  });

  test("a recording without camera positions is refused, and another can be chosen", async ({
    page,
  }) => {
    await page.goto("/splat/old/?trainer=practice");
    await chooseRecording(page, { era: 3 });
    await expect(
      page.getByRole("heading", { name: "This recording cannot be used" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Choose another recording" })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Turn a recorded walk into a 3D scene",
      }),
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
  await page.goto("/splat/old/");
  await expect(page.getByText("Practice run")).toBeHidden();
  await chooseRecording(page, { frames: 60, spacingM: 1.2 });
  await expect(
    page.getByRole("button", { name: "Make the splat" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(page.locator(".print")).toBeVisible();
  await expect(page.locator(".print-practice")).toBeHidden();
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
    await page.goto("/splat/old/?steps=500");
    expect(await settingsLine(page)).toContain("settings: phone; steps 3000,");
    await expect(page.getByText("Graphics card ready")).toBeVisible();
    await expect(page.locator('[data-ref="gpuWarn"]')).toBeHidden();
  });

  // Why: what stops a phone is said as it is, never as "a phone".
  test("no WebGPU is the reason a phone is refused", async ({ page }) => {
    await pretendGpu(page, undefined);
    await page.goto("/splat/old/");
    await expect(
      page.getByRole("heading", { name: "This browser cannot make splats" }),
    ).toBeVisible();
    await expect(page.locator('[data-ref="refusal"]')).toContainText("WebGPU");
    await expect(page.locator("body")).not.toContainText(/desktop/i);
  });

  test("no graphics adapter is told apart from no WebGPU", async ({ page }) => {
    await page.goto("/splat/old/?trainer=practice&gpu=no-adapter");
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
      await page.goto("/splat/old/");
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
        "button, a, .chip, h1, h2, .way, .bar-text, .bar-track, .modal, .print",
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
const PHONES = [
  { width: 360, height: 740 },
  { width: 412, height: 915 },
  { width: 844, height: 390 },
];
test("every state fits a phone, upright and on its side", async ({ page }) => {
  /** @param {string} state
   *  @param {(phone: { width: number, height: number }) => Promise<void>} [more] */
  const fits = async (state, more) => {
    await onEveryScreen(page, PHONES, async (phone) => {
      await expectFits(page, state);
      await more?.(phone);
    });
  };
  await page.setViewportSize(PHONES[0]);
  await stubSaveDialog(page);
  await page.goto("/splat/old/?trainer=practice&pace=20&poor=1");
  await expect(
    page.getByRole("button", { name: "Choose a recording" }),
  ).toBeVisible();
  await fits("start", () =>
    expect(
      page.getByRole("button", { name: "Choose a recording" }),
    ).toBeInViewport({ ratio: 1 }),
  );
  await chooseRecording(page, {
    ...WALK,
    name: `recording-${"2026-01-01-".repeat(6)}long.zip`,
  });
  await expect(
    page.getByRole("button", { name: "Make the splat" }),
  ).toBeEnabled();
  await fits("recording read");
  await page.getByRole("button", { name: "Make the splat" }).click();
  await expect(page.locator('[data-ref="result"] .way-ok')).toHaveCount(1);
  await fits("training", async ({ height }) => {
    // Most of a low window stays for the picture.
    const box = await ref(page, "bar").boundingBox();
    expect(box?.height ?? 999).toBeLessThan(height * 0.4);
  });
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await fits("stop question");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Stop", exact: true })
    .click();
  await expect(ref(page, "haltText")).toContainText("are computed and kept");
  await fits("stopped");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(ref(page, "head")).toHaveText(
    "Your splat did not turn out well",
  );
  await fits("poor result", async () => {
    // The practice note and the verdict share a corner of the picture.
    const [note, mark] = await Promise.all(
      [".print-practice", ".print-mark"].map((part) =>
        page.locator(part).boundingBox(),
      ),
    );
    expect(mark?.y ?? 0).toBeGreaterThan(
      (note?.y ?? 0) + (note?.height ?? 999) - 2,
    );
  });
  await page.locator(".print-frame").click();
  await fits("closer look");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Save anyway" }).click();
  await fits("save");
  await page.getByRole("button", { name: "Save to disk" }).click();
  await expect(bar(page)).toHaveText("Saved");
  await fits("saved");
  for (const gpu of ["no-webgpu", "no-adapter"]) {
    await page.goto(`/splat/old/?trainer=practice&gpu=${gpu}`);
    const copy = page.getByRole("button", { name: "Copy this page's link" });
    await expect(copy, gpu).toBeVisible();
    await fits(`refusal ${gpu}`, () =>
      expect(copy, gpu).toBeInViewport({ ratio: 1 }),
    );
  }
});

const DESKTOPS = [
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];
// Why: across a wide screen one picture would push its buttons out of the
// window; the page keeps the width of a phone's page, in the middle.
test("layout on a desktop: one column in the middle, the next step and the bar in the window", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOPS[0]);
  await page.goto("/splat/old/?trainer=practice&pace=400");
  await chooseRecording(page, WALK);
  await page.getByRole("button", { name: "Make the splat" }).click();
  await onEveryScreen(page, DESKTOPS, async ({ width }) => {
    const look = page.getByRole("button", { name: "Look at it" });
    await expect(look).toBeInViewport({ ratio: 1 });
    await expectFits(page, "done");
    const print = await page.locator(".print").boundingBox();
    if (print === null) throw new Error("no picture");
    expect(print.width).toBeLessThanOrEqual(560);
    expect(Math.abs(print.x + print.width / 2 - width / 2)).toBeLessThan(10);
    await expect(ref(page, "bar")).toBeInViewport({ ratio: 1 });
  });
});
