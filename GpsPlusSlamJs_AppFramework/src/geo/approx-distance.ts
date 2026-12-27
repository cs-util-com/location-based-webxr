/**
 * The distance between two nearby coordinates, in a module of its own: it
 * needs no H3, so a page that only measures does not load that library.
 *
 * @see approx-distance.ts.md
 */

/**
 * Approximate distance in metres using equirectangular projection.
 * Accurate to < 0.1% for distances under 1 km at mid-latitudes,
 * which is sufficient for ranking ref point candidates within a
 * gridDisk safe zone (~65–130 m).
 */
export function approxDistanceMetres(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  // Normalise longitude delta to (-180, 180] so points straddling the ±180°
  // antimeridian (or lon values offset by whole turns) yield the short-way
  // distance instead of a spurious ~40,000 km wrap.
  let dLonDeg = lon2 - lon1;
  dLonDeg -= 360 * Math.floor((dLonDeg + 180) / 360);
  const dLon = (dLonDeg * Math.PI) / 180;
  const cosLat = Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  const x = dLon * cosLat;
  return R * Math.sqrt(dLat * dLat + x * x);
}
