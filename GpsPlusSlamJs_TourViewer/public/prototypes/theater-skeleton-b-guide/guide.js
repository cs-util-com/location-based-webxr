// The questions and what an answer does: one plain state for the whole page
// and pure functions that give the next one. No page and no picture in here.
import { withLimb, withPoint } from "../theater-skeleton-shared/skeleton.js";

/** `places`: the points a question asks for; `arm`: it asks about this arm.
 *  `shows`: what the figure does as soon as it is answered. */
export const STEPS = {
  chin: { ask: "Where is the chin?", tap: "Tap the chin.", places: ["neck"], shows: "nod", cheer: "It nods!" },
  shoulders: { ask: "Where are the shoulders?", tap: "Tap both shoulders.", places: ["shoulderR", "shoulderL"], shows: "look", cheer: "It looks around!" },
  hands: { ask: "Where are the hands?", tap: "Tap both hands.", places: ["handR", "handL"] },
  armR: { ask: "Does this arm swing when it walks?", tap: "Better not if it holds something.", places: [], arm: "armR" },
  armL: { ask: "And this arm, does it swing?", tap: "Better not if it holds something.", places: [], arm: "armL" },
  legs: { ask: "Where do the legs begin?", tap: "Tap where they part, even under a robe.", places: ["crotch"], shows: "walk", cheer: "It walks!" },
  feet: { ask: "Where are the feet?", tap: "Tap both ankles.", places: ["footR", "footL"] },
};
const ALL = Object.keys(STEPS);
/** A finger this near a mark means that mark. Parts of the height. */
const NEAR = 0.07;
/** A tap further than this from every part of the figure means none. */
const FAR = 0.22;
/** Below this the guess is a made-up place, and the whole figure is shown. */
const UNSURE = 0.5;
const LEAST_HEAD = 0.04;

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a, b, k = 0.5) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** `phase`: "ask", "cheer" (the reward), "end" (it acts) or "done". `mine`:
 *  the points a person confirmed; `moved`: those moved in this question. */
export const begin = (first, kept = null) => ({ first, skeleton: kept ?? first, queue: ALL, at: 0, phase: kept ? "end" : "ask", mine: [], moved: [], whole: false, before: null });
export const stepOf = (state) => STEPS[state.queue[state.at]];
export const isUnsure = ({ skeleton }, { places }) => places.some((name) => skeleton.sure[name] < UNSURE);

const go = (state, at) => ({ ...state, at, phase: "ask", moved: [], whole: false });

/** Which mark a finger at `p` takes: the one it is on, else one that was not
 *  put down yet, else the nearest. */
export function markAt({ skeleton, moved }, { places }, p) {
  const by = [...places].sort((a, b) => gap(skeleton.points[a], p) - gap(skeleton.points[b], p));
  if (by.length === 0 || gap(skeleton.points[by[0]], p) < NEAR) return by[0] ?? null;
  return by.find((name) => !moved.includes(name)) ?? by[0];
}

/** A mark is where the finger let go. Two marks never change sides: its right
 *  one is always on the picture's left. */
export function put(state, name, p) {
  let skeleton = withPoint(state.skeleton, name, p);
  let moved = [...new Set([...state.moved, name])];
  const { places } = stepOf(state);
  // The picture stays as large as it is until the question is answered.
  const whole = state.whole || isUnsure(state, { places });
  if (places.length === 2) {
    const [right, left] = places.map((place) => skeleton.points[place]);
    if (right[0] > left[0]) {
      skeleton = { ...skeleton, points: { ...skeleton.points, [places[0]]: left, [places[1]]: right } };
      moved = moved.length === 2 ? moved : places.filter((place) => place !== name);
    }
  }
  return { ...state, skeleton, moved, whole };
}

export const swing = (state, swings) => ({ ...state, skeleton: withLimb(state.skeleton, stepOf(state).arm, { swings }) });

/** The answer stands. A chin that was moved makes a new guess of all that
 *  nobody confirmed: shoulders and hands were looked for below the wrong one.
 *  @param guessBelow gives a skeleton for a chin */
export function confirm(state, guessBelow) {
  const { places, arm, shows } = stepOf(state);
  let { skeleton } = state;
  const mine = [...new Set([...state.mine, ...places, arm ?? []].flat())];
  if (state.moved.includes("neck")) {
    const { neck } = skeleton.points;
    const again = guessBelow(neck);
    const { crown } = again.points;
    const old = skeleton;
    // One part that is corrected at the end leaves all others alone.
    if (state.queue === ALL) skeleton = again;
    for (const name of mine) skeleton = old.limbs[name] ? withLimb(skeleton, name, old.limbs[name]) : withPoint(skeleton, name, old.points[name]);
    skeleton = withPoint(skeleton, "crown", neck[1] - crown[1] > LEAST_HEAD ? crown : [neck[0], neck[1] / 2]);
  }
  for (const name of places) skeleton = withPoint(skeleton, name, skeleton.points[name]);
  const next = { ...state, skeleton, mine, before: null };
  return shows ? { ...next, phase: "cheer" } : onward(next);
}
/** From the reward, or an answer without one, to the next question. */
export const onward = (state) => (state.at + 1 < state.queue.length ? go(state, state.at + 1) : { ...state, phase: "end" });

/** One step back; `null` when there is none. */
export function back(state) {
  if (state.phase === "done") return { ...state, phase: "end" };
  if (state.phase !== "ask") return go(state, state.at);
  if (state.at > 0) return go(state, state.at - 1);
  return state.queue === ALL ? state.before : { ...state, phase: "end" };
}
/** All from the first guess; `back` takes that back. */
export const again = (state) => ({ ...begin(state.first), before: state });

/** The questions to ask again for a tap on the acting figure; `null` beside it. */
export function questionsAt({ points: p, limbs }, at) {
  const parts = [
    [["chin"], p.neck], [["chin"], mix(p.neck, p.crown ?? [p.neck[0], p.neck[1] / 2])],
    [["legs"], p.crotch],
  ];
  for (const side of ["R", "L"]) {
    const [shoulder, hand, foot] = ["shoulder", "hand", "foot"].map((name) => p[name + side]);
    const arm = limbs[`arm${side}`] ? ["hands", `arm${side}`] : ["hands"];
    parts.push([["shoulders"], shoulder], [arm, mix(shoulder, hand)], [arm, hand], [["feet"], mix(p.crotch, foot, 0.6)], [["feet"], foot]);
  }
  const [queue, far] = parts.map(([steps, place]) => [steps, gap(place, at)]).reduce((a, b) => (b[1] < a[1] ? b : a));
  return far > FAR ? null : queue;
}
export const askAgain = (state, queue) => ({ ...go(state, 0), queue });

/** What of the picture a question shows: `{ x, y, w, h }`, its middle and its
 *  least size in parts of the height. `wide`: the picture's own width. */
export function frameOf(state, wide) {
  const whole = { x: 0, y: 0.5, w: wide + 0.08, h: 1.14 };
  if (state.phase === "end" || state.phase === "done") return { x: 0, y: 0.44, w: 0.8, h: 1.24 };
  const step = stepOf(state);
  const { points } = state.skeleton;
  if (state.phase === "cheer") return step.shows === "nod" ? { x: points.neck[0], y: points.neck[1] + 0.12, w: 0.5, h: 0.7 } : whole;
  if (state.whole || isUnsure(state, step)) return whole;
  if (step.arm) {
    const [a, b] = ["shoulder", "hand"].map((name) => points[name + step.arm.at(-1)]);
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, w: 0.5, h: Math.abs(a[1] - b[1]) + 0.35 };
  }
  const list = step.places.map((name) => points[name]);
  const [x, y] = mix(list[0], list.at(-1));
  const spread = Math.abs(list[0][0] - list.at(-1)[0]);
  const [w, h] = step.places[0] === "crotch" ? [0.5, 0.6] : [spread + 0.24, Math.max(0.42, Math.abs(list[0][1] - list.at(-1)[1]) + 0.26)];
  return { x, y, w, h };
}
