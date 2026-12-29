// @ts-check
/**
 * A run of the live splat page that comes back after a reload, on the
 * browser's real storage and real locks, with a stand-in for the trainer.
 *
 * Why it matters: the unit tests run on a storage in memory and without a
 * picture. Only a browser shows that a page that reloads gets its own lock
 * back, that the files are whole when they are read again, that the splat from
 * the disk is drawn before anything is asked, that its photos reach the
 * trainer's worker, and that nothing comes back once it was saved.
 */
import { expect, test } from "@playwright/test";

const PAGE = "/splat/live/?positions=recorded";

/** @param {import("@playwright/test").Page} page @param {string} name */
const ref = (page, name) => page.locator(`[data-ref="${name}"]`);
/** @param {import("@playwright/test").Page} page @param {string} name */
const button = (page, name) => page.getByRole("button", { name, exact: true });

/**
 * Taps a button until it is taken: a button takes no tap in the first moment
 * after it came, nor right after another one was tapped.
 * @param {import("@playwright/test").Page} page @param {string} name
 */
const tap = (page, name) =>
  expect(async () => {
    const it = button(page, name);
    if (await it.isVisible()) await it.click({ timeout: 1000 });
    await expect(it).toBeHidden({ timeout: 300 });
  }).toPass({ timeout: 20_000 });

/**
 * The trainer's worker with nothing behind it: a new run gets to step 3,000
 * and stays there; one that came back is trained to its end. It says in the
 * log what it was given. `ply` is the splat it shows, in base64.
 * @param {string} ply
 */
const fakeWorker = (ply) => `
const ply = new Blob([Uint8Array.from(atob("${ply}"), (c) => c.charCodeAt(0))]);
const carry = { radius: 3, lastRefine: 2500 };
let shown = () => {};
const show = (step) => {
  postMessage({ type: "step", step: Math.max(1, step), from: 0, until: 8000 });
  postMessage({ type: "splat", step, ply, carry });
  return new Promise((resolve) => (shown = resolve));
};
onmessage = async ({ data }) => {
  if (data.type === "shown") shown();
  if (data.type !== "open") return;
  const { photos, resume, job } = data;
  const sizes = await Promise.all(photos.map(async (p) => (await createImageBitmap(p)).width));
  const splat = resume && new TextDecoder().decode(await resume.ply.slice(0, 3).arrayBuffer());
  postMessage({ type: "note", text: "given " + JSON.stringify({ photos: sizes.length, of: job.photos.length, splat, step: resume?.step, lastRefine: resume?.lastRefine }) });
  if (!resume) {
    for (const step of [0, 500, 3000]) await show(step);
    return;
  }
  await show(resume.step + 500);
  postMessage({ type: "ended", ply, carry, result: {
    step: 8000, splats: 5, heldOutDb: 22, atCameraDb: 27, photosUsed: 5,
    speed: { steps: 1, s: 1, restedS: 0 },
  } });
};`;

/** A small splat file in base64, made by the page's own test helper.
 *  @param {import("@playwright/test").Page} page */
const makeSplat = (page) =>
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

/** Hands the page a rendered walk with real photos.
 *  @param {import("@playwright/test").Page} page */
const chooseWalk = (page) =>
  page.evaluate(async () => {
    const at = "/src/checks/splat-scene/";
    const scene = await import(/* @vite-ignore */ `${at}splat-scene.ts`);
    const render = await import(
      /* @vite-ignore */ `${at}splat-scene-render.ts`
    );
    const zip = await import(/* @vite-ignore */ `${at}splat-scene-zip.ts`);
    const [width, height] = [96, 72];
    const lens = scene.sceneProjection(width, height);
    const poses = scene.sceneWalk("straight", 8);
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
  });

/** The files in the page's private storage, by their endings.
 *  @param {import("@playwright/test").Page} page */
const stored = (page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const drafts = await root.getDirectoryHandle("drafts", { create: true });
    const dir = await drafts.getDirectoryHandle("splat-live", { create: true });
    const names = [];
    // @ts-ignore - the DOM types lack the directory's iterator here.
    for await (const name of dir.keys())
      names.push(/(record|start|ply)/.exec(name)?.[1] ?? name);
    return names.sort();
  });

test("a run comes back after a reload, goes on, and is gone once it is saved", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await context.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => route.abort(),
  );
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: async () => ({ info: { vendor: "nvidia" } }) },
    });
    /** @type {any} */ (window).__saved = [];
    /** @type {any} */ (window).showSaveFilePicker = async (
      /** @type {{ suggestedName: string }} */ { suggestedName },
    ) => ({
      name: suggestedName,
      createWritable: async () => ({
        write: async (/** @type {Blob} */ blob) =>
          void (
            /** @type {any} */ (window).__saved.push([suggestedName, blob.size])
          ),
        close: async () => {},
        abort: async () => {},
      }),
    });
  });
  let ply = "";
  await context.route("**/live-trainer.worker.ts*", (route) =>
    route.fulfill({ contentType: "text/javascript", body: fakeWorker(ply) }),
  );
  await page.goto(PAGE);
  await expect(button(page, "Open a recording")).toBeVisible();
  ply = await makeSplat(page);
  await page.reload();
  await expect(button(page, "Open a recording")).toBeVisible();
  await chooseWalk(page);

  // Its splat of step 500 is stored at once; "Pause" stores the newest.
  await expect(button(page, "Pause")).toBeVisible({ timeout: 30_000 });
  const log = () =>
    page.evaluate(() => localStorage.getItem("splat-live.run-log"));
  await expect.poll(log).toContain("stored the splat of step 500");
  await button(page, "Pause").click();
  await expect.poll(log).toContain("stored the splat of step 3000");
  expect(await stored(page)).toEqual(["ply", "record", "start"]);

  // A second tab must not offer what the first one works on.
  const other = await context.newPage();
  await other.goto(PAGE);
  await expect(button(other, "Open a recording")).toBeVisible();
  await other.waitForFunction(
    async () => ((await navigator.locks.query()).pending ?? []).length === 0,
  );
  await expect(ref(other, "words")).toBeHidden();
  await other.close();

  await page.reload();
  await expect(ref(page, "words")).toHaveText("Your splat is still here");
  await expect(page.locator("#viewer-root")).toHaveAttribute(
    "data-phase",
    "view",
  );
  await expect(button(page, "Open another recording")).toBeVisible();
  await tap(page, "Go on");

  await expect(ref(page, "words")).toHaveText("Your splat is ready", {
    timeout: 30_000,
  });
  const text = await log();
  expect(text).toMatch(/came back at step 3000/);
  expect(text).toContain(
    JSON.stringify(
      'given {"photos":8,"of":8,"splat":"ply","step":3000,"lastRefine":2500}',
    ).slice(1, -1),
  );

  await tap(page, "Save");
  await expect(ref(page, "words")).toHaveText("Saved", { timeout: 30_000 });
  expect(
    await page.evaluate(() => /** @type {any} */ (window).__saved[0][0]),
  ).toBe("garden-splat.zip");
  await expect.poll(() => stored(page)).toEqual([]);

  await page.reload();
  await expect(button(page, "Open a recording")).toBeVisible();
  await expect.poll(() => stored(page)).toEqual([]);
  await expect(ref(page, "reading")).toHaveText("");
});
