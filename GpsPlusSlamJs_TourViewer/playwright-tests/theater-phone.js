// @ts-check
/**
 * A phone for the specs of the theater page, and a hand that plays a take on
 * it. AR is a phone that walks a circle and sees a bench 0.4 m high below it.
 * The voice is made here, from an oscillator: no recording of a person is
 * ever used. The recorder, the disk and the decoder are the browser's own.
 *
 * Sidecar: `theater-phone.js.md`.
 */
import { expect } from "@playwright/test";

/** @typedef {import("@playwright/test").Page} Page */

/** @param {Page} page */
export async function replaceTheDevice(page) {
  await page.addInitScript(() => {
    // Nobody is there to answer a save dialog: the file is downloaded.
    delete window["showSaveFilePicker"];
    // How many voices have begun to play.
    window["__voices"] = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window["__voices"] += 1;
      return start.apply(this, args);
    };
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
        surfaceBelow: (point) => (point === null ? null : 0.4),
        toScreen: () => null,
        surfaceAt: () => null,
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

/** How many voices have begun to play since the page was opened.
 * @param {Page} page
 * @returns {Promise<number>} */
export const voicesPlayed = (page) => page.evaluate(() => window["__voices"]);

/**
 * A hand on the page. `root` is the element whose `data-flow` says what the
 * page is at.
 *
 * @param {Page} page
 * @param {string} [root]
 */
export function handOn(page, root = "#ar-overlay") {
  const flow = page.locator(root);
  const button = (/** @type {string} */ name) =>
    page.getByRole("button", { name, exact: true });
  const isIn = (/** @type {string} */ state, timeout = 5000) =>
    expect(flow).toHaveAttribute("data-flow", state, { timeout });

  /** Does `press` until the page is in `state`. The page leaves out a tap
   *  that comes at once after a change: a person taps again, too. */
  const until = (
    /** @type {() => Promise<void>} */ press,
    /** @type {string} */ state,
  ) =>
    expect(async () => {
      if ((await flow.getAttribute("data-flow")) !== state) await press();
      await isIn(state, 500);
    }).toPass({ timeout: 15_000 });
  const tap = (/** @type {string} */ name, /** @type {string} */ state) =>
    until(() => button(name).click({ timeout: 1000 }), state);

  return {
    button,
    isIn,
    until,
    tap,
    /** Records from `ready` on until the take is at least a second long.
     *  @param {string} name */
    async act(name) {
      await tap(`Record the ${name}`, "countdown");
      await isIn("recording", 15_000);
      await expect(page.locator(".rec")).toHaveText(
        new RegExp(`^${name} 0:(0[1-9]|[1-5]\\d)$`),
        { timeout: 15_000 },
      );
    },
    /** Ends the take with a thumb that rests. */
    async hold() {
      const box = await page.locator(".zone").boundingBox();
      if (box === null) throw new Error("there is no place for the thumb");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await isIn("reviewing", 10_000);
      await page.mouse.up();
    },
  };
}
