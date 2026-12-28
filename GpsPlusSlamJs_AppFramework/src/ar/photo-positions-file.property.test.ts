import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  readPhotoPositions,
  writePhotoPositions,
  type PhotoPositions,
} from './photo-positions-file.js';

/** A finite number; never -0, which JSON writes as 0. */
const number = fc
  .double({ noNaN: true, noDefaultInfinity: true })
  .map((v) => v + 0);
const length = fc.double({ min: 1e-3, max: 1e5, noNaN: true });

const rotation = fc
  .tuple(number, number, number, number)
  .map((q) => q.map((v) => Math.max(-1, Math.min(1, v))))
  .filter((q) => Math.hypot(...q) > 1e-3)
  .map((q) => {
    const n = Math.hypot(...q);
    const [x = 0, y = 0, z = 0, w = 0] = q.map((v) => v / n + 0);
    return [x, y, z, w] as const;
  });

const positions: fc.Arbitrary<PhotoPositions> = fc.record({
  calculation: fc.integer({ min: 1, max: 1000 }),
  library: fc.string({ maxLength: 100 }),
  pieces: fc.array(
    fc.record({
      lens: fc.record({
        fx: length,
        fy: length,
        cx: number,
        cy: number,
        k: number,
        k2: number,
      }),
      photoSize: fc.record({
        width: fc.integer({ min: 1, max: 10_000 }),
        height: fc.integer({ min: 1, max: 10_000 }),
      }),
      photos: fc.uniqueArray(
        fc.record({
          file: fc.string({ minLength: 1, maxLength: 60 }),
          position: fc.tuple(number, number, number),
          rotation,
          heldOut: fc.boolean(),
          carried: fc.boolean(),
        }),
        { minLength: 1, maxLength: 12, selector: (p) => p.file }
      ),
    }),
    { maxLength: 5 }
  ),
});

describe('the photo positions file (property)', () => {
  // Why: a position that loses a digit on the way, a swapped component or two
  // mixed-up photos would train a splat that is a little wrong everywhere.
  it('gives back exactly what was written', () => {
    fc.assert(
      fc.property(positions, (given) => {
        expect(readPhotoPositions(writePhotoPositions(given))).toEqual({
          kind: 'read',
          positions: given,
        });
      })
    );
  });
});
