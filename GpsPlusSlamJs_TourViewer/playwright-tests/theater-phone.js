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

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Box */

/** Whether neither of two things covers a part of the other.
 * @param {Box} a
 * @param {Box} b */
export const areApart = (a, b) =>
  a.right <= b.left ||
  b.right <= a.left ||
  a.bottom <= b.top ||
  b.bottom <= a.top;

/** @param {Page} page */
export async function replaceTheDevice(page) {
  await page.addInitScript(() => {
    // Nobody is there to answer a save dialog: the file is downloaded.
    delete window["showSaveFilePicker"];
    // How many voices have begun to play.
    window["__voices"] = 0;
    // What they played, each once, and which of them began last.
    const heard = [];
    window["__voiceHeard"] = -1;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window["__voices"] += 1;
      if (!heard.includes(this.buffer)) heard.push(this.buffer);
      window["__voiceHeard"] = heard.indexOf(this.buffer);
      return start.apply(this, args);
    };
    // Sound that goes nowhere: the machine may have no loudspeaker.
    const silent = () => new AudioContext({ sinkId: { type: "none" } });
    /** Set by `watch`: the phone stands still, 3 m from the middle, and sees
     *  all of the stage. */
    window["__watches"] = false;
    /** What the page put on the stage. */
    window["__onStage"] = [];
    const BENCH_M = 0.4;
    const EYE = [0, 1.5, 3];
    // It looks along -z, 45 degrees up and down, and the picture is moved up:
    // the deck covers its lower half.
    const UP = 0.6;
    const wide = () => innerWidth / innerHeight;
    const toScreen = ([x, y, z]) => {
      const farM = EYE[2] - z;
      if (!window["__watches"] || farM <= 0) return null;
      return { x: (x - EYE[0]) / farM / wide(), y: (y - EYE[1]) / farM + UP };
    };
    window["__toScreen"] = toScreen;
    /** The same camera, as numbers: what each row makes of x, y, z and 1. */
    const view = () => {
      if (!window["__watches"]) return null;
      const [x, y, z] = EYE;
      const rows = [
        [1 / wide(), 0, 0, -x / wide()],
        [0, 1, -UP, UP * z - y],
        [0, 0, -1, z - 0.2],
        [0, 0, -1, z],
      ];
      return {
        viewProjection: [0, 1, 2, 3].flatMap((i) => rows.map((row) => row[i])),
        eye: { x, y, z },
        widthPx: innerWidth,
        heightPx: innerHeight,
      };
    };
    /** The bench is everywhere. */
    const heightAt = (at) =>
      at === null || !window["__watches"] ? null : BENCH_M;
    const openAr = (_overlay, handlers) => {
      let isPlaced = false;
      let last = performance.now();
      const frame = () => {
        const now = performance.now();
        const turn = now / 2000;
        const pose = window["__watches"]
          ? { position: EYE, rotation: [0, 0, 0, 1] }
          : {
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
        content: { add: (object) => window["__onStage"].push(object) },
        hasSurface: () => true,
        surfaceBelow: (point) => (point === null ? null : BENCH_M),
        view,
        heightAt,
        isSurfaceSeen: () => true,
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

/** Which voice began to play last: a number for each, the same whenever it
 *  begins again.
 * @param {Page} page
 * @returns {Promise<number>} */
export const voiceHeard = (page) => page.evaluate(() => window["__voiceHeard"]);

/** The phone is held still from here on, and all of the stage is on its
 *  picture.
 * @param {Page} page */
export const watch = (page) =>
  page.evaluate(() => void (window["__watches"] = true));

/** The only figure that is seen, px on the page: `upM` above its feet.
 * @param {Page} page
 * @param {number} [upM]
 * @returns {Promise<{ x: number, y: number }>} */
export const figureOn = (page, upM = 0.4) =>
  page.evaluate((up) => {
    const seen = [];
    for (const object of window["__onStage"]) {
      object.traverseVisible((one) => {
        if (one.name === "picture" && one.material.opacity === 1) {
          seen.push(one.parent.position);
        }
      });
    }
    if (seen.length !== 1) throw new Error(`${seen.length} figures are seen`);
    const [{ x, y, z }] = seen;
    const at = window["__toScreen"]([x, y + up, z]);
    return {
      x: ((at.x + 1) / 2) * innerWidth,
      y: ((1 - at.y) / 2) * innerHeight,
    };
  }, upM);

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
