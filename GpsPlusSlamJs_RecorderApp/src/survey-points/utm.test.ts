/**
 * Why these tests matter: a wrong coefficient moves every survey point by
 * centimeters to meters, which nobody can tell from GPS noise outdoors. The
 * reference values come from PROJ, at round grid crossings in the open sea
 * and on the equator.
 */
import { describe, expect, it } from 'vitest';
import { latLonToUtm, utmToLatLon, type UtmZone } from './utm';

const REFERENCE: readonly [UtmZone, number, number, number, number][] = [
  [32, 0, 9, 500000, 0],
  [32, 54.5, 7, 370485.4867, 6040994.8115],
  [32, 56, 3, 126049.9707, 6222336.3352],
  [33, 0, 15, 500000, 0],
  [33, 55, 14, 436032.5769, 6095248.7081],
  [33, 56, 19, 749395.3328, 6213301.5872],
];

const MM = 0.001;

describe('UTM on GRS80 against PROJ', () => {
  // Why: pins the forward series, which the request box rests on.
  it.each(REFERENCE)('zone %i, %f N %f E gives the grid position', (...row) => {
    const [zone, lat, lon, east, north] = row;
    const utm = latLonToUtm({ lat, lon }, zone);
    expect(Math.abs(utm.east - east)).toBeLessThan(MM);
    expect(Math.abs(utm.north - north)).toBeLessThan(MM);
  });

  // Why: pins the inverse series, which places every symbol.
  it.each(REFERENCE)('zone %i, back to %f N %f E', (...row) => {
    const [zone, lat, lon, east, north] = row;
    const back = utmToLatLon({ east, north }, zone);
    const metersPerDegree = 111_320;
    expect(Math.abs(back.lat - lat) * metersPerDegree).toBeLessThan(MM);
    expect(
      Math.abs(back.lon - lon) *
        metersPerDegree *
        Math.cos((lat * Math.PI) / 180)
    ).toBeLessThan(MM);
  });
});
