// The rough skeleton of a flat figure: which points there are, which of them a
// person marks, and what follows from those. A point is `[x, y]` in parts of
// the picture's height, x from its middle and y from its top. R and L are the
// figure's own right and left: its right hand is on the picture's left.
import { cellAt, depthOf, spread, toPoint } from "./ground.js";

export const MARKED = ["neck", "shoulderR", "shoulderL", "handR", "handL", "crotch", "footR", "footL"];
export const DERIVED = ["crown", "hipR", "hipL", "elbowR", "elbowL", "kneeR", "kneeL"];
export const LIMBS = {
  armR: ["shoulderR", "elbowR", "handR"],
  armL: ["shoulderL", "elbowL", "handL"],
  legR: ["hipR", "kneeR", "footR"],
  legL: ["hipL", "kneeL", "footL"],
};
/** How far below its hip a figure's legs part. */
const HIP_ABOVE = 0.035;

const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** The place half way through the arm: near the middle of what is between its
 *  two ends, inside of the outline. */
function bendOf(ground, depth, a, b) {
  const way = (p) => spread(ground, [cellAt(ground, p)], (i) => ground.solid[i] === 1).far;
  const [fromA, fromB] = [way(a), way(b)];
  let best = -1;
  let least = Infinity;
  for (let i = 0; i < ground.solid.length; i++) {
    const cost = fromA[i] + fromB[i] + Math.abs(fromA[i] - fromB[i]) - Math.min(depth[i], 0.03 * ground.h);
    if (cost < least) [best, least] = [i, cost];
  }
  return best < 0 ? mix(a, b, 0.5) : toPoint(ground, (best % ground.w) + 0.5, Math.floor(best / ground.w) + 0.5);
}

/** Every point of `skeleton`: the marked ones, and of the others those that
 *  nobody moved as they follow from the marked ones. */
export function pointsOf({ points }, ground) {
  const all = { ...points };
  const depth = depthOf(ground);
  all.crown ??= [points.neck[0], points.neck[1] / 2];
  for (const side of ["R", "L"]) {
    const foot = points[`foot${side}`];
    all[`elbow${side}`] ??= bendOf(ground, depth, points[`shoulder${side}`], points[`hand${side}`]);
    all[`hip${side}`] ??= [points.crotch[0] + (foot[0] - points.crotch[0]) * 0.5, points.crotch[1] - HIP_ABOVE];
    all[`knee${side}`] ??= mix(all[`hip${side}`], foot, 0.5);
  }
  return all;
}

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= 4);

/** A skeleton from text that was kept or pasted, or `null` when it is none. */
export function readSkeleton(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (raw?.version !== 1 || !raw.points || !raw.limbs || !MARKED.every((name) => isPoint(raw.points[name]))) return null;
  const points = {};
  for (const name of [...MARKED, ...DERIVED]) if (isPoint(raw.points[name])) points[name] = [...raw.points[name]];
  const limbs = {};
  for (const name of Object.keys(LIMBS)) {
    const { swings, front } = raw.limbs[name] ?? {};
    if (typeof swings !== "boolean" || typeof front !== "boolean") return null;
    limbs[name] = { swings, front };
  }
  const sure = {};
  for (const name of MARKED) sure[name] = Number.isFinite(raw.sure?.[name]) ? Math.max(0, Math.min(1, raw.sure[name])) : 1;
  return { version: 1, points, limbs, sure };
}

/** The same with one point moved. It is sure from now on: a person did it. */
export const withPoint = (skeleton, name, point) => ({
  ...skeleton,
  points: { ...skeleton.points, [name]: point },
  sure: name in skeleton.sure ? { ...skeleton.sure, [name]: 1 } : skeleton.sure,
});
export const withLimb = (skeleton, name, change) => ({ ...skeleton, limbs: { ...skeleton.limbs, [name]: { ...skeleton.limbs[name], ...change } } });

const keyOf = (figure) => `theater-skeleton:${figure}`;
/** The skeleton kept for a figure on this device, `null` without one. */
export function keptSkeleton(figure) {
  try {
    return readSkeleton(localStorage.getItem(keyOf(figure)));
  } catch {
    return null;
  }
}
/** Keeps it; `false` when this browser keeps nothing. */
export function keepSkeleton(figure, skeleton) {
  try {
    localStorage.setItem(keyOf(figure), JSON.stringify(skeleton));
    return true;
  } catch {
    return false;
  }
}
