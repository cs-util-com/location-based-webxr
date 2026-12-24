// @ts-check
/**
 * Why this test matters: a recorder that gives real bytes, a real disk that
 * is written while a page goes, and a decoder that has to read a voice with
 * no end are the parts that a unit test can only pretend. Together they
 * decide whether a take is still there after the page is gone in the middle
 * of it.
 *
 * A reload is no crash: the page is told that it goes (`pagehide`) and ends the
 * take. What is left of a page that is not told is tested over a disk in
 * memory, in `src/theater/theater-director.test.ts`.
 *
 * AR is replaced: a phone that walks a circle. The voice is made here, from
 * an oscillator: no recording of a person is ever used.
 */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

/** @param {import("@playwright/test").Page} page */
async function replaceTheDevice(page) {
  await page.addInitScript(() => {
    // Nobody is there to answer a save dialog: the file is downloaded.
    delete window["showSaveFilePicker"];
    // Sound that goes nowhere: the machine may have no loudspeaker.
    const silent = () => new AudioContext({ sinkId: { type: "none" } });
    const openAr = (_overlay, handlers) => {
      let isPlaced = false;
      let last = performance.now();
      const frame = () => {
        const now = performance.now();
        const turn = now / 2000;
        const pose = {
          position: [Math.sin(turn), 1.5, Math.cos(turn)],
          rotation: [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)],
        };
        handlers.onFrame({
          timeMs: now,
          dt: (now - last) / 1000,
          pose: isPlaced ? pose : null,
        });
        last = now;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      return Promise.resolve({
        features: ["hit-test"],
        content: { add: () => undefined },
        hasSurface: () => true,
        place: () => (isPlaced = true),
        unplace: () => (isPlaced = false),
      });
    };
    /** A tone that swells three times a second, as syllables do. */
    const openMic = async () => {
      const context = silent();
      await context.resume();
      const out = context.createMediaStreamDestination();
      const tone = new OscillatorNode(context, { frequency: 220 });
      const gain = new GainNode(context, { gain: 0.25 });
      const swell = new OscillatorNode(context, { frequency: 3 });
      swell.connect(new GainNode(context, { gain: 0.25 })).connect(gain.gain);
      tone.connect(gain).connect(out);
      tone.start();
      swell.start();
      return {
        stream: out.stream,
        close: () => void context.close(),
        health: () => ({ processing: {}, timesMuted: 0, mutedAtEnd: false }),
      };
    };
    window["__theaterDevice"] = {
      isArThere: () => Promise.resolve(true),
      isTapFresh: () => true,
      createContext: silent,
      openAr,
      openMic,
    };
  });
}

test("a take is still there after the page was gone in the middle of it, and is played, kept and saved @pr", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await replaceTheDevice(page);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The page asks before it goes in the middle of a take.
  page.on("dialog", (dialog) => void dialog.accept());
  const status = page.locator("#status");
  const overlay = page.locator("#ar-overlay");
  const words = page.locator(".dock p");
  const button = (/** @type {string} */ name) =>
    page.getByRole("button", { name, exact: true });
  const isIn = (/** @type {string} */ flow, timeout = 5000) =>
    expect(overlay).toHaveAttribute("data-flow", flow, { timeout });
  /** The page leaves out a tap that comes at once after a change: a person
   *  taps again, too. */
  const tap = (/** @type {string} */ name, /** @type {string} */ flow) =>
    expect(async () => {
      if ((await overlay.getAttribute("data-flow")) !== flow) {
        await button(name).click({ timeout: 1000 });
      }
      await isIn(flow, 500);
    }).toPass({ timeout: 15_000 });

  await page.goto("/theater.html");
  await expect(status).toHaveText("Nothing is recorded yet.");
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "choosing");
  await tap("Add the King", "ready");
  await expect(button("Record the King")).toBeInViewport({ ratio: 1 });
  await tap("Record the King", "countdown");
  await expect(page.locator(".count")).toContainText("You are the King.");
  await isIn("recording", 15_000);
  await expect(page.locator(".rec")).toHaveText(/^King 0:(0[3-9]|[1-5]\d)$/, {
    timeout: 15_000,
  });

  await page.reload();
  await expect(status).toContainText("1 take waits for your decision.");
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "recovering");
  await expect(words).toHaveText(
    /^The King's take of 0:(0[2-9]|[1-5]\d) was never decided\.$/,
  );
  await tap("Watch it", "reviewing");
  // The voice is read and plays, though its file has no proper end.
  await expect(button("Pause")).toBeVisible();
  await expect(page.locator(".head b")).toHaveText(/^0:(0[2-9]|[1-5]\d)$/, {
    timeout: 15_000,
  });
  await expect(words).toContainText("Not kept yet.");
  await expect(words).not.toContainText("cannot");
  await tap("Keep", "kept");
  await expect(words).toContainText("The King's take is saved.");

  await page.reload();
  await expect(status).toHaveText("The scene has 1 take.");
  await page.getByText("Files", { exact: true }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button("Save the recordings").click(),
  ]);
  expect(file.suggestedFilename()).toMatch(
    /^\d{4}-\d\d-\d\d-\d{4}-theater-.*\.zip$/,
  );
  await expect(status).toContainText("Saved as");
  // The names in a zip are plain text.
  const zip = (await readFile(await file.path())).toString("latin1");
  for (const name of [
    "scene.json",
    "log.json",
    "take-start.json",
    "voice-0.webm",
  ]) {
    expect(zip).toContain(name);
  }
  expect(errors).toEqual([]);
});
