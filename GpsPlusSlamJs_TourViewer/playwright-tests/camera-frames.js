// @ts-check
/**
 * A steady run of camera frames for the specs on the AR fakes, which send
 * a frame only when asked. Sidecar: `camera-frames.js.md`.
 */
import { expect } from "@playwright/test";

import * as fakes from "./ar-fakes.js";

/** @typedef {import("@playwright/test").Page} Page */

/** Between two frames, ms: a phone sends eight a second, and here nobody
 *  has to wait for them. */
export const FRAME_MS = 50;

/**
 * An `expect.poll` over `read` that sends one camera frame before each look.
 * Playwright's own pauses between two looks grow to a second, and a code
 * needs at least five frames to stand still and ten to spend its votes: at
 * those pauses the test waits for seconds in which the page has nothing to do.
 *
 * @template T
 * @param {Page} page
 * @param {() => Promise<T>} read
 * @param {{ timeout?: number, message?: string }} [options]
 */
export const framesUntil = (page, read, options = {}) =>
  expect.poll(
    async () => {
      await page.evaluate(() => {
        /** @type {any} */ (window).__tourViewerTest.emitFrames(1);
      });
      return read();
    },
    { timeout: 15_000, ...options, intervals: [FRAME_MS] },
  );

/**
 * Runs `wait` while frames keep coming, for the waits of `ar-fakes.js` that
 * look at their own pace. No frame comes after it, whether it passed or not.
 *
 * @template T
 * @param {Page} page
 * @param {() => Promise<T>} wait
 * @returns {Promise<T>}
 */
export async function whileFramesCome(page, wait) {
  await page.evaluate((ms) => {
    const w = /** @type {any} */ (window);
    w.__cameraFrames = setInterval(() => w.__tourViewerTest.emitFrames(1), ms);
  }, FRAME_MS);
  try {
    return await wait();
  } finally {
    await page.evaluate(() =>
      clearInterval(/** @type {any} */ (window).__cameraFrames),
    );
  }
}

/** The waits of `ar-fakes.js` for a code, a measured code and the walk's
 *  first station, with frames coming. */
/** @param {Page} page */
export const lockFixtureCode = (page) =>
  whileFramesCome(page, () => fakes.lockFixtureCode(page));
/** @param {Page} page */
export const measureWithGpsFirst = (page) =>
  whileFramesCome(page, () => fakes.measureWithGpsFirst(page));
/** @param {Page} page */
export const waitForTheGuess = (page) =>
  whileFramesCome(page, () => fakes.waitForTheGuess(page));
/** @param {Page} page */
export async function enterArAndMeasure(page) {
  await expect(page.getByTestId("enter-ar")).toBeEnabled({ timeout: 10000 });
  await page.getByTestId("enter-ar").click();
  await measureWithGpsFirst(page);
}
