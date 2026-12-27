/**
 * From ETRS89 to the frame of GPS: the motion of the European plate.
 *
 * ETRS89 is fixed to the plate as it stood in 1989. GPS uses a global frame
 * in which the plate moves north-east, about 0.94 m until 2027. GPS noise
 * is larger, but it averages out along a walk; this offset would not.
 *
 * @see etrs89-to-gps.ts.md
 */
import type { LatLon } from './utm';

const EPOCH_1989_MS = Date.UTC(1989, 0, 1);
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;
/** From the rotation of the Eurasian plate in ITRF2014, for Germany. */
const NORTH_M_PER_YEAR = 0.0156;
const EAST_M_PER_YEAR = 0.0192;
/** A sphere is enough to turn a shift below 1 m into degrees. */
const METERS_PER_DEGREE = 111_320;

/** The place GPS gives for a point with these ETRS89 coordinates. */
export function etrs89ToGps(point: LatLon, epochMs: number): LatLon {
  const years = (epochMs - EPOCH_1989_MS) / YEAR_MS;
  return {
    lat: point.lat + (NORTH_M_PER_YEAR * years) / METERS_PER_DEGREE,
    lon:
      point.lon +
      (EAST_M_PER_YEAR * years) /
        (METERS_PER_DEGREE * Math.cos((point.lat * Math.PI) / 180)),
  };
}
