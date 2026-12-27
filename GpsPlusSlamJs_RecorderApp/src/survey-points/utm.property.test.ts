/**
 * Why this property matters: the two directions are separate series with
 * separate coefficients. The fixed reference points could hide a slip that
 * grows away from them; there and back must agree everywhere in the area
 * the sources cover.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { latLonToUtm, utmToLatLon, type UtmZone } from './utm';

describe('UTM there and back', () => {
  it('returns the same grid position to 1 mm', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<UtmZone>(32, 33),
        fc.double({ min: 47, max: 56, noNaN: true }),
        fc.double({ min: -4, max: 4, noNaN: true }),
        (zone, lat, offset) => {
          const there = latLonToUtm(
            { lat, lon: 6 * zone - 183 + offset },
            zone
          );
          const again = latLonToUtm(utmToLatLon(there, zone), zone);
          expect(Math.abs(again.east - there.east)).toBeLessThan(0.001);
          expect(Math.abs(again.north - there.north)).toBeLessThan(0.001);
          const back = utmToLatLon(there, zone);
          expect(Math.abs(back.lat - lat)).toBeLessThan(1e-8);
        }
      )
    );
  });
});
