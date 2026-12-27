/**
 * UTM (Universal Transverse Mercator) on the GRS80 ellipsoid, both ways.
 *
 * The Krüger series to the fourth order in the third flattening `n`:
 * L. Krüger, "Konforme Abbildung des Erdellipsoids in der Ebene" (1912).
 * Compared with PROJ between 47 and 56 degrees north, up to 4 degrees from
 * the central meridian: within 0.002 mm. Three terms would be 0.34 mm off,
 * two 11 cm.
 *
 * @see utm.ts.md
 */

/** The zones that cover Germany. */
export type UtmZone = 32 | 33;

export interface UtmPosition {
  readonly east: number;
  readonly north: number;
}

export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

const DEG = Math.PI / 180;
const FALSE_EASTING_M = 500_000;

// GRS80 and the scale on the central meridian.
const a = 6_378_137;
const f = 1 / 298.257222101;
const k0 = 0.9996;
const n = f / (2 - f);
const n2 = n * n;
const n3 = n2 * n;
const n4 = n3 * n;
const e = Math.sqrt(f * (2 - f));
/** The rectifying radius times the scale: meters per radian of the series. */
const SCALE_M = k0 * (a / (1 + n)) * (1 + n2 / 4 + n4 / 64);

type Series = readonly [number, number, number, number];

const ALPHA: Series = [
  n / 2 - (2 * n2) / 3 + (5 * n3) / 16 + (41 * n4) / 180,
  (13 * n2) / 48 - (3 * n3) / 5 + (557 * n4) / 1440,
  (61 * n3) / 240 - (103 * n4) / 140,
  (49_561 * n4) / 161_280,
];
const BETA: Series = [
  n / 2 - (2 * n2) / 3 + (37 * n3) / 96 - n4 / 360,
  n2 / 48 + n3 / 15 - (437 * n4) / 1440,
  (17 * n3) / 480 - (37 * n4) / 840,
  (4397 * n4) / 161_280,
];
const DELTA: Series = [
  2 * n - (2 * n2) / 3 - 2 * n3 + (116 * n4) / 45,
  (7 * n2) / 3 - (8 * n3) / 5 - (227 * n4) / 45,
  (56 * n3) / 15 - (136 * n4) / 35,
  (4279 * n4) / 630,
];

const sum = (series: Series, term: (j: number) => number): number =>
  series.reduce((total, factor, i) => total + factor * term(i + 1), 0);

const centralMeridian = (zone: UtmZone): number => (6 * zone - 183) * DEG;

/** The grid position of a point; meters. */
export function latLonToUtm(point: LatLon, zone: UtmZone): UtmPosition {
  const sinLat = Math.sin(point.lat * DEG);
  const l = point.lon * DEG - centralMeridian(zone);
  const t = Math.sinh(Math.atanh(sinLat) - e * Math.atanh(e * sinLat));
  const xi = Math.atan2(t, Math.cos(l));
  const eta = Math.asinh(Math.sin(l) / Math.hypot(t, Math.cos(l)));
  return {
    north:
      SCALE_M *
      (xi + sum(ALPHA, (j) => Math.sin(2 * j * xi) * Math.cosh(2 * j * eta))),
    east:
      FALSE_EASTING_M +
      SCALE_M *
        (eta +
          sum(ALPHA, (j) => Math.cos(2 * j * xi) * Math.sinh(2 * j * eta))),
  };
}

/** The point at a grid position; degrees. */
export function utmToLatLon(position: UtmPosition, zone: UtmZone): LatLon {
  const xi = position.north / SCALE_M;
  const eta = (position.east - FALSE_EASTING_M) / SCALE_M;
  const xi1 =
    xi - sum(BETA, (j) => Math.sin(2 * j * xi) * Math.cosh(2 * j * eta));
  const eta1 =
    eta - sum(BETA, (j) => Math.cos(2 * j * xi) * Math.sinh(2 * j * eta));
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  return {
    lat: (chi + sum(DELTA, (j) => Math.sin(2 * j * chi))) / DEG,
    lon:
      (centralMeridian(zone) + Math.atan2(Math.sinh(eta1), Math.cos(xi1))) /
      DEG,
  };
}
