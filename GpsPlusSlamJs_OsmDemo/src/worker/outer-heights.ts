/**
 * The heights of the ground beyond the near square: read, and judged.
 *
 * They are used whole or not at all. The points are asked of the provider
 * directly, not through the terrain store: the store fills a gap with the
 * average of what arrived and then holds it as a height, so a failed tile
 * would no longer show as missing.
 *
 * @see outer-heights.ts.md
 */

import {
  outerPoints,
  withOuterHeights,
  type ElevationProvider,
  type EnuFrame,
  type HeightfieldData,
  type NearSquare,
  type OuterRing,
} from "osm-h3";

/**
 * The ground beyond the near square: far enough for the user's map cell and
 * its six neighbours, wherever in the cell the user stands.
 */
export const OUTER_RING: OuterRing = { extentM: 5568, spacingM: 48 };

/**
 * The largest difference between near and outer heights along the near
 * square's edge, metres, at the 95th percentile. Two sources that mean the
 * same ground differ by up to about 22 m in mountains; one that measures from
 * another zero differed by 69 m.
 */
export const MAX_EDGE_STEP_M = 30;

/** One point of the outer part with its height above the source's zero. */
export interface OuterHeight {
  readonly x: number;
  readonly y: number;
  readonly onEdge: boolean;
  readonly height: number;
}

/**
 * The outer part's heights, or `undefined` when a single one is missing.
 * Rejects only with the provider's abort.
 */
export async function readOuterHeights(
  provider: ElevationProvider,
  frame: EnuFrame,
  near: NearSquare,
  ring: OuterRing,
  signal?: AbortSignal,
): Promise<readonly OuterHeight[] | undefined> {
  const points = outerPoints(near, ring);
  const heights = await provider.elevationAt(
    points.map((point) => frame.toLatLng(point)),
    signal,
  );
  const outer: OuterHeight[] = [];
  for (const [i, point] of points.entries()) {
    const height = heights[i];
    if (height === undefined || !Number.isFinite(height)) return undefined;
    outer.push({ ...point, height });
  }
  return outer;
}

/** The near square with the outer part, or alone when that does not fit. */
export function withOuterPart(
  near: HeightfieldData,
  ring: OuterRing,
  outer: readonly OuterHeight[] | undefined,
): HeightfieldData {
  if (outer === undefined || !near.hasData) return near;
  if (edgeStepM(near, outer) > MAX_EDGE_STEP_M) return near;
  return withOuterHeights(
    near,
    ring,
    outer.map(({ height }) => height),
  );
}

/** The 95th percentile of the difference along the near square's edge. */
function edgeStepM(
  near: HeightfieldData,
  outer: readonly OuterHeight[],
): number {
  const spacingM = (near.extentM * 2) / (near.side - 1);
  const line = (at: number, centre: number): number =>
    Math.round((at - centre + near.extentM) / spacingM);
  const steps = outer
    .filter(({ onEdge }) => onEdge)
    .map(({ x, y, height }) => {
      const post =
        line(y, near.centreEnu.y) * near.side + line(x, near.centreEnu.x);
      return Math.abs(height - (near.heights[post] ?? NaN));
    })
    .sort((a, b) => a - b);
  return steps[Math.floor(steps.length * 0.95)] ?? Infinity;
}
