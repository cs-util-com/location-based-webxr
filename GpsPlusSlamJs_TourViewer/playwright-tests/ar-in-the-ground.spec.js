// @ts-check
// An item that a creator pushed into the ground, in pixels: what the page
// built is drawn by a real renderer, seen from right above the ground, so that
// the upper half of the picture is over the ground and the lower half under it.
//
// Why these tests matter: the cut is a few lines put into every shader of an
// item. Nothing but a graphics driver says whether they compile and which side
// they take away, and an item cut on the wrong side, or not at all, looks
// broken to every visitor.
import { expect, test } from "@playwright/test";

import {
  enterArAndMeasure,
  installTourViewerArFakes,
  lockFixtureCode,
  seedAlignment,
  standAt,
} from "./ar-fakes.js";

const ARCHIVE = "http://127.0.0.1:5197/ranges-ok/in-the-ground-tour.zip";
/** How high over its pose the ground meets each item (`archive-server.mjs`):
 *  one of every kind and look that stands in the world. */
const IN_THE_GROUND = {
  "sunk-plane": 0,
  "sunk-framed": 0,
  "sunk-cutout": 0.3,
  "sunk-model": 0.3,
  "sunk-ghost": 0.3,
  "sunk-video": 0,
  "sunk-window": 0,
  "sunk-pin": 0.3,
  "sunk-sign": 0.3,
  "sunk-stand": 0.3,
  "sunk-reading": 0.3,
};

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ over: number, under: number, faint: number }} Seen */

/** @param {Page} page */
const tourOpen = (page) =>
  expect(page.locator("body")).toHaveAttribute("data-tour-open", "settled", {
    timeout: 15000,
  });

/**
 * How many pixels an item covers over the level `overM` over its pose and
 * under it, and how strongly those under it show against those over it (1:
 * alike).
 * @param {Page} page
 * @param {string} id
 * @param {number} overM
 * @returns {Promise<Seen | null>} null while it is not drawn
 */
const seen = (page, id, overM) =>
  page.evaluate(
    async ({ id, overM, three }) => {
      const THREE = await import(/* @vite-ignore */ three);
      const t = /** @type {any} */ (window).__tourViewerTest;
      t.emitFrames(1);
      if (t.drawnAt(id) === null) return null;
      /** @param {any} o @returns {any} */
      const find = (o) =>
        o.userData?.objectId === id
          ? o
          : (o.children ?? []).map(find).find(Boolean);
      const item =
        find(t.fakeScene) ??
        find(/** @type {any} */ (window).__tourViewerSeams.getArWorldGroup());
      if (!item) return null;
      const px = 200;
      const renderer = new THREE.WebGLRenderer({
        preserveDrawingBuffer: true,
      });
      renderer.setSize(px, px, false);
      renderer.setClearColor(0xff00ff, 1);
      const scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 3));
      // In the page's own tree still: its place comes from there.
      scene.children.push(item);
      item.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(item);
      if (box.isEmpty()) return null;
      const middle = box.getCenter(new THREE.Vector3());
      const level = item.getWorldPosition(new THREE.Vector3()).y + overM;
      const front = new THREE.Vector3(0, 0, 4).applyQuaternion(
        item.getWorldQuaternion(new THREE.Quaternion()),
      );
      const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 50);
      camera.position.set(middle.x + front.x, level, middle.z + front.z);
      camera.lookAt(middle.x, level, middle.z);
      renderer.render(scene, camera);
      const errors = renderer.info.programs.filter(
        (/** @type {any} */ p) => p.diagnostics?.runnable === false,
      );
      if (errors.length > 0) throw new Error("a shader did not compile");
      const gl = renderer.getContext();
      const rgba = new Uint8Array(px * px * 4);
      gl.readPixels(0, 0, px, px, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      const halves = [
        { count: 0, strength: 0 },
        { count: 0, strength: 0 },
      ];
      for (let i = 0; i < rgba.length; i += 4) {
        const row = Math.floor(i / 4 / px);
        // The two rows at the level are neither.
        if (row === px / 2 || row === px / 2 - 1) continue;
        const strength =
          Math.abs(rgba[i] - 255) + rgba[i + 1] + Math.abs(rgba[i + 2] - 255);
        if (strength < 12) continue;
        const half = halves[row > px / 2 ? 0 : 1];
        half.count += 1;
        half.strength += strength;
      }
      renderer.dispose();
      const [over, under] = halves;
      const mean = (/** @type {typeof over} */ h) =>
        h.count === 0 ? 0 : h.strength / h.count;
      return {
        over: over.count,
        under: under.count,
        faint: mean(under) / Math.max(1, mean(over)),
      };
    },
    // The dev server's address of the page's own three, no module of this file.
    { id, overM, three: "/@id/three" },
  );

/** @param {Page} page @param {string} id @param {number} overM */
async function look(page, id, overM) {
  /** @type {Seen | null} */
  let found = null;
  await expect
    .poll(
      async () => {
        found = await seen(page, id, overM);
        return found?.over ?? 0;
      },
      { timeout: 20000 },
    )
    .toBeGreaterThan(200);
  return /** @type {Seen} */ (/** @type {unknown} */ (found));
}

/** An item that is in no ground shows as much under its middle, its pose, as
 *  over it.
 * @param {Page} page */
async function expectWhole(page) {
  const { over, under, faint } = await look(page, "gate-photo", 0);
  expect(under / over).toBeCloseTo(1, 1);
  expect(faint).toBeCloseTo(1, 1);
}

test("a visitor sees nothing of any item under the ground it was pushed into", async ({
  page,
}) => {
  await installTourViewerArFakes(page);
  await page.goto(`/?qr=${encodeURIComponent(ARCHIVE)}`);
  await tourOpen(page);
  await expect(page.getByTestId("enter-ar")).toBeEnabled({ timeout: 10000 });
  await page.getByTestId("enter-ar").click();
  await seedAlignment(page);
  await standAt(page, 0, 0, 0);
  await lockFixtureCode(page);
  for (const [id, overM] of Object.entries(IN_THE_GROUND)) {
    expect(await look(page, id, overM), id).toMatchObject({ under: 0 });
  }
  await expectWhole(page);
});

test("the creator sees that part faintly, of any item", async ({ page }) => {
  await installTourViewerArFakes(page, { camera: true });
  await page.goto("/?nocache=1");
  await page.getByTestId("link-input").fill(ARCHIVE);
  await page.getByTestId("open-button").click();
  await tourOpen(page);
  await page.getByTestId("station-measure").click();
  await enterArAndMeasure(page);
  for (const [id, overM] of Object.entries(IN_THE_GROUND)) {
    const { under, faint } = await look(page, id, overM);
    // Of a stem only a few.
    expect(under, id).toBeGreaterThan(8);
    expect(faint, id).toBeGreaterThan(0.15);
    // Layers that lie behind each other add up (a print in its frame).
    expect(faint, id).toBeLessThan(0.7);
  }
  await expectWhole(page);
});
