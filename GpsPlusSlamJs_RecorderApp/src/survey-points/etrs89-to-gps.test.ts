/**
 * Why these tests matter: the correction is under a meter, so a wrong sign
 * or epoch is invisible outdoors, yet would push every symbol the same way.
 */
import { describe, expect, it } from 'vitest';
import { etrs89ToGps } from './etrs89-to-gps';

const M_PER_DEG_LAT = 111_320;

function shiftM(lat: number, lon: number, epochMs: number) {
  const moved = etrs89ToGps({ lat, lon }, epochMs);
  return {
    north: (moved.lat - lat) * M_PER_DEG_LAT,
    east: (moved.lon - lon) * M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180),
  };
}

describe('etrs89ToGps', () => {
  // Why: the size follows from the plate's speed and the years since 1989.
  // The positive signs fix the direction: the GPS position of a mark lies
  // north-east of its ETRS89 coordinates.
  it('moves a point 0.59 m north and 0.73 m east at the start of 2027', () => {
    const shift = shiftM(51, 9, Date.UTC(2027, 0, 1));
    expect(shift.north).toBeCloseTo(0.593, 2);
    expect(shift.east).toBeCloseTo(0.73, 2);
  });

  // Why: ETRS89 and the global frame agree in 1989 by definition.
  it('moves nothing at the start of 1989', () => {
    const shift = shiftM(51, 9, Date.UTC(1989, 0, 1));
    expect(shift.north).toBeCloseTo(0, 6);
    expect(shift.east).toBeCloseTo(0, 6);
  });
});
