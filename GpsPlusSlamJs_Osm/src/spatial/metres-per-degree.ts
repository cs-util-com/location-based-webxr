/**
 * How many metres one degree of latitude and one of longitude are, at a
 * latitude, on the WGS84 ellipsoid.
 *
 * @see metres-per-degree.ts.md
 */

/** WGS84: the semi-major axis (m) and the first eccentricity squared. */
const WGS84_A = 6_378_137;
const WGS84_E2 = 0.00669437999014;
const DEG = Math.PI / 180;

/**
 * Metres per degree of latitude (`north`) and of longitude (`east`) at
 * `latDeg`: the ellipsoid's radii of curvature along the meridian and along
 * the parallel there. `north` grows from the equator to the poles by 1 %;
 * `east` falls to about 0 at a pole and is negative past it, so a caller that
 * divides by it clamps. A latitude that is not finite gives NaN.
 */
export function metresPerDegreeAt(latDeg: number): {
  north: number;
  east: number;
} {
  const sin = Math.sin(latDeg * DEG);
  const w2 = 1 - WGS84_E2 * sin * sin;
  const w = Math.sqrt(w2);
  return {
    north: ((WGS84_A * (1 - WGS84_E2)) / (w2 * w)) * DEG,
    east: (WGS84_A / w) * Math.cos(latDeg * DEG) * DEG,
  };
}
