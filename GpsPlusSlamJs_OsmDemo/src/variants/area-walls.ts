/**
 * How high the wall of light along an area's edge is per look: the worker
 * builds it, and must not load the page's three.js code to know.
 *
 * @see area-looks.ts.md
 */

/** The one look with a wall, and its height in metres. */
const WALL_LOOK = 7;
const WALL_M = 1.8;

/** The wall's height for a look of `areas=`, metres; 0 for none. */
export function areaWallM(look: number): number {
  return look === WALL_LOOK ? WALL_M : 0;
}
