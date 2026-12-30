import type { PhotoPosesWorkerLike } from "gps-plus-slam-app-framework/ar/photo-poses";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { createLineUp } from "./line-up.js";
import { readSplatInputs } from "./recording-reader.js";
import { planWindowJob, type WindowJob } from "./splat-inputs.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";
import { windowPlanner } from "./window-plan.js";

/**
 * Why these tests matter: the correction is an extra on top of a training that
 * works without it. It must never cost a stretch, never share the device's
 * memory with the training, and never leave open which positions a splat was
 * trained on.
 */

afterEach(() => {
  vi.useRealTimers();
});

class PoseWorker implements PhotoPosesWorkerLike {
  sent: { photos: { index: number; heldOut: boolean }[] }[] = [];
  ended = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: unknown): void {
    this.sent.push(message as PoseWorker["sent"][number]);
  }
  terminate(): void {
    this.ended = true;
  }
  reply(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** A stretch of a made-up recording, being lined up. */
async function lining(over: { failToStart?: boolean } = {}) {
  const rec = await buildSyntheticRecording({ frames: 20 });
  const read = await readSplatInputs(rec.file);
  if (read.kind !== "read") throw new Error(read.reason);
  const [planned] = windowPlanner()(read.inputs);
  if (planned === undefined) throw new Error("no window");
  const job = planWindowJob(read.inputs, planned, TRAINER_DEFAULTS);
  const workers: PoseWorker[] = [];
  const fractions: number[] = [];
  const ctrl = new AbortController();
  const lineUp = createLineUp({
    spawn: () => {
      if (over.failToStart === true) throw new Error("no worker");
      const w = new PoseWorker();
      workers.push(w);
      return w;
    },
    photoSize: () => Promise.resolve({ width: 64, height: 48 }),
  });
  const start = () =>
    lineUp(
      {
        job,
        photos: job.photos.map((p) => new Blob([p.name])),
        projection: read.inputs.projectionMatrix,
      },
      { signal: ctrl.signal, onFraction: (f) => fractions.push(f) },
    );
  const worker = (): PoseWorker => {
    const [w] = workers;
    if (w === undefined) throw new Error("no pose worker");
    return w;
  };
  return { job, start, worker, fractions, ctrl };
}

const REPORT = {
  webAssembly: true,
  seconds: { reading: 1, points: 2, matching: 3, solving: 4, placing: 5 },
  pull: { cm: 1, degrees: 0.1 },
  keptPoints: {
    observations: 9,
    recorded: { median: 2, p90: 3 },
    corrected: { median: 1, p90: 2 },
  },
  steps: {
    cm: { median: 1, p90: 2, largest: 3 },
    degrees: { median: 0.1, p90: 0.2, largest: 0.3 },
  },
};
const LENS = { fx: 40, fy: 40, cx: 31.5, cy: 23.5, k: 0.02, k2: 0 };

/** The answer for a stretch that moved by 10 cm to the side. */
const answer = (job: WindowJob, w: PoseWorker, lens = LENS) => ({
  type: "done",
  photos: (w.sent[0]?.photos ?? []).map(({ index, heldOut }) => {
    const pose = job.photos[index]?.pose;
    if (pose === undefined) throw new Error("no photo");
    const [x, y, z] = pose.position;
    return {
      ...{ index, heldOut, carried: false },
      ...{ position: [x + 0.1, y, z], rotation: pose.rotation },
    };
  }),
  lens,
  report: REPORT,
});

describe("lining up a stretch's photos", () => {
  // Why: both workers hold every photo. The training starts when this answers,
  // so the pose worker has to be gone by then.
  it("gives the job on the corrected positions, once the pose worker has ended", async () => {
    const s = await lining();
    const lined = s.start().then((r) => ({ ...r, ended: s.worker().ended }));
    await settle();
    s.worker().reply(answer(s.job, s.worker()));
    const r = await lined;
    if (r.kind !== "corrected") throw new Error(r.why);
    expect(r.ended).toBe(true);
    expect(r.corrected.bend).toEqual({ k: 0.02, k2: 0 });
    expect(r.result.photos).toHaveLength(s.job.photos.length);
    expect(r.result.lens).toEqual(LENS);
    const xs = (job: WindowJob) => job.trainPositions.map(([x]) => x);
    expect(xs(r.corrected.job)).toHaveLength(xs(s.job).length);
    xs(r.corrected.job).forEach((x, i) =>
      expect(x).toBeCloseTo((xs(s.job)[i] ?? NaN) + 0.1),
    );
  });

  // Why: whoever leaves must not leave a calculation of minutes behind.
  it("ends the pose worker on a stop", async () => {
    const s = await lining();
    const lined = s.start();
    await settle();
    s.ctrl.abort();
    expect(s.worker().ended).toBe(true);
    expect((await lined).kind).toBe("recorded");
  });
});

describe("corrected positions that cannot be used", () => {
  it.each<[string, (w: PoseWorker, job: WindowJob) => void, RegExp]>([
    [
      "refused",
      (w) =>
        w.reply({
          type: "not-used",
          reason: "moved-too-far",
          message: "the way changed too much",
          report: REPORT,
        }),
      /moved-too-far.*the way changed/,
    ],
    [
      "an error in the worker",
      (w) => w.onerror?.({ message: "boom" } as ErrorEvent),
      /failed.*boom/,
    ],
    [
      "a lens that folds back",
      (w, job) => w.reply(answer(job, w, { ...LENS, k: -5 })),
      /folds back/,
    ],
    [
      "an answer that is none",
      (w) => w.reply({ type: "done", photos: null, lens: null, report: null }),
      /./,
    ],
  ])(
    "leave the recorded ones, with the reason: %s",
    async (_what, end, why) => {
      const s = await lining();
      const lined = s.start();
      await settle();
      end(s.worker(), s.job);
      expect(await lined).toEqual({
        kind: "recorded",
        why: expect.stringMatching(why) as string,
      });
      expect(s.worker().ended).toBe(true);
    },
  );

  it("leave the recorded ones, with the reason: no worker", async () => {
    const s = await lining({ failToStart: true });
    expect(await s.start()).toEqual({
      kind: "recorded",
      why: expect.stringMatching(/no worker/) as string,
    });
  });

  // Why: a worker that never answers would hold up the training for ever.
  it("leave the recorded ones, with the reason: the time limit", async () => {
    const s = await lining();
    vi.useFakeTimers();
    const lined = s.start();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect((await lined).kind).toBe("recorded");
    expect(s.worker().ended).toBe(true);
  });
});
