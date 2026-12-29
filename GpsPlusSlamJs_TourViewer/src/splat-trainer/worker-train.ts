/**
 * The trainer worker's work for one window, apart from the worker's own
 * message plumbing: say it is loading, load Splat.js, decode the photos
 * that seed, build and thin the seeds, and run the window, with the
 * worker's look-taker when it has one. What touches the browser (the
 * import, the photo decoder, the clock) comes in, so the whole path is
 * testable without a worker or a graphics card.
 *
 * @see worker-train.ts.md
 */

import {
  bentPosition,
  freeFrames,
  type LensBend,
  type Pinhole,
} from "./camera-lens.js";
import {
  type SeedPoint,
  SplatJsMismatchError,
  type SplatJsModule,
} from "./splat-js.js";
import {
  depthSeeds,
  seedsWithin,
  shellSeeds,
  voxelThin,
  type ColourAt,
  type WindowJob,
  type WindowPhoto,
} from "./splat-inputs.js";
import { saysMemoryRanOut, type RunNote } from "./trainer-adapter.js";
import {
  durationWords,
  runWindow,
  type RunClock,
  type RunPreview,
  type RunProgress,
  type RunResult,
} from "./window-run.js";

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/** A decoded photo: RGBA bytes, row by row. */
export interface DecodedPhoto {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** What the page sends the worker for one window. */
export interface TrainMessage {
  readonly type: "train";
  readonly job: WindowJob;
  /** One photo per `job.photos` entry, in the same order. */
  readonly photos: readonly Blob[];
  /** The same stretch on corrected positions, trained in place of `job`: its
   *  photos are some of `job`'s, by name, and belong to a lens with this
   *  bend. Absent, `job` is trained as it is. */
  readonly corrected?: { readonly job: WindowJob; readonly bend: LensBend };
}

/** The page stops a window by ending its worker, so "train" is all it sends. */
export type ToWorker = TrainMessage;

export type FromWorker =
  | { readonly type: "progress"; readonly progress: RunProgress }
  | { readonly type: "preview"; readonly picture: ImageBitmap }
  | { readonly type: "note"; readonly note: RunNote }
  | { readonly type: "result"; readonly result: RunResult };

export interface WorkerTrainDeps<P = unknown> {
  readonly load: () => Promise<SplatJsModule>;
  readonly decode: (photo: Blob) => Promise<DecodedPhoto>;
  readonly clock: RunClock;
  /** Draws and hands on looks at the model while it trains; none without. */
  readonly preview?: RunPreview<P>;
  /** Told what the run did, for its log. */
  readonly note?: (note: RunNote) => void;
}

/**
 * The colour of `photo` at pixel (u, v) of a `width` x `height` camera:
 * the photo may be decoded at another size, so (u, v) is scaled to it.
 * Null off the photo.
 */
export function colourSampler(
  photo: DecodedPhoto,
  width: number,
  height: number,
): ColourAt {
  const sx = photo.width / width;
  const sy = photo.height / height;
  return (u, v) => {
    const x = Math.floor(u * sx);
    const y = Math.floor(v * sy);
    if (!(x >= 0 && y >= 0 && x < photo.width && y < photo.height)) {
      return null;
    }
    const i = (y * photo.width + x) * 4;
    return [
      (photo.data[i] ?? 0) / 255,
      (photo.data[i + 1] ?? 0) / 255,
      (photo.data[i + 2] ?? 0) / 255,
    ];
  };
}

/** `colour`, of a photo as it was taken, asked at places of the straight view
 *  its lens `K` would have shown without the bend. */
export const bentColour =
  (colour: ColourAt, K: Pinhole, bend: LensBend): ColourAt =>
  (u, v) =>
    colour(...bentPosition(K, bend, u, v));

/**
 * The start points one photo gives: its depth readings, and the far shell when
 * it grows one. `colour` is the photo as it was taken; with a `bend` the
 * camera is for the photo freed from it.
 */
export function photoSeeds(
  p: WindowPhoto,
  job: Pick<WindowJob, "shellDistanceM" | "shellGridPx">,
  colour: ColourAt,
  bend?: LensBend,
): { readonly depth: SeedPoint[]; readonly shell: SeedPoint[] } {
  const { width, height } = p.camera;
  return {
    depth: depthSeeds(p.depth, width, height, colour),
    shell: p.shell
      ? shellSeeds(
          p.pose,
          p.camera,
          width,
          height,
          { distanceM: job.shellDistanceM, gridPx: job.shellGridPx },
          bend === undefined ? colour : bentColour(colour, p.camera, bend),
        )
      : [],
  };
}

/** Thrown when the library's download outlasts its cap. */
class LoadTimeout extends Error {}

/**
 * Trains the window of `msg`. Never rejects: a library that will not load
 * (or does not arrive within the job's `prepareCapMs`, which also bounds
 * the preparation after it: one cap from the call on) or a photo that
 * will not decode ends as `failed` with the reason in `detail`; an abort
 * before training ends as `cancelled`.
 */
export async function trainInWorker<P = unknown>(
  msg: TrainMessage,
  onProgress: (p: RunProgress) => void,
  signal: AbortSignal,
  deps: WorkerTrainDeps<P>,
): Promise<RunResult> {
  const t0 = deps.clock.now();
  const early = (
    outcome: "failed" | "cancelled",
    detail?: string,
    retryHelps?: false,
  ): RunResult => ({
    outcome,
    metrics: null,
    trainingS: Math.max(0, (deps.clock.now() - t0) / 1000),
    ply: null,
    ...(detail === undefined ? {} : { detail }),
    ...(retryHelps === false ? { retryHelps } : {}),
  });
  const recorded = msg.job;
  if (msg.photos.length !== recorded.photos.length) {
    return early("failed", "The photos do not match the window's list.");
  }
  onProgress({
    stage: "loading",
    fraction: 0,
    secondsLeft: null,
    previewEveryS: null,
  });
  let mod: SplatJsModule;
  let cap: unknown = null;
  try {
    mod = await Promise.race([
      deps.load(),
      new Promise<never>((_, reject) => {
        cap = deps.clock.setTimeout(
          () => reject(new LoadTimeout()),
          recorded.prepareCapMs,
        );
      }),
    ]);
  } catch (err) {
    if (err instanceof LoadTimeout) {
      return early(
        "failed",
        `The splat trainer library did not arrive within ${durationWords(recorded.prepareCapMs)}.`,
      );
    }
    // A library that is not the pinned one is refused on a second try
    // too; a download that failed may well succeed then.
    return early(
      "failed",
      errorText(err),
      err instanceof SplatJsMismatchError ? false : undefined,
    );
  } finally {
    if (cap !== null) deps.clock.clearTimeout(cap);
  }
  deps.note?.({ kind: "library", seconds: (deps.clock.now() - t0) / 1000 });
  const { corrected } = msg;
  if (corrected !== undefined) {
    const blobs = new Map(
      recorded.photos.map((p, i) => [p.name, msg.photos[i]]),
    );
    let bentBecause: string | null = null;
    const result = await trainJob(
      corrected.job,
      corrected.job.photos.map((p) => blobs.get(p.name)),
      t0,
      corrected.bend,
      (why) => (bentBecause = why),
    );
    if (bentBecause === null) return result;
    // Corrected positions with bent photos fit worse than recorded ones do.
    deps.note?.({ kind: "positions-dropped", reason: bentBecause });
    return trainJob(recorded, msg.photos, deps.clock.now());
  }
  return trainJob(recorded, msg.photos, t0);

  /** Seeds and trains `job`, its preparation capped from `startedAt` on. With
   *  a `bend` the library's photos are freed from it first; where they cannot
   *  be, `stayBent` hears why and the result is not to be used. */
  async function trainJob(
    job: WindowJob,
    photos: readonly (Blob | undefined)[],
    startedAt: number,
    bend?: LensBend,
    stayBent: (why: string) => void = () => {},
  ): Promise<RunResult> {
    const seedsFrom = deps.clock.now();
    const depthPts = [];
    const shellPts = [];
    try {
      for (const [i, p] of job.photos.entries()) {
        if (signal.aborted) return early("cancelled");
        if (p.depth.length === 0 && !p.shell) continue;
        const blob = photos[i];
        if (blob === undefined) continue;
        const colour = colourSampler(
          await deps.decode(blob),
          p.camera.width,
          p.camera.height,
        );
        const seen = photoSeeds(p, job, colour, bend);
        depthPts.push(...seen.depth);
        shellPts.push(...seen.shell);
      }
    } catch (err) {
      const why = errorText(err);
      const detail = `A photo could not be read (${why}).`;
      // The photo is fine then, and another try may find more memory.
      return saysMemoryRanOut(why)
        ? { ...early("failed", detail), memoryRanOut: true }
        : early("failed", detail, false);
    }
    const seeds = seedsWithin(
      [
        ...voxelThin(depthPts, job.seedVoxelM),
        ...voxelThin(shellPts, job.shellVoxelM),
      ],
      job.maxSplats,
    );
    deps.note?.({
      kind: "seeds",
      seconds: (deps.clock.now() - seedsFrom) / 1000,
      count: seeds.length,
    });
    return runWindow(
      mod,
      {
        photos: job.photos.map((p, i) => ({
          name: p.name,
          blob: photos[i] ?? new Blob(),
        })),
        cameras: job.photos.map((p) => p.camera),
        seeds,
        evalFrames: job.evalFrames,
        maxIters: job.maxIters,
        deadlineMs: job.deadlineMs,
        keepM: job.keepM,
        trainPositions: job.trainPositions,
        etaMinIterations: job.etaMinIterations,
        prepareCapMs: job.prepareCapMs,
        // The library's download and the preparation share one cap.
        prepareStartedAt: startedAt,
        ...(job.photoBudgetBytes === undefined
          ? {}
          : { photoBudgetBytes: job.photoBudgetBytes }),
        ...(job.maxSplats === undefined ? {} : { maxSplats: job.maxSplats }),
        ...(job.lowMem === true ? { lowMem: true as const } : {}),
        ...(bend === undefined
          ? {}
          : {
              onLoaded: (session) => {
                const cameras = job.photos.map((p) => p.camera);
                const why = freeFrames(session.frames, cameras, bend);
                if (why === null) return;
                stayBent(why);
                throw new Error(why);
              },
            }),
      },
      onProgress,
      signal,
      deps.clock,
      deps.preview,
      deps.note,
    );
  }
}

/**
 * The worker's message handler: trains the window of the first "train"
 * message (one window per worker; the page spawns a fresh one for each)
 * and posts its progress, notes and result through `post`. A training that
 * rejects (the library throwing past its own handling) still posts a
 * failed result with the reason, so the page never waits for ever.
 */
export function serveTrainer<P = unknown>(
  post: (message: FromWorker) => void,
  deps: WorkerTrainDeps<P>,
  train: typeof trainInWorker<P> = trainInWorker,
): (msg: ToWorker) => void {
  let started = false;
  return (msg) => {
    if (started) return;
    started = true;
    void train(
      msg,
      (progress) => post({ type: "progress", progress }),
      new AbortController().signal,
      { ...deps, note: (note) => post({ type: "note", note }) },
    ).then(
      (result) => post({ type: "result", result }),
      (err: unknown) => {
        const why = errorText(err);
        post({
          type: "result",
          result: {
            outcome: "failed",
            metrics: null,
            trainingS: 0,
            ply: null,
            detail: `The trainer stopped unexpectedly (${why}).`,
            ...(saysMemoryRanOut(why) ? { memoryRanOut: true as const } : {}),
          },
        });
      },
    );
  };
}
