// A first skeleton from the outline and the proportions of a body alone.
import { cellAt, depthOf, groundOf, spread, toCell, toPoint } from "./ground.js";
import { MARKED } from "./skeleton.js";

// Lengths are parts of the body, crown to feet.
const SHOULDER = { below: 0.055, least: 0.07, most: 0.15, ofHalf: 0.78 };
/** Thinner than this is a stick or a blade, no arm. */
const THIN = 0.018;
const ARM = { least: 0.12, most: 0.41 };
/** What reaches this far beyond the hand is held by it. */
const HELD = 0.09;
/** Of the lower arm's way, so much must stand free of the body. */
const FREE = 0.35;
/** Where a head without a neck ends: the figure gets this many times wider
 *  within a short way, and stays so. */
const CHIN = { wider: 1.7, within: 0.035, stays: 0.12, head: 0.08 };
const CROTCH = { deepest: 0.12, highest: 0.62, else: 0.42 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** The solid stretches of a row, `[from, to)`. */
function runsIn({ w, solid }, y) {
  const runs = [];
  for (let x = 0, from = -1; x <= w; x++) {
    const on = x < w && solid[y * w + x] === 1;
    if (on && from < 0) from = x;
    if (!on && from >= 0) {
      runs.push([from, x]);
      from = -1;
    }
  }
  return runs;
}
const nearest = (runs, x) => runs.reduce((a, b) => (gap(b, x) < gap(a, x) ? b : a));
const gap = ([from, to], x) => Math.max(0, from - x, x - to);

/** Where the legs part, going up from the feet; `null` under a robe. */
function crotchOf(ground, mid, bottom, tall) {
  const open = (y) => {
    const runs = runsIn(ground, y).filter(([a, b]) => b - a > 0.02 * tall);
    const left = runs.filter(([, to]) => to <= mid + 0.06 * tall).at(-1);
    const right = runs.find(([from]) => from >= mid - 0.06 * tall && from >= (left?.[1] ?? Infinity));
    return left && right && right[0] - left[1] >= 1 ? (left[1] + right[0]) / 2 : null;
  };
  let y = Math.round(bottom - 0.1 * tall);
  let x = open(y);
  if (x === null) return null;
  while (y > bottom - CROTCH.highest * tall) {
    const up = open(y - 1);
    if (up === null) break;
    [x, y] = [up, y - 1];
  }
  return bottom - y >= CROTCH.deepest * tall ? { x, y } : null;
}

/** The head finder takes the waist of a broad figure whose shoulders reach up
 *  to its chin for a neck. The chin is where the shoulders begin, if that is
 *  clearly higher; `null` when they do not. */
function chinAbove(ground, mid, crown, neck, tall) {
  const [near, head] = [Math.round(CHIN.within * tall), Math.round(CHIN.head * tall)];
  const wide = [];
  for (let y = 0; y < neck; y++) {
    const [from, to] = nearest(runsIn(ground, y).concat([[mid, mid]]), mid);
    wide.push(to - from);
  }
  let [best, most] = [null, CHIN.wider];
  for (let y = Math.round(crown) + head; y < neck - CHIN.stays * tall; y++) {
    const own = Math.max(...wide.slice(y - head / 2, y + 1), 1);
    if (own < CHIN.head * 0.8 * tall) continue;
    const by = Math.min(...wide.slice(y + near, y + near + Math.round(CHIN.stays * tall))) / own;
    if (by > most) [best, most] = [y, by];
  }
  return best === null ? null : best + near;
}

/** The hand of one side: the end of what is as thick as an arm. */
function handOf(ground, depth, { mid, neck, tall, crotch, shoulder, half, side }) {
  const { w, h, solid } = ground;
  const start = cellAt(ground, toPoint(ground, ...shoulder));
  // A raised arm goes past the head, never through it.
  const isHead = (i) => i < neck * w && Math.abs((i % w) - mid) < half;
  const isThick = (i) => solid[i] === 1 && depth[i] >= THIN * tall && !isHead(i);
  const { far } = spread(ground, [start], isThick);
  let best = null;
  let most = -Infinity;
  for (let i = 0; i < w * h; i++) {
    const [x, y] = [i % w, Math.floor(i / w)];
    const out = side * (x - mid);
    if (far[i] < ARM.least * tall || far[i] > ARM.most * tall || out < half || y > crotch + 0.02 * tall) continue;
    const score = far[i] + 2.4 * Math.min(out - half, 0.15 * tall) + 2 * Math.min(depth[i], 0.03 * tall);
    if (score > most) [best, most] = [[x + 0.5, y + 0.5], score];
  }
  return best;
}

/** How much of the way from the elbow's height to the hand has clear ground
 *  between arm and body. */
function freeOf({ w, solid }, [sx, sy], [hx, hy], mid) {
  let free = 0;
  const steps = 12;
  for (let n = 0; n < steps; n++) {
    const k = 0.4 + (0.6 * n) / (steps - 1);
    const y = Math.round(sy + (hy - sy) * k);
    const [a, b] = [Math.round(mid + (sx - mid) * 0.5), Math.round(sx + (hx - sx) * k)];
    let clear = false;
    for (let x = Math.min(a, b); x <= Math.max(a, b); x++) clear ||= x >= 0 && x < w && solid[y * w + x] === 0;
    if (clear) free += 1 / steps;
  }
  return free;
}

/**
 * @param {{ data: ArrayLike<number>, width: number, height: number }} pixels
 * @param {{ crownTop: number, neck: number, neckX?: number }} layout where the
 *   head is, as the theater's head finder says it
 * @param {"neck" | "shoulders" | "guess"} neckSeen how it was found
 * @returns a skeleton: `points`, `limbs`, and `sure` from 0 (made up) to 1 for
 *   each point
 */
export function guessSkeleton(pixels, layout, neckSeen = "neck") {
  const ground = groundOf(pixels);
  const { h } = ground;
  const depth = depthOf(ground);
  const crown = layout.crownTop * h;
  const mid = toCell(ground, [layout.neckX ?? 0, 0])[0];
  let bottom = h - 1;
  while (bottom > 0 && runsIn(ground, bottom).length === 0) bottom--;
  const tall = bottom - crown;
  const chin = chinAbove(ground, mid, crown, layout.neck * h, tall);
  const neck = chin ?? layout.neck * h;

  const row = Math.round(neck + SHOULDER.below * tall);
  const [from, to] = nearest(runsIn(ground, row).concat([[mid, mid]]), mid);
  const half = clamp(Math.min(mid - from, to - mid) * SHOULDER.ofHalf, SHOULDER.least * tall, SHOULDER.most * tall);
  const parted = crotchOf(ground, mid, bottom, tall);
  const crotch = parted ?? { x: mid, y: bottom - CROTCH.else * tall };
  const found = {
    neck: [mid, neck],
    crown: [mid, crown],
    crotch: [crotch.x, crotch.y],
  };
  const sure = { neck: chin === null ? { neck: 0.9, shoulders: 0.6, guess: 0.3 }[neckSeen] : 0.6, crotch: parted ? 0.9 : 0.3 };
  const limbs = {};

  const hem = nearest(runsIn(ground, Math.round(bottom - 0.07 * tall)), mid);
  for (const [name, side] of [["R", -1], ["L", 1]]) {
    const shoulder = [mid + side * half, row];
    const hand = handOf(ground, depth, { mid, neck, tall, crotch: crotch.y, shoulder, half: half * 1.05, side });
    const at = hand ?? [mid + side * half * 1.3, neck + 0.36 * tall];
    const free = hand ? freeOf(ground, shoulder, at, mid) : 0;
    const { far } = spread(ground, [cellAt(ground, toPoint(ground, ...shoulder))], (i) => ground.solid[i] === 1);
    const own = far[cellAt(ground, toPoint(ground, ...at))];
    // Beyond the hand and out on its side: something it holds.
    let held = 0;
    far.forEach((d, i) => {
      const [x, y] = [i % ground.w, Math.floor(i / ground.w)];
      if (d < Infinity && side * (x - mid) > half && y < crotch.y + 0.1 * tall && Math.hypot(x - at[0], y - at[1]) < 0.35 * tall) held = Math.max(held, d - own);
    });
    const hangs = at[1] > shoulder[1] + 0.2 * tall;
    found[`shoulder${name}`] = shoulder;
    found[`hand${name}`] = at;
    sure[`shoulder${name}`] = 0.6;
    sure[`hand${name}`] = hand ? 0.4 + 0.5 * free : 0.1;
    limbs[`arm${name}`] = { swings: hand !== null && hangs && free >= FREE && held < HELD * tall, front: true };

    // The foot: the middle of what stands on the ground on this side.
    const low = [];
    for (let y = Math.round(crotch.y + 0.3 * (bottom - crotch.y)); y <= bottom; y++) {
      for (const [a, b] of runsIn(ground, y)) if (side * ((a + b) / 2 - crotch.x) > 0 && b - a > 0.02 * tall) low.push([y, a, b]);
    }
    const sole = low.at(-1)?.[0] ?? bottom;
    const ankle = low.filter(([y]) => y <= sole - 0.045 * tall).at(-1);
    found[`foot${name}`] = parted && ankle ? [(ankle[1] + ankle[2]) / 2, ankle[0]] : [mid + (side * (hem[1] - hem[0])) / 4, bottom - 0.03 * tall];
    sure[`foot${name}`] = parted && ankle ? 0.85 : 0.35;
    limbs[`leg${name}`] = { swings: true, front: false };
  }
  const points = {};
  for (const name of [...MARKED, "crown"]) points[name] = toPoint(ground, ...found[name]).map((v) => Math.round(v * 1e4) / 1e4);
  return { version: 1, points, limbs, sure };
}
