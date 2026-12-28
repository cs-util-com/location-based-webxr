import { describe, expect, it } from "vitest";

import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import {
  createGpuTrainer,
  judgeGpuRun,
  type WorkerLike,
} from "./gpu-trainer.js";
import { readSplatInputs } from "./recording-reader.js";
import { planWindowJob } from "./splat-inputs.js";
import type {
  GpuLike,
  RunNote,
  TrainProgress,
  TrainRequest,
  WindowTrainResult,
} from "./trainer-adapter.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";
import { memoryBudgetBytes } from "./training-budget.js";
import { windowPlanner } from "./window-plan.js";
import type { FromWorker, ToWorker } from "./worker-train.js";

/**
 * Why these tests matter: the GPU adapter is the page's only handle on a
 * worker that holds the graphics card. A cancel that leaves the worker
 * running keeps the card busy behind the creator's back, a lost device or
 * a crashed worker must end the stretch in words, and a run that ran out
 * of time must never be judged good.
 */

/** A worker the test drives by hand; it records what it was sent. */
class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  terminated = false;
  onmessage: ((event: { readonly data: FromWorker }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  postMessage(message: ToWorker): void {
    this.sent.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(data: FromWorker): void {
    this.onmessage?.({ data });
  }
}

/** A timer the test fires by hand. */
function manualTimer() {
  let t = 0;
  const due: { fn: () => void; at: number; id: number }[] = [];
  let next = 1;
  return {
    now: () => t,
    set: (fn: () => void, ms: number) => {
      due.push({ fn, at: t + ms, id: next });
      return next++;
    },
    clear: (id: unknown) => {
      const i = due.findIndex((d) => d.id === id);
      if (i >= 0) due.splice(i, 1);
    },
    advance(ms: number) {
      t += ms;
      for (const d of [...due]) {
        if (d.at <= t) {
          due.splice(due.indexOf(d), 1);
          d.fn();
        }
      }
    },
    pending: () => due.length,
  };
}

async function request(frames = 6): Promise<TrainRequest> {
  const rec = await buildSyntheticRecording({ frames });
  const read = await readSplatInputs(rec.file);
  if (read.kind !== "read") throw new Error(read.reason);
  const planned = windowPlanner()(read.inputs);
  const first = planned[0];
  if (first === undefined) throw new Error("no window");
  return {
    window: first,
    attempt: 1,
    timeScale: 1,
    version: "first" as const,
    stepGain: 1,
    inputs: read.inputs,
    recording: rec.file,
  };
}

function setup(
  over: { readPhotos?: () => Promise<Blob[]>; gpu?: GpuLike } = {},
) {
  const worker = new FakeWorker();
  let spawned = 0;
  const timer = manualTimer();
  const progress: TrainProgress[] = [];
  let reads: readonly string[] = [];
  const trainer = createGpuTrainer({
    gpu: over.gpu ?? null,
    readPhotos:
      over.readPhotos ??
      ((_rec, entries) => {
        reads = entries;
        return Promise.resolve(entries.map(() => new Blob(["jpg"])));
      }),
    spawn: () => {
      spawned++;
      return worker;
    },
    timer,
  });
  const previews: unknown[] = [];
  const notes: RunNote[] = [];
  const events = {
    onProgress: (p: TrainProgress) => progress.push(p),
    onPreview: (p: CanvasImageSource) => previews.push(p),
    onNote: (n: RunNote) => notes.push(n),
  };
  return {
    notes,
    worker,
    timer,
    progress,
    previews,
    trainer,
    events,
    reads: () => reads,
    spawned: () => spawned,
  };
}

/** Lets the adapter reach the point where it has posted the job. */
const settle = () => new Promise((r) => setTimeout(r, 0));

const finished = (over: Partial<WindowTrainResult> = {}): FromWorker => ({
  type: "result",
  result: {
    outcome: "finished",
    metrics: { atCameraDb: 31, heldOutDb: 22, photosUsed: 10 },
    trainingS: 12,
    ply: new Blob(["ply"]),
    ...over,
  },
});

describe("createGpuTrainer", () => {
  it("is the gpu kind and probes the given card", async () => {
    const { trainer } = setup();
    expect(trainer.kind).toBe("gpu");
    await expect(trainer.probe()).resolves.toEqual({ kind: "no-webgpu" });
  });

  // Why: the worker gets the window's photos in the job's order, its
  // progress reaches the page without a preview promise, and its result
  // comes back unchanged; the worker is ended after every window.
  it("trains a window in the worker and passes its result on", async () => {
    const s = setup();
    const req = await request();
    const run = s.trainer.trainWindow(
      req,
      s.events,
      new AbortController().signal,
    );
    await settle();
    const msg = s.worker.sent[0];
    if (msg?.type !== "train") throw new Error("no train message");
    expect(s.reads()).toEqual(msg.job.photos.map((p) => p.entry));
    expect(msg.photos).toHaveLength(msg.job.photos.length);
    s.worker.reply({
      type: "progress",
      progress: {
        stage: "training",
        fraction: 0.5,
        secondsLeft: 30,
        previewEveryS: 15,
      },
    });
    s.worker.reply(finished());
    const r = await run;
    expect(s.progress).toEqual([
      {
        stage: "loading",
        fraction: 0,
        secondsLeft: null,
        previewEveryS: null,
      },
      { stage: "training", fraction: 0.5, secondsLeft: 30, previewEveryS: 15 },
    ]);
    expect(r.outcome).toBe("finished");
    expect(r.metrics?.heldOutDb).toBe(22);
    expect(s.worker.terminated).toBe(true);
  });

  // Why: the minutes a sharper version is offered for are scaled from these
  // seconds; the loading must not be scaled with the steps, and a run cut off
  // half way would foretell half the time.
  it("tells the steps' time, for all of them, from the rest", async () => {
    const s = setup();
    const run = s.trainer.trainWindow(
      await request(),
      s.events,
      new AbortController().signal,
    );
    await settle();
    s.timer.advance(130_000);
    s.worker.reply({
      type: "note",
      note: {
        kind: "trained",
        seconds: 100,
        done: 1500,
        planned: 3000,
        splats: null,
      },
    });
    s.worker.reply(finished({ outcome: "deadline" }));
    expect((await run).timing).toEqual({ stepsS: 200, otherS: 30 });
  });

  // Why: a sharper run that trained the first one's steps, or was cut off at
  // its limit, would cost the wait and give nothing for it.
  it("gives a sharper version its steps and its time", async () => {
    const jobOf = async (version: "first" | "sharper") => {
      const s = setup();
      const ctrl = new AbortController();
      void s.trainer.trainWindow(
        { ...(await request()), version },
        s.events,
        ctrl.signal,
      );
      await settle();
      ctrl.abort();
      const msg = s.worker.sent[0];
      if (msg?.type !== "train") throw new Error("no train message");
      return msg.job;
    };
    const first = await jobOf("first");
    const sharper = await jobOf("sharper");
    expect([first.maxIters, first.deadlineMs]).toEqual([3000, 1_200_000]);
    expect([sharper.maxIters, sharper.deadlineMs]).toEqual([8000, 3_200_000]);
    expect(sharper.prepareCapMs).toBe(first.prepareCapMs);
    expect(sharper.photos).toEqual(first.photos);
  });

  // Why: the page needs no answer from a stopped worker, and one left to
  // wind down kept the graphics card busy while Continue started a second
  // worker beside it. A stop ends the worker at once and reads as
  // cancelled, without a splat.
  it("ends the worker at once on a stop", async () => {
    const s = setup();
    const ctrl = new AbortController();
    const run = s.trainer.trainWindow(await request(), s.events, ctrl.signal);
    await settle();
    ctrl.abort();
    expect(s.worker.terminated).toBe(true);
    const r = await run;
    expect(r).toMatchObject({ outcome: "cancelled", ply: null });
    expect(s.worker.sent.map((m) => m.type)).toEqual(["train"]);
    expect(s.timer.pending()).toBe(0);
  });

  // Why: a stop before the photos are read must not start a worker.
  it("starts no worker when cancelled before it begins", async () => {
    const s = setup();
    const ctrl = new AbortController();
    ctrl.abort();
    const r = await s.trainer.trainWindow(
      await request(),
      s.events,
      ctrl.signal,
    );
    expect(r.outcome).toBe("cancelled");
    expect(s.worker.sent).toEqual([]);
  });

  // Why: a lost graphics card and a deadline come from the worker and
  // must reach the page as they are.
  it("passes a lost device and a deadline on", async () => {
    for (const outcome of ["gpu-lost", "deadline"] as const) {
      const s = setup();
      const run = s.trainer.trainWindow(
        await request(),
        s.events,
        new AbortController().signal,
      );
      await settle();
      s.worker.reply(finished({ outcome, memoryRanOut: true }));
      expect(await run).toMatchObject({ outcome, memoryRanOut: true });
    }
  });

  // Why: a refused library comes back from the worker as a failed result;
  // a worker that crashes outright must fail the window the same way.
  it("ends as failed when the library is refused or the worker crashes", async () => {
    const a = setup();
    const runA = a.trainer.trainWindow(
      await request(),
      a.events,
      new AbortController().signal,
    );
    await settle();
    const blocked =
      "The splat trainer library could not be downloaded (blocked).";
    a.worker.reply(
      finished({
        outcome: "failed",
        metrics: null,
        ply: null,
        detail: blocked,
        retryHelps: false,
      }),
    );
    // The worker's reason, and whether a second try can help, reach the
    // page.
    expect(await runA).toMatchObject({
      outcome: "failed",
      detail: blocked,
      retryHelps: false,
    });

    const b = setup();
    const runB = b.trainer.trainWindow(
      await request(),
      b.events,
      new AbortController().signal,
    );
    await settle();
    b.worker.onerror?.(new Error("worker script failed"));
    const r = await runB;
    expect(r).toMatchObject({ outcome: "failed", ply: null });
    expect(r.detail).toMatch(/trainer stopped unexpectedly/);
    expect(r.retryHelps).toBeUndefined();
    expect(b.worker.terminated).toBe(true);
  });

  // Why: closing other apps helps against missing memory, so the page has
  // to name it and offer another try, wherever the memory ran out.
  it("names memory that ran out in the worker's crash and while reading", async () => {
    const crashed = setup();
    const running = crashed.trainer.trainWindow(
      await request(),
      crashed.events,
      new AbortController().signal,
    );
    await settle();
    crashed.worker.onerror?.({ message: "Uncaught RangeError: Out of memory" });
    const reading = setup({
      readPhotos: () =>
        Promise.reject(new RangeError("Array buffer allocation failed")),
    });
    for (const r of [
      await running,
      await reading.trainer.trainWindow(
        await request(),
        reading.events,
        new AbortController().signal,
      ),
    ]) {
      expect(r).toMatchObject({ outcome: "failed", memoryRanOut: true });
      expect(r.retryHelps).toBeUndefined();
    }
  });

  // Why: photos that cannot be read fail the window before any worker.
  it("ends as failed when the photos cannot be read", async () => {
    const s = setup({ readPhotos: () => Promise.reject(new Error("bad zip")) });
    const r = await s.trainer.trainWindow(
      await request(),
      s.events,
      new AbortController().signal,
    );
    // A broken file stays broken: training again cannot read it either.
    expect(r).toMatchObject({ outcome: "failed", retryHelps: false });
    expect(r.detail).toMatch(/photos could not be read .*bad zip/);
    expect(s.worker.sent).toEqual([]);
  });

  // Why: a stretch whose photos do not fit the card's memory even at the
  // smallest size the trainer allows would fail deep in the library; it
  // is refused before any worker starts, in words, and a second try
  // (more time, same size) is not offered. The card's limits are read
  // whether or not the page probed first.
  it("refuses a stretch whose photos the card cannot hold", async () => {
    // A 90 kB photo budget: 30 kB of the card's own bytes in half the
    // binding, at 4 bytes a pixel against the budget's 12.
    const limits = { maxStorageBufferBindingSize: 6e4, maxBufferSize: 1.2e5 };
    const gpu: GpuLike = {
      requestAdapter: () =>
        Promise.resolve({ info: { vendor: "nvidia" }, limits }),
    };
    for (const probeFirst of [true, false]) {
      const s = setup({ gpu });
      if (probeFirst) await s.trainer.probe();
      const r = await s.trainer.trainWindow(
        await request(),
        s.events,
        new AbortController().signal,
      );
      expect(r).toMatchObject({ outcome: "failed", retryHelps: false });
      expect(r.detail).toMatch(/too little memory/);
      expect(s.spawned()).toBe(0);
    }
  });

  // Why: the same check must let an ordinary stretch through on a card
  // with the WebGPU default limits (128 MiB per binding, 256 MiB buffer).
  it("trains a stretch that fits the card's default limits", async () => {
    const limits = {
      maxStorageBufferBindingSize: 128 * 2 ** 20,
      maxBufferSize: 256 * 2 ** 20,
    };
    const s = setup({
      gpu: {
        requestAdapter: () =>
          Promise.resolve({ info: { vendor: "nvidia" }, limits }),
      },
    });
    const run = s.trainer.trainWindow(
      await request(),
      s.events,
      new AbortController().signal,
    );
    await settle();
    s.worker.reply(finished());
    expect((await run).outcome).toBe("finished");
    expect(s.spawned()).toBe(1);
    // The trainer shrinks its photos to the same budget the check used,
    // not to its own fixed one: at Splat.js's 700e6 bytes its photos would
    // take more than such a card binds. The budget counts 12 bytes a
    // pixel and the card holds 4, so half the binding is 3 / 2 of it.
    expect(s.worker.sent[0]?.job.photoBudgetBytes).toBe(192 * 2 ** 20);
  });

  // Why: the card's budget and the photo size are two checks; a photo size
  // the budget cannot judge (here a frame width that is not a whole
  // number) once threw the good budget away with it, and the library then
  // shrank its photos to its own 700e6 bytes, more than such a card binds.
  it("keeps the card's budget when the photo size cannot be judged", async () => {
    const limits = {
      maxStorageBufferBindingSize: 128 * 2 ** 20,
      maxBufferSize: 256 * 2 ** 20,
    };
    const base = await request();
    const req: TrainRequest = {
      ...base,
      inputs: {
        ...base.inputs,
        census: { ...base.inputs.census, frameWidth: 640.5 },
      },
    };
    const s = setup({
      gpu: {
        requestAdapter: () =>
          Promise.resolve({ info: { vendor: "nvidia" }, limits }),
      },
    });
    const run = s.trainer.trainWindow(
      req,
      s.events,
      new AbortController().signal,
    );
    await settle();
    s.worker.reply(finished());
    expect((await run).outcome).toBe("finished");
    expect(s.worker.sent[0]?.job.photoBudgetBytes).toBe(192 * 2 ** 20);
  });

  // Why: without the card's limits there is no budget to pass on; the
  // trainer then shrinks to its own.
  it("passes no photo budget when the card's limits are unknown", async () => {
    const s = setup();
    const run = s.trainer.trainWindow(
      await request(),
      s.events,
      new AbortController().signal,
    );
    await settle();
    s.worker.reply(finished());
    await run;
    expect(s.worker.sent[0]?.job).not.toHaveProperty("photoBudgetBytes");
  });

  // Why: Splat.js never shrinks a photo below 320 px on its longer side,
  // so a stretch that fits the budget only at a smaller size would still
  // overflow the card; it is refused like any other too large for it.
  /** A 1600 x 1200 stretch and a card whose photo budget is about
   *  `bytesPerPhoto` for each of its photos. */
  async function bigPhotosOnCard(bytesPerPhoto: number, frames?: number) {
    const base = await request(frames);
    const req: TrainRequest = {
      ...base,
      inputs: {
        ...base.inputs,
        census: { ...base.inputs.census, frameWidth: 1600, frameHeight: 1200 },
      },
    };
    const n = planWindowJob(req.inputs, req.window, 1, TRAINER_DEFAULTS).photos
      .length;
    // The binding whose half holds that budget in the card's own bytes
    // (4 a pixel against the budget's 12), rounded up so the budget is
    // not a byte short; the buffer is never the limit.
    const t = TRAINER_DEFAULTS;
    const binding = Math.ceil(
      (2 * n * bytesPerPhoto * t.gpuBytesPerPixel) / t.bytesPerPixel,
    );
    const limits = {
      maxStorageBufferBindingSize: binding,
      maxBufferSize: 4 * binding,
    };
    const s = setup({
      gpu: {
        requestAdapter: () =>
          Promise.resolve({ info: { vendor: "nvidia" }, limits }),
      },
    });
    return { req, s };
  }

  // Why: a person who stands still takes hundreds of photos. A walk is not
  // refused for that: fewer of them train, spread as evenly as before, and
  // held-out ones go in the same share, or the check would eat the memory.
  it("takes fewer photos, evenly, when all of them do not fit at their smallest", async () => {
    // Room for every photo at 1600 x 1200 shrunk to about 190 px high
    // (above the 128 px the budget allows), not at the 320 x 240 floor:
    // 600,000 of the 921,600 bytes each needs there.
    const { req, s } = await bigPhotosOnCard(600_000, 60);
    const run = s.trainer.trainWindow(
      req,
      s.events,
      new AbortController().signal,
    );
    await settle();
    s.worker.reply(finished());
    expect((await run).outcome).toBe("finished");
    const all = planWindowJob(req.inputs, req.window, 1, TRAINER_DEFAULTS);
    const job = s.worker.sent[0]?.job;
    const share = 600_000 / (320 * 240 * 12);
    expect(job?.photos.length).toBeLessThanOrEqual(all.photos.length * share);
    expect(job?.photos.length).toBeGreaterThan(all.photos.length * share - 3);
    expect(job?.evalFrames.length).toBeGreaterThan(0);
    const trained = job?.photos.filter((p) => p.train).map((p) => p.name);
    const could = all.photos.filter((p) => p.train).map((p) => p.name);
    expect(trained?.[0]).toBe(could[0]);
    expect(trained?.at(-1)).toBe(could.at(-1));
    expect(s.notes).toContainEqual({
      kind: "fewer-photos",
      train: trained?.length,
      heldOut: job?.evalFrames.length,
    });
  });

  // Why: the library's floor is 320 px on the LONGER side, so 1600 x 1200
  // photos may shrink to 320 x 240. A check that put the 320 on the
  // shorter side would refuse this stretch, which fits at about 280 px
  // high, and the refusal above could not tell the two apart.
  it("trains a stretch that fits between the trainer's smallest photo size and a short-side 320", async () => {
    const { req, s } = await bigPhotosOnCard(1_260_000);
    const run = s.trainer.trainWindow(
      req,
      s.events,
      new AbortController().signal,
    );
    await settle();
    s.worker.reply(finished());
    expect((await run).outcome).toBe("finished");
    expect(s.spawned()).toBe(1);
  });
});

// Why: the second try is only worth its minutes when less really reaches the
// trainer: fewer photos, a smaller budget for them and fewer splats, also on
// a card that does not tell its limits.
it("gives a second try with less memory fewer photos, half their memory and half the splats", async () => {
  const s = setup();
  const base = await request(300);
  const run = s.trainer.trainWindow(
    { ...base, lessMemory: true },
    s.events,
    new AbortController().signal,
  );
  await settle();
  s.worker.reply(finished());
  await run;
  const job = s.worker.sent[0]?.job;
  expect(base.window.window.train.length).toBeGreaterThan(150);
  expect(job?.photos.filter((p) => p.train)).toHaveLength(150);
  // The photos held out lie in the same memory: the same half of them.
  const heldOut = base.window.window.holdouts.length;
  const share = 150 / base.window.window.train.length;
  expect(job?.evalFrames.length).toBe(Math.floor(heldOut * share));
  expect(job?.photoBudgetBytes).toBe(TRAINER_DEFAULTS.targetMemoryBytes / 2);
  expect(job?.maxSplats).toBe(300_000);
});

// Why: where the card allows less than the settings ask for, half of what the
// settings ask for is what the first try already had and ran out with.
it("halves what a small card allows for the second try", () => {
  const small = {
    maxStorageBufferBindingSize: 2 ** 27,
    maxBufferSize: 2 ** 28,
  };
  const at = (share?: number) =>
    memoryBudgetBytes(small, {
      ...TRAINER_DEFAULTS,
      ...(share === undefined ? {} : { photoMemoryShare: share }),
    });
  expect(at()).toBeLessThan(TRAINER_DEFAULTS.targetMemoryBytes / 2);
  expect(at(0.5)).toBe(Math.floor(at() / 2));
});

describe("judgeGpuRun", () => {
  const m = (heldOutDb: number | null) => ({
    atCameraDb: 30,
    heldOutDb,
    photosUsed: 10,
  });
  const run = (
    outcome: WindowTrainResult["outcome"],
    heldOutDb: number | null,
  ): WindowTrainResult => ({
    outcome,
    metrics: m(heldOutDb),
    trainingS: 1,
    ply: null,
  });

  // Why: the thresholds decide the creator's next step; a run out of time
  // must never read as good, and a lost card or a failure as anything but
  // poor.
  it("reads the held-out sharpness against the thresholds", () => {
    const t = TRAINER_DEFAULTS;
    expect(judgeGpuRun(run("finished", t.goodHeldOutDb), t).verdict).toBe(
      "good",
    );
    expect(judgeGpuRun(run("deadline", t.goodHeldOutDb + 5), t)).toMatchObject({
      verdict: "weak",
      reasons: ["ran out of time"],
    });
    expect(judgeGpuRun(run("finished", t.weakHeldOutDb), t).verdict).toBe(
      "weak",
    );
    expect(judgeGpuRun(run("finished", t.weakHeldOutDb - 0.1), t).verdict).toBe(
      "poor",
    );
    expect(judgeGpuRun(run("finished", null), t).verdict).toBe("weak");
    expect(judgeGpuRun(run("gpu-lost", 30), t).verdict).toBe("poor");
    expect(
      judgeGpuRun({ ...run("failed", null), metrics: null }, t).verdict,
    ).toBe("poor");
  });

  // Why: "Training stopped with an error" told the creator nothing; the
  // reason is said, and a cause a second try cannot fix is marked so the
  // page does not offer "Train again" as the fix.
  it("says why a run failed and whether training again can help", () => {
    const failed: WindowTrainResult = {
      outcome: "failed",
      metrics: null,
      trainingS: 1,
      ply: null,
      detail: "The splat trainer library could not be downloaded (blocked).",
      retryHelps: false,
    };
    const j = judgeGpuRun(failed, TRAINER_DEFAULTS);
    expect(j.verdict).toBe("poor");
    expect(j.say).toContain("could not be downloaded (blocked)");
    expect(j.retryHelps).toBe(false);
    const plain = judgeGpuRun(
      { outcome: "failed", metrics: null, trainingS: 1, ply: null },
      TRAINER_DEFAULTS,
    );
    expect(plain.say).toBe("Training stopped with an error.");
    expect(plain.retryHelps).toBeUndefined();
  });

  // Why: "the graphics card stopped" or "blurry" sends nobody to the cause;
  // memory that ran out has a remedy, and a good splat needs no excuse.
  it("says that the memory ran out when that made it poor", () => {
    const t = TRAINER_DEFAULTS;
    for (const r of [
      run("gpu-lost", null),
      { ...run("failed", null), metrics: null, detail: "x" },
      run("finished", t.weakHeldOutDb - 1),
    ]) {
      const j = judgeGpuRun({ ...r, memoryRanOut: true }, t);
      expect(j.verdict).toBe("poor");
      expect(j.reasons).toEqual(["memory ran out"]);
      expect(j.say).toContain("ran out of memory");
    }
    expect(
      judgeGpuRun(
        { ...run("finished", t.goodHeldOutDb), memoryRanOut: true },
        t,
      ).verdict,
    ).toBe("good");
  });

  // Why: a weak splat is saved by default. The card can report that its
  // memory ran out and train on, so "a little blurry" alone hides the cause
  // and what helps against it.
  it("keeps a weak result weak and adds that the memory ran out", () => {
    const t = TRAINER_DEFAULTS;
    for (const db of [t.weakHeldOutDb, null]) {
      const r = run("finished", db);
      const without = judgeGpuRun(r, t);
      const j = judgeGpuRun({ ...r, memoryRanOut: true }, t);
      expect(j.verdict).toBe("weak");
      expect(j.reasons).toEqual(["memory ran out", ...without.reasons]);
      expect(j.say).toContain(without.say);
      expect(j.say).toContain("ran out of memory");
    }
  });
});

describe("createGpuTrainer: stages and looks", () => {
  // Why: reading a stretch's photos from the zip comes before the worker;
  // the page hears "loading" at once, not after the photos are read.
  it("says it is loading before it reads the photos", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const s = setup({
      readPhotos: () => held.then(() => [] as Blob[]),
    });
    const run = s.trainer.trainWindow(
      await request(),
      s.events,
      new AbortController().signal,
    );
    await settle();
    expect(s.progress.map((p) => p.stage)).toEqual(["loading"]);
    release();
    await settle();
    s.worker.reply(finished());
    await run;
  });

  // Why: the worker's looks reach the page as they are; a look that comes
  // after the page stopped the stretch is closed, not shown, so its
  // pixels are freed.
  it("hands the worker's looks to the page, and closes a late one", async () => {
    const s = setup();
    const ctrl = new AbortController();
    const run = s.trainer.trainWindow(await request(), s.events, ctrl.signal);
    await settle();
    const look = { close: () => (look.closed = true), closed: false };
    s.worker.reply({ type: "preview", picture: look as never });
    expect(s.previews).toEqual([look]);
    ctrl.abort();
    const late = { close: () => (late.closed = true), closed: false };
    s.worker.reply({ type: "preview", picture: late as never });
    expect(s.previews).toEqual([look]);
    expect(late.closed).toBe(true);
    s.worker.reply(finished());
    await run;
    // A look already queued when the worker was ended arrives after the
    // stretch is over; it is closed too.
    const after = { close: () => (after.closed = true), closed: false };
    s.worker.reply({ type: "preview", picture: after as never });
    expect(after.closed).toBe(true);
    expect(s.previews).toEqual([look]);
  });

  // Why: a look is the worker's ImageBitmap, and a close that throws (a
  // picture already let go of) must not escape the worker's message
  // handler, neither while the stretch is stopping nor after it ended.
  it("lets a late look's failing close pass", async () => {
    const s = setup();
    const ctrl = new AbortController();
    const run = s.trainer.trainWindow(await request(), s.events, ctrl.signal);
    await settle();
    const throwing = {
      close: () => {
        throw new Error("already closed");
      },
    };
    ctrl.abort();
    expect(() =>
      s.worker.reply({ type: "preview", picture: throwing as never }),
    ).not.toThrow();
    await run;
    expect(() =>
      s.worker.reply({ type: "preview", picture: throwing as never }),
    ).not.toThrow();
    expect(s.previews).toEqual([]);
  });
});

describe("the GPU trainer's notes for the log", () => {
  // Why: the notes are the log's only source inside the worker, and what
  // a stopped stretch still sends belongs to no stretch any more.
  it("times the photos' read and passes the worker's notes on until a stop", async () => {
    const notes: RunNote[] = [];
    const s = setup({
      readPhotos: () => {
        s.timer.advance(400);
        return Promise.resolve([new Blob()]);
      },
    });
    const ctrl = new AbortController();
    const run = s.trainer.trainWindow(
      await request(),
      { ...s.events, onNote: (n) => notes.push(n) },
      ctrl.signal,
    );
    await settle();
    expect(notes).toEqual([{ kind: "photos-read", seconds: 0.4 }]);
    const library: RunNote = { kind: "library", seconds: 2 };
    s.worker.reply({ type: "note", note: library });
    expect(notes.at(-1)).toBe(library);
    ctrl.abort();
    s.worker.reply({ type: "note", note: library });
    await run;
    expect(notes).toHaveLength(2);
  });
});
