/**
 * The tour's origin, pure: the middle of the tour that the 3D view
 * centres its frame and its first orbit on (`tourCentre`), and where a
 * point stands as metres east and north of it (`eastNorthOf`), as that
 * frame draws it: the east-north-up plane touching the WGS84 ellipsoid at
 * the origin. The inspector says a station's place in these metres, so
 * the number it shows is where the 3D view draws the station, and a
 * place typed there in metres is found back by `placeAtEastNorth`.
 * `tourReach` says whether a place is near the tour: within a margin of
 * the box its stations and codes span; `nearestTourPoint` which of them
 * stands nearest to a place.
 *
 * @see tour-origin.ts.md
 */

/** A point of the tour as the centre reads it (degrees, ellipsoidal m). */
interface GeoPoint {
  readonly lat: number;
  readonly lon: number;
  readonly alt: number;
}

/**
 * The tour's centre for the 3D view's frame and first orbit: the mean
 * latitude, longitude and height of its stations, or of its codes when it
 * has no station; null with neither. A point with a coordinate that is not
 * finite is left out. (A tour spans a few hundred metres: the plain mean
 * of degrees is the centre to well under a metre there.)
 */
export function tourCentre(
  stations: readonly { readonly geo: GeoPoint }[],
  codes: readonly GeoPoint[],
): { lat: number; lng: number; altM: number } | null {
  const placed = (points: readonly GeoPoint[]) =>
    points.filter(
      (p) =>
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lon) &&
        Number.isFinite(p.alt),
    );
  const fromStations = placed(stations.map((s) => s.geo));
  const points = fromStations.length > 0 ? fromStations : placed(codes);
  if (points.length === 0) return null;
  const mean = (pick: (p: GeoPoint) => number) =>
    points.reduce((sum, p) => sum + pick(p), 0) / points.length;
  return {
    lat: mean((p) => p.lat),
    lng: mean((p) => p.lon),
    altM: mean((p) => p.alt),
  };
}

/** WGS84: the semi-major axis (m) and the first eccentricity squared. */
const WGS84_A = 6_378_137;
const WGS84_E2 = (1 / 298.257223563) * (2 - 1 / 298.257223563);
const DEG = Math.PI / 180;

/** A place on the ellipsoid (height 0) in earth-centred metres. */
function ecef(latDeg: number, lonDeg: number): [number, number, number] {
  const phi = latDeg * DEG;
  const lambda = lonDeg * DEG;
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * Math.sin(phi) ** 2);
  return [
    n * Math.cos(phi) * Math.cos(lambda),
    n * Math.cos(phi) * Math.sin(lambda),
    n * (1 - WGS84_E2) * Math.sin(phi),
  ];
}

function isPlace(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon);
}

/**
 * Where `point` stands, in metres east and north of `origin`, both on the
 * ellipsoid: exactly the east and north axes of the plane touching the
 * ellipsoid at the origin, which is the 3D view's frame. Null when either
 * is not a place (a coordinate not finite, a latitude past a pole).
 */
export function eastNorthOf(
  point: { readonly lat: number; readonly lon: number },
  origin: { readonly lat: number; readonly lng: number },
): { eastM: number; northM: number } | null {
  if (!isPlace(point.lat, point.lon) || !isPlace(origin.lat, origin.lng)) {
    return null;
  }
  const [px, py, pz] = ecef(point.lat, point.lon);
  const [ox, oy, oz] = ecef(origin.lat, origin.lng);
  const [dx, dy, dz] = [px - ox, py - oy, pz - oz];
  const phi = origin.lat * DEG;
  const lambda = origin.lng * DEG;
  return {
    eastM: -Math.sin(lambda) * dx + Math.cos(lambda) * dy,
    northM:
      -Math.sin(phi) * Math.cos(lambda) * dx -
      Math.sin(phi) * Math.sin(lambda) * dy +
      Math.cos(phi) * dz,
  };
}

/** Metres per degree of latitude and of longitude at `latDeg` on the
 *  ellipsoid (the meridian's and the parallel's radii of curvature): the
 *  formula of `osm-h3`'s `metresPerDegreeAt`, here because the editor's page
 *  must not load that package before the 3D view opens. */
function metresPerDegree(latDeg: number): { lat: number; lon: number } {
  const s = Math.sin(latDeg * DEG);
  const w = Math.sqrt(1 - WGS84_E2 * s * s);
  const meridian = (WGS84_A * (1 - WGS84_E2)) / (w * w * w);
  const normal = WGS84_A / w;
  return {
    lat: meridian * DEG,
    lon: Math.max(1e-9, normal * Math.cos(latDeg * DEG) * DEG),
  };
}

/**
 * The place (degrees) that stands `at.eastM` east and `at.northM` north of
 * `origin` as `eastNorthOf` measures it: its inverse, to well under a
 * millimetre over a tour's reach (a few Newton steps on the local
 * metres per degree). Null when the metres are not finite or the origin
 * is not a place.
 */
export function placeAtEastNorth(
  at: { readonly eastM: number; readonly northM: number },
  origin: { readonly lat: number; readonly lng: number },
): { lat: number; lon: number } | null {
  if (
    !Number.isFinite(at.eastM) ||
    !Number.isFinite(at.northM) ||
    !isPlace(origin.lat, origin.lng)
  ) {
    return null;
  }
  let place = { lat: origin.lat, lon: origin.lng };
  for (let step = 0; step < 6; step += 1) {
    const now = eastNorthOf(place, origin);
    if (now === null) return null;
    const missE = at.eastM - now.eastM;
    const missN = at.northM - now.northM;
    if (Math.abs(missE) < 1e-6 && Math.abs(missN) < 1e-6) break;
    const scale = metresPerDegree(place.lat);
    place = {
      lat: place.lat + missN / scale.lat,
      lon: place.lon + missE / scale.lon,
    };
  }
  return isPlace(place.lat, place.lon) ? place : null;
}

/**
 * The tour's station or code that stands nearest to a place (degrees), in
 * metres over the ground, whatever the heights. A point without a place or
 * a height is left out; null with none left, or for a place that is none.
 */
export function nearestTourPoint(
  place: { readonly lat: number; readonly lon: number },
  stations: readonly { readonly geo: GeoPoint }[],
  codes: readonly GeoPoint[],
): GeoPoint | null {
  const origin = { lat: place.lat, lng: place.lon };
  let nearest: GeoPoint | null = null;
  let nearestM = Infinity;
  for (const p of [...stations.map((s) => s.geo), ...codes]) {
    const en = Number.isFinite(p.alt) ? eastNorthOf(p, origin) : null;
    if (en === null) continue;
    const distanceM = Math.hypot(en.eastM, en.northM);
    if (distanceM < nearestM) {
      nearest = p;
      nearestM = distanceM;
    }
  }
  return nearest;
}

/**
 * Whether a place (degrees) is within `marginM` of the tour's extent: the
 * box, in metres east and north of its first point, that its stations and
 * codes span, grown by the margin on every side. A point or a place that
 * cannot be placed is left out (near nothing); with no point nothing is
 * near. Throws for a margin that is not a finite, non-negative distance.
 */
export function tourReach(
  stations: readonly { readonly geo: GeoPoint }[],
  codes: readonly GeoPoint[],
  marginM: number,
): (place: { readonly lat: number; readonly lon: number }) => boolean {
  if (!Number.isFinite(marginM) || marginM < 0) {
    throw new RangeError(
      `a tour's reach needs a margin in metres, got ${String(marginM)}`,
    );
  }
  const points = [...stations.map((s) => s.geo), ...codes].filter((p) =>
    isPlace(p.lat, p.lon),
  );
  const first = points[0];
  if (first === undefined) return () => false;
  const origin = { lat: first.lat, lng: first.lon };
  const box = { east0: 0, east1: 0, north0: 0, north1: 0 };
  for (const p of points) {
    const en = eastNorthOf(p, origin);
    if (en === null) continue;
    box.east0 = Math.min(box.east0, en.eastM);
    box.east1 = Math.max(box.east1, en.eastM);
    box.north0 = Math.min(box.north0, en.northM);
    box.north1 = Math.max(box.north1, en.northM);
  }
  return (place) => {
    const en = eastNorthOf(place, origin);
    return (
      en !== null &&
      en.eastM >= box.east0 - marginM &&
      en.eastM <= box.east1 + marginM &&
      en.northM >= box.north0 - marginM &&
      en.northM <= box.north1 + marginM
    );
  };
}
