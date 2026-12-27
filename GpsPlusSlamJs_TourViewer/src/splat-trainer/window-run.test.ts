import { describe, expect, it, vi } from "vitest";

import { readPly } from "./ply-crop.js";
import type {
  SplatEvent,
  SplatJsModule,
  SplatMetrics,
  SplatSessionLike,
} from "./splat-js.js";
import type { RunNote } from "./trainer-adapter.js";
import {
  runWindow,
  type RunClock,
  type RunInput,
  type RunProgress,
} from "./window-run.js";

/** A splat file with one vertex per position (x, y, z, opacity). */
function ply(points: readonly [number, number, number][]): Blob {
  const header =
    "ply\nformat binary_little_endian 1.0\n" +
    `element vertex ${String(points.length)}\n` +
    "property float x\nproperty float y\nproperty float z\nproperty float opacity\nend_header\n";
  const head = new TextEncoder().encode(header);
  const out = new Uint8Array(head.length + points.length * 16);
  out.set(head);
  const dv = new DataView(out.buffer);
  points.forEach((p, i) =>
    p.forEach((v, k) => dv.setFloat32(head.length + i * 16 + k * 4, v, true)),
  );
  return new Blob([out]);
}

/** A promise the test settles by hand. */
function gate<T = void>(): {
  promise: Promise<T>;
  open: (v: T) => void;
  fail: (e: Error) => void;
} {
  let open!: (v: T) => void;
  let fail!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    open = res;
    fail = rej;
  });
  return { promise, open, fail };
}

type Stage = "load" | "seed" | "score" | "export";

/** A scripted Splat.js: each stage waits for its gate when one is set,
 *  `start` runs `onStart`, and the test fires events through `emit`. */
function scripted(opts: {
  hold?: Partial<Record<Stage, Promise<void>>>;
  onStart?: (emit: (e: SplatEvent) => void) => void;
  loadError?: Error;
  splat?: [number, number, number][];
  /** The session's test cameras (held out of training). */
  testCams?: number[];
}) {
  const calls: string[] = [];
  const events: ((e: SplatEvent) => void)[] = [];
  const metrics: ((m: SplatMetrics) => void)[] = [];
  const logs: ((line: string) => void)[] = [];
  const emit = (e: SplatEvent): void => events.forEach((f) => f(e));
  const report = (m: SplatMetrics): void => metrics.forEach((f) => f(m));
  const wait = async (stage: Stage): Promise<void> => {
    calls.push(stage);
    await opts.hold?.[stage];
  };
  const session: SplatSessionLike = {
    on: (type: string, fn: (x: never) => void) => {
      if (type === "event") events.push(fn as (e: SplatEvent) => void);
      if (type === "metrics") metrics.push(fn as (m: SplatMetrics) => void);
      if (type === "log") logs.push(fn as (line: string) => void);
    },
    load: async () => {
      await wait("load");
      if (opts.loadError) throw opts.loadError;
    },
    useKnownCameras: (cams, o) =>
      calls.push(`cameras ${String(o.points.length)}`),
    seed: async (extra) => {
      await wait("seed");
      calls.push(`eval ${extra.evalFrames.join(",")}`);
    },
    start: () => {
      calls.push("start");
      opts.onStart?.(emit);
    },
    pause: () => calls.push("pause"),
    evalFramePsnr: async (ci) => {
      await wait("score");
      return 30 + ci;
    },
    evalTestPsnr: () => Promise.resolve({ psnr: 21 }),
    exportPlyBlob: async () => {
      await wait("export");
      return ply(opts.splat ?? [[0, 0, 0]]);
    },
    dispose: () => calls.push("dispose"),
    trainer: { iter: 0, camMeta: [{}, {}, {}], excluded: new Set([1]) },
    ...(opts.testCams === undefined ? {} : { testCams: opts.testCams }),
  };
  const mod: SplatJsModule = {
    createSession: (o) => {
      calls.push(`session ${String(o.maxIters)}`);
      return session;
    },
    parseCameras: (json) => json.cameras,
    TRAIN_MAX_DIM: 1600,
  };
  const log = (line: string): void => logs.forEach((f) => f(line));
  return { mod, calls, emit, report, log, session };
}

/**
 * A clock whose timers fire only when the test says: `fire` runs the
 * newest timer still set, `fireDue` every timer due at `t`. Timers are
 * kept by id, so a timer the run forgot to clear stays live, as in a
 * browser.
 */
function manualClock(): RunClock & {
  t: number;
  fire(): void;
  fireDue(): void;
} {
  const timers = new Map<number, { fn: () => void; at: number }>();
  let next = 1;
  return {
    t: 0,
    now() {
      return this.t;
    },
    setTimeout(fn, ms) {
      timers.set(next, { fn, at: this.t + ms });
      return next++;
    },
    clearTimeout(id) {
      timers.delete(id as number);
    },
    fire() {
      const newest = [...timers.keys()].at(-1);
      if (newest === undefined) return;
      const timer = timers.get(newest);
      timers.delete(newest);
      timer?.fn();
    },
    fireDue() {
      for (const [id, timer] of [...timers]) {
        if (timer.at > this.t) continue;
        timers.delete(id);
        timer.fn();
      }
    },
  };
}

const input: RunInput = {
  photos: [
    { name: "a.jpg", blob: new Blob() },
    { name: "b.jpg", blob: new Blob() },
    { name: "c.jpg", blob: new Blob() },
  ],
  cameras: [],
  seeds: [{ X: [0, 0, 0], rgb: [1, 1, 1] }],
  evalFrames: ["b.jpg"],
  maxIters: 4000,
  deadlineMs: 60_000,
  prepareCapMs: 600_000,
  keepM: 10,
  trainPositions: [[0, 0, 0]],
  etaMinIterations: 200,
};

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("runWindow", () => {
  // Why: the ordinary path - load, cameras, seed with the test set, train
  // to the end, score the training cameras only (the held-out one is
  // excluded), export and crop - in that order, then dispose.
  it("trains, scores, exports and crops a finished window", async () => {
    const s = scripted({
      onStart: (emit) => queueMicrotask(() => emit({ kind: "train-complete" })),
      splat: [
        [1, 0, 0],
        [50, 0, 0],
      ],
    });
    const r = await runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      manualClock(),
    );
    expect(r.outcome).toBe("finished");
    expect(r.metrics).toEqual({ atCameraDb: 31, heldOutDb: 21, photosUsed: 2 });
    expect(s.calls).toEqual([
      "session 4000",
      "load",
      "cameras 1",
      "seed",
      "eval b.jpg",
      "start",
      "pause",
      "score",
      "score",
      "export",
      "pause",
      "dispose",
    ]);
    // The splat 50 m away is beyond the 10 m reach: the crop drops it.
    const kept = readPly(await (r.ply as Blob).arrayBuffer());
    expect(kept.positions).toEqual([[1, 0, 0]]);
  });

  // Why: a cancel must end the run in every state, with no splat, and
  // free the session; the page then never judges it.
  it.each(["load", "seed", "train", "score", "export"] as const)(
    "ends as cancelled when aborted during %s",
    async (state) => {
      const hold = gate();
      const s = scripted({
        hold: state === "train" ? {} : { [state]: hold.promise },
      });
      const ctrl = new AbortController();
      const clock = manualClock();
      const run = runWindow(s.mod, input, () => {}, ctrl.signal, clock);
      if (state === "score" || state === "export") {
        await tick();
        clock.fire(); // the deadline, to reach scoring
      }
      await tick();
      ctrl.abort();
      const r = await run;
      expect(r).toMatchObject({
        outcome: "cancelled",
        ply: null,
        metrics: null,
      });
      expect(s.calls.at(-1)).toBe("dispose");
      expect(s.calls).toContain(state === "train" ? "start" : state);
      hold.open();
    },
  );

  // Why: a cancel before anything ran must not even create a session.
  it("does not start when already aborted", async () => {
    const s = scripted({});
    const ctrl = new AbortController();
    ctrl.abort();
    const r = await runWindow(
      s.mod,
      input,
      () => {},
      ctrl.signal,
      manualClock(),
    );
    expect(r.outcome).toBe("cancelled");
    expect(s.calls).toEqual([]);
  });

  // Why: a lost device takes the splats with it; the run ends as
  // gpu-lost without scoring or exporting, during training or before it.
  it.each(["load", "train"] as const)(
    "ends as gpu-lost when the device is lost during %s",
    async (state) => {
      const hold = gate();
      const s = scripted({
        hold: state === "load" ? { load: hold.promise } : {},
        onStart: (emit) => queueMicrotask(() => emit({ kind: "device-lost" })),
      });
      const run = runWindow(
        s.mod,
        input,
        () => {},
        new AbortController().signal,
        manualClock(),
      );
      if (state === "load") {
        await tick();
        s.emit({ kind: "device-lost" });
      }
      const r = await run;
      expect(r).toMatchObject({
        outcome: "gpu-lost",
        ply: null,
        metrics: null,
      });
      expect(s.calls).not.toContain("export");
      expect(s.calls.at(-1)).toBe("dispose");
    },
  );

  // Why: the deadline bounds a run on a slow card; the model as it stands
  // is paused, scored and kept, and the outcome says it ran out of time.
  it("pauses, scores and exports at the deadline", async () => {
    const s = scripted({});
    const clock = manualClock();
    const run = runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      clock,
    );
    await tick();
    clock.t = 60_000;
    clock.fire();
    const r = await run;
    expect(r.outcome).toBe("deadline");
    expect(r.metrics?.atCameraDb).toBe(31);
    expect(r.ply).not.toBeNull();
    expect(r.trainingS).toBe(60);
  });

  // Why: when the library's training loop throws it only says so in its log
  // and stops for good; the stretch then stood still until its time limit,
  // twenty minutes later, and the log called it slow.
  it("ends as failed in the library's words when its training loop stops", async () => {
    const s = scripted({});
    const clock = manualClock();
    const run = runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      clock,
    );
    await tick();
    s.log("frame loop: mapAsync failed");
    clock.t = 1000;
    clock.fireDue();
    expect(await run).toMatchObject({
      outcome: "failed",
      ply: null,
      detail: "frame loop: mapAsync failed",
    });
    expect(s.calls).not.toContain("export");
    expect(s.calls.at(-1)).toBe("dispose");
  });

  // Why: losing the card can break the loop first and be announced a moment
  // later; the announcement names the cause, the broken loop does not.
  it("calls it a lost graphics card when that is announced right after", async () => {
    const s = scripted({});
    const clock = manualClock();
    const run = runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      clock,
    );
    await tick();
    s.log("frame loop: GPU device lost");
    // Whatever is due at once has its turn before the announcement.
    clock.fireDue();
    await tick();
    s.emit({ kind: "device-lost" });
    expect((await run).outcome).toBe("gpu-lost");
  });

  // Why: the model is complete once training ended; a loop that stops while
  // it is scored and exported must not throw it away.
  it("keeps the splat when the loop stops after the training", async () => {
    const hold = gate();
    const s = scripted({
      hold: { score: hold.promise },
      onStart: (emit) => queueMicrotask(() => emit({ kind: "train-complete" })),
    });
    const clock = manualClock();
    const run = runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      clock,
    );
    await tick();
    s.log("frame loop: too late");
    clock.t = 1000;
    clock.fireDue();
    hold.open();
    expect((await run).outcome).toBe("finished");
  });

  // Why: a phone has no memory to spare: with `lowMem` the library lets go
  // of its photo copies once the card has them. Its grey copies it frees
  // only after finding the cameras itself, which this run never does.
  it("lets the library save memory when asked, its grey copies included", async () => {
    const grey: unknown[] = [];
    const opts: unknown[] = [];
    for (const over of [{ lowMem: true as const }, {}]) {
      const s = scripted({
        onStart: (emit) =>
          queueMicrotask(() => emit({ kind: "train-complete" })),
      });
      const frames = [{ gray: "a" }, { gray: "b" }];
      Object.assign(s.session, { frames });
      const create = s.mod.createSession;
      await runWindow(
        {
          ...s.mod,
          createSession: (o) => {
            opts.push(o.lowMem);
            return create(o);
          },
        },
        { ...input, ...over },
        () => {},
        new AbortController().signal,
        manualClock(),
      );
      grey.push(frames.map((f) => f.gray));
    }
    expect(opts).toEqual([true, undefined]);
    expect(grey).toEqual([
      [null, null],
      ["a", "b"],
    ]);
  });

  // Why: a library that refuses (no adapter, a photo it cannot decode)
  // must end as failed with its reason, never reject into the page.
  it("ends as failed with the reason when the library throws", async () => {
    const s = scripted({ loadError: new Error("no graphics adapter") });
    const r = await runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      manualClock(),
    );
    expect(r).toMatchObject({
      outcome: "failed",
      detail: "no graphics adapter",
    });
    expect(s.calls.at(-1)).toBe("dispose");
    const throwing = {
      ...s.mod,
      createSession: () => {
        throw new Error("no WebGPU");
      },
    };
    const r2 = await runWindow(
      throwing,
      input,
      () => {},
      new AbortController().signal,
      manualClock(),
    );
    expect(r2).toMatchObject({ outcome: "failed", detail: "no WebGPU" });
  });

  // Why: the page's bar and time estimate come from these reports; the
  // rate is measured from the first report, so warm-up does not count.
  it("reports the fraction done and, once measured, the time left", async () => {
    const seen: unknown[] = [];
    const clock = manualClock();
    const s = scripted({});
    const run = runWindow(
      s.mod,
      input,
      (p) => seen.push(p),
      new AbortController().signal,
      clock,
    );
    await tick();
    clock.t = 5000;
    s.report({ iter: 100 });
    clock.t = 6000;
    s.report({ iter: 200 });
    clock.t = 7000;
    s.report({ iter: 300 });
    s.report({ iter: Number.NaN });
    clock.fire();
    await run;
    const at = (
      stage: RunProgress["stage"],
      fraction: number,
      secondsLeft: number | null,
    ): RunProgress => ({ stage, fraction, secondsLeft, previewEveryS: null });
    expect(seen).toEqual([
      at("preparing", 0, null),
      at("training", 0.025, null),
      at("training", 0.05, null),
      // 200 steps in 2 s since the first report: 3700 left take 37 s.
      at("training", 0.075, 37),
      at("checking", 0.075, null),
    ]);
  });

  // Why: a stretch cannot finish after its deadline, so a time left
  // longer than the deadline's remaining time was a promise the run
  // could not keep.
  it("never says more time is left than the deadline allows", async () => {
    const seen: RunProgress[] = [];
    const clock = manualClock();
    const s = scripted({});
    const run = runWindow(
      s.mod,
      { ...input, deadlineMs: 20_000 },
      (p) => seen.push(p),
      new AbortController().signal,
      clock,
    );
    await tick();
    clock.t = 5000;
    s.report({ iter: 100 });
    clock.t = 7000;
    s.report({ iter: 300 });
    clock.fire();
    await run;
    // The rate says 37 s (3700 steps at 100 per second); the deadline,
    // set at 0, leaves 13 s.
    expect(seen.find((p) => p.secondsLeft !== null)?.secondsLeft).toBe(13);
  });

  // Why: nothing bounded preparing the graphics card: a photo upload or
  // seeding that never returned left the print at "Preparing the graphics
  // card" for ever. The preparation has its own cap and ends in words.
  it.each(["load", "seed"] as const)(
    "ends as failed in words when preparing takes too long (%s)",
    async (stage) => {
      const hold = gate();
      const s = scripted({ hold: { [stage]: hold.promise } });
      const clock = manualClock();
      const run = runWindow(
        s.mod,
        { ...input, prepareCapMs: 300_000 },
        () => {},
        new AbortController().signal,
        clock,
      );
      await tick();
      clock.t = 300_000;
      clock.fire();
      const r = await Promise.race([
        run,
        tick()
          .then(() => tick())
          .then(() => "still preparing" as const),
      ]);
      expect(r).toMatchObject({ outcome: "failed", ply: null });
      if (typeof r === "string") return;
      expect(r.detail).toMatch(
        /Preparing the graphics card took more than 5 min/,
      );
      expect(s.calls).not.toContain("start");
      expect(s.calls.at(-1)).toBe("dispose");
    },
  );

  // Why: the library's download and the photo upload shared one print
  // ("Loading", then "Preparing") but each had its own cap of
  // prepareCapMs, so a stuck stretch showed for up to twice the cap. The
  // time spent before the run counts against the one cap, and the words
  // still name the whole cap.
  it("counts preparation time spent before the run against its cap", async () => {
    const hold = gate();
    const s = scripted({ hold: { load: hold.promise } });
    const clock = manualClock();
    clock.t = 200_000;
    const run = runWindow(
      s.mod,
      { ...input, prepareCapMs: 300_000, prepareStartedAt: 0 },
      () => {},
      new AbortController().signal,
      clock,
    );
    await tick();
    clock.t = 299_999;
    clock.fireDue();
    await tick();
    clock.t = 300_000;
    clock.fireDue();
    const r = await Promise.race([
      run,
      tick()
        .then(() => tick())
        .then(() => "still preparing" as const),
    ]);
    expect(r).toMatchObject({ outcome: "failed", ply: null });
    if (typeof r === "string") return;
    expect(r.detail).toBe("Preparing the graphics card took more than 5 min.");
  });

  // Why: a stray abort listener would keep the run's closure alive after
  // it ended and fire into a finished run.
  it("removes its abort listener when it ends", async () => {
    const ctrl = new AbortController();
    const remove = vi.spyOn(ctrl.signal, "removeEventListener");
    const s = scripted({
      onStart: (emit) => queueMicrotask(() => emit({ kind: "train-complete" })),
    });
    await runWindow(s.mod, input, () => {}, ctrl.signal, manualClock());
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  // Why: the preparation's cap must end once the session is seeded; left
  // set, it fires minutes into a healthy training on a slow card and ends
  // it as failed ("Preparing the graphics card took more than 5 min").
  it("lets a training run on past the preparation's cap", async () => {
    const seeded = gate();
    const s = scripted({ hold: { seed: seeded.promise } });
    const clock = manualClock();
    const run = runWindow(
      s.mod,
      { ...input, prepareCapMs: 300_000, deadlineMs: 1_200_000 },
      () => {},
      new AbortController().signal,
      clock,
    );
    await tick();
    clock.t = 10_000;
    seeded.open();
    await tick();
    expect(s.calls).toContain("start");
    clock.t = 301_000;
    s.report({ iter: 300 });
    clock.fireDue();
    await tick();
    s.emit({ kind: "train-complete" });
    const r = await run;
    expect(r.outcome).toBe("finished");
  });

  // Why: the card budget the page checked the stretch against reaches the
  // library, which shrinks its photos to it; without one it keeps its own.
  it("hands the photo budget to the library when there is one", async () => {
    const seen: unknown[] = [];
    for (const over of [{ photoBudgetBytes: 64e6 }, {}]) {
      const s = scripted({
        onStart: (emit) =>
          queueMicrotask(() => emit({ kind: "train-complete" })),
      });
      const create = s.mod.createSession;
      const mod: SplatJsModule = {
        ...s.mod,
        createSession: (o) => {
          seen.push(o.frames);
          return create(o);
        },
      };
      await runWindow(
        mod,
        { ...input, ...over },
        () => {},
        new AbortController().signal,
        manualClock(),
      );
    }
    expect(seen).toEqual([{ targetBudgetBytes: 64e6 }, undefined]);
  });

  // Why: the page shows what the run is doing before its first step
  // (uploading photos and seeds to the card can take a while) and while
  // it scores and exports, never a stuck "0 %".
  it("says it prepares before training and checks after it", async () => {
    const stages: RunProgress["stage"][] = [];
    const hold = gate();
    const s = scripted({ hold: { load: hold.promise } });
    const clock = manualClock();
    const run = runWindow(
      s.mod,
      input,
      (p) => stages.push(p.stage),
      new AbortController().signal,
      clock,
    );
    await tick();
    expect(stages).toEqual(["preparing"]);
    hold.open();
    await tick();
    s.report({ iter: 100 });
    clock.fire();
    await run;
    expect(stages).toEqual(["preparing", "training", "checking"]);
  });

  // Why: the person watches the splat develop. The first look comes with
  // the first report, then one per interval, drawn from a held-out camera
  // (a view the run did not train on), and a last one once it is scored,
  // so a finished print shows the finished splat. The looks are taken in
  // the library's own report, between training steps.
  it("shows a look at the first report, then every interval, then the last", async () => {
    const s = scripted({ testCams: [1] });
    const clock = manualClock();
    const seen: RunProgress[] = [];
    const taken: number[] = [];
    const posted: unknown[] = [];
    const run = runWindow(
      s.mod,
      input,
      (p) => seen.push(p),
      new AbortController().signal,
      clock,
      {
        everyMs: 15_000,
        take: (trainer, ci) => {
          expect(trainer).toBe(s.session.trainer);
          taken.push(ci);
          return { look: taken.length };
        },
        post: (p) => posted.push(p),
      },
    );
    await tick();
    clock.t = 1000;
    s.report({ iter: 100 });
    clock.t = 5000;
    s.report({ iter: 200 });
    clock.t = 16_000;
    s.report({ iter: 300 });
    clock.fire();
    const r = await run;
    expect(r.outcome).toBe("deadline");
    expect(posted).toEqual([{ look: 1 }, { look: 2 }, { look: 3 }]);
    expect(taken).toEqual([1, 1, 1]);
    // The interval, not a countdown: a countdown sent with each report
    // stood still on the page between reports.
    expect(
      seen.filter((p) => p.stage === "training").map((p) => p.previewEveryS),
    ).toEqual([15, 15, 15]);
  });

  // Why: without a test set the look comes from the middle training
  // camera, never from one the run left out of its photos.
  it("looks through the middle training camera without a test set", async () => {
    const s = scripted({});
    const clock = manualClock();
    const taken: number[] = [];
    const run = runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      clock,
      {
        everyMs: 15_000,
        take: (_t, ci) => {
          taken.push(ci);
          return null;
        },
        post: () => {
          throw new Error("nothing to post");
        },
      },
    );
    await tick();
    s.report({ iter: 100 });
    clock.fire();
    await run;
    // Camera 1 is excluded; of 0 and 2, the middle is 2.
    expect(taken).toEqual([2, 2]);
  });

  // Why: a look is a courtesy; one that cannot be drawn must never stop
  // an hour of training.
  it("trains on when a look cannot be drawn", async () => {
    const s = scripted({
      onStart: (emit) =>
        queueMicrotask(() => {
          s.report({ iter: 100 });
          emit({ kind: "train-complete" });
        }),
    });
    const r = await runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      manualClock(),
      {
        everyMs: 15_000,
        take: () => {
          throw new Error("no canvas");
        },
        post: () => {},
      },
    );
    expect(r.outcome).toBe("finished");
    expect(r.ply).not.toBeNull();
  });
});

/**
 * Why these tests matter: the run's log is all that comes back from a
 * trial on a phone, and only the worker knows the photo size, the splats,
 * the steps and why the card was lost. Each note must also be sent when it
 * happens, since a tab that dies sends nothing at its end.
 */
describe("runWindow's notes for the log", () => {
  type Session = ReturnType<typeof scripted>;
  const model = (s: Session, over: object): void => {
    Object.assign(s.session.trainer ?? {}, over);
  };
  function run(s: Session, clock = manualClock()) {
    const notes: RunNote[] = [];
    const ended = runWindow(
      s.mod,
      input,
      () => {},
      new AbortController().signal,
      clock,
      undefined,
      (n) => notes.push(n),
    );
    return { notes, ended, clock };
  }

  it("say the photo size, each report's steps and splats, and the end", async () => {
    const seeded = gate();
    const s = scripted({ hold: { seed: seeded.promise } });
    model(s, { camMeta: [{ w: 411, h: 960 }, {}, {}], n: 90_000 });
    const { notes, ended, clock } = run(s);
    await tick();
    clock.t = 8000;
    seeded.open();
    await tick();
    expect(notes).toEqual([
      {
        kind: "prepared",
        seconds: 8,
        photo: { width: 411, height: 960 },
        splats: 90_000,
      },
    ]);
    clock.t = 20_000;
    model(s, { iter: 200, n: 95_000 });
    s.report({ iter: 200 });
    expect(notes.at(-1)).toEqual({
      kind: "steps",
      done: 200,
      planned: 4000,
      splats: 95_000,
    });
    clock.t = 68_000;
    model(s, { iter: 1500, n: 99_000 });
    clock.fire(); // the deadline
    await ended;
    expect(notes.at(-1)).toEqual({
      kind: "trained",
      seconds: 60,
      done: 1500,
      planned: 4000,
      splats: 99_000,
    });
  });

  it("say why the graphics card was lost, in the library's own words", async () => {
    const s = scripted({});
    const { notes, ended } = run(s);
    await tick();
    s.log("initialized 60000 Gaussians");
    s.log("GPU device lost (unknown): out of memory");
    s.emit({ kind: "device-lost" });
    expect((await ended).outcome).toBe("gpu-lost");
    expect(notes.filter((n) => n.kind === "gpu-lost")).toEqual([
      { kind: "gpu-lost", reason: "GPU device lost (unknown): out of memory" },
    ]);
    // The steps it got to are part of the answer.
    expect(notes.at(-1)?.kind).toBe("trained");
  });

  // Why: a card out of memory reports it to nobody unless somebody listens,
  // and most of its memory is asked for while it is prepared. Only the
  // first report is told: the rest follow from it, by the thousand.
  it("say the graphics card's first error, from its first moment on", async () => {
    const seeded = gate();
    const s = scripted({ hold: { seed: seeded.promise } });
    const device = new EventTarget();
    const fail = (error: unknown): void => {
      device.dispatchEvent(
        Object.assign(new Event("uncapturederror"), { error }),
      );
    };
    const { notes, ended, clock } = run(s);
    await tick();
    model(s, { device });
    s.log("GPU: arm valhall");
    class GPUOutOfMemoryError extends Error {}
    fail(new GPUOutOfMemoryError("buffer\n  too large"));
    fail(new Error("a second one"));
    const errors = () => notes.filter((n) => n.kind === "gpu-error");
    expect(errors()).toEqual([
      { kind: "gpu-error", reason: "GPUOutOfMemoryError: buffer too large" },
    ]);
    seeded.open();
    await tick();
    clock.fire(); // it trained on, to the deadline
    expect((await ended).outcome).toBe("deadline");
    expect(errors()).toHaveLength(1);
  });

  // Why: too little graphics memory is the likeliest end on a phone, and no
  // limit the browser gives predicts it. Every way the card or the library
  // says so must be told apart from any other failure.
  it("mark a run whose graphics memory ran out, however it was said", async () => {
    class GPUOutOfMemoryError extends Error {}
    const byCard = scripted({
      loadError: new Error("Buffer is invalid"),
    });
    const device = new EventTarget();
    model(byCard, { device });
    byCard.session.useKnownCameras = () => {};
    const load = byCard.session.load;
    byCard.session.load = async (files) => {
      byCard.log("GPU: arm valhall");
      for (const error of [new Error("first"), new GPUOutOfMemoryError("x")])
        device.dispatchEvent(
          Object.assign(new Event("uncapturederror"), { error }),
        );
      return load(files);
    };
    expect(await run(byCard).ended).toMatchObject({
      outcome: "failed",
      memoryRanOut: true,
    });

    for (const said of [
      "Out of memory",
      "VK_ERROR_OUT_OF_DEVICE_MEMORY",
      "E_OUTOFMEMORY",
    ]) {
      const thrown = scripted({ loadError: new Error(said) });
      expect(await run(thrown).ended).toMatchObject({ memoryRanOut: true });
    }

    const lost = scripted({});
    const r = run(lost);
    await tick();
    lost.log("GPU device lost (unknown): out of memory");
    lost.emit({ kind: "device-lost" });
    expect(await r.ended).toMatchObject({
      outcome: "gpu-lost",
      memoryRanOut: true,
    });

    const other = scripted({ loadError: new Error("no memory of that photo") });
    expect(await run(other).ended).not.toHaveProperty("memoryRanOut");
  });

  it("say nothing of an error after the run", async () => {
    const s = scripted({
      onStart: (emit) => queueMicrotask(() => emit({ kind: "train-complete" })),
    });
    const device = new EventTarget();
    model(s, { device });
    const { notes, ended } = run(s);
    await ended;
    device.dispatchEvent(new Event("uncapturederror"));
    expect(notes.map((n) => n.kind)).toEqual(["prepared", "trained"]);
  });

  it("say an unknown size or count as unknown", async () => {
    const s = scripted({
      onStart: (emit) => queueMicrotask(() => emit({ kind: "train-complete" })),
    });
    const { notes, ended } = run(s);
    await ended;
    expect(notes[0]).toMatchObject({ kind: "prepared", photo: null });
    expect(notes[1]).toMatchObject({ kind: "trained", splats: null });
  });
});
