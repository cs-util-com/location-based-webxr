/**
 * Longitudes across the antimeridian.
 *
 * @see lng-delta.ts.md
 */

/** `a - b` in degrees, wrapped to [-180, 180), so the antimeridian is near. */
export function lngDelta(a: number, b: number): number {
  return ((((a - b) % 360) + 540) % 360) - 180;
}
