import type { DepthSample } from "gps-plus-slam-app-framework/state";
import { describe, expect, it } from "vitest";

import {
  loadSplatJs,
  type SplatJsModule,
  type SplatSessionLike,
} from "./splat-js.js";
import type { WindowJob, WindowPhoto } from "./splat-inputs.js";
import type { RunNote } from "./trainer-adapter.js";
import type { RunResult } from "./window-run.js";
import {
  bentColour,
  colourSampler,
  serveTrainer,
  trainInWorker,
  type FromWorker,
  type DecodedPhoto,
  type WorkerTrainDeps,
} from "./worker-train.js";

const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1.0002, -1, 0, 0, -0.02, 0];

/** A 4 x 2 photo, every pixel the given colour. */
function solid(rgb: [number, number, number], w = 4, h = 2): DecodedPhoto {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...rgb, 255], i * 4);
  return { width: w, height: h, data };
}

function photo(name: string, over: Partial<WindowPhoto> = {}): WindowPhoto {
  return {
    name,
    entry: `rec/${name}`,
    train: true,
    camera: {
      image: name,
      R_w2c_rowmajor: [1, 0, 0, 0, -1, 0, 0, 0, -1],
      t_w2c: [0, 0, 0],
      fx: 48,
      fy: 48,
      cx: 48,
      cy: 48,
      width: 96,
      height: 96,
    },
    pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    depth: [],
    shell: false,
    ...over,
  };
}

const depth: DepthSample = {
  timestamp: 0,
  cameraPos: [0, 0, 0],
  cameraRot: [0, 0, 0, 1],
  points: [
    { screenX: 0.5, screenY: 0.5, depthM: 2.01 },
    { screenX: 0.5, screenY: 0.5, depthM: 2.03 },
  ],
  projectionMatrix: P as unknown as NonNullable<
    DepthSample["projectionMatrix"]
  >,
};

function job(photos: WindowPhoto[]): WindowJob {
  return {
    photos,
    evalFrames: [],
    maxIters: 4000,
    deadlineMs: 1000,
    keepM: 32,
    trainPositions: [[0, 0, 0]],
    seedVoxelM: 0.05,
    shellVoxelM: 1,
    shellDistanceM: 40,
    shellGridPx: 48,
    etaMinIterations: 200,
    prepareCapMs: 300_000,
  };
}

/** A Splat.js that records the seeds it got and finishes at once. */
function finishing(): { mod: SplatJsModule; seeds: unknown[][] } {
  const seeds: unknown[][] = [];
  const handlers: ((e: { kind: string }) => void)[] = [];
  const session = {
    on: (type: string, fn: (e: { kind: string }) => void) => {
      if (type === "event") handlers.push(fn);
    },
    load: () => Promise.resolve(),
    useKnownCameras: (_c: unknown, o: { points: unknown[] }) =>
      seeds.push(o.points),
    seed: () => Promise.resolve(),
    start: () =>
      queueMicrotask(() =>
        handlers.forEach((h) => h({ kind: "train-complete" })),
      ),
    pause: () => {},
    evalFramePsnr: () => Promise.resolve(30),
    evalTestPsnr: () => Promise.resolve(null),
    exportPlyBlob: () =>
      Promise.resolve(
        new Blob([
          "ply\nformat binary_little_endian 1.0\nelement vertex 0\nproperty float x\nproperty float y\nproperty float z\nproperty float opacity\nend_header\n",
        ]),
      ),
    dispose: () => {},
    trainer: { iter: 0, camMeta: [{}] },
  } as unknown as SplatSessionLike;
  return {
    mod: {
      createSession: () => session,
      parseCameras: (j) => j.cameras,
      TRAIN_MAX_DIM: 1600,
    },
    seeds,
  };
}

const clock = {
  now: () => 0,
  setTimeout: () => 0,
  clearTimeout: () => {},
};

function deps(over: Partial<WorkerTrainDeps> = {}): WorkerTrainDeps & {
  decoded: number;
} {
  const d = {
    decoded: 0,
    load: () => Promise.resolve(finishing().mod),
    decode: () => {
      d.decoded++;
      return Promise.resolve(solid([255, 0, 0], 96, 96));
    },
    clock,
    ...over,
  };
  return d;
}

const live = (): AbortSignal => new AbortController().signal;

describe("colourSampler", () => {
  // Why: the photo may decode at another size than the camera's; a pixel
  // of the camera must read the matching pixel of the photo, and a pixel
  // off the photo reads nothing.
  it("scales camera pixels to the decoded photo", () => {
    const img = solid([0, 0, 0], 4, 2);
    img.data.set([255, 51, 0, 255], (1 * 4 + 3) * 4);
    const at = colourSampler(img, 8, 4);
    expect(at(7.5, 3.5)).toEqual([1, 0.2, 0]);
    expect(at(0, 0)).toEqual([0, 0, 0]);
    expect(at(8, 0)).toBeNull();
    expect(at(-1, 0)).toBeNull();
  });
});

describe("trainInWorker", () => {
  // Why: a library that is not the pinned one must end the window as
  // failed with its sentence, before any photo is decoded; the same
  // library would be refused on a second try, so none is offered.
  it("ends as failed when the library is refused", async () => {
    const d = deps({
      load: () => loadSplatJs(() => Promise.resolve({ createSession() {} })),
    });
    const r = await trainInWorker(
      { type: "train", job: job([photo("a.jpg")]), photos: [new Blob()] },
      () => {},
      live(),
      d,
    );
    expect(r).toMatchObject({ outcome: "failed", ply: null });
    expect(r.detail).toMatch(/not the version/);
    expect(r.retryHelps).toBe(false);
    expect(d.decoded).toBe(0);
  });

  // Why: a download that failed (a moment without network) was marked as
  // one training again cannot fix, so the stretch lost its "Train again"
  // although the next worker would load the library fine.
  it("leaves a retry on offer when the library could not be downloaded", async () => {
    const d = deps({
      load: () =>
        loadSplatJs(() =>
          Promise.reject(
            new TypeError("Failed to fetch dynamically imported module"),
          ),
        ),
    });
    const r = await trainInWorker(
      { type: "train", job: job([photo("a.jpg")]), photos: [new Blob()] },
      () => {},
      live(),
      d,
    );
    expect(r).toMatchObject({ outcome: "failed", ply: null });
    expect(r.detail).toMatch(/could not be loaded .*Failed to fetch/);
    expect(r.retryHelps).toBeUndefined();
    expect(d.decoded).toBe(0);
  });

  // Why: nothing bounded the library's download: a request the network
  // never answered left the print on "Loading the trainer" for ever. The
  // download has the preparation's cap and ends in words, with a retry
  // still on offer.
  it("ends as failed in words when the library does not arrive in time", async () => {
    let fire = (): void => {};
    let wanted = 0;
    let cleared: unknown = null;
    const d = deps({
      load: () => new Promise<never>(() => {}),
      clock: {
        now: () => 0,
        setTimeout: (fn, ms) => {
          fire = fn;
          wanted = ms;
          return 7;
        },
        clearTimeout: (id) => (cleared = id),
      },
    });
    const run = trainInWorker(
      { type: "train", job: job([photo("a.jpg")]), photos: [new Blob()] },
      () => {},
      live(),
      d,
    );
    await Promise.resolve();
    expect(wanted).toBe(300_000);
    fire();
    const r = await run;
    expect(r).toMatchObject({ outcome: "failed", ply: null });
    expect(r.detail).toMatch(/did not arrive within 5 min/);
    expect(r.retryHelps).toBeUndefined();
    expect(cleared).toBe(7);
    expect(d.decoded).toBe(0);
  });

  // Why: the library's download and preparing the graphics card are one
  // wait for the creator; a library that took most of the cap must not
  // win the preparation a fresh cap of its own. The run hears when the
  // wait began, so the stretch fails at most prepareCapMs after it.
  it("hands the run the moment its preparation began", async () => {
    let t = 1_000;
    const fin = finishing();
    const seen: unknown[] = [];
    const mod: SplatJsModule = {
      ...fin.mod,
      createSession: (o) => {
        seen.push(t);
        return fin.mod.createSession(o);
      },
    };
    const timers: { ms: number; at: number }[] = [];
    const d = deps({
      // The download takes 200 s of the 300 s cap.
      load: () =>
        Promise.resolve().then(() => {
          t = 201_000;
          return mod;
        }),
      clock: {
        now: () => t,
        setTimeout: (_fn, ms) => {
          timers.push({ ms, at: t });
          return timers.length;
        },
        clearTimeout: () => {},
      },
    });
    await trainInWorker(
      { type: "train", job: job([photo("a.jpg")]), photos: [new Blob()] },
      () => {},
      live(),
      d,
    );
    expect(seen).toEqual([201_000]);
    // The library's cap, set at the start, then the preparation's: due
    // at the same moment, 300 s after the start.
    expect(timers.slice(0, 2).map((x) => x.at + x.ms)).toEqual([
      301_000, 301_000,
    ]);
  });

  // Why: only photos that seed are decoded (decoding is the worker's
  // cost); depth readings in one 5 cm cube become one seed, and a shell
  // photo adds its grid of shell points.
  it("decodes only seeding photos and thins their seeds", async () => {
    const fin = finishing();
    const d = deps({ load: () => Promise.resolve(fin.mod) });
    const r = await trainInWorker(
      {
        type: "train",
        job: job([
          photo("a.jpg", { depth: [depth] }),
          photo("b.jpg"),
          photo("c.jpg", { shell: true }),
        ]),
        photos: [new Blob(), new Blob(), new Blob()],
      },
      () => {},
      live(),
      d,
    );
    expect(r.outcome).toBe("finished");
    expect(d.decoded).toBe(2);
    // 1 depth seed plus a 2 x 2 shell grid, each shell point in its own
    // 1 m cube at 40 m.
    expect(fin.seeds[0]).toHaveLength(1 + 4);
  });

  // Why: a photo the browser cannot decode must fail the window in words.
  it("ends as failed when a photo cannot be decoded", async () => {
    const d = deps({ decode: () => Promise.reject(new Error("bad JPEG")) });
    const r = await trainInWorker(
      {
        type: "train",
        job: job([photo("a.jpg", { shell: true })]),
        photos: [new Blob()],
      },
      () => {},
      live(),
      d,
    );
    expect(r).toMatchObject({
      outcome: "failed",
      detail: "A photo could not be read (bad JPEG).",
      retryHelps: false,
    });
  });

  // Why: a phone short of memory fails here with a photo that is fine;
  // another try after closing apps can work, unlike with a broken photo.
  it.each([
    new RangeError("Array buffer allocation failed"),
    // Chrome's words when it finds no memory for the decoded picture.
    new DOMException(
      "The ImageBitmap could not be allocated.",
      "InvalidStateError",
    ),
  ])(
    "names memory that ran out while a photo was decoded, and allows another try (%s)",
    async (e) => {
      const r = await trainInWorker(
        {
          type: "train",
          job: job([photo("a.jpg", { shell: true })]),
          photos: [new Blob()],
        },
        () => {},
        live(),
        deps({
          decode: () => Promise.reject(e),
        }),
      );
      expect(r).toMatchObject({ outcome: "failed", memoryRanOut: true });
      expect(r.retryHelps).toBeUndefined();
    },
  );

  // Why: the page's photo list and the job must match one to one, or a
  // camera trains on another camera's photo.
  it("refuses photos that do not match the job", async () => {
    const r = await trainInWorker(
      { type: "train", job: job([photo("a.jpg")]), photos: [] },
      () => {},
      live(),
      deps(),
    );
    expect(r.outcome).toBe("failed");
  });

  // Why: a cancel while the seeds are built must stop before training.
  it("ends as cancelled when aborted while seeding", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const r = await trainInWorker(
      {
        type: "train",
        job: job([photo("a.jpg", { shell: true })]),
        photos: [new Blob()],
      },
      () => {},
      ctrl.signal,
      deps(),
    );
    expect(r.outcome).toBe("cancelled");
  });

  // Why: loading the library is the first wait of a stretch; the page
  // says so before the library has arrived, and says nothing more when
  // it never does.
  it("says it is loading the trainer before the library is there", async () => {
    const stages: string[] = [];
    let release!: () => void;
    const loaded = new Promise<void>((r) => (release = r));
    const fin = finishing();
    const run = trainInWorker(
      { type: "train", job: job([photo("a.jpg")]), photos: [new Blob()] },
      (p) => stages.push(p.stage),
      live(),
      deps({ load: () => loaded.then(() => fin.mod) }),
    );
    await Promise.resolve();
    expect(stages).toEqual(["loading"]);
    release();
    const r = await run;
    expect(r.outcome).toBe("finished");
    expect(stages.slice(0, 2)).toEqual(["loading", "preparing"]);
  });

  // Why: the worker hands its look-taker to the run; without it the run
  // still trains (the unit-tested path), with it the looks reach the page.
  it("passes its preview to the run", async () => {
    const posted: unknown[] = [];
    const r = await trainInWorker(
      { type: "train", job: job([photo("a.jpg")]), photos: [new Blob()] },
      () => {},
      live(),
      deps({
        preview: {
          everyMs: 15_000,
          take: () => "a look",
          post: (p) => posted.push(p),
        },
      }),
    );
    expect(r.outcome).toBe("finished");
    // The last look, taken once the stretch is scored.
    expect(posted).toEqual(["a look"]);
  });
});

describe("serveTrainer", () => {
  const msg = {
    type: "train" as const,
    job: job([photo("a.jpg")]),
    photos: [new Blob()],
  };

  // Why: the worker posted its result only when the training promise
  // resolved; a rejection posted nothing, so the stretch hung with no
  // progress and no failure. A rejection now ends as a failed result
  // that says why.
  it("posts a failed result with the reason when training rejects", async () => {
    const posted: FromWorker[] = [];
    const serve = serveTrainer(
      (m) => posted.push(m),
      deps(),
      () => Promise.reject(new Error("out of memory")),
    );
    serve(msg);
    await new Promise((r) => setTimeout(r, 0));
    expect(posted).toEqual([
      {
        type: "result",
        result: expect.objectContaining({
          outcome: "failed",
          ply: null,
          detail: "The trainer stopped unexpectedly (out of memory).",
        }) as RunResult,
      },
    ]);
  });

  // Why: memory that ran out past the trainer's own handling was told as an
  // unexplained stop, so the page did not say what helps against it. Any
  // other error must not claim it.
  it.each([
    ["Array buffer allocation failed", true],
    ["the library threw", undefined],
  ])(
    "says whether memory ran out when training rejects: %s",
    async (why, ranOut) => {
      const posted: FromWorker[] = [];
      serveTrainer(
        (m) => posted.push(m),
        deps(),
        () => Promise.reject(new Error(why)),
      )(msg);
      await new Promise((r) => setTimeout(r, 0));
      const last = posted.at(-1);
      expect(last?.type === "result" && last.result.memoryRanOut).toBe(ranOut);
    },
  );

  // Why: one window per worker; a second message must not start a
  // second training on the same graphics device.
  it("trains one window and passes its progress and result on", async () => {
    const posted: FromWorker[] = [];
    let runs = 0;
    const serve = serveTrainer(
      (m) => posted.push(m),
      deps(),
      (_m, onProgress) => {
        runs++;
        onProgress({
          stage: "training",
          fraction: 0.5,
          secondsLeft: null,
          previewEveryS: null,
        });
        return Promise.resolve({
          outcome: "finished",
          metrics: null,
          trainingS: 1,
          ply: null,
        });
      },
    );
    serve(msg);
    serve(msg);
    await new Promise((r) => setTimeout(r, 0));
    expect(runs).toBe(1);
    expect(posted.map((m) => m.type)).toEqual(["progress", "result"]);
  });
});

describe("the splat limit", () => {
  // Why: a limit that stopped at the job would train a phone at the
  // library's own limit; seeds past it would cost the background shell.
  it("reaches the library, and thins the seeds to fit under it", async () => {
    const lib = finishing();
    const opts: unknown[] = [];
    const lowMem: unknown[] = [];
    const create = lib.mod.createSession;
    const mod: SplatJsModule = {
      ...lib.mod,
      createSession: (o) => {
        opts.push(o.trainer);
        lowMem.push(o.lowMem);
        return create(o);
      },
    };
    const shell = job([photo("a.jpg", { shell: true })]);
    const run = (j: WindowJob) =>
      trainInWorker(
        { type: "train", job: j, photos: [new Blob()] },
        () => {},
        live(),
        deps({ load: () => Promise.resolve(mod) }),
      );
    await run(shell);
    await run({ ...shell, maxSplats: 6, lowMem: true });
    expect(lowMem).toEqual([undefined, true]);
    expect(opts).toEqual([
      { camOpt: false, expComp: false },
      { camOpt: false, expComp: false, maxSplats: 6 },
    ]);
    expect(lib.seeds[0]).toHaveLength(4);
    expect(lib.seeds[1]).toHaveLength(2);
  });
});

describe("the worker's notes for the log", () => {
  // Why: loading the library is a download on a phone and seeding decodes
  // photos on its processor; one time for both would hide which is slow.
  it("time the library and the seeds apart, and count the seeds", async () => {
    let t = 0;
    const notes: RunNote[] = [];
    await trainInWorker(
      {
        type: "train",
        job: job([photo("a.jpg", { shell: true })]),
        photos: [new Blob()],
      },
      () => {},
      live(),
      deps({
        clock: { ...clock, now: () => t },
        load: () => {
          t = 3000;
          return Promise.resolve(finishing().mod);
        },
        decode: () => {
          t = 5000;
          return Promise.resolve(solid([255, 0, 0], 96, 96));
        },
        note: (n) => notes.push(n),
      }),
    );
    expect(notes.slice(0, 2)).toEqual([
      { kind: "library", seconds: 3 },
      { kind: "seeds", seconds: 2, count: 4 },
    ]);
    // The run's own notes take the same way.
    expect(notes.map((n) => n.kind)).toContain("prepared");
  });

  it("reach the page as messages", async () => {
    const posted: FromWorker[] = [];
    serveTrainer(
      (m) => posted.push(m),
      deps(),
    )({
      type: "train",
      job: job([photo("a.jpg")]),
      photos: [new Blob()],
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(posted).toContainEqual({
      type: "note",
      note: { kind: "library", seconds: 0 },
    });
  });
});

/**
 * Why these tests matter: corrected positions and photos still bent by the
 * lens fit each other worse than the recorded ones do, and nothing would show
 * it. Either both change or neither.
 */
describe("trainInWorker on corrected positions", () => {
  const SIZE = 96;
  /** A photo as the library holds it, all one grey. */
  const loaded = (name: string) => ({
    name,
    tw: SIZE,
    th: SIZE,
    rgb: new Float32Array(SIZE * SIZE * 3).fill(0.5) as unknown,
    gray: null,
  });
  const recorded = job([photo("a.jpg"), photo("b.jpg"), photo("c.jpg")]);
  /** Moved by a metre, without the photo that found no place of its own. */
  const moved = (p: WindowPhoto): WindowPhoto => ({
    ...p,
    camera: { ...p.camera, t_w2c: [1, 0, 0] },
  });
  const corrected: WindowJob = {
    ...recorded,
    photos: [moved(photo("a.jpg", { depth: [depth] })), moved(photo("c.jpg"))],
  };

  function library(frames: (name: string) => unknown) {
    const log: string[] = [];
    const cameras: unknown[] = [];
    const held: { rgb: unknown }[][] = [];
    const mod: SplatJsModule = {
      ...finishing().mod,
      createSession: () => {
        const s = finishing().mod.createSession({} as never);
        const session = {
          ...s,
          load: (files: { name: string }[]) => {
            log.push(`load ${files.map((f) => f.name).join(" ")}`);
            session.frames = files.map((f) => frames(f.name)) as never;
            held.push(session.frames);
            return Promise.resolve();
          },
          useKnownCameras: (c: unknown) => {
            log.push("cameras");
            cameras.push(c);
          },
          dispose: () => log.push("disposed"),
        } as unknown as SplatSessionLike & { frames: never };
        return session;
      },
    };
    return { mod, log, cameras, held };
  }

  async function run(lib: ReturnType<typeof library>) {
    const notes: RunNote[] = [];
    const r = await trainInWorker(
      {
        type: "train",
        job: recorded,
        photos: [new Blob(["a"]), new Blob(["b"]), new Blob(["c"])],
        corrected: { job: corrected, bend: { k: 0.3, k2: 0 } },
      },
      () => {},
      live(),
      deps({
        load: () => Promise.resolve(lib.mod),
        note: (n) => notes.push(n),
      }),
    );
    return { r, notes };
  }

  it("frees the library's photos before their cameras are set", async () => {
    const lib = library(loaded);
    const { r, notes } = await run(lib);
    expect(r.outcome).toBe("finished");
    expect(lib.log).toEqual(["load a.jpg c.jpg", "cameras", "disposed"]);
    expect(lib.cameras[0]).toMatchObject([
      { image: "a.jpg", t_w2c: [1, 0, 0] },
      { image: "c.jpg", t_w2c: [1, 0, 0] },
    ]);
    for (const f of lib.held[0] ?? []) {
      const rgb = f.rgb as Float32Array;
      // The corner lies outside the bent photo, the middle does not.
      expect(rgb[0]).toBe(-1);
      expect(rgb[(48 * SIZE + 48) * 3]).toBeCloseTo(0.5);
    }
    expect(notes.map((n) => n.kind)).not.toContain("positions-dropped");
  });

  it("trains the recorded job from the start when the photos cannot be freed", async () => {
    const lib = library((name) => ({ name, pixels: null }));
    const { r, notes } = await run(lib);
    expect(r.outcome).toBe("finished");
    expect(lib.log).toEqual([
      "load a.jpg c.jpg",
      "disposed",
      "load a.jpg b.jpg c.jpg",
      "cameras",
      "disposed",
    ]);
    expect(lib.cameras).toEqual([recorded.photos.map((p) => p.camera)]);
    expect(notes).toContainEqual({
      kind: "positions-dropped",
      reason: "the trainer library keeps its photos in another form",
    });
  });
});

describe("bentColour", () => {
  // Why: the shell's points take their colour from the photo as it was taken,
  // where the bend moved it.
  it("reads a straight place where the lens put it in the photo", () => {
    const K = { fx: 100, fy: 100, cx: 50, cy: 50 };
    const seen: number[][] = [];
    const at = bentColour(
      (u, v) => {
        seen.push([u, v]);
        return [1, 0, 0];
      },
      K,
      { k: 0.4, k2: 0 },
    );
    expect(at(100, 50)).toEqual([1, 0, 0]);
    expect(seen[0]?.[0]).toBeCloseTo(105);
    expect(seen[0]?.[1]).toBeCloseTo(50);
  });
});
