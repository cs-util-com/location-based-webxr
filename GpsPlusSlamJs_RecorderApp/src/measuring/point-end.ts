/**
 * When a measured point is done, so that the person never has to decide it.
 *
 * @see point-end.ts.md
 */
import type { PointQuality } from 'gps-plus-slam-app-framework/utils/measured-point';

/** The last ray of a point; after it only a step back helps. It may only
 *  grow: a replay refuses rays past it, also those of an old recording. */
export const MAX_RAYS = 6;

/** Three rays are enough when none misses the point by more than this. How
 *  often a wrong one then goes unnoticed: see the sidecar. */
const CLOSE_DEG = 0.5;
/** With this many rays a good point needs no such agreement. */
const CONFIRMED_RAYS = 4;
/** A point that is still weak is kept as it is: five rays are the most one
 *  spot is worth. */
const WEAK_RAYS = 5;

/**
 * Whether the point of these rays sets itself now. Rays that disagree or do
 * not meet never make a point.
 *
 * @param isOwnView whether the last ray came from a place of its own; one
 *   that repeats an earlier ray confirms nothing, so it ends no good point
 */
export function doesPointEnd(
  quality: PointQuality,
  rayCount: number,
  isOwnView = true
): boolean {
  if (quality.state !== 'good' && quality.state !== 'weak') return false;
  if (rayCount >= WEAK_RAYS) return true;
  if (quality.state === 'weak' || !isOwnView) return false;
  // A ray that is left out confirms nothing.
  return quality.used >= CONFIRMED_RAYS || quality.residualDeg <= CLOSE_DEG;
}
