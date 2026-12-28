/**
 * Trains one window with Splat.js: a session on known cameras and given
 * seeds, trained until it finishes, the deadline passes, the graphics
 * device is lost or the caller aborts (and ended as failed, in words, when
 * preparing the graphics card takes longer than its cap); then scored at its training photos
 * and its held-out photos, exported, and cropped to what lies within the
 * window's reach of its training cameras. Says which stage it is in
 * (preparing, training, checking) and, given a preview, draws a look at
 * the model from one camera at the first report, every interval after it
 * and once more when it is scored. Runs wherever Splat.js runs (the
 * trainer's worker); Splat.js and the clock come in, so every ending is
 * testable with a scripted session.
 *
 * @see window-run.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";

import { cropPly, readPly } from "./ply-crop.js";
import type {
  SeedPoint,
  SplatCameraEntry,
  SplatJsModule,
  SplatSessionLike,
  SplatTrainerLike,
} from "./splat-js.js";
import { shellCrop } from "./splat-ownership.js";
import {
  saysMemoryRanOut,
  type RunNote,
  type TrainOutcome,
  type TrainStage,
  type WindowMetrics,
} from "./trainer-adapter.js";
import { liveEta } from "./training-budget.js";

/** One window's training input, photos decoded by Splat.js itself. */
export interface RunInput {
  readonly photos: readonly { readonly name: string; readonly blob: Blob }[];
  readonly cameras: readonly SplatCameraEntry[];
  readonly seeds: readonly SeedPoint[];
  /** The held-out photos' names, scored and never trained on. */
  readonly evalFrames: readonly string[];
  readonly maxIters: number;
  /** Training time allowed after the session is seeded (ms). */
  readonly deadlineMs: number;
  /** Time allowed to prepare the graphics card (upload the photos and
   *  seed the session) before the run ends as failed (ms). */
  readonly prepareCapMs: number;
  /** The clock time the preparation began, when that was before the run
   *  (the caller loaded the library first): the cap counts from it, so
   *  the whole wait stays within one `prepareCapMs`. Absent, the cap
   *  counts from the call. */
  readonly prepareStartedAt?: number;
  /** The photo memory budget (bytes) the library shrinks the photos to;
   *  absent, it keeps its own. */
  readonly photoBudgetBytes?: number;
  /** Most splats the model grows to; absent, the library decides. */
  readonly maxSplats?: number;
  /** The library lets go of its photo copies once the card has them. */
  readonly lowMem?: true;
  /** The shell crop keeps splats within this distance of a training
   *  camera (m). */
  readonly keepM: number;
  readonly trainPositions: readonly Vector3[];
  readonly etaMinIterations: number;
  /** Called once the library has loaded the photos, before it is given their
   *  cameras. A throw ends the run as failed. */
  readonly onLoaded?: (session: SplatSessionLike) => void;
}

export interface RunProgress {
  /** What the run does now; the run itself never says `loading`, its
   *  caller does while the library arrives. */
  readonly stage: TrainStage;
  /** 0 to 1. */
  readonly fraction: number;
  /** Seconds left at the measured rate, never more than the deadline
   *  leaves; null while not yet measured. */
  readonly secondsLeft: number | null;
  /** Seconds between looks while training with a preview, else null. */
  readonly previewEveryS: number | null;
}

/**
 * How the run shows the model while it trains. `take` draws it as seen
 * from training camera `ci` and returns the picture, or null when it
 * cannot; `post` hands a picture on. Both are called inside Splat.js's
 * own report, between training steps. A throw from either is ignored: a
 * look never stops a run.
 */
export interface RunPreview<P> {
  /** Time between looks (ms). */
  readonly everyMs: number;
  take(trainer: SplatTrainerLike, ci: number): P | null;
  post(picture: P): void;
}

export interface RunResult {
  readonly outcome: TrainOutcome;
  readonly metrics: WindowMetrics | null;
  /** Wall time from the call to its end, seconds. */
  readonly trainingS: number;
  /** The cropped splat file, or null without one. */
  readonly ply: Blob | null;
  /** Why a `failed` run failed, in words; absent otherwise. */
  readonly detail?: string;
  /** False when training again cannot fix the failure. */
  readonly retryHelps?: false;
  /** Something said that memory ran out; absent otherwise. */
  readonly memoryRanOut?: true;
}

export interface RunClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

type Ending = "finished" | "deadline" | "gpu-lost" | "cancelled";

/** The run's own early endings: the outcomes, plus a preparation that
 *  outlasted its cap and a training loop that ended (both end as
 *  `failed`). */
type StopReason =
  Exclude<Ending, "finished"> | "prepare-timeout" | "loop-ended";

/** Thrown inside the run when it must end before the stage finished. */
class Stop extends Error {
  constructor(readonly ending: StopReason) {
    super(`stopped: ${ending}`);
  }
}

/** Splat.js reports the training horizon by itself; it is scored on its
 *  test set this often (steps), as the measured runs did. */
const evalEvery = (maxIters: number): number =>
  Math.max(1000, Math.round(maxIters / 4));

/**
 * Trains `input` with `mod`, telling `note` what it did as it happens (the
 * photo size, the steps, the card's first error, why it was lost). Never
 * rejects: a thrown error ends as `failed` with its message in `detail`, a
 * training loop that ended with the library's line about it; an abort through `signal` ends
 * as `cancelled`; a lost device as `gpu-lost`, neither with a splat; a
 * preparation longer than `prepareCapMs` (counted from
 * `prepareStartedAt` when given) as `failed`, saying so. A
 * run that reaches its deadline is paused and scored and exported like a
 * finished one. The session is disposed on every path.
 */
export async function runWindow<P = unknown>(
  mod: SplatJsModule,
  input: RunInput,
  onProgress: (p: RunProgress) => void,
  signal: AbortSignal,
  clock: RunClock,
  preview?: RunPreview<P>,
  note: (n: RunNote) => void = () => {},
): Promise<RunResult> {
  const t0 = clock.now();
  let memoryRanOut = false;
  const hear = (said: string): void => {
    memoryRanOut ||= saysMemoryRanOut(said);
  };
  const end = (
    outcome: TrainOutcome,
    rest: Partial<Omit<RunResult, "outcome" | "trainingS">> = {},
  ): RunResult => ({
    outcome,
    metrics: rest.metrics ?? null,
    trainingS: Math.max(0, (clock.now() - t0) / 1000),
    ply: rest.ply ?? null,
    ...(rest.detail === undefined ? {} : { detail: rest.detail }),
    ...(rest.retryHelps === false ? { retryHelps: false as const } : {}),
    ...(memoryRanOut ? { memoryRanOut: true as const } : {}),
  });
  if (signal.aborted) return end("cancelled");

  let session: SplatSessionLike | null = null;
  let timer: unknown = null;
  // Resolves once with the first reason to stop early (abort, lost
  // device, a preparation past its cap, an ended training loop).
  let stopNow: (e: StopReason) => void = () => {};
  const stopped = new Promise<StopReason>((resolve) => (stopNow = resolve));
  const onAbort = (): void => stopNow("cancelled");
  signal.addEventListener("abort", onAbort, { once: true });
  const guard = async <T>(p: Promise<T>): Promise<T> => {
    const r = await Promise.race([
      p.then((v) => ({ v })),
      stopped.then((e) => ({ e })),
    ]);
    if ("e" in r) throw new Stop(r.e);
    return r.v;
  };
  // The library's line about its ended training loop, and the wait for the
  // lost device that may explain it.
  let loopLine: string | null = null;
  let loopTimer: unknown = null;
  const unwatch = new AbortController();
  let fraction = 0;
  // Set while it trains; the steps are noted once when that ends.
  let trainingFrom: number | null = null;
  const noteTrained = (): void => {
    if (trainingFrom === null || session === null) return;
    const from = trainingFrom;
    trainingFrom = null;
    note({
      kind: "trained",
      seconds: (clock.now() - from) / 1000,
      done: session.trainer?.iter ?? 0,
      planned: input.maxIters,
      splats: session.trainer?.n ?? null,
    });
  };
  try {
    onProgress({
      stage: "preparing",
      fraction,
      secondsLeft: null,
      previewEveryS: null,
    });
    // One timer slot: the preparation cap, then the training deadline.
    // The cap is one deadline from the preparation's start, wherever it
    // began; a wait already past it ends at the next turn.
    const prepareEndsAt = (input.prepareStartedAt ?? t0) + input.prepareCapMs;
    timer = clock.setTimeout(
      () => stopNow("prepare-timeout"),
      Math.max(0, prepareEndsAt - clock.now()),
    );
    const s = mod.createSession({
      maxIters: input.maxIters,
      holdout: -1,
      evalHoldEvery: evalEvery(input.maxIters),
      trainer: {
        camOpt: false,
        expComp: false,
        ...(input.maxSplats === undefined
          ? {}
          : { maxSplats: input.maxSplats }),
      },
      ...(input.photoBudgetBytes === undefined
        ? {}
        : { frames: { targetBudgetBytes: input.photoBudgetBytes } }),
      ...(input.lowMem === true ? { lowMem: true as const } : {}),
    });
    session = s;
    let complete: () => void = () => {};
    const completed = new Promise<"finished">(
      (resolve) => (complete = () => resolve("finished")),
    );
    s.on("event", (e) => {
      if (e.kind === "train-complete") complete();
      else if (e.kind === "device-lost") stopNow("gpu-lost");
    });
    let watched = false;
    const watch = (): void => {
      let told = false;
      watched ||= watchDevice(s, unwatch.signal, (reason) => {
        hear(reason);
        // Only the first is told: the rest follow from it, by the thousand.
        if (!told) note({ kind: "gpu-error", reason });
        told = true;
      });
    };
    s.on("log", (line) => {
      // The library names the card in its first line after it has it,
      // before the photos and the splats take their memory.
      watch();
      // The event of a lost device says nothing; the line before it does.
      if (line.startsWith(DEVICE_LOST)) {
        hear(line);
        note({ kind: "gpu-lost", reason: line });
      }
      // After the training there is nothing left for the loop to do.
      if (
        line.startsWith(LOOP_ENDED) &&
        trainingFrom !== null &&
        loopLine === null
      ) {
        hear(line);
        loopLine = line;
        loopTimer = clock.setTimeout(
          () => stopNow("loop-ended"),
          LOST_DEVICE_WAIT_MS,
        );
      }
    });
    // The rate is measured from the first report on, so shader
    // compilation and the first upload do not count against it.
    let mark: { iter: number; at: number } | null = null;
    // The first look comes with the first report.
    let nextLookAt: number | null = null;
    // Set when training starts; the time left never runs past it.
    let deadlineAt: number | null = null;
    s.on("metrics", (m) => {
      if (!Number.isFinite(m.iter)) return;
      const at = clock.now();
      note({
        kind: "steps",
        done: m.iter,
        planned: input.maxIters,
        splats: s.trainer?.n ?? null,
      });
      mark ??= { iter: m.iter, at };
      const ms = liveEta(
        {
          done: m.iter - mark.iter,
          total: input.maxIters - mark.iter,
          elapsedMs: at - mark.at,
        },
        input,
      );
      if (preview !== undefined && (nextLookAt === null || at >= nextLookAt)) {
        look(s, preview);
        nextLookAt = at + preview.everyMs;
      }
      fraction = Math.min(1, Math.max(0, m.iter / input.maxIters));
      const leftMs =
        ms === null
          ? null
          : deadlineAt === null
            ? ms
            : Math.max(0, Math.min(ms, deadlineAt - at));
      onProgress({
        stage: "training",
        fraction,
        secondsLeft: leftMs === null ? null : leftMs / 1000,
        previewEveryS: preview === undefined ? null : preview.everyMs / 1000,
      });
    });

    await guard(
      s.load(input.photos.map((p) => ({ source: p.blob, name: p.name }))),
    );
    input.onLoaded?.(s);
    s.useKnownCameras(mod.parseCameras({ cameras: input.cameras }), {
      points: [...input.seeds],
    });
    await guard(s.seed({ evalFrames: [...input.evalFrames] }));
    clock.clearTimeout(timer);
    timer = null;
    watch();
    if (input.lowMem === true) {
      // `lowMem` frees these only after a search for unknown cameras.
      for (const f of s.frames ?? []) f.gray = null;
    }

    note({
      kind: "prepared",
      seconds: (clock.now() - t0) / 1000,
      photo: photoSizeOf(s),
      splats: s.trainer?.n ?? null,
    });
    trainingFrom = clock.now();
    deadlineAt = trainingFrom + input.deadlineMs;
    const deadline = new Promise<"deadline">((resolve) => {
      timer = clock.setTimeout(() => resolve("deadline"), input.deadlineMs);
    });
    s.start();
    const ending = await guard(Promise.race([completed, deadline]));
    s.pause();
    clock.clearTimeout(timer);
    timer = null;
    clock.clearTimeout(loopTimer);
    noteTrained();
    onProgress({
      stage: "checking",
      fraction,
      secondsLeft: null,
      previewEveryS: null,
    });

    const metrics = await guard(scoreOf(s));
    if (preview !== undefined) look(s, preview);
    const raw = await guard(s.exportPlyBlob());
    const bytes = await guard(raw.arrayBuffer());
    const view = readPly(bytes);
    const keep = shellCrop(view.positions, input.trainPositions, input.keepM);
    const ply = new Blob([cropPly(bytes, keep, view)], {
      type: "application/octet-stream",
    });
    return end(ending, { metrics, ply });
  } catch (err) {
    noteTrained();
    if (err instanceof Stop) {
      return err.ending === "prepare-timeout"
        ? end("failed", {
            detail: `Preparing the graphics card took more than ${durationWords(input.prepareCapMs)}.`,
          })
        : err.ending === "loop-ended"
          ? end("failed", { detail: loopLine ?? LOOP_ENDED })
          : end(err.ending);
    }
    hear(String(err));
    return end("failed", {
      detail: err instanceof Error ? err.message : String(err),
    });
  } finally {
    signal.removeEventListener("abort", onAbort);
    unwatch.abort();
    if (timer !== null) clock.clearTimeout(timer);
    if (loopTimer !== null) clock.clearTimeout(loopTimer);
    if (session !== null) {
      try {
        session.pause();
        session.dispose();
      } catch {
        // A session on a lost device may throw on teardown; it is gone.
      }
    }
  }
}

/** How Splat.js starts its line about a lost device (`_deviceLost` in
 *  `src/session.js` at the pinned commit). */
const DEVICE_LOST = "GPU device lost";
/** How it starts its line about a training loop that threw; the loop never
 *  runs again, and no event says so (the same file). */
const LOOP_ENDED = "frame loop:";
/** A lost device can break the loop before it is announced, so the run
 *  waits this long for the announcement, which names the cause (ms).
 *  Picked, not measured. */
const LOST_DEVICE_WAIT_MS = 1000;
/** The most of a graphics card's error text that is told (characters). */
const ERROR_TEXT_MAX = 300;

/**
 * Tells `report` each error `s`'s graphics device raises that nobody
 * caught, until `signal` ends it. False while the device is not there yet.
 */
function watchDevice(
  s: SplatSessionLike,
  signal: AbortSignal,
  report: (reason: string) => void,
): boolean {
  const device = s.trainer?.device as Partial<EventTarget> | undefined;
  if (typeof device?.addEventListener !== "function") return false;
  device.addEventListener(
    "uncapturederror",
    (e) => {
      const { error } = e as Event & { readonly error?: Partial<Error> };
      const kind = error?.constructor?.name ?? "unknown error";
      const text = String(error?.message ?? "").replace(/\s+/g, " ");
      report(`${kind}: ${text}`.slice(0, ERROR_TEXT_MAX));
    },
    { signal },
  );
  return true;
}

/** The size the photos train at, or null when the model does not say. */
function photoSizeOf(
  s: SplatSessionLike,
): { readonly width: number; readonly height: number } | null {
  const meta = s.trainer?.camMeta[0] as
    { w?: unknown; h?: unknown } | undefined;
  return typeof meta?.w === "number" && typeof meta.h === "number"
    ? { width: meta.w, height: meta.h }
    : null;
}

/** A duration in words: whole minutes from a minute on, else seconds. */
export function durationWords(ms: number): string {
  return ms >= 60_000
    ? `${String(Math.round(ms / 60_000))} min`
    : `${String(Math.round(ms / 1000))} s`;
}

/** The camera a look is drawn from: the middle test camera, else the
 *  middle camera the run trains on; null without either. */
function lookCamera(s: SplatSessionLike): number | null {
  const test = s.testCams ?? [];
  if (test.length > 0) return test[test.length >> 1] ?? null;
  const trainer = s.trainer;
  if (trainer === null) return null;
  const excluded = trainer.excluded ?? new Set<number>();
  const candidates: number[] = [];
  for (let ci = 0; ci < trainer.camMeta.length; ci++) {
    if (!excluded.has(ci)) candidates.push(ci);
  }
  return candidates[candidates.length >> 1] ?? null;
}

/** Draws and posts one look; a failure is ignored. */
function look<P>(s: SplatSessionLike, preview: RunPreview<P>): void {
  try {
    const trainer = s.trainer;
    const ci = lookCamera(s);
    if (trainer === null || ci === null) return;
    const picture = preview.take(trainer, ci);
    if (picture !== null) preview.post(picture);
  } catch {
    // A look that cannot be drawn or handed on is skipped.
  }
}

/** Sharpness at every training camera (mean) and at the test set. */
async function scoreOf(s: SplatSessionLike): Promise<WindowMetrics> {
  const trainer = s.trainer;
  if (trainer === null) throw new Error("The trainer has no model to score.");
  const excluded = trainer.excluded ?? new Set<number>();
  let sum = 0;
  let n = 0;
  for (let ci = 0; ci < trainer.camMeta.length; ci++) {
    if (excluded.has(ci)) continue;
    sum += await s.evalFramePsnr(ci);
    n++;
  }
  const held = await s.evalTestPsnr();
  return {
    atCameraDb: n > 0 ? sum / n : 0,
    // Not a number is not measured.
    heldOutDb: held !== null && Number.isFinite(held.psnr) ? held.psnr : null,
    photosUsed: n,
  };
}
