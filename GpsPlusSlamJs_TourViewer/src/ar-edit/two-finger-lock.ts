/**
 * What two fingers mean: a pinch, a twist or a common shift. Each is measured
 * as a share of its own threshold, the first to reach it wins, and its value
 * starts at zero there. Pure.
 *
 * @see two-finger-lock.ts.md
 */
import { wrapAngle } from "../angle-easing.js";
import type { ScreenPoint } from "../editor3d/gizmo-maths.js";

export type TwoFingerMeaning = "pinch" | "twist" | "shift";

export interface LockThresholds {
  /** The change of the fingers' distance, as a share (0.08: 8 %). */
  readonly pinchShare: number;
  readonly twistDeg: number;
  /** The way of the point between the fingers. */
  readonly shiftPx: number;
}

/** Two fingers on the screen, and how far they have turned since they landed
 *  (degrees, clockwise as seen, past a full turn too). */
export interface FingerPair {
  readonly a: ScreenPoint;
  readonly b: ScreenPoint;
  readonly twistDeg: number;
}

/** Fingers closer than this count as this far apart: their distance means
 *  nothing when they touch. */
const MIN_SPAN_PX = 20;

export const spanPx = ({ a, b }: FingerPair): number =>
  Math.max(MIN_SPAN_PX, Math.hypot(b.x - a.x, b.y - a.y));

export const middleOf = ({ a, b }: FingerPair): ScreenPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/** The pair after both fingers moved. The turn is summed from step to step,
 *  so it goes on past half a circle. */
export function movedPair(
  pair: FingerPair,
  a: ScreenPoint,
  b: ScreenPoint,
): FingerPair {
  const before = Math.atan2(pair.b.y - pair.a.y, pair.b.x - pair.a.x);
  const after = Math.atan2(b.y - a.y, b.x - a.x);
  const step = (wrapAngle(after - before) * 180) / Math.PI;
  return { a, b, twistDeg: pair.twistDeg + step };
}

/** What the fingers mean once a share of its threshold is reached (the
 *  largest, when several are at once); null before. */
export function meaningOf(
  start: FingerPair,
  now: FingerPair,
  thresholds: LockThresholds,
): TwoFingerMeaning | null {
  const ratio = spanPx(now) / spanPx(start);
  const from = middleOf(start);
  const to = middleOf(now);
  const shares: readonly (readonly [TwoFingerMeaning, number])[] = [
    ["pinch", (Math.max(ratio, 1 / ratio) - 1) / thresholds.pinchShare],
    ["twist", Math.abs(now.twistDeg - start.twistDeg) / thresholds.twistDeg],
    ["shift", Math.hypot(to.x - from.x, to.y - from.y) / thresholds.shiftPx],
  ];
  const best = shares.reduce((x, y) => (y[1] > x[1] ? y : x));
  return best[1] >= 1 ? best[0] : null;
}

/** How far the item turns for a twist of the fingers. */
export type TwistGear = "half" | "soft" | "full";

/** The soft gear's speed at the lock, and the twist at which it has reached
 *  the fingers' own speed. */
const SOFT_START = 0.25;
const SOFT_FULL_DEG = 45;

/**
 * The item's turn for `twistDeg` since the lock. `soft` starts at a quarter of
 * the fingers' speed and rises along a smoothstep to their full speed at 45
 * degrees: this is the smoothstep's integral, so neither the turn nor its
 * speed jumps, and it never runs backwards.
 */
export function gearedTurnDeg(twistDeg: number, gear: TwistGear): number {
  if (gear === "full") return twistDeg;
  if (gear === "half") return twistDeg / 2;
  const t = Math.abs(twistDeg);
  const u = Math.min(1, t / SOFT_FULL_DEG);
  const risen =
    SOFT_FULL_DEG * (u ** 3 - u ** 4 / 2) + Math.max(0, t - SOFT_FULL_DEG);
  return Math.sign(twistDeg) * (SOFT_START * t + (1 - SOFT_START) * risen);
}
