/**
 * The vertical walls of one ring between two heights.
 *
 * Its own module because two builders need exactly the same strip: the
 * building's walls (`extrude.ts`, ground to eaves) and the walls a roof brings
 * (`roof.ts`: the full-height prism, the sides under a skillion). Two copies
 * of the winding rule below would be two places to get it wrong.
 *
 * @see walls.ts.md
 */

import type { EnuPoint } from "./enu.js";
import { isCounterClockwise } from "./enu.js";
import type { MeshBuilder } from "./mesh-data.js";
import { dropClosingPoint } from "./triangulate.js";

/** A wall end lower than this has no height: rounding, not a wall. */
const MIN_WALL_M = 1e-6;

/**
 * Adds the quad strip for one ring between `bottomM` and `topM`.
 *
 * `outward` is true for an outer ring and false for a hole, whose walls face
 * into the courtyard. `topM` may be a height per corner: the wall's top then
 * runs straight between its two, and it is a triangle where one end stands at
 * `bottomM`. Nothing is added where the top is not above `bottomM` or for a ring
 * of fewer than three corners; a repeated corner (a zero-length wall) is
 * skipped.
 */
export function addWalls(
  builder: MeshBuilder,
  ring: readonly EnuPoint[],
  bottomM: number,
  topM: number | ((corner: EnuPoint) => number),
  outward: boolean,
): void {
  if (typeof topM === "number" && topM <= bottomM) return;
  const topAt = typeof topM === "number" ? () => topM : topM;

  const points = dropClosingPoint(ring);
  if (points.length < 3) return;

  // Normalise winding so the emitted quads face consistently, then flip for
  // holes. Real OSM rings arrive both ways round.
  const ccw = isCounterClockwise(points);
  const ordered = ccw === outward ? points : [...points].reverse();

  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % ordered.length];
    if (a === undefined || b === undefined) continue;

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue; // repeated node: a zero-area wall
    const topA = topAt(a);
    const topB = topAt(b);
    const aStands = topA - bottomM > MIN_WALL_M;
    const bStands = topB - bottomM > MIN_WALL_M;
    if (!aStands && !bStands) continue;
    // Outward normal of a CCW ring is (dy, -dx) normalised, with Y up in 3D.
    const nx = dy / length;
    const nz = -dx / length;

    const i0 = builder.vertex(a.x, bottomM, a.y, nx, 0, nz);
    const i1 = builder.vertex(b.x, bottomM, b.y, nx, 0, nz);
    const i2 = builder.vertex(b.x, topB, b.y, nx, 0, nz);
    const i3 = builder.vertex(a.x, topA, a.y, nx, 0, nz);
    // REVERSED, for the same reason `addCap` reverses: everything in this file
    // works in the ENU frame — a counter-clockwise ring in (east, north) reads
    // as clockwise once Y is up — so the straightforward (i0, i1, i2) would
    // wind these quads INWARD while the normal above points outward, leaving
    // the wall lit correctly and culled backwards. `side: DoubleSide` in the
    // demo hides that, which is exactly why it needs a test rather than a look.
    //
    // This is NOT the ENU→render reflection; `MeshBuilder` owns that and
    // applies it to every vertex and every triangle centrally. This ordering is
    // about the ring's own winding and would be needed either way.
    if (bStands) builder.triangle(i0, i2, i1);
    if (aStands) builder.triangle(i0, i3, i2);
  }
}
