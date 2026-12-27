/**
 * Shortest distances between points and segments in a plane.
 *
 * @see segment-distance.ts.md
 */

import type { PlanarPoint } from "./point-in-ring.js";
import { segmentsIntersect } from "./segment-crossing.js";

/** Shortest distance between two segments, in the units given. */
export function segmentDistance(
  a: PlanarPoint,
  b: PlanarPoint,
  c: PlanarPoint,
  d: PlanarPoint,
): number {
  // Crossing segments are at distance zero, and the endpoint minimum below
  // would report the wrong thing for them.
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointToSegment(a, c, d),
    pointToSegment(b, c, d),
    pointToSegment(c, a, b),
    pointToSegment(d, a, b),
  );
}

/** Shortest distance from `p` to segment `a→b`, in the units given. */
export function pointToSegment(
  p: PlanarPoint,
  a: PlanarPoint,
  b: PlanarPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  // A zero-length step has no direction; the distance to its single point is the
  // only defensible answer.
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared),
        );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
