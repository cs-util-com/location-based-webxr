/**
 * How long all pieces of a walk take on this device: from the times it was
 * measured at before, or from a guess. The minutes follow the work that is
 * done, so they never run backwards within a piece; the times are measured
 * anew after each. Pure but for the storage handed in.
 *
 * @see walk-time.ts.md
 */

import type { StretchSummary } from "../splat-trainer/window-plan.js";
import { isNumber } from "../splat-trainer/kept-records.js";

export interface Pace {
  /** Until the first step, ms for each photo of the piece. */
  readonly photoMs: number;
  /** A training step, ms. */
  readonly stepMs: number;
}

/** A new phone, on which a piece of 300 photos and 15,000 steps takes about 12
 *  minutes: 40 steps a second, and what is left for its photos. */
export const GUESS: Pace = { photoMs: 1150, stepMs: 25 };

/** A piece's photos as its own metres have them: known without the recording. */
type Piece = Pick<StretchSummary, "frames">;

export const pieceMs = (
  { frames }: Piece,
  steps: number,
  { photoMs, stepMs }: Pace,
): number => frames * photoMs + steps * stepMs;

/** Whole minutes, 1 at least. */
export const minutesOf = (ms: number): number =>
  Math.max(1, Math.ceil(ms / 60_000));

/** How far the piece in progress is. */
export interface PieceDone extends Piece {
  /** 0 to 1 of what comes before the first step. */
  readonly prepared: number;
  readonly step: number;
  /** The step it ends at; 0 while that is the plan's. */
  readonly until: number;
}

/** Work left in the piece, ms. */
export const leftMs = (p: PieceDone, steps: number, pace: Pace): number =>
  p.step > 0
    ? Math.max(0, (p.until || steps) - p.step) * pace.stepMs
    : (1 - p.prepared) * p.frames * pace.photoMs + steps * pace.stepMs;

/** No device is slower than a minute for a photo or a step. */
const isTime = (v: unknown): v is number => isNumber(v) && v > 0 && v < 60_000;

/** What a piece took. Null for a part that was not measured whole. */
export interface Took extends Piece {
  readonly preparingMs: number | null;
  readonly steps: number;
  readonly trainingMs: number;
}

/** Fewer steps than this are no measure: the first ones are slow. */
export const FEWEST_STEPS = 500;

/** The times of this device after a piece: `was` itself where nothing of it was
 *  measured. */
export function measured(was: Pace, t: Took): Pace {
  const photoMs = t.preparingMs === null ? NaN : t.preparingMs / t.frames;
  const stepMs = t.steps < FEWEST_STEPS ? NaN : t.trainingMs / t.steps;
  if (!isTime(photoMs) && !isTime(stepMs)) return was;
  return {
    ...was,
    ...(isTime(photoMs) ? { photoMs } : {}),
    ...(isTime(stepMs) ? { stepMs } : {}),
  };
}

/** Where the page keeps the times of this device. */
export interface PaceStore {
  /** Null where nothing was measured before, or it cannot be read. */
  read(): Pace | null;
  write(pace: Pace): void;
}

const KEY = "splat-live.pace";
export const paceStore = (storage: Storage | null): PaceStore => ({
  read() {
    try {
      const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as Partial<
        Record<keyof Pace, unknown>
      > | null;
      const { photoMs, stepMs } = raw ?? {};
      return isTime(photoMs) && isTime(stepMs) ? { photoMs, stepMs } : null;
    } catch {
      return null;
    }
  },
  write(pace) {
    try {
      storage?.setItem(KEY, JSON.stringify(pace));
    } catch {
      // The next walk begins with the guess then.
    }
  },
});
