/**
 * The box a page frames a splat with: per axis from a low to a high
 * percentile of the splats' positions, so the strays every trained splat
 * has do not stretch it.
 *
 * @see splat-bounds.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";

/** An axis-aligned box in the splat's own frame, metres. */
export interface SplatBounds {
  readonly min: Vector3;
  readonly max: Vector3;
}

/** The share of the splats left out at each end of each axis. */
export const BOUNDS_PERCENTILES = { low: 0.01, high: 0.99 } as const;

/** The box, or null when no position is finite. */
export function splatBounds(
  positions: readonly Readonly<Vector3>[],
): SplatBounds | null {
  const finite = positions.filter((p) => p.every(Number.isFinite));
  if (finite.length === 0) return null;
  const ends = ([0, 1, 2] as const).map((axis) => {
    const sorted = Float64Array.from(finite, (p) => p[axis]).sort();
    const last = sorted.length - 1;
    // Rounded outwards, so a handful of splats keeps its whole extent.
    return [
      sorted[Math.floor(BOUNDS_PERCENTILES.low * last)] ?? 0,
      sorted[Math.ceil(BOUNDS_PERCENTILES.high * last)] ?? 0,
    ] as const;
  });
  const [x, y, z] = ends as [Ends, Ends, Ends];
  return { min: [x[0], y[0], z[0]], max: [x[1], y[1], z[1]] };
}

type Ends = readonly [low: number, high: number];
