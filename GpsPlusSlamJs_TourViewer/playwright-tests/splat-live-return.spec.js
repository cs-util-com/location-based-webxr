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

import { chooseWalk, fakeWorker, makeSplat, tap } from "./splat-run.js";

const PAGE = "/splat/?positions=recorded";

/** @param {import("@playwright/test").Page} page @param {string} name */
const ref = (page, name) => page.locator(`[data-ref="${name}"]`);
/** @param {import("@playwright/test").Page} page @param {string | RegExp} name */
const button = (page, name) => page.getByRole("button", { name, exact: true });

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

/** A page that trains a walk, with a stand-in for the card and the trainer.
 *  @param {import("@playwright/test").Page} page
 *  @param {import("@playwright/test").BrowserContext} context */
async function trains(page, context) {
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
  await expect(button(page, "Open a zip file")).toBeVisible();
  ply = await makeSplat(page);
  await page.reload();
  await expect(button(page, "Open a zip file")).toBeVisible();
  await chooseWalk(page);
}
/** @param {import("@playwright/test").Page} page */
const logOf = (page) =>
  page.evaluate(() => localStorage.getItem("splat-live.run-log"));

test("a run comes back after a reload, goes on, and is gone once it is saved", async ({
  page,
  context,
}) => {
  await trains(page, context);

  // Its splat of step 500 is stored at once; "Pause" stores the newest.
  await expect(button(page, "Pause")).toBeVisible({ timeout: 30_000 });
  const log = () => logOf(page);
  await expect.poll(log).toContain("stored the splat of step 500");
  await button(page, "Pause").click();
  await expect.poll(log).toContain("stored the splat of step 3000");
  expect(await stored(page)).toEqual(["ply", "record", "start"]);

  // A second tab must not offer what the first one works on.
  const other = await context.newPage();
  await other.goto(PAGE);
  await expect(button(other, "Open a zip file")).toBeVisible();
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
  await expect(button(page, "Open another zip file")).toBeVisible();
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
  await expect(button(page, "Open a zip file")).toBeVisible();
  await expect.poll(() => stored(page)).toEqual([]);
  await expect(ref(page, "reading")).toHaveText("");
});

// Why this test matters: a finished splat is worked on again for minutes. Only
// a browser shows that both splats and the photos are whole in its storage in
// the middle of that, and that the card has room for its buttons.
test("a finished splat is made sharper, over a reload, and both are saved", async ({
  page,
  context,
}) => {
  await trains(page, context);
  const words = ref(page, "words");
  const main = ref(page, "main");
  await expect(button(page, "Pause")).toBeVisible({ timeout: 30_000 });
  await tap(page, "Pause");
  await expect(button(page, /^Good enough/)).toBeVisible();
  await tap(page, /^Good enough/);
  await expect(words).toHaveText("Your splat is ready", { timeout: 30_000 });

  await tap(page, /^Make it sharper, at least \d+ minutes?$/);
  await expect(words).toHaveText("Getting sharper by itself");
  await expect.poll(() => logOf(page)).toContain("the splat of step 8500");
  expect(await stored(page)).toEqual(["ply", "ply", "record", "start"]);

  await page.reload();
  await expect(words).toHaveText("Your splat is still here");
  await expect(button(page, /^First splat/)).toBeVisible();
  await tap(page, "Go on");
  // Both have the same score here, so the first one stays the shown one.
  await expect(words).toHaveText("This is your first splat", {
    timeout: 30_000,
  });
  await ref(page, "sharper").click();
  await expect(words).toHaveText("This is your sharper splat");
  await expect(main).toHaveAccessibleName("Save, the sharper one");
  await ref(page, "first").click();
  await tap(page, "Save, the first one");
  await expect(words).toHaveText("Saved the first splat", { timeout: 30_000 });
  // The other one is in no file yet.
  expect(await stored(page)).toEqual(["ply", "ply", "record", "start"]);
  await ref(page, "sharper").click();
  await tap(page, "Save, the sharper one");
  await expect(words).toHaveText("Saved the sharper splat", {
    timeout: 30_000,
  });
  await expect.poll(() => stored(page)).toEqual([]);
});
