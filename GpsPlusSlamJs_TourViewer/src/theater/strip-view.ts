/**
 * Which part of the play the open strip shows, and what fingers do to that.
 * Nothing here knows of a finger or a page.
 *
 * Sidecar: `strip-view.ts.md`.
 */

/** The second at the left edge, and how many px a second is wide. */
export interface View {
  readonly start: number;
  readonly perS: number;
}
/** What a view is shown in: how long the play is, and px. */
export interface Room {
  readonly totalS: number;
  readonly wide: number;
}
/** Two fingers: the place between them, and how far apart they are, px. */
export interface Pair {
  readonly x: number;
  readonly apart: number;
}

/** The largest size shows this many seconds. */
export const MOST_S = 2;
/** The whole play leaves a little room behind its end. */
const FULL = 0.94;
/** Fingers nearer than this, px, are not measured: every tremble would zoom. */
const NEAR_PX = 24;
/** Numbers of the time marks are at least this far apart, px. */
const MARK_PX = 56;
/** Time marks and the small ones between them, seconds. */
const MARKS: readonly (readonly [number, number])[] = [
  [0.1, 0.05],
  [0.2, 0.1],
  [0.5, 0.1],
  [1, 0.5],
  [2, 1],
  [5, 1],
  [10, 5],
  [15, 5],
  [30, 10],
  [60, 30],
  [120, 60],
  [300, 60],
  [600, 300],
  [1200, 300],
];
/** After this many seconds a slide has lost two thirds of its speed. */
const SLIDE_S = 0.325;
/** Where the start of the playing and the end of the gap may be, as parts of
 *  the width, before the lanes have to move. */
const FIRST = 0.06;
const LAST = 0.84;

const within = (v: number, least: number, most: number): number =>
  Math.min(most, Math.max(least, v));

/** The least and the largest size of a second. */
export function limitsOf({ totalS, wide }: Room): {
  readonly least: number;
  readonly most: number;
} {
  const most = wide / MOST_S;
  return { most, least: Math.min(most, (FULL * wide) / totalS) };
}

/** The nearest view that `room` allows; the middle keeps its moment when the
 *  size has to change. */
export function clampView({ start, perS }: View, room: Room): View {
  const { least, most } = limitsOf(room);
  const size = within(perS, least, most);
  const half = room.wide / 2;
  const from = size === perS ? start : start + half / perS - half / size;
  const last = Math.max(0, room.totalS - (FULL * room.wide) / size);
  return { start: within(from, 0, last), perS: size };
}

/** Two fingers went from `was` to `is`. */
export function pinch(view: View, was: Pair, is: Pair, room: Room): View {
  const { least, most } = limitsOf(room);
  const wanted =
    (view.perS * Math.max(NEAR_PX, is.apart)) / Math.max(NEAR_PX, was.apart);
  const perS = within(wanted, least, most);
  const start = view.start + was.x / view.perS - is.x / perS;
  return clampView({ start, perS }, room);
}

/** Everything. */
export const wholeView = (room: Room): View => ({
  start: 0,
  perS: limitsOf(room).least,
});

/** Which time marks fit: numbers every `stepS`, small ones every `minorS`. */
export function ticks(perS: number): {
  readonly stepS: number;
  readonly minorS: number;
} {
  const [stepS, minorS] =
    MARKS.find(([s]) => s * perS >= MARK_PX) ?? MARKS.at(-1)!;
  return { stepS, minorS };
}

/** A slide after the finger has gone, `dt` seconds later: how far it went, and
 *  how fast it still is. */
export function glide(
  speed: number,
  dt: number,
): { readonly way: number; readonly speed: number } {
  const left = Math.exp(-dt / SLIDE_S);
  return { way: speed * SLIDE_S * (1 - left), speed: speed * left };
}

/** Moves as little as needed to show where the playing starts and where the
 *  gap ends. If both do not fit, it is the end that is seen. */
export function showBoth(
  view: View,
  from: number,
  to: number,
  room: Room,
): View {
  const { perS } = view;
  const first = (FIRST * room.wide) / perS;
  const last = (LAST * room.wide) / perS;
  let { start } = view;
  if (from < start + first) start = Math.max(0, from - first);
  if (to > start + last) start = to - last;
  return start === view.start ? view : clampView({ start, perS }, room);
}

/** The view that shows `from` to `to`, seconds, as the window of the overview
 *  is pulled by one of its ends; `isLeft`: by the left one, which gives way at
 *  the largest size. */
export function windowView(
  from: number,
  to: number,
  isLeft: boolean,
  room: Room,
): View {
  const leastS = room.wide / limitsOf(room).most;
  const start = isLeft ? Math.max(0, Math.min(from, to - leastS)) : from;
  const wideS = Math.max(leastS, to - start);
  return { start, perS: room.wide / wideS };
}

/** Where a second is narrower than this, px, one finger only looks around: a
 *  tremble would move a speech by a tenth of a second. */
export const EDIT_PX = 12;
/** So near the natural gap a pull is drawn to it: px, and never over more
 *  seconds. */
const DRAW_PX = 9;
const DRAW_S = 0.12;
export const nearS = ({ perS }: View): number =>
  Math.min(DRAW_S, DRAW_PX / perS);
