// @ts-check
/**
 * The store that keeps the splat trainer's finished stretches, on the
 * browser's real storage and real locks.
 * Why it matters: the unit tests run on a stand-in for both. Only a browser
 * shows that the file names are ones it takes, that a stretch survives a
 * reload, that a tab which goes away lets go of its job, and that a second
 * tab can neither open nor delete the first one's. No page uses the store,
 * so the tabs stand on an empty document of the same origin and import it.
 */
import { expect, test } from "@playwright/test";

const BLANK = "/kept-stretches-blank";
const RECORDING = `local-file:${"ab".repeat(16)}`;

/** @param {import("@playwright/test").BrowserContext} context */
async function openTab(context) {
  const page = await context.newPage();
  await page.goto(BLANK);
  return page;
}

/**
 * Opens the recording's job in a tab and leaves it on the tab's window.
 * @param {import("@playwright/test").Page} page
 */
const openJob = (page) =>
  page.evaluate(async (recording) => {
    const url = "/src/splat-trainer/kept-stretches.ts";
    const m = await import(/* @vite-ignore */ url);
    const opened = await m.keptStretches(navigator).open(recording);
    Object.assign(window, { job: opened.job });
    return opened.kind;
  }, RECORDING);

/** @param {import("@playwright/test").Page} page */
const deleteJob = (page) =>
  page.evaluate(async (recording) => {
    const url = "/src/splat-trainer/kept-stretches.ts";
    const m = await import(/* @vite-ignore */ url);
    return m.keptStretches(navigator).remove(recording);
  }, RECORDING);

/** A made-up walked line, broken once. */
const LINE = [
  [{ atM: 0, position: [0, 0, 0], look: [0, 0, -1] }],
  [{ atM: 5.1, position: [5, 0, 1], look: [1, 0, 0] }],
];

test("a kept stretch survives a reload, and only the tab that has it may touch it", async ({
  context,
}) => {
  await context.route(`**${BLANK}`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  const first = await openTab(context);
  expect(await openJob(first)).toBe("open");
  const kept = await first.evaluate(async (line) => {
    const bed = "/src/test-support/splat-trainer-fixtures.ts";
    const door = "/src/splat-trainer/kept-stretches.ts";
    const { CENSUS, judged } = await import(/* @vite-ignore */ bed);
    const { stretchKeyOf } = await import(/* @vite-ignore */ door);
    const key = await stretchKeyOf(["a.jpg", "b.jpg"], "gpu");
    const { job } = /** @type {any} */ (window);
    const planned = await job.registerPlan({
      name: "walk.zip",
      census: CENSUS,
      stretches: [key],
      line,
    });
    /** @param {number} attempt */
    const keep = (attempt) =>
      job.keep(key, {
        ply: new Blob([new Uint8Array(1_000_000 + attempt).fill(attempt)]),
        look: new Blob(["look"]),
        facts: {
          index: 0,
          fromM: 0,
          toM: 30,
          frames: 2,
          trainer: "gpu",
          attempt,
          outcome: "finished",
          metrics: { atCameraDb: 29, heldOutDb: 23, photosUsed: 2 },
          judgement: judged("good"),
          trainingS: 60,
          decision: null,
          madeBy: { page: "test", settings: {} },
        },
      });
    return [planned, await keep(1), await keep(2)];
  }, LINE);
  expect(kept).toEqual(["kept", "kept", "kept"]);

  const second = await openTab(context);
  expect(await openJob(second)).toBe("held");
  expect(await deleteJob(second)).toBe("held");

  // The first tab goes without closing its job, as in a crash.
  await first.reload();
  await expect.poll(() => openJob(second)).toBe("open");
  const back = await second.evaluate(async (recording) => {
    const url = "/src/splat-trainer/kept-stretches.ts";
    const m = await import(/* @vite-ignore */ url);
    await /** @type {any} */ (window).job.close();
    const store = m.keptStretches(navigator);
    const { entries } = await store.list();
    const out = await store.handOut(
      recording,
      entries[0].planId,
      async (/** @type {any} */ plan) => {
        const { ply, look, facts } = plan.stretches[0];
        const bytes = new Uint8Array(await ply.arrayBuffer());
        return {
          line: plan.line,
          attempt: facts.attempt,
          size: bytes.length,
          whole: bytes.every((b) => b === 2),
          look: await look.text(),
        };
      },
    );
    return { entries, plan: out.result };
  }, RECORDING);
  expect(back.entries).toMatchObject([
    { state: "free", name: "walk.zip", finished: 1, planned: 1 },
  ]);
  // The first attempt's files are gone: what is there is the second's.
  expect(back.entries[0].jobBytes).toBeLessThan(1_100_000);
  expect(back.plan).toEqual({
    line: LINE,
    attempt: 2,
    size: 1_000_002,
    whole: true,
    look: "look",
  });
  expect(await deleteJob(second)).toBe("deleted");
});
