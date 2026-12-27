// What a finger can change in the play, and where one listens to it again.
// The lanes and the rule are those of `../theater-pauses/pauses.js`. A speech
// that was cropped also has `cutA` and `cutB`: the seconds that are missing at
// its start and at its end. Nothing here changes what it is given.
import { pauseBefore, pull, REST_S, ROOM_S, USUAL_S } from "../theater-pauses/pauses.js";

/** A pause that sounds like an answer, from voice to voice. */
export const NATURAL_S = USUAL_S;
/** So much is heard before a gap that was changed. */
export const LEAD_S = 2;
/** What is left of a speech at least. */
export const LEAST_S = 0.3;

const ms = (s) => Math.round(s * 1000) / 1000;
/** Rounding to whole milliseconds may be off by this much. */
const SAME_S = 0.002;
const nobodyAside = () => false;

/** The pause before a speech: `{ pauseS, from, to, after, index }`, from the
 *  end of the last voice (speech `index` of lane `after`) to its own start;
 *  below 0 they talk at once. Before the first speech `after` is null. */
export function pauseOf(lanes, { lane, index }, isAside = nobodyAside) {
  const pause = pauseBefore(lanes, lane, index, isAside);
  if (pause) return pause;
  const { at, cutA = 0 } = lanes[lane].speeches[index];
  const to = at + Math.max(0, ROOM_S - cutA);
  return { pauseS: to, from: 0, to, after: null, index: null };
}

/** Moves a speech, and all that comes after it, by `by` seconds. Within
 *  `radius` seconds of the natural pause it goes there instead. */
export function shift(lanes, { lane, index }, by, radius = 0, isAside = nobodyAside) {
  const how = { keepsOrder: true };
  const plain = pull(lanes, { lane, index, by }, how);
  const off = NATURAL_S - pauseOf(plain.lanes, { lane, index }, isAside).pauseS;
  if (radius > 0 && Math.abs(off) <= radius) {
    const drawn = pull(lanes, { lane, index, by: plain.by + off }, how);
    const isNatural = Math.abs(pauseOf(drawn.lanes, { lane, index }, isAside).pauseS - NATURAL_S) < SAME_S;
    if (isNatural) return { ...drawn, isNatural };
  }
  return { ...plain, isNatural: false };
}

/** Moves one end of a speech by `by` seconds. What is left of it is heard when
 *  it was heard before, and nothing else moves. It stops at what was recorded,
 *  at the next speech of its lane, and before nothing is left.
 *  @returns {{ lanes: object[], by: number }} `by`: what was possible */
export function crop(lanes, { lane, index, end }, by) {
  const { speeches } = lanes[lane];
  const speech = speeches[index];
  const { at, len, from, cutA = 0, cutB = 0 } = speech;
  const spare = Math.max(0, len - LEAST_S);
  let next;
  let done;
  if (end === "start") {
    const before = speeches[index - 1];
    const room = at - (before ? before.at + before.len + REST_S : 0);
    done = ms(Math.min(spare, Math.max(-Math.max(0, Math.min(cutA, room)), by)));
    next = { at: ms(at + done), from: from + done, len: ms(len - done), cutA: ms(cutA + done) };
  } else {
    const after = speeches[index + 1];
    const room = after ? after.at - REST_S - at - len : Infinity;
    done = ms(Math.max(-spare, Math.min(Math.max(0, Math.min(cutB, room)), by)));
    next = { len: ms(len + done), cutB: ms(cutB - done) };
  }
  const changed = speeches.map((s, i) => (i === index ? { ...s, ...next } : s));
  return { lanes: lanes.map((one, l) => (l === lane ? { ...one, speeches: changed } : one)), by: done };
}

/** Where one listens to a change: the playing starts at `from`, and `to` is
 *  where the changed gap is over. `end: "end"`: the end of the speech was
 *  cropped, and the gap that changed is the one after it. */
export function replayOf(lanes, { lane, index, end }, isAside = nobodyAside) {
  if (end === "end") {
    const { at, len, cutB = 0 } = lanes[lane].speeches[index];
    const over = at + len - Math.max(0, ROOM_S - cutB);
    return { from: Math.max(0, over - LEAD_S), to: at + len };
  }
  const { from, to } = pauseOf(lanes, { lane, index }, isAside);
  return { from: Math.max(0, Math.min(from, to) - LEAD_S), to };
}

/** Every speech that has a gap before it, in the order they are heard. */
export const gapsInOrder = (lanes) =>
  lanes
    .flatMap(({ speeches }, lane) => speeches.map(({ at }, index) => ({ lane, index, at })))
    .sort((a, b) => a.at - b.at || a.lane - b.lane)
    .slice(1)
    .map(({ lane, index }) => ({ lane, index }));

/** The gap that a finger means at second `t` beside the blocks of `lane`: the
 *  silence there, else the one before the next speech of that lane. */
export function gapNear(lanes, lane, t) {
  const isQuiet = !lanes.some(({ speeches }) => speeches.some(({ at, len }) => at <= t && t <= at + len));
  const gaps = gapsInOrder(lanes);
  const isLater = ({ lane: l, index }) => lanes[l].speeches[index].at > t;
  return gaps.find((gap) => isLater(gap) && (isQuiet || gap.lane === lane)) ?? null;
}
