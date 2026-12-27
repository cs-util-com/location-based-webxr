// The rule of the pauses, without sound or picture. A lane is one figure's
// recording: `{ lengthS, speeches: [{ at, len, from }] }`, where `from` is
// when a speech was said, `at` when it is played, `len` how long it is with a
// little room at both ends; of one that was cropped `cutA` and `cutB` say how
// much is gone at its start and its end. Seconds; nothing here changes what it
// is given.

/** Between two speeches of one lane there is always at least this. */
export const REST_S = 0.1;
/** Who begins this much before the pulled speech belongs together with it. */
export const TOGETHER_S = 0.3;
/** The room that a speech keeps at each end: quiet that is heard as pause. */
export const ROOM_S = 0.1;
/** An answer comes after this, from voice to voice, unless the text plans
 *  another pause; a pause this far off is not on purpose. */
export const USUAL_S = 0.4;
export const OFF_S = 0.3;
/** Only a gap longer than this can be pulled. */
export const GRIP_S = 0.5;
/** Up to this many times its length a gap's movement is only slowed down. */
const SLOWEST = 2;
/** The figure comes to rest, and starts again, within this. */
const SETTLE_S = 1;

/** Moments are whole milliseconds, so that there and back is the same. */
const ms = (s) => Math.round(s * 1000) / 1000;
const NEAR = 1e-6;
const endOf = (speech) => (speech ? speech.at + speech.len : 0);
/** What is left of the room at an end where `cut` seconds were cropped. */
const roomLeft = (cut = 0) => Math.max(0, ROOM_S - cut);

/**
 * Puts `by` seconds in before the speech `index` of `lane`, or takes them out:
 * that speech and all that begin with it or later, in every lane, move. One
 * that is running stays, and its lane takes the change in its next gap.
 * @param {object[]} lanes
 * @param {{ lane: number, index: number, by: number }} what
 * @param {{ only?: boolean, keepsOrder?: boolean }} how `only`: no other lane
 *   moves. `keepsOrder`: it also stops before it would begin earlier than one
 *   that began before it.
 * @returns {{ lanes: object[], by: number, stoppedBy: number | null, passes: boolean, moved: number[] }}
 *   `by` is what was possible, `stoppedBy` the lane that allowed no more
 *   (`passes`: because its speech would no longer be the earlier one), the first speech of each lane that moves (its length: none does)
 */
export function pull(lanes, { lane, index, by }, { only = false, keepsOrder = false } = {}) {
  const g = lanes[lane].speeches[index].at;
  let least = -Infinity;
  let stopper = null;
  let passes = false;
  const stopAt = (d, l, isStart = false) => {
    if (d > least) [least, stopper, passes] = [Math.min(0, d), l, isStart];
  };
  const moved = lanes.map(({ speeches }, l) => {
    if (l === lane) return index;
    if (only) return speeches.length;
    const first = speeches.findIndex(({ at }) => at >= g - TOGETHER_S - NEAR);
    return first < 0 ? speeches.length : first;
  });
  lanes.forEach(({ speeches }, l) => {
    const first = moved[l];
    if (first < speeches.length) stopAt(REST_S + endOf(speeches[first - 1]) - speeches[first].at, l);
    if (keepsOrder && !only && l !== lane && first > 0) stopAt(speeches[first - 1].at + TOGETHER_S + 0.001 - g, l, true);
  });
  const done = ms(Math.max(by, least));
  return {
    lanes: lanes.map((one, l) => ({
      ...one,
      speeches: one.speeches.map((s, i) => (i < moved[l] ? s : { ...s, at: ms(s.at + done) })),
    })),
    by: done,
    stoppedBy: by < least - NEAR ? stopper : null,
    passes,
    moved,
  };
}

/**
 * Which moment of a recorded gap is seen `s` seconds into the gap, when it
 * lasts `now` seconds and was recorded with `was`. Evenly stretched up to
 * double length; in a longer one the figure stands in the middle.
 * @returns {{ rec: number, still: number }} `still` 0 to 1: how much it stands
 */
export function stretched(s, now, was) {
  if (now <= SLOWEST * was) return { rec: now > 0 ? (s * was) / now : was, still: 0 };
  if (s > now / 2) {
    const { rec, still } = stretched(now - s, now, was);
    return { rec: was - rec, still };
  }
  const speed = 1 / SLOWEST;
  const settle = Math.min(now - SLOWEST * was, SLOWEST * was, SETTLE_S);
  const even = SLOWEST * was * 0.5 - settle / 2;
  if (s <= even) return { rec: s * speed, still: 0 };
  const u = Math.min(1, (s - even) / settle);
  return {
    rec: speed * (even + (settle / 2) * (u + Math.sin(Math.PI * u) / Math.PI)),
    still: (1 - Math.cos(Math.PI * u)) / 2,
  };
}

/** The gap before speech `i` (the last one: after all): played `at` to `to`,
 *  recorded `from` to `till`. */
export function gapAt({ lengthS, speeches }, i) {
  const before = speeches[i - 1];
  const after = speeches[i];
  const at = endOf(before);
  const from = before ? before.from + before.len : 0;
  return after ? { at, to: after.at, from, till: after.from } : { at, to: at + lengthS - from, from, till: lengthS };
}

/** How long a figure is quiet before its speech `i`, from voice to voice: the
 *  room around the speeches is heard as quiet too. */
export function quietBefore(lane, i) {
  const { at, to } = gapAt(lane, i);
  const before = lane.speeches[i - 1];
  return to - at + (before ? roomLeft(before.cutB) : 0) + roomLeft(lane.speeches[i].cutA);
}

/** Which moment of its recording a figure is at, at `t` of the scene:
 *  every second of the scene has exactly one. */
export function recordedAt(lane, t) {
  const { speeches, lengthS } = lane;
  let next = speeches.findIndex(({ at }) => at > t);
  if (next < 0) next = speeches.length;
  const last = speeches[next - 1];
  if (last && t <= endOf(last)) return { rec: last.from + t - last.at, still: 0 };
  const { at, to, from, till } = gapAt(lane, next);
  if (next === speeches.length) return { rec: Math.min(lengthS, from + t - at), still: Math.min(1, Math.max(0, t - to) * 2) };
  const { rec, still } = stretched(t - at, to - at, till - from);
  return { rec: from + rec, still };
}

/** What was cropped away, in seconds of the recording. */
export const cutsOf = ({ speeches }) =>
  speeches
    .flatMap(({ from, len, cutA = 0, cutB = 0 }) => [
      { from: from - cutA, to: from },
      { from: from + len, to: from + len + cutB },
    ])
    .filter(({ from, to }) => to > from);

/** Where the scene ends: with the last figure's recording. */
export const sceneLength = (lanes) =>
  Math.max(...lanes.map((lane) => gapAt(lane, lane.speeches.length)).map(({ to }) => to));

/** The quiet before a speech, `from` one voice `to` the next, and whose voice
 *  was the last one (speech `index` of lane `after`); below 0 they talk at
 *  once. `null` when nobody spoke before. */
export function pauseBefore(lanes, lane, index, isAside = () => false) {
  const { at, cutA } = lanes[lane].speeches[index];
  let last = null;
  lanes.forEach(({ speeches }, l) =>
    speeches.forEach((s, i) => {
      if (s.at > at || (s.at === at && l >= lane) || isAside(l, i)) return;
      const end = endOf(s) - roomLeft(s.cutB);
      if (!last || end > last.end) last = { end, lane: l, index: i };
    }),
  );
  const to = at + roomLeft(cutA);
  return last && { pauseS: to - last.end, from: last.end, to, after: last.lane, index: last.index };
}

/**
 * Brings the pauses that are far off to the usual one, or to what the text
 * plans, one after the other with the rule above.
 * @param {(lane: number, index: number) => { pauseS?: number, fallsIn?: boolean,
 *   aside?: boolean, goesOn?: boolean }} planned `goesOn`: the same sentence
 * @param {(lane: number, index: number) => boolean} byHand
 * @param {{ keepsOrder?: boolean }} how as for `pull`
 * @returns {{ lanes: object[], changes: { lane, index, from, to }[] }}
 */
export function tidy(lanes, planned, byHand = () => false, how = {}) {
  const inOrder = lanes
    .flatMap(({ speeches }, lane) => speeches.map(({ at }, index) => ({ lane, index, at })))
    .sort((a, b) => a.at - b.at);
  const isAside = (l, i) => Boolean(planned(l, i).aside);
  const changes = [];
  let now = lanes;
  for (const { lane, index } of inOrder) {
    const { pauseS: want = USUAL_S, fallsIn, goesOn } = planned(lane, index);
    if (fallsIn || goesOn || byHand(lane, index)) continue;
    const from = pauseBefore(now, lane, index, isAside)?.pauseS;
    if (from === undefined || Math.abs(from - want) <= OFF_S + NEAR) continue;
    const { lanes: after, by } = pull(now, { lane, index, by: want - from }, how);
    if (by === 0) continue;
    now = after;
    changes.push({ lane, index, from, to: from + by });
  }
  return { lanes: now, changes };
}
