/**
 * The scene's time as the strip at the bottom of the screen shows it.
 *
 * Sidecar: `timeline.ts.md`.
 */

import type { NewTake } from "../theater-document";

export type Span = Pick<NewTake, "startS" | "lengthS">;

export const endOf = ({ startS, lengthS }: Span): number => startS + lengthS;

/** When the last take ends, seconds; 0 without one. */
export const sceneLengthS = (takes: readonly Span[]): number =>
  Math.max(0, ...takes.map(endOf));

/** Seconds as a clock shows them: `1:05`. */
export const clock = (s: number): string =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const SHORTEST_STRIP_S = 20;
/** Room behind the last take, for the next one. */
const ROOM_S = 4;
const STEP_S = 10;

/** How many seconds the strip shows when `lastS` must be on it. */
export const stripLengthS = (lastS: number): number =>
  Math.max(SHORTEST_STRIP_S, Math.ceil((lastS + ROOM_S) / STEP_S) * STEP_S);

/** `t`, or the start of the scene or an end of a take within `reachS`. */
export function snap(
  takes: readonly Span[],
  t: number,
  reachS: number,
): number {
  const marks = [0, ...takes.flatMap((take) => [take.startS, endOf(take)])];
  const nearest = marks.reduce((a, b) =>
    Math.abs(b - t) < Math.abs(a - t) ? b : a,
  );
  return Math.abs(nearest - t) <= reachS ? nearest : Math.max(0, t);
}
