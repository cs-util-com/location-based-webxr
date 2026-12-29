/**
 * Which point or limb of the skeleton a finger or a mouse has landed on.
 *
 * Sidecar: `point-hit.ts.md`.
 */

import { toLine } from "../../theater/figure-ground";
import {
  LIMB_POINTS,
  LIMBS,
  type LimbName,
  type PointName,
  type Spot,
  type SpotName,
} from "../../theater/skeleton";
import type { Place } from "./canvas-view";

/** How near it has to land, pixels. Wide enough for a thumb, and narrow enough
 *  that most of a figure is still ground to pan on. */
const REACH = {
  point: { touch: 28, mouse: 14 },
  limb: { touch: 16, mouse: 8 },
} as const;

export type SkeletonHit =
  | { readonly is: "point"; readonly name: SpotName }
  | { readonly is: "limb"; readonly name: LimbName };

/** The nearest point, or else the first limb in reach. `points` is where they
 *  are on the canvas; it is empty until there is a figure. */
export function skeletonHit(
  points: ReadonlyMap<SpotName, Place>,
  at: Place,
  isTouch: boolean,
): SkeletonHit | null {
  const kind = isTouch ? "touch" : "mouse";
  let nearest: SpotName | null = null;
  let nearestPx = Infinity;
  for (const [name, { x, y }] of points) {
    const px = Math.hypot(x - at.x, y - at.y);
    if (px < nearestPx) [nearest, nearestPx] = [name, px];
  }
  if (nearest === null) return null;
  if (nearestPx <= REACH.point[kind]) return { is: "point", name: nearest };
  const spotOf = (one: PointName): Spot => {
    const { x, y } = points.get(one)!;
    return [x, y];
  };
  const finger: Spot = [at.x, at.y];
  const limb = LIMBS.find((name) => {
    const [a, b, c] = LIMB_POINTS[name].map(spotOf) as [Spot, Spot, Spot];
    const aside = Math.min(toLine(finger, a, b), toLine(finger, b, c));
    return aside <= REACH.limb[kind];
  });
  return limb === undefined ? null : { is: "limb", name: limb };
}
