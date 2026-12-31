// @ts-check
/**
 * A run of the splat page in a browser without a trainer: a worker that only
 * speaks as one, a rendered walk to train on, and taps that wait.
 */
import { expect } from "@playwright/test";

/**
 * Taps a button until it is taken: a button takes no tap in the first moment
 * after it came, nor right after another one was tapped.
 * @param {import("@playwright/test").Page} page @param {string | RegExp} name
 */
export const tap = (page, name) =>
  expect(async () => {
    const it = page.getByRole("button", { name, exact: true });
    if (await it.isVisible()) await it.click({ timeout: 1000 });
    await expect(it).toBeHidden({ timeout: 300 });
  }).toPass({ timeout: 20_000 });

/**
 * The trainer's worker with nothing behind it: a new run gets to step 3,000
 * and stays there until "Good enough"; one that came back is trained to its
 * end. A finished splat that is made sharper gets 500 steps further and stays
 * there in the same way. It says in the log what it was given. `ply` is the
 * splat it shows, in base64.
 * @param {string} ply
 */
export const fakeWorker = (ply) => `
const ply = new Blob([Uint8Array.from(atob("${ply}"), (c) => c.charCodeAt(0))]);
const carry = { radius: 3, lastRefine: 2500 };
let shown = () => {};
let until = 8000;
const show = (step) => {
  postMessage({ type: "step", step: Math.max(1, step), from: 0, until });
  postMessage({ type: "splat", step, ply, carry });
  return new Promise((resolve) => (shown = resolve));
};
onmessage = async ({ data }) => {
  if (data.type === "shown") shown();
  if (data.type === "finish") end();
  if (data.type !== "open") return;
  const { photos, resume, job, reuse } = data;
  if (reuse) until = 16000;
  const sizes = await Promise.all(photos.map(async (p) => (await createImageBitmap(p)).width));
  const splat = resume && new TextDecoder().decode(await resume.ply.slice(0, 3).arrayBuffer());
  postMessage({ type: "note", text: "given " + JSON.stringify({ photos: sizes.length, of: job.photos.length, splat, step: resume?.step, lastRefine: resume?.lastRefine, reuse }) });
  if (!resume) {
    for (const step of [0, 500, 3000]) await show(step);
    return;
  }
  await show(resume.step + 500);
  if (!reuse || resume.step > 8000) end();
};
function end() {
  postMessage({ type: "ended", ply, carry, result: {
    step: until, splats: 5, heldOutDb: 22, atCameraDb: 27, photosUsed: 5,
    speed: { steps: 1, s: 1, restedS: 0 },
  } });
}`;

/** A small splat file in base64, made by the page's own test helper.
 *  @param {import("@playwright/test").Page} page */
export const makeSplat = (page) =>
  page.evaluate(async () => {
    const tiny = "/src/checks/splat-view/tiny-package.ts";
    const { plyOf } = await import(/* @vite-ignore */ tiny);
    const places = [-2, -1, 0, 1, 2].map((x) => [x, 1, -3]);
    const bytes = new Uint8Array(
      plyOf(
        places.map((position) => ({
          position,
          colour: [1, 0.4, 0],
          radiusM: 0.3,
        })),
      ),
    );
    return btoa(String.fromCharCode(...bytes));
  });

/** Hands the page a rendered walk with real photos: a short straight one, or
 *  so many laps round the room.
 *  @param {import("@playwright/test").Page} page @param {number} [laps] */
export const chooseWalk = (page, laps = 0) =>
  page.evaluate(async (rounds) => {
    const at = "/src/checks/splat-scene/";
    const scene = await import(/* @vite-ignore */ `${at}splat-scene.ts`);
    const render = await import(
      /* @vite-ignore */ `${at}splat-scene-render.ts`
    );
    const zip = await import(/* @vite-ignore */ `${at}splat-scene-zip.ts`);
    const [width, height] = [96, 72];
    const lens = scene.sceneProjection(width, height);
    const poses =
      rounds > 0
        ? scene.sceneWalk("loop", rounds * 100, rounds)
        : scene.sceneWalk("straight", 8);
    const photos = await render.renderSceneFrames(poses, width, height, lens);
    const file = await zip.zipSceneWalk(
      poses.map((/** @type {any} */ pose, /** @type {number} */ i) => ({
        jpeg: photos[i],
        depth: scene.sceneDepthSample(pose, lens, 24, 1.7e12 + i * 500),
      })),
      width,
      height,
      "garden.zip",
    );
    const input = /** @type {HTMLInputElement} */ (
      document.querySelector('[data-ref="file"]')
    );
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("change"));
  }, laps);
