/**
 * The GPU trainer as the page sees it: a {@link TrainerAdapter} that plans
 * a window's job (`splat-inputs.ts`), takes fewer photos, spread evenly, where the
 * graphics card cannot hold all of them, reads the window's photos from the
 * recording, and trains it in a worker running Splat.js
 * (`splat-trainer.worker.ts`), so the page stays responsive. It says it is
 * loading from the first moment, passes on the worker's stage, progress,
 * looks at the model and, for a failed run, its reason, and closes a look
 * that arrives after the page stopped the stretch. A stop ends the worker
 * at once. Its judge reads the held-out sharpness against provisional
 * thresholds.
 *
 * @see gpu-trainer.ts.md
 */

import { evenlySpaced } from "gps-plus-slam-app-framework/utils/spacing";

import { closePicture } from "./kept-look.js";
import type { LineUp } from "./line-up.js";
import { SPLAT_JS_MIN_TRAIN_DIM } from "./splat-js.js";
import type { SplatInputs } from "./recording-reader.js";
import { planWindowJob, type WindowJob } from "./splat-inputs.js";
import {
  failedJudgement,
  probeWebGpu,
  LINE_UP_SHARE,
  MEMORY_RAN_OUT,
  notLinedUp,
  saysMemoryRanOut,
  type GpuLike,
  type GpuProbe,
  type TrainerAdapter,
  type TrainRequest,
  type WindowJudgement,
  type WindowTrainResult,
} from "./trainer-adapter.js";
import {
  runSettings,
  sharperSettings,
  type VersionSettings,
} from "./sharper-settings.js";
import { TRAINER_DEFAULTS, type TrainerSettings } from "./trainer-defaults.js";
import {
  memoryBudgetBytes,
  photoScale,
  type AdapterLimits,
  type PhotoScale,
} from "./training-budget.js";
import type { PlannedWindow } from "./window-plan.js";
import type { FromWorker, ToWorker, TrainMessage } from "./worker-train.js";

/** The parts of a Worker the trainer uses. */
export interface WorkerLike {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((event: { readonly data: FromWorker }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface GpuTrainerDeps {
  readonly gpu: GpuLike | null | undefined;
  /** The photos of `entries`, in order, from the recording zip. */
  readonly readPhotos: (
    recording: Blob,
    entries: readonly string[],
  ) => Promise<readonly Blob[]>;
  /** A fresh trainer worker; one per window. */
  readonly spawn: () => WorkerLike;
  readonly timer: { now(): number };
  readonly settings?: VersionSettings;
  /** Loads what corrects the photos' positions before a sharper version
   *  trains (`line-up.ts`). Absent, every version trains on the recorded
   *  ones; a first version always does. */
  readonly lineUp?: () => Promise<LineUp>;
}

/** The longest the code of the corrected positions may take to arrive. A
 *  request that neither fails nor ends would hold up the training for ever. */
const LINE_UP_LOAD_MS = 30_000;

/** `load`, or a refusal once it took too long or the run was stopped. */
async function inTime<T>(load: Promise<T>, signal: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop = (): void => {};
  try {
    return await Promise.race([
      load,
      new Promise<never>((_, reject) => {
        stop = () => reject(new Error("stopped"));
        signal.addEventListener("abort", stop, { once: true });
        timer = setTimeout(
          () => reject(new Error("the calculation did not load in time")),
          LINE_UP_LOAD_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/**
 * The photo memory budget of a card with `limits` for a window of
 * `photos` photos of `width` x `height`, and how many of them it holds at
 * their smallest (all of them when they fit). The smallest size counted is the
 * larger of `minShortSidePx` and the one Splat.js stops shrinking at
 * (for camera photos the library's, see `minShortSidePx`). Null when
 * the limits are not ones the budget can read; sizes it cannot judge keep
 * the budget and refuse nothing (the trainer then meets them itself).
 */
function cardFit(
  photos: number,
  width: number,
  height: number,
  limits: AdapterLimits,
  settings: TrainerSettings,
): { readonly budgetBytes: number; readonly holds: number } | null {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const libraryFloor =
    long > SPLAT_JS_MIN_TRAIN_DIM
      ? Math.round((short * SPLAT_JS_MIN_TRAIN_DIM) / long)
      : short;
  let budgetBytes: number;
  try {
    budgetBytes = memoryBudgetBytes(limits, settings);
  } catch {
    return null;
  }
  // A size the budget cannot judge still leaves the budget to pass on.
  let fit: PhotoScale;
  try {
    fit = photoScale(photos, width, height, budgetBytes, {
      ...settings,
      minShortSidePx: Math.max(settings.minShortSidePx, libraryFloor),
    });
  } catch {
    return { budgetBytes, holds: photos };
  }
  return {
    budgetBytes,
    holds:
      fit.kind === "fits"
        ? photos
        : Math.floor((photos * budgetBytes) / fit.neededBytes),
  };
}

/** Limits that bind nothing: the settings alone say how much memory. */
const NO_LIMITS: AdapterLimits = {
  maxStorageBufferBindingSize: Number.MAX_SAFE_INTEGER,
  maxBufferSize: Number.MAX_SAFE_INTEGER,
};

/** `w` with at most `most` photos to train on, and its held-out ones in the
 *  share they had: both lie in the same memory. */
export function trainedOn(w: PlannedWindow, most: number): PlannedWindow {
  const { train, holdouts } = w.window;
  if (train.length <= most) return w;
  return thinned(w, most, Math.floor((holdouts.length * most) / train.length));
}

/** `w` with this many photos to train on and at most `heldOut` held out, one
 *  at least where it had any, each spread evenly. */
function thinned(
  w: PlannedWindow,
  train: number,
  heldOut: number,
): PlannedWindow {
  const all = w.window.holdouts;
  const holdouts =
    all.length === 0 ? [] : evenlySpaced(all, Math.max(1, heldOut));
  return {
    ...w,
    window: {
      ...w.window,
      train: evenlySpaced(w.window.train, Math.max(1, train)),
      holdouts,
    },
  };
}

/** `w` with at most `photos` photos in all, trained and held out in the share
 *  they had, each spread evenly. */
function withPhotos(w: PlannedWindow, photos: number): PlannedWindow {
  const { train, holdouts } = w.window;
  const share = photos / (train.length + holdouts.length);
  const heldOut =
    holdouts.length === 0
      ? 0
      : Math.max(1, Math.floor(holdouts.length * share));
  return thinned(w, photos - heldOut, heldOut);
}

/** A stretch's job as this graphics card can train it. */
type CardJob =
  | {
      readonly kind: "fits";
      readonly job: WindowJob;
      /** So many photos are taken instead of all, spread evenly; null when
       *  the card holds them all. */
      readonly fewer: {
        readonly train: number;
        readonly heldOut: number;
      } | null;
    }
  | { readonly kind: "too-small"; readonly detail: string };

/**
 * The job of `planned`, with fewer photos where a card with `limits` cannot
 * hold them all, and the photo memory it allows. A card of unknown limits
 * leaves the library to its own budget.
 */
export function jobForCard(
  inputs: SplatInputs,
  planned: PlannedWindow,
  timeScale: number,
  settings: TrainerSettings,
  limits: AdapterLimits | undefined,
): CardJob {
  const jobOf = (w: PlannedWindow): WindowJob =>
    planWindowJob(inputs, w, timeScale, settings);
  const window = trainedOn(planned, settings.maxFrames);
  const whole = jobOf(window);
  const { frameWidth, frameHeight } = inputs.census;
  const all = whole.photos.length;
  const fit =
    limits === undefined
      ? null
      : cardFit(all, frameWidth, frameHeight, limits, settings);
  const some =
    fit !== null && fit.holds < all ? withPhotos(window, fit.holds) : null;
  if (
    some !== null &&
    some.window.train.length < Math.min(settings.minFrames, all)
  ) {
    return {
      kind: "too-small",
      detail: "This graphics card allows too little memory for the photos.",
    };
  }
  return {
    kind: "fits",
    // Splat.js shrinks its photos to its own fixed budget unless told
    // the card's, which on a card with small limits is several times less.
    job: {
      ...(some === null ? whole : jobOf(some)),
      ...(fit === null ? {} : { photoBudgetBytes: fit.budgetBytes }),
    },
    fewer:
      some === null
        ? null
        : {
            train: some.window.train.length,
            heldOut: some.window.holdouts.length,
          },
  };
}

export function createGpuTrainer(deps: GpuTrainerDeps): TrainerAdapter {
  const versions = deps.settings ?? {
    first: TRAINER_DEFAULTS,
    sharper: sharperSettings("computer", TRAINER_DEFAULTS),
  };
  /** The newest probe; the window check reads the card's limits from it. */
  let probed: GpuProbe | null = null;

  async function probe(): Promise<GpuProbe> {
    const found = await probeWebGpu(deps.gpu);
    probed = found;
    return found;
  }

  async function trainWindow(
    request: TrainRequest,
    events: Parameters<TrainerAdapter["trainWindow"]>[1],
    signal: AbortSignal,
  ): Promise<WindowTrainResult> {
    const t0 = deps.timer.now();
    const ended = (
      outcome: WindowTrainResult["outcome"],
      why: Pick<
        WindowTrainResult,
        "detail" | "retryHelps" | "memoryRanOut"
      > = {},
    ): WindowTrainResult => ({
      outcome,
      metrics: null,
      trainingS: Math.max(0, (deps.timer.now() - t0) / 1000),
      ply: null,
      ...why,
    });
    if (signal.aborted) return ended("cancelled");
    events.onProgress({
      stage: "loading",
      fraction: 0,
      secondsLeft: null,
      previewEveryS: null,
    });
    const settings = runSettings(request, versions);
    const found = probed ?? (await probe());
    if (signal.aborted) return ended("cancelled");
    // A card of unknown limits leaves the library to its own budget, but for
    // a second try, whose point is to take less.
    const limits =
      ("limits" in found ? found.limits : undefined) ??
      (request.lessMemory === true ? NO_LIMITS : undefined);
    const card = jobForCard(
      request.inputs,
      request.window,
      request.timeScale,
      settings,
      limits,
    );
    if (card.kind === "too-small") {
      return ended("failed", { detail: card.detail, retryHelps: false });
    }
    if (card.fewer !== null) {
      events.onNote?.({ kind: "fewer-photos", ...card.fewer });
    }
    const { job } = card;
    let photos: readonly Blob[];
    const readFrom = deps.timer.now();
    try {
      photos = await deps.readPhotos(
        request.recording,
        job.photos.map((p) => p.entry),
      );
    } catch (err) {
      if (signal.aborted) return ended("cancelled");
      const why = errorText(err);
      return ended("failed", {
        detail: `The stretch's photos could not be read from the recording (${why}).`,
        // The file is fine then, and another try may find more memory.
        ...(saysMemoryRanOut(why)
          ? { memoryRanOut: true as const }
          : { retryHelps: false as const }),
      });
    }
    if (signal.aborted) return ended("cancelled");
    events.onNote?.({
      kind: "photos-read",
      seconds: (deps.timer.now() - readFrom) / 1000,
    });

    /** The part of the bar that is over before the training worker starts. */
    let over = 0;
    let corrected: TrainMessage["corrected"];
    if (deps.lineUp !== undefined && request.version === "sharper") {
      over = LINE_UP_SHARE;
      const showLiningUp = (fraction: number): void =>
        events.onProgress({
          stage: "lining-up",
          fraction: fraction * LINE_UP_SHARE,
          secondsLeft: null,
          previewEveryS: null,
        });
      showLiningUp(0);
      const from = deps.timer.now();
      const lined: Awaited<ReturnType<LineUp>> = await inTime(
        deps.lineUp(),
        signal,
      )
        .then((lineUp) =>
          lineUp(
            { job, photos, projection: request.inputs.projectionMatrix },
            { signal, onFraction: showLiningUp },
          ),
        )
        .catch((err: unknown) => notLinedUp(photos.length, errorText(err)));
      if (signal.aborted) return ended("cancelled");
      corrected = lined.corrected;
      events.onNote?.({
        kind: "lined-up",
        ...lined.said,
        seconds: (deps.timer.now() - from) / 1000,
      });
    }

    /** The steps' own time, for all of them, once the training ended. */
    let steps: { readonly stepsS: number; readonly tookS: number } | null =
      null;
    const worker = deps.spawn();
    let onAbort = (): void => {};
    try {
      const result = await new Promise<WindowTrainResult>((resolve) => {
        worker.onmessage = ({ data }) => {
          if (data.type === "progress") {
            if (signal.aborted) return;
            events.onProgress({
              stage: data.progress.stage,
              fraction: over + (1 - over) * data.progress.fraction,
              secondsLeft: data.progress.secondsLeft,
              previewEveryS: data.progress.previewEveryS,
            });
          } else if (data.type === "preview") {
            if (signal.aborted) closePicture(data.picture);
            else events.onPreview(data.picture);
          } else if (data.type === "note") {
            const { note } = data;
            if (note.kind === "positions-dropped") corrected = undefined;
            if (note.kind === "trained" && note.done > 0) {
              steps = {
                stepsS: (note.seconds * note.planned) / note.done,
                tookS: note.seconds,
              };
            }
            if (!signal.aborted) events.onNote?.(note);
          } else {
            const r = data.result;
            resolve({
              outcome: r.outcome,
              metrics:
                r.metrics === null
                  ? null
                  : {
                      ...r.metrics,
                      positions:
                        corrected === undefined ? "recorded" : "corrected",
                    },
              trainingS: r.trainingS,
              ...(steps === null
                ? {}
                : {
                    timing: {
                      stepsS: steps.stepsS,
                      otherS: Math.max(
                        0,
                        (deps.timer.now() - t0) / 1000 - steps.tookS,
                      ),
                    },
                  }),
              ply: r.ply,
              ...(r.detail === undefined ? {} : { detail: r.detail }),
              ...(r.retryHelps === false ? { retryHelps: false as const } : {}),
              ...(r.memoryRanOut === true
                ? { memoryRanOut: true as const }
                : {}),
            });
          }
        };
        worker.onerror = (event) => {
          const message = (event as { message?: unknown } | null)?.message;
          resolve(
            ended("failed", {
              detail:
                typeof message === "string" && message !== ""
                  ? `The trainer stopped unexpectedly (${message}).`
                  : "The trainer stopped unexpectedly.",
              ...(typeof message === "string" && saysMemoryRanOut(message)
                ? { memoryRanOut: true as const }
                : {}),
            }),
          );
        };
        // The page needs no answer from a stopped worker: ending it at
        // once frees the graphics card before a continued stretch starts
        // a worker of its own.
        onAbort = () => {
          worker.terminate();
          resolve(ended("cancelled"));
        };
        signal.addEventListener("abort", onAbort, { once: true });
        worker.postMessage({
          type: "train",
          job,
          photos: [...photos],
          ...(corrected === undefined ? {} : { corrected }),
        });
      });
      // The page's own stop always reads as cancelled, whatever the worker
      // managed to finish before it heard of it.
      return signal.aborted
        ? { ...result, outcome: "cancelled", ply: null }
        : result;
    } finally {
      signal.removeEventListener("abort", onAbort);
      // A look already on its way when the worker ended still arrives:
      // it is closed, not left holding its pixels until collected.
      worker.onmessage = ({ data }) => {
        if (data.type === "preview") closePicture(data.picture);
      };
      worker.onerror = null;
      worker.terminate();
    }
  }

  return {
    kind: "gpu",
    probe,
    trainWindow,
    judge: (_request, result) => judgeGpuRun(result, versions.first),
  };
}

/**
 * The provisional judge: a lost device or a failed run is poor (a failed
 * one says why, when it knows); otherwise the held-out sharpness decides
 * against `goodHeldOutDb` and `weakHeldOutDb`, and a run that ran out of
 * time is at best weak. A poor run whose memory ran out says that instead:
 * the rest follows from it. A weak one is still a splat to keep, so it says
 * it next to its own words.
 */
export function judgeGpuRun(
  result: WindowTrainResult,
  settings: Pick<TrainerSettings, "goodHeldOutDb" | "weakHeldOutDb">,
): WindowJudgement {
  const j = judgeByMeasure(result, settings);
  if (result.memoryRanOut !== true || j.verdict === "good") return j;
  if (j.verdict === "poor") return MEMORY_RAN_OUT;
  return {
    ...j,
    reasons: [...MEMORY_RAN_OUT.reasons, ...j.reasons],
    say: `${j.say} ${MEMORY_RAN_OUT.say}`,
  };
}

function judgeByMeasure(
  result: WindowTrainResult,
  settings: Pick<TrainerSettings, "goodHeldOutDb" | "weakHeldOutDb">,
): WindowJudgement {
  if (result.outcome === "gpu-lost") {
    return {
      verdict: "poor",
      reasons: ["the graphics card stopped"],
      say: "The graphics card stopped during training.",
    };
  }
  const m = result.metrics;
  if (result.outcome === "failed" || m === null) {
    return failedJudgement(result);
  }
  const late = result.outcome === "deadline";
  const lateReason = late ? ["ran out of time"] : [];
  if (m.heldOutDb === null) {
    return {
      verdict: "weak",
      reasons: ["no photos to check it on", ...lateReason],
      say: `It matches its own photos at ${m.atCameraDb.toFixed(1)} dB; no photo was left out to check it on.`,
    };
  }
  const db = m.heldOutDb;
  const say = `It shows photos it did not train on at ${db.toFixed(1)} dB${late ? ", after running out of time" : ""}.`;
  if (db >= settings.goodHeldOutDb && !late) {
    return { verdict: "good", reasons: [], say };
  }
  if (db >= settings.weakHeldOutDb) {
    return {
      verdict: "weak",
      reasons: [
        ...(db >= settings.goodHeldOutDb ? [] : ["a little blurry"]),
        ...lateReason,
      ],
      say,
    };
  }
  return { verdict: "poor", reasons: ["blurry", ...lateReason], say };
}
