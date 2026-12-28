/**
 * Why these tests matter: the listeners are where the page meets the real
 * recording reader, the trainer and the disk. These run a synthetic
 * recording through the real reader and the practice trainer on a manual
 * clock, so they catch a stopped stretch whose trainer keeps running, a
 * trainer error that would leave the page stuck at "Training", and a save
 * that reports success when nothing was written.
 */
import { BlobReader, TextWriter, ZipReader } from "@zip.js/zip.js";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { isWalkedLine } from "../splat-view/splat-package-format.js";
import { manualTimer } from "../test-support/manual-timer.js";
import { settle } from "../test-support/settle.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { SHORT_PIECES } from "../test-support/splat-trainer-fixtures.js";
import { createPracticeTrainer, PRACTICE_STRETCH_MS } from "./fake-trainer.js";
import {
  createGpuTrainer,
  judgeGpuRun,
  type WorkerLike,
} from "./gpu-trainer.js";
import { readSplatInputs } from "./recording-reader.js";
import { partsToLookAt } from "./save-package.js";
import type {
  TrainerAdapter,
  TrainOutcome,
  TrainRequest,
  WindowTrainResult,
} from "./trainer-adapter.js";
import {
  createTrainerPageStore,
  type SaveNote,
  type TrainerPageDeps,
} from "./trainer-page-store.js";
import { sharperSettings } from "./sharper-settings.js";
import { trainerPageActions as A } from "./trainer-page-slice.js";
import {
  PHONE_VALUES,
  phoneSettings,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";
import { walkedLine } from "./walked-line.js";
import { windowPlanner } from "./window-plan.js";

/** Pieces of 30 m the real planner makes of the 60-photo, 71 m test walk. */
const WINDOWS = 2;

function setup(over: Partial<TrainerPageDeps> = {}, adapter?: TrainerAdapter) {
  const timer = manualTimer();
  const deps: TrainerPageDeps = {
    adapter: adapter ?? createPracticeTrainer({ timer }),
    read: (file) => readSplatInputs(file),
    plan: windowPlanner(SHORT_PIECES),
    stepGain: () => 2.5,
    line: (captures) => walkedLine(captures, TRAINER_DEFAULTS.jumpSpeedMPerS),
    write: vi.fn(() => Promise.resolve()),
    download: vi.fn(() => Promise.resolve(true)),
    ...over,
  };
  const c = createTrainerPageStore(deps);
  const settled = () => settle(() => [c.store.getState()]);
  /**
   * Chooses `file` and waits for its read to end, read or refused. The
   * read inflates the zip and hashes on the thread pool, steps the
   * settle's fingerprint cannot see and its quiet window covers only
   * while the machine is idle, so the read is awaited by its result.
   */
  const read = async (file: File): Promise<void> => {
    c.chooseRecording(file);
    await new Promise<void>((resolve) => {
      const ended = () => c.store.getState().phase !== "reading";
      if (ended()) {
        resolve();
        return;
      }
      const unsubscribe = c.store.subscribe(() => {
        if (!ended()) return;
        unsubscribe();
        resolve();
      });
    });
    await settled();
  };
  return { c, deps, timer, settled, read };
}

/** The 60-photo, 71 m test walk, built once for the file: a read never
 *  changes a File, and building it is most of a test's setup. */
let walk: File;
beforeAll(async () => {
  ({ file: walk } = await buildSyntheticRecording({
    frames: 60,
    spacingM: 1.2,
  }));
});

async function atCensus(
  over: Partial<TrainerPageDeps> = {},
  adapter?: TrainerAdapter,
) {
  const h = setup(over, adapter);
  await h.c.probe();
  await h.read(walk);
  return h;
}

describe("reading", () => {
  it("reads a recording through the real reader and plans its stretches", async () => {
    const { c } = await atCensus();
    const s = c.store.getState();
    expect(s.phase).toBe("census");
    expect(s.recording?.census?.frames).toBe(60);
    expect(s.windows.length).toBe(WINDOWS);
    expect(c.sides.plans.get("r1")?.map((p) => p.window.core.length)).toEqual(
      s.windows.map((w) => w.frames),
    );
    expect(c.sides.inputs.size).toBe(1);
  });

  // Why: the store copies the census field by field, so a count it forgets
  // never reaches the page, which would then hide the left-out photos.
  it("hands the page both counts of left-out photos", async () => {
    const h = setup();
    await h.c.probe();
    const { file } = await buildSyntheticRecording({
      frames: 40,
      missingPhotos: [1],
      frameSizeAt: (i) =>
        i === 5 || i === 6
          ? { width: 48, height: 64 }
          : { width: 64, height: 48 },
    });
    await h.read(file);
    expect(h.c.store.getState().recording?.census).toMatchObject({
      frames: 37,
      skippedFrames: 1,
      otherSizeFrames: 2,
    });
  });

  it("refuses a recording from before camera positions were stored", async () => {
    const h = setup();
    await h.c.probe();
    const { file } = await buildSyntheticRecording({ era: 3 });
    await h.read(file);
    expect(h.c.store.getState().refusal?.kind).toBe("recording");
    expect(h.c.store.getState().refusal?.reason).toBeTruthy();
  });

  it("refuses when the reader itself throws", async () => {
    const h = setup({ read: () => Promise.reject(new Error("disk gone")) });
    await h.read(new File(["x"], "a.zip"));
    expect(h.c.store.getState().refusal).toEqual({
      kind: "recording",
      reason: "disk gone",
    });
  });

  it("refuses with the planner's own words when planning throws", async () => {
    // Why: a throwing planner was swallowed into an empty plan, and the
    // page said the recording had no camera positions, which was untrue.
    const h = setup({
      plan: () => {
        throw new Error("The walk cannot be split into stretches.");
      },
    });
    await h.c.probe();
    const { file } = await buildSyntheticRecording({ frames: 60 });
    await h.read(file);
    expect(h.c.store.getState().refusal?.reason).toBe(
      "The walk cannot be split into stretches.",
    );
    expect(h.c.sides.inputs.size).toBe(0);
  });

  it("passes the reader's refusal code on", async () => {
    const h = setup();
    await h.c.probe();
    const { file } = await buildSyntheticRecording({ depth: false });
    await h.read(file);
    expect(h.c.store.getState().refusal?.code).toBe("no-depth");
  });
});

// Why: the store hands the trainer what the state decided. A second try that
// got the same memory, or a retry without its time, would fail as before; and
// a splat left over from a failed try would be saved as if it were whole.
describe("a piece that fails", () => {
  function scripted() {
    const requests: TrainRequest[] = [];
    const ends: Partial<WindowTrainResult>[] = [];
    const adapter: TrainerAdapter = {
      kind: "gpu",
      probe: () => Promise.resolve({ kind: "ready" }),
      judge: (_r, result) => judgeGpuRun(result, TRAINER_DEFAULTS),
      trainWindow: (request) => {
        requests.push(request);
        const n = String(requests.length);
        return Promise.resolve({
          outcome: "finished",
          metrics: { atCameraDb: 30, heldOutDb: 22, photosUsed: 9 },
          trainingS: 10,
          ply: new Blob([`try ${n}`]),
          ...ends.shift(),
        });
      },
    };
    return { requests, ends, adapter };
  }
  const asked = (r: TrainRequest) => [
    r.window.id,
    r.attempt,
    r.timeScale,
    r.lessMemory ?? false,
  ];
  const LOST = { outcome: "gpu-lost", metrics: null, ply: null } as const;

  it("reaches the trainer again with less memory, and later with twice the time", async () => {
    const { requests, ends, adapter } = scripted();
    // The time limit left nothing of the second try.
    ends.push(LOST, { outcome: "deadline", ply: null });
    const h = await atCensus({}, adapter);
    h.c.store.dispatch(A.trainingStarted());
    await h.settled();
    expect(requests.map(asked)).toEqual([
      ["w0", 1, 1, false],
      ["w0", 2, 1, true],
      ["w1", 1, 1, false],
    ]);
    expect([...h.c.sides.splats.keys()]).toEqual(["w1"]);
    expect(h.c.sides.previews.has("w0")).toBe(false);
    h.c.store.dispatch(A.missingAsked());
    await h.settled();
    expect(requests.slice(3).map(asked)).toEqual([["w0", 3, 2, true]]);
    expect([...h.c.sides.splats.keys()].sort()).toEqual(["w0", "w1"]);
  });

  // Why: a slow phone worked twenty minutes for this splat, and a second try
  // with the same time ends at the same limit.
  it("keeps the splat a try has at its time limit, and does not try again", async () => {
    const { requests, ends, adapter } = scripted();
    ends.push({ outcome: "deadline" });
    const h = await atCensus({}, adapter);
    h.c.store.dispatch(A.trainingStarted());
    await h.settled();
    expect(requests.map(asked)).toEqual([
      ["w0", 1, 1, false],
      ["w1", 1, 1, false],
    ]);
    expect([...h.c.sides.splats.keys()].sort()).toEqual(["w0", "w1"]);
    expect(h.c.store.getState().windows[0]?.outcome).toBe("deadline");
  });

  it("counts a finished try without a splat as failed", async () => {
    const { requests, ends, adapter } = scripted();
    ends.push({ ply: null });
    const h = await atCensus({}, adapter);
    h.c.store.dispatch(A.trainingStarted());
    await h.settled();
    expect(requests.map(asked)[1]).toEqual(["w0", 2, 1, true]);
  });

  it("says whether memory ran out, as the trainer said it", async () => {
    const { ends, adapter } = scripted();
    const out = { ...LOST, memoryRanOut: true } as const;
    ends.push(out, out, LOST, LOST);
    const h = await atCensus({}, adapter);
    h.c.store.dispatch(A.trainingStarted());
    await h.settled();
    expect(h.c.store.getState().windows.map((w) => w.memoryRanOut)).toEqual([
      true,
      false,
    ]);
  });
});

describe("training", () => {
  it("trains every stretch in turn with the practice trainer", async () => {
    const { c, timer } = await atCensus();
    c.store.dispatch(A.trainingStarted());
    for (let i = 0; i < WINDOWS; i++) {
      timer.advance(PRACTICE_STRETCH_MS);
      await settleAll(c);
    }
    const s = c.store.getState();
    expect(s.phase).toBe("done");
    expect(s.windows.every((w) => w.judgement?.verdict === "good")).toBe(true);
  });

  it("aborts the trainer on stop: no progress after it, a fresh run on continue", async () => {
    const { c, timer } = await atCensus();
    c.store.dispatch(A.trainingStarted());
    timer.advance(5000);
    await settleAll(c);
    expect(c.store.getState().windows[0]?.progress).toBeGreaterThan(0);
    c.store.dispatch(A.stopAsked());
    c.store.dispatch(A.stopConfirmed({ id: "w0" }));
    await settleAll(c);
    expect(timer.pending()).toBe(0);
    expect(c.sides.previews.has("w0")).toBe(false);
    c.store.dispatch(A.continued());
    timer.advance(PRACTICE_STRETCH_MS);
    await settleAll(c);
    expect(c.store.getState().windows[0]?.status).toBe("done");
  });

  it("judges a trainer that throws as not good enough and goes on", async () => {
    const timer = manualTimer();
    const real = createPracticeTrainer({ timer });
    const broken: TrainerAdapter = {
      ...real,
      trainWindow: () => Promise.reject(new Error("device lost")),
    };
    const h = await atCensus({}, broken);
    h.c.store.dispatch(A.trainingStarted());
    await h.settled();
    const s = h.c.store.getState();
    expect(s.phase).toBe("done");
    expect(s.windows[0]?.judgement?.reasons).toEqual(["the trainer stopped"]);
  });
});

describe("the graphics probe on a phone", () => {
  // Why: every phone's graphics are built in, so the warning would hold up
  // each run there and offer steps in the settings of Windows.
  it("never asks a phone to accept its built-in graphics", async () => {
    const adapter = createPracticeTrainer({
      timer: manualTimer(),
      gpu: "integrated",
    });
    const statusOn = async (handheld: boolean) => {
      const { c } = setup({ handheld }, adapter);
      await c.probe();
      return c.store.getState().gpu.status;
    };
    expect(await statusOn(true)).toBe("ready");
    expect(await statusOn(false)).toBe("integrated");
  });
});

describe("a later stretch that fails", () => {
  // Why: a phone runs out of graphics memory after half an hour of finished
  // stretches; losing those with it would make the whole run worthless.
  it.each<[string, "gpu-lost" | "failed"]>([
    ["loses the graphics card", "gpu-lost"],
    ["fails", "failed"],
  ])(
    "leaves the finished ones to look at and to save when it %s",
    async (_name, outcome) => {
      const settings = phoneSettings({ ...PHONE_VALUES, metres: 30 });
      let stretch = 0;
      const spawn = (): WorkerLike => {
        const ends: TrainOutcome = stretch++ === 0 ? "finished" : outcome;
        const ok = ends === "finished";
        const worker: WorkerLike = {
          onmessage: null,
          onerror: null,
          terminate: () => {},
          postMessage: () =>
            queueMicrotask(() =>
              worker.onmessage?.({
                data: {
                  type: "result",
                  result: {
                    outcome: ends,
                    metrics: ok
                      ? { atCameraDb: 31, heldOutDb: 22, photosUsed: 10 }
                      : null,
                    trainingS: 1,
                    ply: ok ? new Blob(["first"]) : null,
                    ...(ok ? {} : { memoryRanOut: true as const }),
                  },
                },
              }),
            ),
        };
        return worker;
      };
      const adapter = createGpuTrainer({
        gpu: { requestAdapter: () => Promise.resolve({}) },
        readPhotos: (_file, entries) =>
          Promise.resolve(entries.map(() => new Blob(["jpg"]))),
        spawn,
        timer: { now: () => 0 },
        settings: {
          first: settings,
          sharper: sharperSettings("phone", settings),
        },
      });
      const h = await atCensus({ plan: windowPlanner(settings) }, adapter);
      h.c.store.dispatch(A.trainingStarted());
      await h.settled();
      const s = h.c.store.getState();
      expect(s.phase).toBe("done");
      expect(s.windows.map((w) => w.judgement?.verdict)).toEqual([
        "good",
        "poor",
      ]);
      expect(s.windows[1]?.judgement?.say).toContain("out of memory");
      const shown = partsToLookAt(s, h.c.sides, null);
      expect(await shown?.splats.get(1)?.text()).toBe("first");
      const handle = { name: "x.zip" } as FileSystemFileHandle;
      await h.c.save(Promise.resolve({ kind: "picked", handle }));
      const write = h.deps.write as ReturnType<typeof vi.fn>;
      const manifest = await manifestOf(write.mock.calls[0]?.[1] as Blob);
      expect(manifest.stretches).toMatchObject([
        { number: 1, verdict: "good", splat: "stretches/01.ply" },
      ]);
    },
  );
});

describe("a run that ends on its own", () => {
  it("counts a cancel nobody asked for as a failure and goes on", async () => {
    // Why: a trainer that reports "cancelled" without an abort (a worker
    // that died) was ignored like a real cancel, and the page stayed at
    // "Training" with no job running.
    const timer = manualTimer();
    const real = createPracticeTrainer({ timer });
    const quits: TrainerAdapter = {
      ...real,
      trainWindow: (request, events, signal) =>
        request.window.index === 0
          ? Promise.resolve({
              outcome: "cancelled",
              metrics: null,
              trainingS: 1,
              ply: null,
            })
          : real.trainWindow(request, events, signal),
    };
    const h = await atCensus({}, quits);
    h.c.store.dispatch(A.trainingStarted());
    await h.settled();
    expect(h.c.store.getState().windows[0]?.judgement?.reasons).toEqual([
      "the trainer stopped",
    ]);
    // Tried twice, it is missing and the next one trains.
    expect(h.c.store.getState().windows[0]?.attempt).toBe(2);
    expect(h.c.store.getState().current).toBe("w1");
    timer.advance(PRACTICE_STRETCH_MS);
    await h.settled();
    expect(h.c.store.getState().phase).toBe("done");
  });

  it("closes a preview picture when a newer one replaces it or it is dropped", async () => {
    // Why: an ImageBitmap holds decoded pixels until it is closed; a run
    // of hundreds of previews would keep every one of them.
    const timer = manualTimer();
    const pictures: { close: ReturnType<typeof vi.fn> }[] = [];
    const real = createPracticeTrainer({
      timer,
      picture: () => {
        const p = { close: vi.fn() };
        pictures.push(p);
        return p as unknown as CanvasImageSource;
      },
    });
    const h = await atCensus({}, real);
    h.c.store.dispatch(A.trainingStarted());
    timer.advance(9000);
    await h.settled();
    expect(pictures.length).toBeGreaterThan(1);
    const shown = pictures.at(-1);
    for (const p of pictures) {
      expect(p.close).toHaveBeenCalledTimes(p === shown ? 0 : 1);
    }
    h.c.store.dispatch(A.stopAsked());
    h.c.store.dispatch(A.stopConfirmed({ id: "w0" }));
    await h.settled();
    expect(shown?.close).toHaveBeenCalledTimes(1);
  });
});

describe("what a finished stretch keeps", () => {
  /** A trainer that shows one look of each stretch and then ends it. */
  function onePicture(
    result: Partial<Awaited<ReturnType<TrainerAdapter["trainWindow"]>>>,
    pictures: { close: ReturnType<typeof vi.fn> }[],
  ): TrainerAdapter {
    const real = createPracticeTrainer({ timer: manualTimer() });
    return {
      ...real,
      trainWindow: (_request, events) => {
        const p = { close: vi.fn() };
        pictures.push(p);
        events.onPreview(p as unknown as CanvasImageSource);
        return Promise.resolve({
          outcome: "finished",
          metrics: { atCameraDb: 30, heldOutDb: 22, photosUsed: 4 },
          trainingS: 1,
          ply: null,
          ...result,
        });
      },
    };
  }

  async function run(adapter: TrainerAdapter, over: Partial<TrainerPageDeps>) {
    const h = await atCensus(over, adapter);
    h.c.store.dispatch(A.trainingStarted());
    await h.settled();
    return h;
  }

  // Why: a finished stretch kept its full-size look (about 7.7 MB at the
  // trainer's photo size) for the whole session, half a gigabyte for a
  // long walk. It keeps a small picture for its tile and an encoded
  // sharp copy for the loupe, and lets go of the big one.
  it("keeps a small copy of a finished stretch's look", async () => {
    const pictures: { close: ReturnType<typeof vi.fn> }[] = [];
    const small = { close: vi.fn() };
    const sharp = new Blob(["jpeg"]);
    const keepLook = vi.fn(() =>
      Promise.resolve({ small: small as unknown as CanvasImageSource, sharp }),
    );
    const h = await run(onePicture({}, pictures), { keepLook });
    expect(h.c.store.getState().phase).toBe("done");
    expect(keepLook).toHaveBeenCalledWith(pictures[0]);
    for (const p of pictures) expect(p.close).toHaveBeenCalledTimes(1);
    expect(h.c.sides.previews.get("w0")).toBe(small);
    expect(h.c.sides.sharpLooks.get("w0")).toBe(sharp);
    expect(small.close).not.toHaveBeenCalled();
  });

  // Why: a stretch trained again shows its live look in the loupe while
  // it trains; a sharp copy kept of the first attempt would be decoded and
  // drawn over it, a look of a model that no longer exists.
  it("lets go of the sharp copy when the stretch is trained again", async () => {
    const real = createPracticeTrainer({ timer: manualTimer() });
    const once = onePicture(
      { metrics: { atCameraDb: 15, heldOutDb: 10, photosUsed: 4 } },
      [],
    );
    const started = new Set<number>();
    const adapter: TrainerAdapter = {
      ...real,
      // Each stretch's first attempt ends at once; a second one keeps
      // training, so the test looks while it runs.
      trainWindow: (request, events, signal) => {
        if (started.has(request.window.index)) return new Promise(() => {});
        started.add(request.window.index);
        return once.trainWindow(request, events, signal);
      },
      // Blurry, so training again is offered.
      judge: () => ({ verdict: "poor", reasons: ["blurry"], say: "Blurry." }),
    };
    const keepLook = vi.fn(() =>
      Promise.resolve({
        small: { close: vi.fn() } as unknown as CanvasImageSource,
        sharp: new Blob(["jpeg"]),
      }),
    );
    const h = await run(adapter, { keepLook });
    expect(h.c.sides.sharpLooks.has("w0")).toBe(true);
    h.c.store.dispatch(A.trainAgainAsked());
    h.c.store.dispatch(A.trainAgainConfirmed());
    await h.settled();
    expect(h.c.store.getState().windows[0]?.status).toBe("training");
    expect(h.c.sides.sharpLooks.has("w0")).toBe(false);
  });

  // Why: a copy that cannot be made must not keep the big picture either.
  it("lets go of the look when no small copy can be made", async () => {
    const pictures: { close: ReturnType<typeof vi.fn> }[] = [];
    const h = await run(onePicture({}, pictures), {
      keepLook: () => Promise.reject(new Error("no canvas")),
    });
    for (const p of pictures) expect(p.close).toHaveBeenCalledTimes(1);
    expect(h.c.sides.previews.has("w0")).toBe(false);
    expect(h.c.sides.sharpLooks.has("w0")).toBe(false);
  });

  // Why: a failed stretch once said only "Training stopped with an error".
  // It says why, and a cause no second try can change gets none by itself.
  it("says why a stretch failed, and tries once where a second try cannot help", async () => {
    const detail =
      "The splat trainer library could not be downloaded (blocked).";
    const h = await run(
      onePicture(
        { outcome: "failed", metrics: null, detail, retryHelps: false },
        [],
      ),
      {},
    );
    const w = h.c.store.getState().windows[0];
    expect(w?.judgement?.say).toContain(detail);
    expect(w?.judgement?.retryHelps).toBe(false);
    expect(w?.attempt).toBe(1);
  });
});

async function settleAll(c: ReturnType<typeof setup>["c"]) {
  await settle(() => [c.store.getState()]);
}

async function doneRun(over: Partial<TrainerPageDeps> = {}) {
  const h = await atCensus(over);
  h.c.store.dispatch(A.trainingStarted());
  for (let i = 0; i < WINDOWS; i++) {
    h.timer.advance(PRACTICE_STRETCH_MS);
    await h.settled();
  }
  return h;
}

interface Manifest {
  readonly stretches: unknown[];
  readonly line: unknown;
}

async function manifestOf(blob: Blob): Promise<Manifest> {
  const reader = new ZipReader(new BlobReader(blob));
  const entries = await reader.getEntries();
  const entry = entries.find((e) => e.filename === "splat-package.json");
  if (entry === undefined || entry.directory) throw new Error("no manifest");
  const text = await entry.getData(new TextWriter());
  await reader.close();
  return JSON.parse(text) as Manifest;
}

describe("saving", () => {
  it("writes a placeholder package into the picked file", async () => {
    const h = await doneRun();
    const handle = { name: "x.zip" } as FileSystemFileHandle;
    await h.c.save(Promise.resolve({ kind: "picked", handle }));
    expect(h.c.store.getState().save).toMatchObject({
      status: "saved",
      download: false,
    });
    const write = h.deps.write as ReturnType<typeof vi.fn>;
    expect(write).toHaveBeenCalledTimes(1);
    const blob = write.mock.calls[0]?.[1] as Blob;
    const manifest = await manifestOf(blob);
    // The practice file carries the line like a trained one: 60 photos,
    // 1.2 m apart, each a point.
    expect(manifest.line).toEqual(h.c.store.getState().recording?.line);
    expect(isWalkedLine(manifest.line)).toBe(true);
    expect((manifest.line as unknown[][]).map((p) => p.length)).toEqual([60]);
    expect(manifest).toMatchObject({
      placeholder: true,
      version: 1,
      trainer: "practice",
    });
    expect(manifest.stretches).toHaveLength(WINDOWS);
  });

  it("ends quietly when the save dialog is cancelled", async () => {
    const h = await doneRun();
    await h.c.save(Promise.resolve({ kind: "cancelled" }));
    expect(h.c.store.getState().save.status).toBe("idle");
    expect(h.deps.write).not.toHaveBeenCalled();
  });

  it("downloads where there is no save dialog, and a cancelled download is no save", async () => {
    const h = await doneRun();
    await h.c.save(Promise.resolve({ kind: "unavailable" }));
    expect(h.deps.download).toHaveBeenCalledWith(
      expect.any(Blob),
      "synthetic-recording-splat.zip",
    );
    expect(h.c.store.getState().save).toMatchObject({
      status: "saved",
      download: true,
    });
    // The same run saved again, its download cancelled this time.
    (h.deps.download as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    await h.c.save(Promise.resolve({ kind: "unavailable" }));
    expect(h.c.store.getState().save.status).toBe("idle");
  });

  it("names what became of a picked file that a failed save did not write", async () => {
    // Why: the browser empties a chosen file as the dialog returns, so
    // "nothing was lost" was untrue when the person picked an existing
    // file to replace.
    const h = await doneRun();
    (h.deps.write as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("disk full"),
    );
    await h.c.save(
      Promise.resolve({
        kind: "picked",
        handle: { name: "walk-splat.zip" } as FileSystemFileHandle,
      }),
    );
    expect(h.c.store.getState().save.left).toBe(
      'The file "walk-splat.zip" you picked was not written, and may now be empty.',
    );
  });

  // Why: the run's log is all that comes back from a phone; a save that ran
  // out of memory or was refused must be in it, with the file's size.
  it("tells its listener each step of a save", async () => {
    const onSave = vi.fn();
    const h = await doneRun({ onSave });
    const handle = { name: "my walk.zip" } as FileSystemFileHandle;
    await h.c.save(Promise.resolve({ kind: "picked", handle }));
    const blob = (h.deps.write as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[1] as Blob;
    expect(onSave.mock.calls.map(([n]) => n as SaveNote)).toEqual([
      { kind: "started" },
      { kind: "packed", bytes: blob.size },
      { kind: "saved" },
    ]);
    onSave.mockClear();
    (h.deps.write as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("disk full"),
    );
    await h.c.save(Promise.resolve({ kind: "picked", handle }));
    expect(onSave.mock.calls.at(-1)).toEqual([
      {
        kind: "failed",
        message: "disk full",
        names: [
          "synthetic-recording.zip",
          "synthetic-recording-splat.zip",
          "my walk.zip",
        ],
      },
    ]);
    onSave.mockClear();
    await h.c.save(Promise.resolve({ kind: "cancelled" }));
    expect(onSave.mock.calls.at(-1)).toEqual([{ kind: "cancelled" }]);
  });

  it("reports a failed write and stays ready to try again", async () => {
    const h = await doneRun();
    (h.deps.write as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("disk full"),
    );
    await h.c.save(
      Promise.resolve({ kind: "picked", handle: {} as FileSystemFileHandle }),
    );
    expect(h.c.store.getState().save).toMatchObject({
      status: "failed",
      error: "disk full",
    });
    await h.c.save(
      Promise.resolve({ kind: "picked", handle: {} as FileSystemFileHandle }),
    );
    expect(h.c.store.getState().save.status).toBe("saved");
  });
});

describe("reading progress", () => {
  // Why: the reader reports every entry it reads, and a recording has
  // thousands; the state moves only when the shown whole percent does, so
  // the page re-renders a hundred times at most while the read runs.
  it("passes the reader's progress on, a step per whole percent", async () => {
    let report!: (done: number, total: number) => void;
    const h = setup({
      read: (_file, onProgress) => {
        report = onProgress;
        return new Promise(() => {});
      },
    });
    h.c.chooseRecording(new File(["x"], "a.zip"));
    await h.settled();
    expect(h.c.store.getState().read).toEqual({ done: 0, total: 0 });
    const seen: unknown[] = [];
    h.c.store.subscribe(() => seen.push(h.c.store.getState().read));
    report(1, 1000);
    report(5, 1000);
    report(10, 1000);
    report(1000, 1000);
    expect(seen).toEqual([
      { done: 1, total: 1000 },
      { done: 10, total: 1000 },
      { done: 1000, total: 1000 },
    ]);
  });
});
