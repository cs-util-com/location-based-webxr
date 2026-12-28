/**
 * Why these tests matter: the splats and pictures live beside the state, and
 * a sharper run that wrote into the first version's place, or let go of it,
 * would lose minutes of a phone's work with nothing in the state to show it.
 * Each way a sharper run can end is played through the store here, and the
 * first version's splat, picture, sharp copy and saved file compared before
 * and after.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { readSplatPackage } from "../splat-view/read-splat-package.js";
import { settle } from "../test-support/settle.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { SHORT_PIECES } from "../test-support/splat-trainer-fixtures.js";
import { readSplatInputs } from "./recording-reader.js";
import { buildPackage, partsToLookAt } from "./save-package.js";
import { judgeGpuRun } from "./gpu-trainer.js";
import type {
  TrainerAdapter,
  TrainRequest,
  WindowTrainResult,
} from "./trainer-adapter.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";
import { trainerPageActions as A } from "./trainer-page-slice.js";
import { createTrainerPageStore } from "./trainer-page-store.js";
import { walkedLine } from "./walked-line.js";
import { windowPlanner } from "./window-plan.js";

let walk: File;
beforeAll(async () => {
  ({ file: walk } = await buildSyntheticRecording({
    frames: 60,
    spacingM: 1.2,
  }));
});

type Picture = CanvasImageSource & { close: ReturnType<typeof vi.fn> };
const picture = (): Picture => ({ close: vi.fn() }) as unknown as Picture;

interface Run {
  readonly request: TrainRequest;
  readonly signal: AbortSignal;
  look(p: CanvasImageSource): void;
  end(over?: Partial<WindowTrainResult>): void;
  crash(why: Error): void;
}

/** A page whose first versions are done, and the runs of the trainer. */
async function done() {
  const runs: Run[] = [];
  const adapter: TrainerAdapter = {
    kind: "gpu",
    probe: () => Promise.resolve({ kind: "ready" }),
    judge: (_r, result) => judgeGpuRun(result, TRAINER_DEFAULTS),
    trainWindow: (request, events, signal) =>
      new Promise((resolve, reject) => {
        const { index } = request.window;
        runs.push({
          request,
          signal,
          look: (p) => events.onPreview(p),
          crash: reject,
          end: (over = {}) =>
            resolve({
              outcome: "finished",
              metrics: { atCameraDb: 30, heldOutDb: 22, photosUsed: 9 },
              trainingS: 100,
              timing: { stepsS: 80, otherS: 30 },
              ply: new Blob([`${request.version} ${String(index)}`]),
              ...over,
            }),
        });
      }),
  };
  const c = createTrainerPageStore({
    adapter,
    read: (file) => readSplatInputs(file),
    plan: windowPlanner(SHORT_PIECES),
    line: (captures) => walkedLine(captures, TRAINER_DEFAULTS.jumpSpeedMPerS),
    stepGain: () => 2.5,
    write: () => Promise.resolve(),
    download: () => Promise.resolve(true),
    keepLook: () =>
      Promise.resolve({ small: picture(), sharp: new Blob(["jpg"]) }),
  });
  const settled = () => settle(() => [c.store.getState()]);
  const last = (): Run => {
    const run = runs.at(-1);
    if (run === undefined) throw new Error("nothing was trained");
    return run;
  };
  await c.probe();
  c.chooseRecording(walk);
  await vi.waitFor(() => expect(c.store.getState().phase).toBe("census"), {
    timeout: 10_000,
  });
  c.store.dispatch(A.trainingStarted());
  for (const _ of c.store.getState().windows) {
    last().look(picture());
    last().end();
    await settled();
  }
  expect(c.store.getState().phase).toBe("done");
  runs.length = 0;
  return { c, runs, last, settled };
}
type Page = Awaited<ReturnType<typeof done>>;

/** All there is of the first versions, as the page would use it. */
async function firsts({ c }: Page) {
  const s = c.store.getState();
  const parts = partsToLookAt(s, c.sides, null);
  return {
    windows: s.windows.map((w) => ({ ...w, sharper: null })),
    previews: [...c.sides.previews],
    looks: [...c.sides.sharpLooks],
    splats: [...c.sides.splats],
    closed: [...c.sides.previews.values()].map(
      (p) => (p as Picture).close.mock.calls.length,
    ),
    manifest: parts?.manifest,
    texts: await Promise.all(
      [...(parts?.splats.values() ?? [])].map((b) => b.text()),
    ),
    fileBytes: (await buildPackage(s, c.sides)).size,
  };
}

const sharpen = (page: Page) => page.c.store.dispatch(A.sharperAsked());

const nothingSharper = ({ c }: Page) => {
  const { previews, sharpLooks, splats } = c.sides.sharper;
  expect([previews.size, sharpLooks.size, splats.size]).toEqual([0, 0, 0]);
};

describe("the first version's splat, picture and file", () => {
  it.each<[string, (run: Run) => void, RegExp]>([
    [
      "fails",
      (r) =>
        r.end({ outcome: "failed", metrics: null, ply: null, detail: "no" }),
      /Training stopped: no/,
    ],
    [
      "loses the graphics card",
      (r) => r.end({ outcome: "gpu-lost", metrics: null, ply: null }),
      /graphics card stopped/,
    ],
    ["runs out of time", (r) => r.end({ outcome: "deadline" }), /out of time/],
    [
      "runs out of memory",
      (r) =>
        r.end({
          outcome: "failed",
          metrics: null,
          ply: null,
          memoryRanOut: true,
        }),
      /out of memory/,
    ],
    ["throws", (r) => r.crash(new Error("gone")), /Training stopped: gone/],
    [
      "quits unasked",
      (r) => r.end({ outcome: "cancelled", ply: null }),
      /Training stopped/,
    ],
    [
      "comes out poor",
      (r) =>
        r.end({ metrics: { atCameraDb: 12, heldOutDb: 9, photosUsed: 9 } }),
      /9\.0 dB/,
    ],
    ["finishes without a splat", (r) => r.end({ ply: null }), /gave no splat/],
  ])(
    "stay when the sharper run %s, and it says why",
    async (name, end, why) => {
      const page = await done();
      const before = await firsts(page);
      sharpen(page);
      const late = picture();
      page.last().look(late);
      end(page.last());
      await page.settled();
      // A failure is tried once more by itself, with less memory; a splat that
      // came out poor, or a time that ran out, is not.
      const seconds = page.runs.slice(1).filter((r) => r.request.lessMemory);
      expect(seconds.map((r) => r.request.version)).toEqual(
        ["comes out poor", "runs out of time"].includes(name)
          ? []
          : ["sharper"],
      );
      for (const second of seconds) end(second);
      await page.settled();
      // The other piece is another matter.
      page.c.store.dispatch(A.sharperStopped());
      await page.settled();
      expect(await firsts(page)).toEqual(before);
      const { sharper } = page.c.store.getState().windows[0] ?? {};
      expect(sharper?.status).toBe("failed");
      expect(sharper?.why).toMatch(why);
      nothingSharper(page);
      expect(late.close).toHaveBeenCalledTimes(1);
    },
  );

  it("stay when the sharper run is stopped, and the next one is not begun", async () => {
    const page = await done();
    const before = await firsts(page);
    sharpen(page);
    const run = page.last();
    const look = picture();
    run.look(look);
    page.c.store.dispatch(A.sharperStopped());
    expect(run.signal.aborted).toBe(true);
    // The trainer answers although nobody waits for it.
    run.look(picture());
    run.end();
    await page.settled();
    expect(page.runs).toHaveLength(1);
    expect(await firsts(page)).toEqual(before);
    expect(look.close).toHaveBeenCalledTimes(1);
    nothingSharper(page);
    // Asked for at once again, it is a run of its own.
    sharpen(page);
    expect(page.runs).toHaveLength(2);
    expect(page.last().signal.aborted).toBe(false);
  });

  it("stay beside a finished sharper one, and are what the file holds until it is chosen", async () => {
    const page = await done();
    const before = await firsts(page);
    sharpen(page);
    expect(page.last().request).toMatchObject({
      version: "sharper",
      stepGain: 2.5,
    });
    expect(await firsts(page)).toEqual(before);
    for (const _ of [0, 1]) {
      page.last().look(picture());
      page.last().end();
      await page.settled();
    }
    expect(await firsts(page)).toEqual(before);
    const { c } = page;
    expect(c.sides.sharper.sharpLooks.has("w0")).toBe(true);
    const shown = async (version?: "first" | "sharper") => {
      const parts = partsToLookAt(c.store.getState(), c.sides, 1, version);
      return Promise.all(
        [...(parts?.splats.values() ?? [])].map((b) => b.text()),
      );
    };
    const first = ["first 0", "first 1"];
    const sharper = ["sharper 0", "sharper 1"];
    expect(await shown()).toEqual(first);
    expect(await shown("sharper")).toEqual(sharper);
    c.store.dispatch(A.versionChosen({ version: "sharper" }));
    expect(await shown()).toEqual(sharper);
    expect(await shown("first")).toEqual(first);
    c.store.dispatch(A.versionChosen({ version: "first" }));
    expect(await firsts(page)).toEqual(before);
  });
});

// The choice applies to the walk, but a missing sharper piece keeps its first splat.
it("labels each saved splat with its own version and positions", async () => {
  const page = await done();
  const { c } = page;
  sharpen(page);
  page.last().end({
    metrics: {
      atCameraDb: 30,
      heldOutDb: 22,
      photosUsed: 9,
      positions: "corrected",
    },
  });
  await page.settled();
  page.last().end({ outcome: "deadline" });
  await page.settled();
  const saved = async () => {
    const pkg = await readSplatPackage(
      await buildPackage(c.store.getState(), c.sides),
    );
    if (pkg.kind === "refused") throw new Error(pkg.refusal.sentence);
    return pkg.manifest.stretches.map(({ version, positions }) => [
      version,
      positions,
    ]);
  };
  const first = ["first", "recorded"];
  const before = await saved();
  c.store.dispatch(A.versionChosen({ version: "sharper" }));
  expect(c.store.getState().windows[0]?.sharper?.choice).toBe("sharper");
  expect([before, await saved()]).toEqual([
    [first, first],
    [["sharper", "corrected"], first],
  ]);
});

// Why: a stored result from before the positions were written down may have
// trained on corrected ones; a guess in the file would be read as a fact.
it("does not say which positions a sharper splat used when nobody noted it", async () => {
  const page = await done();
  const { c } = page;
  sharpen(page);
  for (let i = 0; i < 2; i++) {
    page
      .last()
      .end({ metrics: { atCameraDb: 30, heldOutDb: 22, photosUsed: 9 } });
    await page.settled();
  }
  c.store.dispatch(A.versionChosen({ version: "sharper" }));
  const pkg = await readSplatPackage(
    await buildPackage(c.store.getState(), c.sides),
  );
  if (pkg.kind === "refused") throw new Error(pkg.refusal.sentence);
  const [stretch] = pkg.manifest.stretches;
  expect(stretch?.version).toBe("sharper");
  expect(stretch).not.toHaveProperty("positions");
});

it("trains one version at a time, one after the other", async () => {
  // Why: two trainings at once do not fit a phone's memory.
  const page = await done();
  sharpen(page);
  expect(page.runs).toHaveLength(1);
  page.last().end();
  await page.settled();
  expect(page.runs.map((r) => r.request.window.id)).toEqual(["w0", "w1"]);
  page.last().end();
  await page.settled();
  expect(page.c.store.getState().sharpen.current).toBeNull();
});

it("counts the first version's seconds as the trainer measured them", async () => {
  // Why: the minutes on the button rest on them.
  const page = await done();
  expect(page.c.store.getState().windows[0]).toMatchObject({
    timing: { stepsS: 80, otherS: 30 },
    stepGain: 2.5,
  });
});
