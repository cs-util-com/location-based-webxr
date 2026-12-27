// @ts-check
/**
 * Why these tests matter: the unit tests pretend the sound and the worker.
 * Only a browser can say whether a voice that takes over leaves a mark in what
 * is heard, whether the worker and its library load, and whether the sheet
 * finds room beside the figure it is about.
 */
import { expect, test } from "@playwright/test";
import {
  areApart,
  figureOn,
  handOn,
  replaceTheDevice,
  voiceHeard,
  watch,
} from "./theater-phone.js";

test.use({ hasTouch: true });

test("a voice that takes over leaves no gap and no click", async ({ page }) => {
  await page.goto("/theater.html");
  const { largest, peak, plain } = await page.evaluate(async () => {
    const from = (/** @type {string} */ name) =>
      import(`/src/theater/${name}.ts`);
    const { createSceneSound } = await from("scene-sound");
    const { placeOf } = await from("voice-sound");
    const { soundSettingOf } = await from("hearing");
    const RATE = 48000;
    const ears = { position: [0, 1.5, 3], rotation: [0, 0, 0, 1] };
    const mouth = placeOf({ ...ears, position: [0, 1.4, 0] });
    /** What is heard of one second. At `changeAt` a copy of the same
     *  recording takes over: any difference is the mark of the change. */
    const heard = async (/** @type {number | null} */ changeAt) => {
      const context = new OfflineAudioContext(2, RATE, RATE);
      const take = () => {
        const buffer = context.createBuffer(1, RATE, RATE);
        const data = buffer.getChannelData(0);
        for (let n = 0; n < RATE; n++) {
          data[n] = 0.5 * Math.sin((2 * Math.PI * 220 * n) / RATE);
        }
        return buffer;
      };
      let voice = { buffer: take(), gain: 1 };
      const sound = createSceneSound(context, soundSettingOf(""));
      const part = {
        startS: 0,
        lengthS: 1,
        voice: () => voice,
        isMuted: () => false,
        placeAt: () => mouth,
      };
      sound.play([part], 0, Infinity, ears);
      // Both are asked at the same moments, as in the frames of the page.
      const frames = [0.2, 0.4, 0.6].map(async (at) => {
        await context.suspend(at);
        try {
          if (at === changeAt) voice = { buffer: take(), gain: 1 };
          sound.hear(ears);
        } finally {
          void context.resume();
        }
      });
      const rendered = await context.startRendering();
      await Promise.all(frames);
      return rendered.getChannelData(0);
    };
    const one = await heard(null);
    const other = await heard(0.4);
    const most = (/** @type {(n: number) => number} */ of) => {
      let max = 0;
      for (let n = 0; n < RATE; n++) max = Math.max(max, Math.abs(of(n)));
      return max;
    };
    return {
      largest: most((n) => one[n] - other[n]),
      peak: most((n) => one[n]),
      plain: one.length,
    };
  });
  expect(plain).toBe(48000);
  expect(peak).toBeGreaterThan(0.01);
  expect(largest / peak).toBeLessThan(0.01);
});

test("a crop and a longer rest leave no hole and no click", async ({
  page,
}) => {
  await page.goto("/theater.html");
  const { cut, whole } = await page.evaluate(async () => {
    const from = (/** @type {string} */ name) =>
      import(`/src/theater/${name}.ts`);
    const { createSceneSound } = await from("scene-sound");
    const { heardPieces } = await from("rest-sound");
    const { placeOf } = await from("voice-sound");
    const { soundSettingOf } = await from("hearing");
    const RATE = 48000;
    const ears = { position: [0, 1.5, 3], rotation: [0, 0, 0, 1] };
    const mouth = placeOf({ ...ears, position: [0, 1.4, 0] });
    // A hum all the time, and two words over it.
    const words = [
      { fromS: 0.4, toS: 1 },
      { fromS: 1.4, toS: 2 },
    ];
    /** The loudness and the largest step of every hundredth of a second. */
    const heard = async (/** @type {object[]} */ pauses, lengthS = 2.4) => {
      const context = new OfflineAudioContext(2, lengthS * RATE, RATE);
      const buffer = context.createBuffer(1, 2.4 * RATE, RATE);
      const data = buffer.getChannelData(0);
      const tone = (/** @type {number} */ hz, /** @type {number} */ n) =>
        Math.sin((2 * Math.PI * hz * n) / RATE);
      for (let n = 0; n < data.length; n++) {
        const near = words.map(({ fromS, toS }) =>
          Math.min(
            1,
            Math.max(0, Math.min(n / RATE - fromS, toS - n / RATE)) / 0.02,
          ),
        );
        data[n] = 0.02 * tone(90, n) + 0.5 * Math.max(...near) * tone(220, n);
      }
      const sound = createSceneSound(context, soundSettingOf(""));
      const part = {
        ...{ startS: 0, lengthS },
        pieces: heardPieces({ pauses }, lengthS, words, 2.4),
        voice: () => ({ buffer, gain: 1 }),
        isMuted: () => false,
        placeAt: () => mouth,
      };
      sound.play([part], 0, Infinity, ears);
      const samples = (await context.startRendering()).getChannelData(0);
      const parts = [];
      for (let at = 480; at + 480 < samples.length; at += 480) {
        let [sum, step] = [0, 0];
        for (let n = at; n < at + 480; n++) {
          sum += samples[n] ** 2;
          step = Math.max(step, Math.abs(samples[n] - samples[n - 1]));
        }
        parts.push({ level: Math.sqrt(sum / 480), step });
      }
      return parts;
    };
    // The end of the first word is cropped, and the rest is a second longer.
    const cut = await heard(
      [
        { fromS: 0.7011, toS: 1, lengthS: 0.2989 },
        { fromS: 1, toS: 1.4, lengthS: 1.4 },
      ],
      3.4,
    );
    return { cut, whole: await heard([]) };
  });
  // The first part is the start, 50 ms of the way to the ears are silent.
  const most = (/** @type {typeof cut} */ of) =>
    Math.max(...of.slice(8).map(({ step }) => step));
  expect(most(cut)).toBeLessThan(1.02 * most(whole));
  /** The hum, and the first word. */
  const hum = whole[25].level;
  const word = whole[70].level;
  expect(word).toBeGreaterThan(5 * hum);
  // Said until 0.7, then the room up to the next word at 2.4.
  expect(cut[70].level).toBeCloseTo(word, 3);
  for (let i = 78; i < 240; i++) {
    expect(cut[i].level, `at part ${i}`).toBeLessThan(1.5 * hum);
    expect(cut[i].level, `at part ${i}`).toBeGreaterThan(0.2 * hum);
  }
  expect(cut[270].level).toBeGreaterThan(5 * hum);
});

/** @typedef {import("@playwright/test").Page} Page */

/** Everything in the sheet can be seen and tapped, but for what is scrolled
 *  out of its settings, and the figure is seen beside it.
 * @param {Page} page */
async function expectRoomForAll(page) {
  const { parts, sheet } = await page.evaluate(() => {
    const boxOf = (/** @type {Element} */ element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { name: element.textContent, left, top, right, bottom };
    };
    const all = document.querySelectorAll(
      // The ready voices are a row to swipe through.
      ".sheet .btn:not(.chips *), .sheet .slider, .sheet .switch, .sheet .words, .chips, .strip",
    );
    const root = document.querySelector(".sheet");
    const settings = root?.querySelector(".settings");
    if (!root || !settings) throw new Error("there is no sheet");
    const { bottom } = settings.getBoundingClientRect();
    const seen = [...all].filter(
      (one) =>
        !settings.contains(one) || one.getBoundingClientRect().bottom <= bottom,
    );
    return { parts: seen.map(boxOf), sheet: boxOf(root) };
  });
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  expect(parts.length).toBeGreaterThan(8);
  for (const [i, a] of parts.entries()) {
    const isInside = a.right <= sheet.right && a.bottom <= sheet.bottom;
    const isBeside = areApart(a, sheet);
    expect(isInside || isBeside, `${a.name} is in the sheet`).toBe(true);
    const isOnPage =
      a.left >= 0 && a.top >= 0 && a.right <= width && a.bottom <= height;
    expect(isOnPage, `${a.name} is on the page`).toBe(true);
    for (const b of parts.slice(i + 1)) {
      expect(areApart(a, b), `${a.name} beside ${b.name}`).toBe(true);
    }
  }
  const { x, y } = await figureOn(page);
  const at = { left: x, right: x, top: y, bottom: y };
  expect(areApart(at, sheet), "the figure is seen").toBe(true);
  // Upright the sheet is below the room, sideways beside it.
  const room = height > width ? sheet.top / height : sheet.left / width;
  expect(room, "the part that is left to the room").toBeGreaterThan(0.4);
}

for (const size of [
  { width: 360, height: 740 },
  { width: 412, height: 839 },
  { width: 915, height: 412 },
]) {
  test(`a voice is chosen and heard at ${size.width}x${size.height}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    await replaceTheDevice(page);
    /** @type {string[]} */
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let loads = 0;
    page.on("load", () => (loads += 1));
    const sheet = page.locator(".sheet");
    const making = sheet.locator(".making");
    const { button, isIn, tap, act, hold } = handOn(page);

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
    await expect(async () => {
      const { x, y } = await figureOn(page);
      await page.touchscreen.tap(x, y);
      await expect(button("Voice")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    // The page leaves out a tap that comes at once after a change.
    await expect(async () => {
      // It may have opened after the last look.
      if (await sheet.isHidden()) await button("Voice").click({ timeout: 500 });
      await expect(sheet).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(button("Unchanged")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".own")).toBeDisabled();

    // The worker of the page makes it, and it takes over by itself.
    await expect.poll(() => voiceHeard(page)).toBeGreaterThanOrEqual(0);
    const recorded = await voiceHeard(page);
    await button("Small and high").click();
    await expect(making).toBeVisible();
    await expect(making).toBeHidden({ timeout: 30_000 });
    await expect(sheet.locator(".bad")).toBeHidden();
    await expect.poll(() => voiceHeard(page)).not.toBe(recorded);
    const high = await voiceHeard(page);
    await expect(button("Small and high")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(".own")).toBeEnabled();
    await expectRoomForAll(page);
    await page.screenshot({ path: testInfo.outputPath(`${size.width}.png`) });

    // A voice at the end of the row comes into view with the choice.
    await button("Old").click();
    await expect(making).toBeHidden({ timeout: 30_000 });
    await expect(button("Old")).toBeInViewport({ ratio: 1 });
    await button("Undo").click();
    await expect(button("Small and high")).toBeInViewport({ ratio: 1 });

    // A drag is one step, however far it goes.
    const pitch = page.getByLabel("Pitch");
    const box = await pitch.boundingBox();
    if (box === null) throw new Error("there is no slider");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.7, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.4, y, { steps: 5 });
    await page.mouse.move(box.x + box.width * 0.1, y, { steps: 5 });
    await page.mouse.up();
    await expect(pitch).toHaveAttribute("aria-valuetext", "very deep");
    await expect(making).toBeHidden({ timeout: 30_000 });
    await button("Undo").click();
    await expect(button("Small and high")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Its own voice is heard as long as the finger is down.
    await page.locator(".own").scrollIntoViewIfNeeded();
    const own = await page.locator(".own").boundingBox();
    if (own === null) throw new Error("there is no own voice");
    await expect(making).toBeHidden({ timeout: 30_000 });
    // The scene plays on and on: whichever began last is what is heard.
    await expect.poll(() => voiceHeard(page)).toBe(high);
    await page.mouse.move(own.x + own.width / 2, own.y + own.height / 2);
    await page.mouse.down();
    await expect.poll(() => voiceHeard(page)).toBe(recorded);
    await page.mouse.up();
    await expect.poll(() => voiceHeard(page)).toBe(high);

    // Also when the button is of no use any more as the finger leaves it:
    // another finger has taken the change back meanwhile.
    const glass = await page.context().newCDPSession(page);
    const thumb = { x: own.x + own.width / 2, y: own.y + own.height / 2 };
    const touch = (/** @type {"touchStart" | "touchEnd"} */ type) =>
      glass.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchStart" ? [thumb] : [],
      });
    await touch("touchStart");
    await expect.poll(() => voiceHeard(page)).toBe(recorded);
    await button("Unchanged").evaluate((/** @type {any} */ b) => b.click());
    await expect(page.locator(".own")).toBeDisabled();
    await touch("touchEnd");
    await button("Undo").click();
    await expect(page.locator(".own")).toBeEnabled();
    await expect.poll(() => voiceHeard(page)).toBe(high);

    // How it moves is corrected in the same place.
    const upright = page.getByRole("switch", { name: "Hold upright" });
    await expect(upright).toBeChecked();
    await upright.click();
    await expect(upright).not.toBeChecked();
    await page.getByLabel("Smoothness").fill("0.6");
    await expect(page.getByLabel("Smoothness")).toHaveAttribute(
      "aria-valuetext",
      "steady",
    );
    await button("Undo").click();
    await button("Undo").click();
    await expect(upright).toBeChecked();

    await button("Done").click();
    await expect(sheet).toBeHidden();
    await expect(button("Voice")).toBeVisible();
    expect(errors).toEqual([]);
    expect(loads, "the page was not loaded again").toBe(1);
  });
}
