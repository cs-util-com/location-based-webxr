// @ts-check
/**
 * One visit, looked at on several screens. Sidecar: `every-screen.js.md`.
 */
import { test } from "@playwright/test";

/** @typedef {import("@playwright/test").Page} Page */

/**
 * Turns the page to each of `screens` in turn and runs `check` there, as a
 * step named by the size. The page keeps its state from one to the next.
 *
 * @template {{ width: number, height: number }} Screen
 * @param {Page} page
 * @param {readonly Screen[]} screens
 * @param {(screen: Screen) => Promise<void>} check
 */
export async function onEveryScreen(page, screens, check) {
  for (const screen of screens) {
    await test.step(`${String(screen.width)}x${String(screen.height)}`, async () => {
      await page.setViewportSize({
        width: screen.width,
        height: screen.height,
      });
      // The page hears of the new size before the next frame, and what it
      // then lays out itself stands in the one after.
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      await check(screen);
    });
  }
}
