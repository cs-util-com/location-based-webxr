/**
 * A skeleton for the drawing of a step, which is seen from the side: the body
 * as the figure's own skeleton has it, the head, the hands and the legs as the
 * drawing shows them.
 *
 * Sidecar: `step-guess.ts.md`.
 */

import { lowerMedian } from "gps-plus-slam-app-framework/utils/median";
import { MathUtils } from "three";
import {
  groundOf,
  runsIn,
  toCell,
  toSpot,
  type Ground,
  type Run,
} from "./figure-ground";
import type { Pixels } from "./figure-picture";
import type { StepFeet, PaintedFoot } from "./figure-walk";
import { findHead } from "./head-finder";
import type { Side, Skeleton, Spot } from "./skeleton";
import { guessSkeleton } from "./skeleton-guess";

/** How high the picture of the step is, and how much further up it reaches than
 *  that of the figure, in heights of that one. */
interface StepPlace {
  readonly high: number;
  readonly above: number;
}

export interface StepSkeleton {
  readonly skeleton: Skeleton;
  readonly feet: StepFeet;
}

// Lengths are parts of the picture's height.
const LEG = {
  /** What stands on the ground begins no higher, and is no thinner. */
  sole: 0.09,
  thin: 0.025,
  /** The legs are apart up to here at least, and are not looked for further. */
  parted: 0.12,
  highest: 0.45,
  /** A leg that gets so many times as wide goes over into something else. */
  wider: 1.9,
} as const;
/** The ankle is where the leg is thinnest between these over the lowest of its
 *  foot: one that stands on its toes has it higher. */
const ANKLE = { least: 0.05, most: 0.11 } as const;
/** A leg turns so far over where it comes out of the clothes, and is no shorter
 *  than that. */
const HIP = { over: 0.08, leg: 0.16 } as const;
/** No foot is painted tipped further, radians. */
const MOST_TIP = 0.6;
/** The feet of a step are so far apart. */
const LEAST_STEP = 0.1;
/** Seen from the side the shoulders and hips are so much nearer. */
const NARROWER = 0.8;

const { clamp, lerp } = MathUtils;
const wide = ([from, to]: Run): number => to - from;
const middle = ([from, to]: Run): number => (from + to) / 2;
const isOver = (a: Run, b: Run): boolean => a[0] < b[1] && b[0] < a[1];

/** One leg from its sole up to where it goes over into the body: its stretch in
 *  each row. */
interface SeenLeg {
  readonly bottom: number;
  readonly rows: readonly Run[];
  /** In so many of them the other leg is seen beside it. */
  readonly parted: number;
}

/** The two legs from left to right; `null` when they are not seen apart. */
function legsIn(ground: Ground): readonly [SeenLeg, SeenLeg] | null {
  const { h } = ground;
  let bottom = h - 1;
  while (bottom > 0 && runsIn(ground, bottom).length === 0) bottom--;
  const start = Math.round(bottom - LEG.sole * h);
  const own = runsIn(ground, start)
    .filter((run) => wide(run) >= LEG.thin * h)
    .sort((a, b) => wide(b) - wide(a))
    .slice(0, 2)
    .sort((a, b) => a[0] - b[0]);
  if (own.length < 2) return null;
  const [a, b] = own as [Run, Run];
  const down = (from: Run, other: Run) => {
    const rows: Run[] = [];
    let [now, beside, parted] = [from, other, 0];
    for (let y = start + 1; y <= bottom; y++) {
      const runs = runsIn(ground, y);
      const widestAt = (last: Run): Run | undefined =>
        runs
          .filter((run) => isOver(run, last))
          .sort((p, q) => wide(q) - wide(p))[0];
      const next = widestAt(now);
      if (next === undefined) break;
      const its = widestAt(beside);
      // Feet that touch are one again.
      if (next !== its) parted++;
      rows.push(next);
      now = next;
      beside = its ?? beside;
    }
    return { rows, parted };
  };
  const up = (from: Run, other: Run): Run[] => {
    const rows = [from];
    let [now, beside] = [from, other];
    for (let y = start - 1; y > bottom - LEG.highest * h; y--) {
      const runs = runsIn(ground, y);
      const next = runs.find((run) => isOver(run, now));
      const its = runs.find((run) => isOver(run, beside));
      if (next === undefined || next === its) break;
      const usual = lowerMedian(rows.map(wide));
      if (rows.length > 5 && wide(next) > LEG.wider * usual) break;
      rows.push(next);
      now = next;
      beside = its ?? beside;
    }
    return rows;
  };
  const legs = [
    [a, b],
    [b, a],
  ].map(([one, other]): SeenLeg => {
    const lower = down(one!, other!);
    const upper = up(one!, other!);
    return {
      bottom: start + lower.rows.length,
      rows: [...lower.rows.reverse(), ...upper],
      parted: lower.parted + upper.length,
    };
  });
  const isParted = legs.every(({ parted }) => parted >= LEG.parted * h);
  return isParted ? (legs as unknown as [SeenLeg, SeenLeg]) : null;
}

interface SeenFoot extends PaintedFoot {
  /** The ankle, in cells. */
  readonly at: Spot;
  /** How much further its toes reach to the right than its heel to the left. */
  readonly toRight: number;
  /** The row where the leg goes over into the body. */
  readonly top: number;
  /** The middle of the leg at a row, if it is seen there. */
  readonly legAt: (row: number) => number | null;
}

function footOf({ h }: Ground, { bottom, rows }: SeenLeg): SeenFoot {
  const [least, most] = [ANKLE.least * h, ANKLE.most * h].map(Math.round) as [
    number,
    number,
  ];
  let up = least;
  const last = Math.min(most, rows.length - 1);
  for (let n = least; n <= last; n++) {
    if (wide(rows[n]!) < wide(rows[up]!)) up = n;
  }
  const ankle: Spot = [middle(rows[up]!), bottom - up];
  // The edge that stands: the lowest cell of each column under the ankle.
  const lowest = new Map<number, number>();
  for (let n = up; n >= 0; n--) {
    for (let x = rows[n]![0]; x < rows[n]![1]; x++) lowest.set(x, bottom - n);
  }
  const under = [...lowest].sort(([p], [q]) => p - q);
  const [left, right] = [under[0]![0], under.at(-1)![0] + 1];
  // Neither the round heel nor the tips of the toes are part of the sole.
  const edge = 0.15 * (right - left);
  const sole = under.filter(([x]) => x >= left + edge && x <= right - edge);
  const mean = (of: 0 | 1): number =>
    sole.reduce((sum, one) => sum + one[of], 0) / Math.max(1, sole.length);
  const [mx, my] = [mean(0), mean(1)];
  let [xy, xx] = [0, 0];
  for (const [x, y] of sole) {
    xy += (x - mx) * (y - my);
    xx += (x - mx) ** 2;
  }
  // Rows go down: a sole that rises to the right has its toes up.
  const slope = xx > 0 ? -xy / xx : 0;
  const tip = clamp(Math.atan(slope), -MOST_TIP, MOST_TIP);
  const solesY = my - slope * (ankle[0] - mx);
  const high = ((solesY + 1 - ankle[1]) * Math.cos(tip)) / h;
  return {
    ...{ at: ankle, tip, ankle: clamp(high, 0.03, ANKLE.most) },
    top: bottom - rows.length,
    toRight: right - ankle[0] - (ankle[0] - left),
    legAt(row) {
      const run = rows[bottom - Math.round(row)];
      return run ? middle(run) : null;
    },
  };
}

/** What the drawing alone shows; made once. `null` when no walk can be made of
 *  it: its legs are not seen apart, or it goes to the left. */
export interface SeenStep {
  readonly ground: Ground;
  readonly feet: Readonly<Record<Side, SeenFoot>>;
  readonly guess: Skeleton;
}

export function seenStep(pixels: Pixels): SeenStep | null {
  const head = findHead(pixels);
  if (head === null) return null;
  const ground = groundOf(pixels);
  const legs = legsIn(ground);
  if (legs === null) return null;
  const [R, L] = legs.map((leg) => footOf(ground, leg)) as [SeenFoot, SeenFoot];
  const isStep = L.at[0] - R.at[0] >= LEAST_STEP * ground.h;
  if (!isStep || R.toRight + L.toRight <= 0) return null;
  return {
    ...{ ground, feet: { R, L } },
    guess: guessSkeleton(pixels, head.layout, head.sure),
  };
}

/** The skeleton of that drawing for the figure whose own one is `front`. */
export function stepSkeleton(
  { ground, feet, guess }: SeenStep,
  front: Skeleton,
  { high, above }: StepPlace,
): StepSkeleton {
  const of = (y: number): number => (y + above) / high;
  const { points } = front;
  const { points: own } = guess;
  // Under a skirt the legs begin lower than the body bends: what hangs before
  // them hardly moves then.
  const outOf = (feet.R.top + feet.L.top) / 2;
  const ankles = Math.min(feet.R.at[1], feet.L.at[1]);
  const over = [outOf, ankles].map((row) => toSpot(ground, 0, row)[1]);
  const hipY = Math.max(
    of(points.hips[1]),
    Math.min(over[0]! - HIP.over, over[1]! - HIP.leg),
  );
  const hipsY = lerp(of(points.hips[1]), hipY, 0.5);
  const mid = own.neck[0];
  const stands = (feet.R.at[0] + feet.L.at[0]) / 2;
  const standsX = toSpot(ground, stands, 0)[0];
  // The body leans from over the feet to the neck.
  const hips: Spot = [lerp(standsX, mid, 0.6), hipsY];
  const half = (a: Spot, b: Spot): number =>
    ((Math.abs(b[0] - a[0]) / 2) * NARROWER) / high;
  const hipWide = half(points.hipR, points.hipL);
  const legOf = (side: Side) => {
    const foot = feet[side];
    const ankle = toSpot(ground, ...foot.at);
    const way = side === "R" ? -1 : 1;
    const hip: Spot = [hips[0] + way * hipWide, hipY];
    const kneeY = lerp(hip[1], ankle[1], 0.52);
    const seen = foot.legAt(toCell(ground, [0, kneeY])[1]);
    const straight = lerp(hip[0], ankle[0], 0.52);
    // Both ways to it are wrong a little: between them is best.
    const kneeX =
      seen === null
        ? straight
        : lerp(straight, toSpot(ground, seen, 0)[0], 0.5);
    return { hip, knee: [kneeX, kneeY] as Spot, ankle };
  };
  const [legR, legL] = [legOf("R"), legOf("L")];
  const rounded = ([x, y]: Spot): Spot => [
    Math.round(x * 1e4) / 1e4,
    Math.round(y * 1e4) / 1e4,
  ];
  const skeleton: Skeleton = {
    points: {
      ...own,
      hips: rounded(hips),
      ...{ hipR: rounded(legR.hip), hipL: rounded(legL.hip) },
      ...{ kneeR: rounded(legR.knee), kneeL: rounded(legL.knee) },
      ...{ footR: rounded(legR.ankle), footL: rounded(legL.ankle) },
    },
    limbs: {
      armR: { swings: true, front: true },
      armL: { swings: true, front: true },
      // To the right walks who has the own right side at the viewer.
      legR: { swings: true, front: true },
      legL: { swings: true, front: false },
    },
    sure: guess.sure,
    held: guess.held ?? {},
  };
  const painted = ({ ankle, tip }: SeenFoot): PaintedFoot => ({ ankle, tip });
  return { skeleton, feet: { R: painted(feet.R), L: painted(feet.L) } };
}
