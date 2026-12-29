/**
 * A first skeleton from the outline and the proportions of a body alone.
 *
 * Sidecar: `skeleton-guess.ts.md`.
 */

import { MathUtils } from "three";
import {
  cellAt,
  depthOf,
  groundOf,
  spread,
  toCell,
  toSpot,
  type Ground,
} from "./figure-ground";
import type { Pixels } from "./figure-picture";
import type { FigureLayout } from "./figure-warp";
import type { FoundHead } from "./head-finder";
import { withGuessedHeld } from "./held-guess";
import {
  POINTS,
  SIDES,
  type LimbName,
  type LimbSettings,
  type PointName,
  type Skeleton,
  type Spot,
} from "./skeleton";

// Lengths are parts of the body, crown to feet.
const SHOULDER = { below: 0.055, least: 0.07, most: 0.15, ofHalf: 0.78 };
/** Thinner than this is a stick or a blade, no arm. */
const THIN = 0.018;
const ARM = { least: 0.12, most: 0.41 };
/** What reaches this far beyond the hand is held by it. */
const HELD = 0.09;
/** A way that is no longer than this by going through the hand does so. */
const THROUGH = 0.03;
/** Of the lower arm's way, so much must stand free of the body. */
const FREE = 0.35;
/** Where a head without a neck ends: the figure gets this many times wider
 *  within a short way, and stays so. */
const CHIN = { wider: 1.7, within: 0.035, stays: 0.12, head: 0.08 };
const CROTCH = { deepest: 0.12, highest: 0.62, else: 0.42 };
/** How far the hips are above where the legs part. */
const HIPS_ABOVE = 0.035;

const { clamp } = MathUtils;
type Run = readonly [from: number, to: number];

/** The solid stretches of a row, `[from, to)`. */
function runsIn({ w, solid }: Ground, y: number): Run[] {
  const runs: Run[] = [];
  for (let x = 0, from = -1; x <= w; x++) {
    const isOn = x < w && solid[y * w + x] === 1;
    if (isOn && from < 0) from = x;
    if (!isOn && from >= 0) {
      runs.push([from, x]);
      from = -1;
    }
  }
  return runs;
}
const gap = ([from, to]: Run, x: number): number =>
  Math.max(0, from - x, x - to);
/** The one next to `x`; an empty one there without any. */
const nearest = (runs: readonly Run[], x: number): Run =>
  runs.reduce<Run | null>(
    (a, b) => (a === null || gap(b, x) < gap(a, x) ? b : a),
    null,
  ) ?? [x, x];

/** Where the legs part, going up from the feet; `null` under a robe. */
function crotchOf(
  ground: Ground,
  mid: number,
  bottom: number,
  tall: number,
): Spot | null {
  const open = (y: number): number | null => {
    const runs = runsIn(ground, y).filter(([a, b]) => b - a > 0.02 * tall);
    const left = runs.filter(([, to]) => to <= mid + 0.06 * tall).at(-1);
    const right = runs.find(
      ([from]) => from >= mid - 0.06 * tall && from >= (left?.[1] ?? Infinity),
    );
    return left && right && right[0] - left[1] >= 1
      ? (left[1] + right[0]) / 2
      : null;
  };
  let y = Math.round(bottom - 0.1 * tall);
  let x = open(y);
  if (x === null) return null;
  while (y > bottom - CROTCH.highest * tall) {
    const up = open(y - 1);
    if (up === null) break;
    [x, y] = [up, y - 1];
  }
  return bottom - y >= CROTCH.deepest * tall ? [x, y] : null;
}

/** The head finder takes the waist of a broad figure whose shoulders reach up
 *  to its chin for a neck. The chin is where the shoulders begin, if that is
 *  clearly higher; `null` when they do not. */
function chinAbove(
  ground: Ground,
  mid: number,
  crown: number,
  neck: number,
  tall: number,
): number | null {
  const near = Math.round(CHIN.within * tall);
  const head = Math.round(CHIN.head * tall);
  const stays = Math.round(CHIN.stays * tall);
  const wide: number[] = [];
  for (let y = 0; y < neck; y++) {
    const [from, to] = nearest(runsIn(ground, y), mid);
    wide.push(to - from);
  }
  let best: number | null = null;
  let most: number = CHIN.wider;
  for (let y = Math.round(crown) + head; y < neck - stays; y++) {
    const own = Math.max(...wide.slice(Math.floor(y - head / 2), y + 1), 1);
    if (own < CHIN.head * 0.8 * tall) continue;
    const by = Math.min(...wide.slice(y + near, y + near + stays)) / own;
    if (by > most) [best, most] = [y, by];
  }
  return best === null ? null : best + near;
}

interface Body {
  readonly mid: number;
  readonly neck: number;
  readonly tall: number;
  readonly crotchY: number;
  readonly half: number;
}

/** The hand of one side: the end of what is as thick as an arm. */
function handOf(
  ground: Ground,
  depth: Float32Array,
  { mid, neck, tall, crotchY, half }: Body,
  shoulder: Spot,
  side: number,
): Spot | null {
  const { w, h, solid } = ground;
  const start = cellAt(ground, toSpot(ground, ...shoulder));
  // A raised arm goes past the head, never through it.
  const isHead = (i: number): boolean =>
    i < neck * w && Math.abs((i % w) - mid) < half;
  const { far } = spread(
    ground,
    [start],
    (i) => solid[i] === 1 && depth[i]! >= THIN * tall && !isHead(i),
  );
  let best: Spot | null = null;
  let most = -Infinity;
  for (let i = 0; i < w * h; i++) {
    const [x, y] = [i % w, Math.floor(i / w)];
    const out = side * (x - mid);
    const way = far[i]!;
    if (way < ARM.least * tall || way > ARM.most * tall) continue;
    if (out < half || y > crotchY + 0.02 * tall) continue;
    const score =
      way +
      2.4 * Math.min(out - half, 0.15 * tall) +
      2 * Math.min(depth[i]!, 0.03 * tall);
    if (score > most) [best, most] = [[x + 0.5, y + 0.5], score];
  }
  return best;
}

/** How much of the way from the elbow's height to the hand has clear ground
 *  between arm and body. */
function freeOf(
  { w, solid }: Ground,
  [sx, sy]: Spot,
  [hx, hy]: Spot,
  mid: number,
): number {
  const steps = 12;
  let free = 0;
  for (let n = 0; n < steps; n++) {
    const k = 0.4 + (0.6 * n) / (steps - 1);
    const y = Math.round(sy + (hy - sy) * k);
    const a = Math.round(mid + (sx - mid) * 0.5);
    const b = Math.round(sx + (hx - sx) * k);
    let isClear = false;
    for (let x = Math.min(a, b); x <= Math.max(a, b); x++) {
      isClear ||= x >= 0 && x < w && solid[y * w + x] === 0;
    }
    if (isClear) free += 1 / steps;
  }
  return free;
}

/** The place half way through the arm: near the middle of what is between its
 *  two ends, inside of the outline. */
function bendOf(ground: Ground, depth: Float32Array, a: Spot, b: Spot): Spot {
  const { w, h, solid } = ground;
  const wayFrom = (spot: Spot): Float32Array =>
    spread(ground, [cellAt(ground, spot)], (i) => solid[i] === 1).far;
  const [fromA, fromB] = [wayFrom(a), wayFrom(b)];
  let best = -1;
  let least = Infinity;
  for (let i = 0; i < w * h; i++) {
    const [p, q] = [fromA[i]!, fromB[i]!];
    const cost = p + q + Math.abs(p - q) - Math.min(depth[i]!, 0.03 * h);
    if (cost < least) [best, least] = [i, cost];
  }
  return best < 0
    ? mix(a, b, 0.5)
    : toSpot(ground, (best % w) + 0.5, Math.floor(best / w) + 0.5);
}
const mix = (a: Spot, b: Spot, k: number): Spot => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
];

/**
 * A skeleton for the figure in `pixels`. `layout` is where the head finder
 * has its head, and `neckSeen` how it was found.
 */
export function guessSkeleton(
  pixels: Pixels,
  layout: FigureLayout,
  neckSeen: FoundHead["sure"],
): Skeleton {
  const ground = groundOf(pixels);
  const { w, h, solid } = ground;
  const depth = depthOf(ground);
  const crown = layout.crownTop * h;
  const mid = toCell(ground, [layout.neckX ?? 0, 0])[0];
  let bottom = h - 1;
  while (bottom > 0 && runsIn(ground, bottom).length === 0) bottom--;
  const tall = bottom - crown;
  const chin = chinAbove(ground, mid, crown, layout.neck * h, tall);
  const neck = chin ?? layout.neck * h;

  const row = Math.round(neck + SHOULDER.below * tall);
  const [from, to] = nearest(runsIn(ground, row), mid);
  const half = clamp(
    Math.min(mid - from, to - mid) * SHOULDER.ofHalf,
    SHOULDER.least * tall,
    SHOULDER.most * tall,
  );
  const parted = crotchOf(ground, mid, bottom, tall);
  const [crotchX, crotchY] = parted ?? [mid, bottom - CROTCH.else * tall];
  const body: Body = { mid, neck, tall, crotchY, half: half * 1.05 };
  const hem = nearest(runsIn(ground, Math.round(bottom - 0.07 * tall)), mid);
  const spotOf = ([x, y]: Spot): Spot => toSpot(ground, x, y);

  const hips = spotOf([crotchX, crotchY - HIPS_ABOVE * h]);
  const points: Partial<Record<PointName, Spot>> = {
    crown: spotOf([mid, crown]),
    neck: spotOf([mid, neck]),
    hips,
  };
  const sureOfNeck = { neck: 0.9, shoulders: 0.6, guess: 0.3 }[neckSeen];
  const sureOfHips = parted ? 0.9 : 0.3;
  const sure: Partial<Record<PointName, number>> = {
    crown: 0.8,
    neck: chin === null ? sureOfNeck : 0.6,
    hips: sureOfHips,
  };
  const limbs: Partial<Record<LimbName, LimbSettings>> = {};

  for (const name of SIDES) {
    const side = name === "R" ? -1 : 1;
    const shoulder: Spot = [mid + side * half, row];
    const seen = handOf(ground, depth, body, shoulder, side);
    const hand: Spot = seen ?? [mid + side * half * 1.3, neck + 0.36 * tall];
    const free = seen ? freeOf(ground, shoulder, hand, mid) : 0;
    const start = cellAt(ground, spotOf(shoulder));
    const { far } = spread(ground, [start], (i) => solid[i] === 1);
    const own = far[cellAt(ground, spotOf(hand))]!;
    const fromHand = spread(
      ground,
      [cellAt(ground, spotOf(hand))],
      (i) => solid[i] === 1,
    ).far;
    // Beyond the hand and out on its side: something it holds. The way there
    // leads through the hand, unlike that to a broad hip.
    let held = 0;
    far.forEach((way, i) => {
      const [x, y] = [i % w, Math.floor(i / w)];
      if (way === Infinity || side * (x - mid) <= half) return;
      if (y >= crotchY + 0.1 * tall) return;
      if (Math.hypot(x - hand[0], y - hand[1]) >= 0.35 * tall) return;
      if (own + fromHand[i]! > way + THROUGH * tall) return;
      held = Math.max(held, way - own);
    });
    const hangs = hand[1] > shoulder[1] + 0.2 * tall;
    points[`shoulder${name}`] = spotOf(shoulder);
    points[`hand${name}`] = spotOf(hand);
    points[`elbow${name}`] = bendOf(
      ground,
      depth,
      spotOf(shoulder),
      spotOf(hand),
    );
    sure[`shoulder${name}`] = 0.6;
    sure[`hand${name}`] = seen ? 0.4 + 0.5 * free : 0.1;
    sure[`elbow${name}`] = sure[`hand${name}`]!;
    limbs[`arm${name}`] = {
      swings: seen !== null && hangs && free >= FREE && held < HELD * tall,
      front: true,
    };

    // The foot: the middle of what stands on the ground on this side.
    const low: (readonly [y: number, ...Run])[] = [];
    for (
      let y = Math.round(crotchY + 0.3 * (bottom - crotchY));
      y <= bottom;
      y++
    ) {
      for (const [a, b] of runsIn(ground, y)) {
        const isOwn = side * ((a + b) / 2 - crotchX) > 0;
        if (isOwn && b - a > 0.02 * tall) low.push([y, a, b]);
      }
    }
    const sole = low.at(-1)?.[0] ?? bottom;
    const ankle = low.filter(([y]) => y <= sole - 0.045 * tall).at(-1);
    const isSeen = parted !== null && ankle !== undefined;
    const foot = spotOf(
      isSeen
        ? [(ankle[1] + ankle[2]) / 2, ankle[0]]
        : [mid + (side * (hem[1] - hem[0])) / 4, bottom - 0.03 * tall],
    );
    const hip: Spot = [hips[0] + (foot[0] - hips[0]) * 0.5, hips[1]];
    points[`foot${name}`] = foot;
    points[`hip${name}`] = hip;
    points[`knee${name}`] = mix(hip, foot, 0.5);
    sure[`foot${name}`] = isSeen ? 0.85 : 0.35;
    sure[`hip${name}`] = sure[`knee${name}`] = isSeen ? 0.6 : 0.3;
    limbs[`leg${name}`] = { swings: true, front: name === "L" };
  }
  const rounded = (v: number): number => Math.round(v * 1e4) / 1e4;
  const placed = POINTS.map((name) => {
    const [x, y] = points[name]!;
    return [name, [rounded(x), rounded(y)]];
  });
  const bare: Skeleton = {
    points: Object.fromEntries(placed) as Skeleton["points"],
    limbs: limbs as Skeleton["limbs"],
    sure: sure as Skeleton["sure"],
  };
  return { held: {}, ...withGuessedHeld(ground, bare) };
}
