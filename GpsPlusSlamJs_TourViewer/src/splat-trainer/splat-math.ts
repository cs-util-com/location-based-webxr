/**
 * The small helpers the splat trainer's planning modules share: the
 * distance between two points, the guard for a positive setting, an
 * even choice from a list and the rounding of saved numbers.
 *
 * @see splat-math.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";

/** Euclidean distance between two points (m). */
export function distance(a: Vector3, b: Vector3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

/** `value` to two decimals: a centimetre of a length in metres, a hundredth
 *  of a direction. Never -0, which JSON writes as 0. */
export const toHundredth = (value: number): number =>
  Math.round(value * 100) / 100 + 0;

/** Throws a RangeError naming `name` unless `value` is positive and finite
 *  (NaN, 0, negatives and infinities are refused). */
export function requirePositive(name: string, value: number): void {
  if (!(value > 0) || !Number.isFinite(value)) {
    throw new RangeError(
      `${name} must be a positive finite number, got ${String(value)}`,
    );
  }
}

/**
 * At most `max` of `items`, spread evenly over them in their order: the
 * first and the last are kept and the steps between kept items differ by
 * at most one. All of them when they are not more than `max`; the first
 * alone for a `max` of 1. Throws a RangeError for a `max` below 1.
 */
export function evenlySpaced<T>(items: readonly T[], max: number): T[] {
  if (!(max >= 1)) {
    throw new RangeError(`max must be at least 1, got ${String(max)}`);
  }
  const count = Math.floor(max);
  if (items.length <= count) return [...items];
  if (count === 1) return items.slice(0, 1);
  const last = items.length - 1;
  const kept = new Set(
    Array.from({ length: count }, (_, k) =>
      Math.round((k * last) / (count - 1)),
    ),
  );
  return items.filter((_, i) => kept.has(i));
}
