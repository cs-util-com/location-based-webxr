/**
 * The practice trainer: a scripted stand-in behind the {@link TrainerAdapter}
 * interface, for trying the page without a graphics card that can train
 * (`trainer-choice.ts`). It trains nothing. Each stretch
 * "trains" for a scripted time on the given timer, reports progress and
 * sharpening practice pictures, and ends with a scripted outcome: by
 * default stretch 3 comes out weak, stretch 5 not good enough and stretch 8
 * runs out of time, each better on a second try. The page uses it only
 * when asked for one (`trainer-choice.ts`) and says so on screen.
 *
 * @see fake-trainer.ts.md
 */

import { clampSharpness, drawPracticePrint } from "./practice-prints.js";
import {
  failedJudgement,
  LINE_UP_SHARE,
  type GpuProbe,
  type TrainerAdapter,
  type TrainOutcome,
  type TrainRequest,
  type Verdict,
  type VersionName,
  type WindowJudgement,
  type WindowTrainResult,
} from "./trainer-adapter.js";

/** The timer the practice run counts on (the page passes the window's). */
interface PracticeTimer {
  now(): number;
  set(fn: () => void, ms: number): number;
  clear(id: number): void;
}

/** How one practice attempt ends. Numbers are invented. */
interface PracticeEnding {
  readonly outcome: Exclude<TrainOutcome, "cancelled" | "failed">;
  readonly verdict: Verdict;
  /** How sharp the last picture gets, 0 to 1. */
  readonly sharpness: number;
  readonly ghost: boolean;
  readonly say: string;
  readonly reasons: readonly string[];
  readonly atCameraDb: number;
  readonly heldOutDb: number;
}

export type PracticeScript = (
  index: number,
  attempt: number,
  version: VersionName,
) => PracticeEnding;

export interface PracticeOptions {
  readonly timer: PracticeTimer;
  /** Speed-up: 2 runs twice as fast. Anything not a positive number is 1. */
  readonly pace?: number;
  /** What the probe reports. */
  readonly gpu?: GpuProbe["kind"];
  readonly script?: PracticeScript;
  /** The stretch (1-based) whose first try loses the graphics card
   *  halfway, ending `gpu-lost`; absent or null for none. */
  readonly lostStretch?: number | null;
  /** The stretch (1-based) whose first two tries run out of memory halfway;
   *  absent or null for none. */
  readonly memoryStretch?: number | null;
  /** The stretch (1-based) whose sharper version always does. */
  readonly sharperMemoryStretch?: number | null;
  /** A sharper version first shows the stage that lines up its photos. */
  readonly linesUp?: boolean;
  /** Draws a picture; null draws nothing (tests). */
  readonly picture?: (
    index: number,
    sharpness: number,
    ghost: boolean,
  ) => CanvasImageSource | null;
}

/** One first try at pace 1, ms; a retry gets its time scale times this. */
export const PRACTICE_STRETCH_MS = 20_000;
/** A new picture this often, ms at pace 1. */
const PRACTICE_PREVIEW_MS = 4_000;
/** No time estimate before this much of a stretch, ms at pace 1. */
const PRACTICE_MEASURE_MS = 3_000;
const TICK_MS = 250;

const GOOD: PracticeEnding = {
  outcome: "finished",
  verdict: "good",
  // Leaves a sharper version something to show.
  sharpness: 0.85,
  ghost: false,
  say: "Sharp from every photo.",
  reasons: [],
  atCameraDb: 29.6,
  heldOutDb: 23.4,
};

const BETTER: PracticeEnding = {
  ...GOOD,
  sharpness: 0.95,
  say: "Sharp now, after a second try.",
  atCameraDb: 28.3,
  heldOutDb: 22.6,
};

const SHARPER: PracticeEnding = {
  ...GOOD,
  sharpness: 1,
  say: "Sharp from every photo, a little clearer than before.",
  atCameraDb: 30.2,
  heldOutDb: 23.7,
};

/** The default script: three stretches go wrong, each better again; every
 *  sharper version is a little better. The numbers lie on the same side of
 *  the real judge's bars as the verdicts. */
export const DEFAULT_PRACTICE_SCRIPT: PracticeScript = (
  index,
  attempt,
  version,
) => {
  if (version === "sharper") return SHARPER;
  const slot = index % 8;
  if (slot === 2 && attempt === 1) {
    return {
      outcome: "finished",
      verdict: "weak",
      sharpness: 0.7,
      ghost: false,
      say: "A little soft between the photos.",
      reasons: ["photos far apart"],
      atCameraDb: 26.1,
      heldOutDb: 19.8,
    };
  }
  if (slot === 4 && attempt === 1) {
    return {
      outcome: "finished",
      verdict: "poor",
      sharpness: 0.3,
      ghost: true,
      say: "Stayed blurry. It would look smeared.",
      reasons: ["photos far apart", "many blurry photos"],
      atCameraDb: 22.4,
      heldOutDb: 14.1,
    };
  }
  if (slot === 4 && attempt === 2) {
    return {
      outcome: "finished",
      verdict: "weak",
      sharpness: 0.66,
      ghost: false,
      say: "Better after a second try, still a little soft.",
      reasons: ["photos far apart"],
      atCameraDb: 25.2,
      heldOutDb: 19.4,
    };
  }
  if (slot === 7 && attempt === 1) {
    return {
      outcome: "deadline",
      verdict: "weak",
      sharpness: 0.74,
      ghost: false,
      say: "Stopped before it was fully sharp.",
      reasons: ["ran out of time"],
      atCameraDb: 25.8,
      heldOutDb: 20.3,
    };
  }
  return attempt > 1 ? BETTER : GOOD;
};

/** A script whose every first try comes out not good enough. */
export const POOR_PRACTICE_SCRIPT: PracticeScript = (
  _index,
  attempt,
  version,
) => DEFAULT_PRACTICE_SCRIPT(4, attempt, version);

/** A pace from a query value: a positive finite number, else 1. */
export function parsePace(raw: string | null | undefined): number {
  const n = Number(raw);
  return raw != null && raw.trim() !== "" && Number.isFinite(n) && n > 0
    ? Math.min(1000, Math.max(0.05, n))
    : 1;
}

/** How sharp the picture is at a progress, ending at the attempt's end. */
export function sharpnessAt(end: number, progress: number): number {
  const p = clampSharpness(progress);
  return (clampSharpness(end) * (1 - Math.exp(-3 * p))) / (1 - Math.exp(-3));
}

/** Pictures on a fresh canvas each, for the page (a browser only). */
export function practicePictures(
  doc: Document,
  paper: () => string,
): NonNullable<PracticeOptions["picture"]> {
  return (index, sharpness, ghost) => {
    const canvas = doc.createElement("canvas");
    canvas.width = 960;
    canvas.height = 640;
    drawPracticePrint(canvas, index + 1, sharpness, ghost, paper());
    return canvas;
  };
}

export function createPracticeTrainer(
  options: PracticeOptions,
): TrainerAdapter {
  const { timer } = options;
  const pace = parsePace(String(options.pace ?? 1));
  const script = options.script ?? DEFAULT_PRACTICE_SCRIPT;
  const picture = options.picture ?? (() => null);
  const gpu = options.gpu ?? "ready";
  const lostStretch = options.lostStretch ?? null;
  const memoryStretch = options.memoryStretch ?? null;
  const sharperMemoryStretch = options.sharperMemoryStretch ?? null;

  const endingOf = (r: TrainRequest): PracticeEnding =>
    script(r.window.index, r.attempt, r.version);

  function trainWindow(
    request: TrainRequest,
    events: Parameters<TrainerAdapter["trainWindow"]>[1],
    signal: AbortSignal,
  ): Promise<WindowTrainResult> {
    const ending = endingOf(request);
    const asked = request.timeScale * request.stepGain;
    const scale = Number.isFinite(asked) && asked > 0 ? asked : 1;
    const totalMs = (PRACTICE_STRETCH_MS * scale) / pace;
    const previewMs = PRACTICE_PREVIEW_MS / pace;
    const measureMs = PRACTICE_MEASURE_MS / pace;
    /** The bar's part that is over before it trains, and how long that takes. */
    const over =
      options.linesUp === true && request.version === "sharper"
        ? LINE_UP_SHARE
        : 0;
    const liningMs = (totalMs * over) / (1 - over);
    const tickMs = Math.min(TICK_MS, totalMs / 20);
    const losesCard =
      lostStretch !== null &&
      request.window.index === lostStretch - 1 &&
      request.version === "first" &&
      request.attempt === 1;
    const number = request.window.index + 1;
    const runsOutOfMemory =
      request.version === "sharper"
        ? number === sharperMemoryStretch
        : number === memoryStretch && request.attempt <= 2;
    const t0 = timer.now();
    let nextPreview = previewMs;
    let pending: number | null = null;

    return new Promise<WindowTrainResult>((resolve) => {
      const end = (result: WindowTrainResult): void => {
        if (pending !== null) timer.clear(pending);
        pending = null;
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      };
      const onAbort = (): void =>
        end({
          outcome: "cancelled",
          metrics: null,
          trainingS: (timer.now() - t0) / 1000,
          ply: null,
        });
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort);

      const tick = (): void => {
        pending = null;
        const elapsed = timer.now() - t0 - liningMs;
        if (elapsed < 0) {
          events.onProgress({
            stage: "lining-up",
            fraction: over * (1 + elapsed / liningMs),
            secondsLeft: null,
            previewEveryS: null,
          });
          pending = timer.set(tick, tickMs);
          return;
        }
        const fraction = Math.min(1, elapsed / totalMs);
        while (elapsed >= nextPreview && nextPreview < totalMs) {
          const shown = picture(
            request.window.index,
            sharpnessAt(ending.sharpness, nextPreview / totalMs),
            false,
          );
          if (shown !== null) events.onPreview(shown);
          nextPreview += previewMs;
        }
        events.onProgress({
          stage: "training",
          fraction: over + (1 - over) * fraction,
          secondsLeft:
            elapsed >= measureMs
              ? Math.max(0, (totalMs - elapsed) / 1000)
              : null,
          previewEveryS: nextPreview < totalMs ? previewMs / 1000 : null,
        });
        if ((losesCard || runsOutOfMemory) && fraction >= 0.5) {
          end({
            outcome: losesCard ? "gpu-lost" : "failed",
            metrics: null,
            trainingS: elapsed / 1000,
            ply: null,
            ...(losesCard ? {} : { memoryRanOut: true as const }),
          });
          return;
        }
        if (fraction >= 1) {
          const last = picture(
            request.window.index,
            ending.sharpness,
            ending.ghost,
          );
          if (last !== null) events.onPreview(last);
          end({
            outcome: ending.outcome,
            metrics: {
              atCameraDb: ending.atCameraDb,
              heldOutDb: ending.heldOutDb,
              photosUsed: request.window.frames,
            },
            trainingS: elapsed / 1000,
            timing: { stepsS: elapsed / 1000, otherS: 0 },
            ply: null,
          });
          return;
        }
        pending = timer.set(tick, tickMs);
      };
      pending = timer.set(tick, tickMs);
    });
  }

  function judge(
    request: TrainRequest,
    result: WindowTrainResult,
  ): WindowJudgement {
    if (result.outcome === "gpu-lost") {
      return {
        verdict: "poor",
        reasons: ["the graphics card stopped"],
        say: "The graphics card stopped during training.",
      };
    }
    if (result.outcome === "failed") {
      return failedJudgement(result);
    }
    const e = endingOf(request);
    return { verdict: e.verdict, reasons: e.reasons, say: e.say };
  }

  return {
    kind: "practice",
    probe: () =>
      Promise.resolve(
        gpu === "no-adapter"
          ? { kind: gpu, detail: "The practice run was asked for none." }
          : { kind: gpu },
      ),
    trainWindow,
    judge,
  };
}
