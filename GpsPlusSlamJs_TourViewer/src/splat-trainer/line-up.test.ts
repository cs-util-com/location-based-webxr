import type { PhotoPosesWorkerLike } from "gps-plus-slam-app-framework/ar/photo-poses";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import {
  createGpuTrainer,
  type GpuTrainerDeps,
  type WorkerLike,
} from "./gpu-trainer.js";
import { createLineUp } from "./line-up.js";
import { readSplatInputs } from "./recording-reader.js";
import type { WindowJob } from "./splat-inputs.js";
import {
  LINE_UP_SHARE,
  type RunNote,
  type TrainProgress,
  type TrainRequest,
} from "./trainer-adapter.js";
import { windowPlanner } from "./window-plan.js";
import type { FromWorker, ToWorker } from "./worker-train.js";

/**
 * Why these tests matter: the correction is an extra on top of a training that
 * works without it. It must never cost a stretch, never run where nobody asked
 * for it, never share the device's memory with the training, and never leave
 * the log silent about which positions a splat was trained on.
 */

afterEach(() => {
  vi.useRealTimers();
});

/** What happened, in order: the two workers must never overlap. */
type Journal = string[];

class PoseWorker implements PhotoPosesWorkerLike {
  sent: { photos: { index: number; heldOut: boolean }[] }[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  constructor(readonly journal: Journal) {
    journal.push("pose worker made");
  }
  postMessage(message: unknown): void {
    this.sent.push(message as PoseWorker["sent"][number]);
  }
  terminate(): void {
    this.journal.push("pose worker ended");
  }
  reply(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

class TrainWorker implements WorkerLike {
  sent: ToWorker[] = [];
  onmessage: ((event: { readonly data: FromWorker }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  constructor(journal: Journal) {
    journal.push("training worker made");
  }
  postMessage(message: ToWorker): void {
    this.sent.push(message);
  }
  terminate(): void {}
}

async function request(
  version: "first" | "sharper",
  frames = 20,
): Promise<TrainRequest> {
  const rec = await buildSyntheticRecording({ frames });
  const read = await readSplatInputs(rec.file);
  if (read.kind !== "read") throw new Error(read.reason);
  const window = windowPlanner()(read.inputs)[0];
  if (window === undefined) throw new Error("no window");
  return {
    window,
    attempt: 1,
    timeScale: 1,
    version,
    stepGain: 1,
    inputs: read.inputs,
    recording: rec.file,
  };
}

function setup(over: { failToStart?: boolean; exact?: boolean } = {}) {
  const journal: Journal = [];
  const poses: PoseWorker[] = [];
  const trains: TrainWorker[] = [];
  const progress: TrainProgress[] = [];
  const notes: RunNote[] = [];
  const lineUp = createLineUp({
    spawn: () => {
      if (over.failToStart === true) throw new Error("no worker");
      const w = new PoseWorker(journal);
      poses.push(w);
      return w;
    },
    photoSize: () => Promise.resolve({ width: 64, height: 48 }),
  });
  const loadLineUp = vi.fn(() => Promise.resolve(lineUp));
  const deps: GpuTrainerDeps = {
    gpu: null,
    readPhotos: (_r, entries) =>
      Promise.resolve(entries.map((e) => new Blob([e]))),
    spawn: () => {
      const w = new TrainWorker(journal);
      trains.push(w);
      return w;
    },
    timer: { now: () => 0 },
    ...(over.exact === false ? {} : { lineUp: loadLineUp }),
  };
  const trainer = createGpuTrainer(deps);
  const ctrl = new AbortController();
  const start = (req: TrainRequest) =>
    trainer.trainWindow(
      req,
      {
        onProgress: (p) => progress.push(p),
        onPreview: () => {},
        onNote: (n) => notes.push(n),
      },
      ctrl.signal,
    );
  const lined = () => {
    const n = notes.find((x) => x.kind === "lined-up");
    if (n === undefined) throw new Error("no note");
    return n;
  };
  return {
    journal,
    poses,
    trains,
    progress,
    notes,
    ctrl,
    start,
    lined,
    loadLineUp,
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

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
function answer(req: TrainRequest, w: PoseWorker, carried: number[] = []) {
  const { window } = req.window;
  const frames = [...window.train, ...window.holdouts].sort((a, b) => a - b);
  return {
    type: "done",
    photos: (w.sent[0]?.photos ?? []).map((p, i) => {
      const c = req.inputs.captures[frames[i] ?? -1];
      if (c === undefined) throw new Error("no capture");
      const [x, y, z] = c.position;
      return {
        index: p.index,
        position: [x + 0.1, y, z],
        rotation: c.rotation,
        heldOut: p.heldOut,
        carried: carried.includes(p.index),
      };
    }),
    lens: LENS,
    report: REPORT,
  };
}

/** The message a stretch sends its training worker without any of this. */
async function plainMessage(req: TrainRequest): Promise<ToWorker> {
  const s = setup({ exact: false });
  void s.start(req);
  await settle();
  s.ctrl.abort();
  const sent = s.trains[0]?.sent[0];
  if (sent === undefined) throw new Error("nothing sent");
  return sent;
}

/** `message` without its photos, whose bytes a comparison does not read. */
const jobOf = (m: ToWorker | undefined) => ({ ...m, photos: m?.photos.length });

describe("where nobody asked for corrected positions", () => {
  // Why: a sharper version without the switch, and every first version, must
  // be what it was; and nothing of the calculation may even be loaded.
  it("sends the trainer the same job, and loads nothing", async () => {
    const first = await request("first");
    const s = setup();
    void s.start(first);
    await settle();
    expect(jobOf(s.trains[0]?.sent[0])).toStrictEqual(
      jobOf(await plainMessage(first)),
    );
    expect(Object.keys(s.trains[0]?.sent[0] ?? {})).toEqual([
      "type",
      "job",
      "photos",
    ]);
    expect(s.loadLineUp).not.toHaveBeenCalled();
    expect(s.journal).toEqual(["training worker made"]);
    expect(s.progress.map((p) => p.stage)).toEqual(["loading"]);
  });
});

describe("a sharper version on corrected positions", () => {
  // A worker can discard a successful correction before training starts.
  it.each([
    ["used", "corrected"],
    ["dropped", "recorded"],
    ["unavailable", "recorded"],
  ])(
    "reports the positions trained on when correction was %s",
    async (mode, expected) => {
      const req = await request("sharper");
      const s = setup({ failToStart: mode === "unavailable" });
      const run = s.start(req);
      await settle();
      const pose = s.poses[0];
      if (pose !== undefined) {
        pose.reply(answer(req, pose));
        await settle();
      }
      expect(s.lined().used).toBe(mode !== "unavailable");
      const worker = s.trains[0];
      if (worker === undefined) throw new Error("no training worker");
      if (mode === "dropped")
        worker.onmessage?.({
          data: {
            type: "note",
            note: { kind: "positions-dropped", reason: "lens" },
          },
        });
      worker.onmessage?.({
        data: {
          type: "result",
          result: {
            outcome: "finished",
            trainingS: 10,
            ply: new Blob(["ply"]),
            metrics: { atCameraDb: 31, heldOutDb: 22, photosUsed: 10 },
          },
        },
      });
      expect((await run).metrics?.positions).toBe(expected);
    },
  );

  it("trains on them, once the pose worker has ended", async () => {
    const req = await request("sharper");
    const s = setup();
    void s.start(req);
    await settle();
    const [w] = s.poses;
    if (w === undefined) throw new Error("no pose worker");
    expect(s.trains).toHaveLength(0);
    w.reply(answer(req, w));
    await settle();
    expect(s.journal).toEqual([
      "pose worker made",
      "pose worker ended",
      "training worker made",
    ]);
    const sent = s.trains[0]?.sent[0];
    const plain = await plainMessage(req);
    // The recorded job goes along, for a library that keeps its photos bent.
    expect(sent?.job).toStrictEqual(plain.job);
    expect(sent?.corrected?.bend).toEqual({ k: 0.02, k2: 0 });
    const x = (job: WindowJob | undefined) =>
      job?.trainPositions.map((p) => p[0]) ?? [];
    x(sent?.corrected?.job).forEach((v, i) =>
      expect(v).toBeCloseTo((x(plain.job)[i] ?? NaN) + 0.1),
    );
    const n = plain.job.photos.length;
    expect(s.lined()).toMatchObject({
      used: true,
      why: null,
      photos: n,
      carried: 0,
      heldOutLeft: 0,
      report: { webAssembly: true },
      lens: LENS,
    });
  });

  it("counts the photos carried along and those that left the check", async () => {
    const req = await request("sharper");
    const s = setup();
    void s.start(req);
    await settle();
    const [w] = s.poses;
    if (w === undefined) throw new Error("no pose worker");
    const photos = w.sent[0]?.photos ?? [];
    const heldOut = photos.find((p) => p.heldOut)?.index ?? -1;
    const trained = photos.find((p) => !p.heldOut)?.index ?? -1;
    w.reply(answer(req, w, [heldOut, trained]));
    await settle();
    expect(s.lined()).toMatchObject({ carried: 2, heldOutLeft: 1 });
    expect(s.trains[0]?.sent[0]?.corrected?.job.photos).toHaveLength(
      photos.length - 1,
    );
  });

  // Why: the bar must move through minutes of calculation and never go back,
  // and no time left is known while it does.
  it("moves the bar through its share, and the training through the rest", async () => {
    const req = await request("sharper");
    const s = setup();
    void s.start(req);
    await settle();
    const [w] = s.poses;
    if (w === undefined) throw new Error("no pose worker");
    for (const [part, done] of [
      ["reading", 5],
      ["points", 5],
      ["points", 10],
      ["matching", 10],
      ["solving", 5],
      ["placing", 10],
    ] as const)
      w.reply({ type: "progress", progress: { part, done, total: 10 } });
    w.reply(answer(req, w));
    await settle();
    s.trains[0]?.onmessage?.({
      data: {
        type: "progress",
        progress: {
          stage: "training",
          fraction: 0.5,
          secondsLeft: 60,
          previewEveryS: null,
        },
      },
    });
    const lining = s.progress.filter((p) => p.stage === "lining-up");
    expect(lining.length).toBeGreaterThan(5);
    expect(lining.every((p) => p.secondsLeft === null)).toBe(true);
    const at = s.progress.map((p) => p.fraction);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(lining.at(-1)?.fraction).toBeCloseTo(LINE_UP_SHARE);
    expect(s.progress.at(-1)).toMatchObject({
      stage: "training",
      fraction: LINE_UP_SHARE + (1 - LINE_UP_SHARE) / 2,
      secondsLeft: 60,
    });
  });

  // Why: a stop must free the device at once; the calculation itself never
  // looks up.
  it("ends the pose worker on a stop and starts no training", async () => {
    const s = setup();
    const run = s.start(await request("sharper"));
    await settle();
    s.ctrl.abort();
    expect(s.journal).toEqual(["pose worker made", "pose worker ended"]);
    expect(await run).toMatchObject({ outcome: "cancelled", ply: null });
    expect(s.trains).toHaveLength(0);
    expect(s.notes.map((n) => n.kind)).not.toContain("lined-up");
  });

  // Why: the second try after memory ran out takes fewer photos, and those
  // are the ones to line up.
  it("lines up the fewer photos of a second try", async () => {
    const req = await request("sharper", 220);
    const s = setup();
    void s.start({ ...req, lessMemory: true });
    await settle();
    const photos = s.poses[0]?.sent[0]?.photos ?? [];
    expect(photos.filter((p) => !p.heldOut)).toHaveLength(150);
    s.ctrl.abort();
  });
});

describe("corrected positions that cannot be used", () => {
  const refusal = {
    type: "not-used",
    reason: "moved-too-far",
    message: "the way changed too much",
    report: REPORT,
  };

  async function trainedAnyway(
    s: ReturnType<typeof setup>,
    req: TrainRequest,
    why: RegExp,
  ) {
    const sent = s.trains[0]?.sent[0];
    expect(jobOf(sent)).toStrictEqual(jobOf(await plainMessage(req)));
    expect(s.lined()).toMatchObject({
      used: false,
      why: expect.stringMatching(why) as string,
    });
  }

  it.each<[string, (w: PoseWorker, req: TrainRequest) => void, RegExp]>([
    ["refused", (w) => w.reply(refusal), /moved-too-far.*the way changed/],
    [
      "an error in the worker",
      (w) => w.onerror?.({ message: "boom" } as ErrorEvent),
      /failed.*boom/,
    ],
    [
      "a lens that folds back",
      (w, req) => w.reply({ ...answer(req, w), lens: { ...LENS, k: -5 } }),
      /folds back/,
    ],
    [
      "an answer that is none",
      (w) => w.reply({ type: "done", photos: null, lens: null, report: null }),
      /./,
    ],
  ])("train on the recorded ones: %s", async (_what, end, why) => {
    const req = await request("sharper");
    const s = setup();
    void s.start(req);
    await settle();
    const [w] = s.poses;
    if (w === undefined) throw new Error("no pose worker");
    end(w, req);
    await settle();
    await trainedAnyway(s, req, why);
    expect(s.journal.indexOf("pose worker ended")).toBeLessThan(
      s.journal.indexOf("training worker made"),
    );
  });

  it("train on the recorded ones: no worker", async () => {
    const req = await request("sharper");
    const s = setup({ failToStart: true });
    void s.start(req);
    await settle();
    await trainedAnyway(s, req, /failed.*no worker/);
    expect(s.trains).toHaveLength(1);
  });

  it("train on the recorded ones: the calculation does not load", async () => {
    const req = await request("sharper");
    const s = setup();
    s.loadLineUp.mockRejectedValue(new Error("offline"));
    void s.start(req);
    await settle();
    await trainedAnyway(s, req, /offline/);
    expect(s.poses).toHaveLength(0);
  });

  // Why: a stalled connection neither fails nor ends the request; without a
  // limit the page would say "Lining up the photos" for ever.
  it("train on the recorded ones: the calculation never arrives", async () => {
    const req = await request("sharper");
    const s = setup();
    s.loadLineUp.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    void s.start(req);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(s.trains).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    vi.useRealTimers();
    await trainedAnyway(s, req, /did not load in time/);
  });

  it("end at once on a stop while the calculation is still loading", async () => {
    const s = setup();
    s.loadLineUp.mockReturnValue(new Promise(() => {}));
    const run = s.start(await request("sharper"));
    await settle();
    s.ctrl.abort();
    expect((await run).outcome).toBe("cancelled");
    expect(s.trains).toHaveLength(0);
  });

  it("train on the recorded ones: the time limit", async () => {
    const req = await request("sharper");
    const s = setup();
    vi.useFakeTimers();
    void s.start(req);
    await vi.advanceTimersByTimeAsync(179_000);
    expect(s.poses).toHaveLength(1);
    expect(s.trains).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    vi.useRealTimers();
    await trainedAnyway(s, req, /too-slow/);
    expect(s.journal).toContain("pose worker ended");
  });
});
