/**
 * A first skeleton from the outline and the proportions of a body, and from the
 * colour of its face where the outline does not tell.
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
import { handOnThing, withGuessedHeld } from "./held-guess";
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
/** An arm with what it holds reaches further than `reach`. The thing begins
 *  where the way is thinnest between `from` and `to`, looked at in steps, and
 *  the hand is the last place before that which is so many times `thicker`. The
 *  middle of the fist is no further from there than `fist`. */
const BLADE = {
  ...{ reach: 0.5, from: 0.2, to: 0.45, step: 0.0125 },
  ...{ thicker: 1.2, fist: 0.045 },
};
/** A bare hand is a patch of the face's colour that begins so near to the end of
 *  the arm. One that reaches further than `long` is a whole arm or a figure of
 *  one colour, and tells nothing. */
const PALM = { near: 0.02, long: 0.15 };
/** A way that is no longer than this by going through the hand does so. */
const THROUGH = 0.03;
/** Of the lower arm's way, so much must stand free of the body. */
const FREE = 0.35;
/** Where a head without a neck ends: the figure gets this many times wider
 *  within a short way, and stays so. */
const CHIN = { wider: 1.7, within: 0.035, stays: 0.12, head: 0.08 };
/** The colour that at least `most` of the head has, in the middle of it and
 *  so far to both sides. `near`: how far another one is from it at most, in
 *  parts of red and green in the whole: light and shadow do not count. What is
 *  darker than `ink`, the sum of red, green and blue, is a drawn line. */
const FACE = { most: 0.4, aside: 0.09, near: 0.04, ink: 120 };
/** A narrow place that is over `wide` as wide as the head is thick is a jaw
 *  under ears or a brim, no neck. The chin before the body is seen by its
 *  colour alone. It is looked for so far to both sides of the middle, over a
 *  nose or a mouth of at most `gap`, and no lower than `lowest` below the crown:
 *  there it is a bare chest. The neck is so far `above` its end, and the
 *  shoulders so far below the neck. */
const JAW = {
  ...{ wide: 0.66, aside: 0.05, gap: 0.11, lowest: 0.45 },
  ...{ above: 0.01, shoulders: 0.02 },
};
const CROTCH = { deepest: 0.12, highest: 0.62 };
/** How far the hips are above where the legs part. Between neck and feet that
 *  is no lower than `lowest`: below it a coat or a cloth hides the legs, and
 *  the hips are where a body has them, as when nothing is seen. A cloth that
 *  hangs between legs that are seen is short, and its belt sits `loin` down. */
const HIPS = { above: 0.035, lowest: 0.62, else: 0.4, loin: 0.45 };
/** The place of the head is found once more where the figure is thick: a head
 *  is at least half as wide as `thick`, `aside` of where the figure stands at
 *  most, and with its neck about so `tall`. A neck that was seen further than
 *  `off` from it is that of a wrist or a waist. */
const HEAD = { thick: 0.034, neck: 0.017, aside: 0.2, tall: 0.155, off: 0.06 };
/** A foot that is not seen is at least and at most so far aside. */
const FOOT = { least: 0.055, most: 0.12 };
/** A hand hangs at most this far below the hips. */
const HAND_BELOW = 0.12;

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

const middleOf = ({ w }: Ground, i: number): Spot => [
  (i % w) + 0.5,
  Math.floor(i / w) + 0.5,
];

/** Where the legs part, going up from the feet; `null` under a robe. A cloth
 *  that hangs between them hides it: then it is over the middle of the feet. */
function crotchOf(
  ground: Ground,
  mid: number,
  bottom: number,
  tall: number,
): { readonly at: Spot; readonly isHidden: boolean } | null {
  const open = (y: number): number | null => {
    const runs = runsIn(ground, y).filter(([a, b]) => b - a > 0.02 * tall);
    const left = runs.filter(([, to]) => to <= mid + 0.06 * tall).at(-1);
    const right = runs.find(
      ([from]) => from >= mid - 0.06 * tall && from >= (left?.[1] ?? Infinity),
    );
    // Over the hips the body itself is between the two: those are arms.
    const isParted = runs.every(
      ([a, b]) => b <= (left?.[1] ?? 0) || a >= (right?.[0] ?? 0),
    );
    return left && right && isParted && right[0] - left[1] >= 1
      ? (left[1] + right[0]) / 2
      : null;
  };
  let y = Math.round(bottom - 0.1 * tall);
  let x = open(y);
  if (x === null) return null;
  const between = x;
  let isHidden = false;
  while (y > bottom - CROTCH.highest * tall) {
    const up = open(y - 1);
    if (up === null) break;
    [x, y] = [up, y - 1];
    // Neither leg: it has clear ground on both sides.
    const runs = runsIn(ground, y);
    const i = runs.findIndex(([a, b]) => a <= between && between < b);
    isHidden ||= i > 0 && i < runs.length - 1;
  }
  return bottom - y >= CROTCH.deepest * tall
    ? { at: [isHidden ? between : x, y], isHidden }
    : null;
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

type IsFace = (cell: number) => boolean;
type HeadPlace = Pick<Body, "mid" | "neck" | "tall"> & {
  readonly crown: number;
};

/** Which cells have the colour of the face; `null` when the head has none that
 *  most of it has, or the picture is an outline without colours. */
function faceIn(
  { w, h, solid }: Ground,
  { data, width, height }: Pixels,
  { mid, crown, neck, tall }: HeadPlace,
): IsFace | null {
  /** Red and green, as parts; `null` for a line and for nothing. */
  const colours = Array.from(solid, (on, i): Spot | null => {
    const x = Math.floor((((i % w) + 0.5) * width) / w);
    const y = Math.floor(((Math.floor(i / w) + 0.5) * height) / h);
    const at = 4 * (y * width + x);
    const [red, green] = [data[at]!, data[at + 1]!];
    const sum = red + green + data[at + 2]!;
    return on === 0 || sum <= FACE.ink ? null : [red / sum, green / sum];
  });
  const isLike = (a: Spot | null, b: Spot): boolean =>
    a !== null && Math.hypot(a[0] - b[0], a[1] - b[1]) <= FACE.near;
  const head = colours.filter((colour, i): colour is Spot => {
    const isHead = i >= Math.round(crown) * w && i < Math.round(neck) * w;
    const aside = Math.abs((i % w) + 0.5 - mid);
    return isHead && aside <= FACE.aside * tall && colour !== null;
  });
  let face: Spot | null = null;
  let most = FACE.most * head.length;
  // Any of its many cells stands for a colour: every 7th is asked.
  for (let i = 0; i < head.length; i += 7) {
    const like = head.filter((one) => isLike(one, head[i]!)).length;
    if (like > most) [face, most] = [head[i]!, like];
  }
  const own = face;
  return own && ((i) => isLike(colours[i] ?? null, own));
}

/** Where the colour of the face ends under a jaw that was taken for a neck;
 *  `null` when the neck is one, or the colour does not end there. */
function chinByColour(
  ground: Ground,
  depth: Float32Array,
  isFace: IsFace,
  { mid, crown, neck, tall }: HeadPlace,
): number | null {
  const { w, solid } = ground;
  const near = Math.round(CHIN.within * tall);
  const seam = Math.round(neck);
  let narrow = Infinity;
  for (let y = seam - near; y <= seam + near; y++) {
    const [from, to] = nearest(runsIn(ground, y), mid);
    narrow = Math.min(narrow, to - from);
  }
  /** The cells of a row next to the middle. */
  const middleAt = (y: number): number[] => {
    const reach = Math.round(JAW.aside * tall);
    const from = y * w + Math.round(mid) - reach;
    return Array.from({ length: 2 * reach }, (_, i) => from + i);
  };
  let thick = 0;
  for (let y = Math.round(crown); y < seam; y++) {
    for (const i of middleAt(y)) thick = Math.max(thick, depth[i] ?? 0);
  }
  if (narrow <= JAW.wide * 2 * thick) return null;
  const lowest = Math.round(crown + JAW.lowest * tall);
  let last = seam;
  for (let y = seam; y <= lowest && y - last <= JAW.gap * tall; y++) {
    const row = middleAt(y).filter((i) => solid[i] === 1);
    if (2 * row.filter(isFace).length > row.length) last = y;
  }
  const chin = last - JAW.above * tall;
  return last < lowest && chin > neck ? chin : null;
}

/** The middle of the bare hand that ends at `end`: fingers reach far beyond
 *  it. `end` itself when no patch of the face's colour is a hand there. */
function palmOf(ground: Ground, isFace: IsFace, end: Spot, tall: number): Spot {
  const { w, solid } = ground;
  const [x, y] = end;
  const seeds: number[] = [];
  const isOwn = (i: number): boolean => solid[i] === 1 && isFace(i);
  solid.forEach((_, i) => {
    const [cx, cy] = middleOf(ground, i);
    const isNear = Math.hypot(cx - x, cy - y) <= PALM.near * tall;
    if (isNear && isOwn(i)) seeds.push(i);
  });
  const { far } = spread(ground, seeds, isOwn);
  let [count, sumX, sumY, long] = [0, 0, 0, 0];
  far.forEach((way, i) => {
    if (way === Infinity) return;
    long = Math.max(long, way);
    count += 1;
    sumX += i % w;
    sumY += Math.floor(i / w);
  });
  const isHand = count > 0 && long <= PALM.long * tall;
  return isHand ? [sumX / count + 0.5, sumY / count + 0.5] : end;
}

/** The highest thick place over where the figure stands that hangs on its body
 *  by something as thick as a neck. A bow beside the head is thin, a knob is on
 *  a thin staff, a shield is lower. */
function headAt(
  ground: Ground,
  depth: Float32Array,
  bottom: number,
): { readonly x: number; readonly top: number } | null {
  const { w, h, solid } = ground;
  const low = Math.floor(0.92 * bottom);
  const isBody = (i: number): boolean => depth[i]! >= HEAD.neck * h;
  const feet: number[] = [];
  for (let i = low * w; i < (bottom + 1) * w; i++) {
    if (solid[i] === 1) feet.push(i % w);
  }
  let trunk = 0;
  depth.forEach((d, i) => d > depth[trunk]! && (trunk = i));
  const { far } = spread(ground, [trunk], isBody);
  const stands = (Math.min(...feet) + Math.max(...feet)) / 2;
  for (let y = 0; y < h; y++) {
    const thick: number[] = [];
    for (let x = 0; x < w; x++) {
      const isNear = Math.abs(x - stands) <= HEAD.aside * h;
      const i = y * w + x;
      if (isNear && depth[i]! >= HEAD.thick * h && far[i]! < Infinity) {
        thick.push(x);
      }
    }
    if (thick.length === 0) continue;
    const x = thick[thick.length >> 1]!;
    let top = y;
    while (top > 0 && solid[(top - 1) * w + x] === 1) top--;
    return { x: x + 0.5, top };
  }
  return null;
}

interface Body {
  readonly mid: number;
  readonly neck: number;
  readonly tall: number;
  readonly lowest: number;
  readonly half: number;
}

/** The deepest cell no further than `reach` from the cell `at`. */
function deepestBy(
  { w }: Ground,
  depth: Float32Array,
  at: number,
  reach: number,
): number {
  let best = at;
  depth.forEach((d, i) => {
    const away = Math.hypot(
      (i % w) - (at % w),
      Math.floor(i / w) - Math.floor(at / w),
    );
    if (away <= reach && d > depth[best]!) best = i;
  });
  return best;
}

/** The fist around a blade that is as thick as an arm; `null` when nothing
 *  reaches further than an arm. `far`: the ways from the shoulder. */
function gripOf(
  ground: Ground,
  depth: Float32Array,
  { mid, tall, lowest, half }: Omit<Body, "neck">,
  far: Float32Array,
  side: number,
): Spot | null {
  const { w } = ground;
  const isOut = (i: number): boolean =>
    side * ((i % w) - mid) >= half && i < lowest * w;
  let tip = -1;
  far.forEach((way, i) => {
    if (way < Infinity && isOut(i) && way > (far[tip] ?? 0)) tip = i;
  });
  const reach = far[tip] ?? 0;
  if (reach < BLADE.reach * tall) return null;
  const back = spread(ground, [tip], (i) => far[i]! < Infinity).far;
  /** The deepest cell of each step on the way to the tip. */
  const steps: number[] = [];
  far.forEach((way, i) => {
    if (way > BLADE.to * tall || way + back[i]! > reach + THROUGH * tall)
      return;
    const n = Math.floor(way / (BLADE.step * tall));
    if (depth[i]! > (depth[steps[n]!] ?? 0)) steps[n] = i;
  });
  const deep = steps.map((i) => depth[i]!);
  const from = Math.round(BLADE.from / BLADE.step);
  const thin = Math.min(...deep.slice(from));
  let n = deep.lastIndexOf(thin);
  while (n >= 0 && !(deep[n]! >= BLADE.thicker * thin)) n--;
  const last = steps[n];
  if (last === undefined || !isOut(last)) return null;
  return middleOf(ground, deepestBy(ground, depth, last, BLADE.fist * tall));
}

/** The hand of one side: the end of what is as thick as an arm. */
function handOf(
  ground: Ground,
  depth: Float32Array,
  { mid, neck, tall, lowest, half }: Body,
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
  const grip = gripOf(ground, depth, { mid, tall, lowest, half }, far, side);
  if (grip !== null) return grip;
  let best = -1;
  let most = -Infinity;
  for (let i = 0; i < w * h; i++) {
    const [x, y] = [i % w, Math.floor(i / w)];
    const out = side * (x - mid);
    const way = far[i]!;
    if (way < ARM.least * tall || way > ARM.most * tall) continue;
    if (out < half || y > lowest) continue;
    const score =
      way +
      2.4 * Math.min(out - half, 0.15 * tall) +
      2 * Math.min(depth[i]!, 0.03 * tall);
    if (score > most) [best, most] = [i, score];
  }
  if (best < 0) return null;
  return middleOf(ground, best);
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
  let bottom = h - 1;
  while (bottom > 0 && runsIn(ground, bottom).length === 0) bottom--;
  const seenX = toCell(ground, [layout.neckX ?? 0, 0])[0];
  const head = headAt(ground, depth, bottom);
  const isElsewhere = head !== null && Math.abs(head.x - seenX) > HEAD.off * h;
  const crown = isElsewhere ? head.top : layout.crownTop * h;
  const mid = isElsewhere ? head.x : seenX;
  const tall = bottom - crown;
  const under = isElsewhere ? crown + HEAD.tall * tall : layout.neck * h;
  // A neck that was seen stays: large ears are as wide as shoulders.
  const chin =
    isElsewhere || neckSeen === "neck"
      ? null
      : chinAbove(ground, mid, crown, under, tall);
  const place = { mid, crown, neck: under, tall };
  const isFace = faceIn(ground, pixels, place);
  const jaw =
    isElsewhere || isFace === null
      ? null
      : chinByColour(ground, depth, isFace, place);
  const neck = jaw ?? chin ?? under;

  // A chin before the body hides the neck: the shoulders are beside it.
  const below = jaw === null ? SHOULDER.below : JAW.shoulders;
  const row = Math.round(neck + below * tall);
  const [from, to] = nearest(runsIn(ground, row), mid);
  const half = clamp(
    Math.min(mid - from, to - mid) * SHOULDER.ofHalf,
    SHOULDER.least * tall,
    SHOULDER.most * tall,
  );
  const parted = crotchOf(ground, mid, bottom, tall);
  const [crotchX, crotchY] = parted?.at ?? [mid, bottom - 0.42 * tall];
  const long = bottom - neck;
  const seenY = crotchY - HIPS.above * h;
  const isBare =
    parted !== null && !parted.isHidden && seenY <= neck + HIPS.lowest * long;
  const hidden = parted?.isHidden ? HIPS.loin : HIPS.else;
  const hipsY = isBare ? seenY : neck + hidden * long;
  // On the way from the neck to where the legs part.
  const down = (hipsY - neck) / Math.max(1, crotchY - neck);
  const hipsX = mid + (crotchX - mid) * Math.min(1, down);
  const lowest = hipsY + HAND_BELOW * tall;
  const body: Body = { mid, neck, tall, lowest, half: half * 1.05 };
  const hem = nearest(runsIn(ground, Math.round(bottom - 0.07 * tall)), mid);
  const stride = clamp(
    (hem[1] - hem[0]) / 4,
    FOOT.least * tall,
    FOOT.most * tall,
  );
  const spotOf = ([x, y]: Spot): Spot => toSpot(ground, x, y);

  const hips = spotOf([hipsX, hipsY]);
  const points: Partial<Record<PointName, Spot>> = {
    crown: spotOf([mid, crown]),
    neck: spotOf([mid, neck]),
    hips,
  };
  const sureOfNeck = isElsewhere
    ? 0.3
    : { neck: 0.9, shoulders: 0.6, guess: 0.3 }[neckSeen];
  const sureOfHips = isBare ? 0.9 : 0.3;
  const sure: Partial<Record<PointName, number>> = {
    crown: 0.8,
    neck: chin === null && jaw === null ? sureOfNeck : 0.6,
    hips: sureOfHips,
  };
  const limbs: Partial<Record<LimbName, LimbSettings>> = {};

  for (const name of SIDES) {
    const side = name === "R" ? -1 : 1;
    const shoulder: Spot = [mid + side * half, row];
    const onThing = handOnThing(
      ground,
      shoulder,
      ([x, y]) =>
        side * (x - mid) > half &&
        y > neck &&
        y < lowest &&
        Math.hypot(x - shoulder[0], y - shoulder[1]) < ARM.most * tall,
    );
    const end = onThing ?? handOf(ground, depth, body, shoulder, side);
    const seen = end && isFace ? palmOf(ground, isFace, end, tall) : end;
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
        : [mid + side * stride, bottom - 0.03 * tall],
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
