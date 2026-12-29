/**
 * The minutes a piece of work still takes, from its speed over the last minute
 * or so, rounded so that the number does not jump about. Pure: the caller
 * keeps what comes back and hands it in with the next reading.
 *
 * @see time-left.ts.md
 */

interface Reading {
  /** Time worked so far, ms: rests are not in it. */
  readonly ms: number;
  /** 0 to 1 of the work. */
  readonly done: number;
}

export interface TimeLeft {
  readonly readings: readonly Reading[];
  /** Whole minutes, 1 at least; null while there is nothing to go by. */
  readonly minutes: number | null;
}

export const NO_TIME: TimeLeft = { readings: [], minutes: null };

/** The speed is that of about this long, ms. */
const WINDOW_MS = 60_000;
/** No number before this much work, ms: the first steps are no measure. */
const FIRST_MS = 10_000;
/** Readings closer together than this add nothing, ms. */
const APART_MS = 1000;

/** The number grows only when it is wrong by more than this, minutes: half a
 *  minute, or a tenth of a long time. */
const slack = (minutes: number): number => Math.max(0.5, minutes / 10);

export function nextTimeLeft(was: TimeLeft, now: Reading): TimeLeft {
  const last = was.readings.at(-1);
  if (last !== undefined && now.ms - last.ms < APART_MS) return was;
  const all = [...was.readings, now];
  // One reading from before the window stays, so that the window is full.
  const inside = all.findIndex((r) => r.ms > now.ms - WINDOW_MS);
  const readings = all.slice(Math.max(0, inside - 1));
  const [first = now] = readings;
  const ms = now.ms - first.ms;
  const done = now.done - first.done;
  const exact = ((1 - now.done) * ms) / done / 60_000;
  // Without any progress there is no speed, and no end.
  if (ms < FIRST_MS || !(done > 0) || !Number.isFinite(exact))
    return { readings, minutes: was.minutes };
  const shown = was.minutes;
  const stays =
    shown !== null && exact > shown - 1 && exact <= shown + slack(shown);
  return { readings, minutes: stays ? shown : Math.max(1, Math.ceil(exact)) };
}
