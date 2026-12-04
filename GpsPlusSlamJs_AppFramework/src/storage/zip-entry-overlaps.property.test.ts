import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { overlappingRecords } from './zip-entry-overlaps.js';

/**
 * Why this test matters: the one-pass sweep over records sorted by offset
 * must find exactly the records the pairwise definition finds (each record
 * spanning its 30-byte local header plus its data), for any layout; a
 * record it misses would be read without any overlap check.
 */
describe('overlappingRecords (property)', () => {
  it('matches the pairwise check', () => {
    const record = fc.record({
      offset: fc.integer({ min: 0, max: 400 }),
      compressedSize: fc.integer({ min: 0, max: 60 }),
    });
    fc.assert(
      fc.property(fc.array(record, { maxLength: 30 }), (records) => {
        const end = (r: (typeof records)[number]) =>
          r.offset + 30 + r.compressedSize;
        const expected = new Set(
          records.filter((r, i) =>
            records.some(
              (o, j) => j !== i && r.offset < end(o) && o.offset < end(r)
            )
          )
        );
        expect(overlappingRecords(records)).toEqual(expected);
      })
    );
  });
});
