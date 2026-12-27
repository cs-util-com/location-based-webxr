// Which part of the play is on the screen: `{ start, perS }`, the second at
// the left edge and how many px a second is wide. A room is what it is shown
// in: `{ totalS, wide, isPinned }`, `isPinned` where the head stands still in
// the middle, so that the first and the last moment have to get there.
// Nothing here knows of a finger or a page.

/** The largest size shows this many seconds. */
export const MOST_S = 2;
/** The whole play leaves a little room behind its end. */
const FULL = 0.94;
/** Fingers nearer than this, px, are not measured: every tremble would zoom. */
const NEAR_PX = 24;
/** Numbers of the time marks are at least this far apart, px. */
const MARK_PX = 56;
/** Time marks and the small ones between them, seconds. */
const MARKS = [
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
];
/** After this many seconds a slide has lost two thirds of its speed. */
const SLIDE_S = 0.325;
/** Where the start of the playing and the end of the gap may be, as parts of
 *  the width, before the lanes have to move. */
const FIRST = 0.06;
const LAST = 0.84;

const within = (v, least, most) => Math.min(most, Math.max(least, v));

/** The least and the largest size of a second. */
export function limitsOf({ totalS, wide, isPinned }) {
  const most = wide / MOST_S;
  // With a still head all of it fits into either half.
  return { most, least: Math.min(most, ((isPinned ? 0.5 : FULL) * wide) / totalS) };
}

/** The nearest view that `room` allows; the middle keeps its moment when the
 *  size has to change. */
export function clampView({ start, perS }, room) {
  const { least, most } = limitsOf(room);
  const size = within(perS, least, most);
  const half = room.wide / 2;
  const from = size === perS ? start : start + half / perS - half / size;
  const [first, last] = room.isPinned ? [-half / size, room.totalS - half / size] : [0, Math.max(0, room.totalS - (FULL * room.wide) / size)];
  return { start: within(from, first, last), perS: size };
}

/** Two fingers went from `was` to `is`, each `{ x, apart }`: the place between
 *  them and how far apart they are, px. Without a `room` nothing stops them. */
export function pinch(view, was, is, room = null) {
  const wanted = (view.perS * Math.max(NEAR_PX, is.apart)) / Math.max(NEAR_PX, was.apart);
  const { least, most } = room ? limitsOf(room) : { least: 0, most: Infinity };
  const perS = within(wanted, least, most);
  const next = { start: view.start + was.x / view.perS - is.x / perS, perS };
  return room ? clampView(next, room) : next;
}

/** Everything; a still head keeps its moment. */
export function wholeView(view, room) {
  const { least } = limitsOf(room);
  const start = room.isPinned ? view.start + room.wide / 2 / view.perS - room.wide / 2 / least : 0;
  return clampView({ start, perS: least }, room);
}

/** Which time marks fit: numbers every `stepS`, small ones every `minorS`. */
export function ticks(perS) {
  const [stepS, minorS] = MARKS.find(([s]) => s * perS >= MARK_PX) ?? MARKS.at(-1);
  return { stepS, minorS };
}

/** A slide after the finger has gone, `dt` seconds later: how far, how fast. */
export function glide(speed, dt) {
  const left = Math.exp(-dt / SLIDE_S);
  return { way: speed * SLIDE_S * (1 - left), speed: speed * left };
}

/** Moves as little as needed to show where the playing starts and where the
 *  gap ends. If both do not fit, it is the end that is seen. */
export function showBoth(view, from, to, room) {
  const { perS } = view;
  const [first, last] = [(FIRST * room.wide) / perS, (LAST * room.wide) / perS];
  let { start } = view;
  if (from < start + first) start = Math.max(0, from - first);
  if (to > start + last) start = to - last;
  return start === view.start ? view : clampView({ start, perS }, room);
}
