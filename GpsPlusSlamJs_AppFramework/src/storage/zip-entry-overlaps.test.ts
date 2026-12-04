import { describe, expect, it } from 'vitest';

import { overlappingRecords } from './zip-entry-overlaps.js';

/**
 * Why these tests matter: the capped readers key the decompression budget
 * on a record's offset, which is sound only while no two records of one
 * archive cover the same bytes. This check runs once over the listing in
 * place of zip.js's per-read scan, so a record it misses is read unchecked.
 */
describe('overlappingRecords', () => {
  const at = (offset: number, compressedSize: number) => ({
    offset,
    compressedSize,
  });

  it('finds nothing in records laid out back to back', () => {
    // A record spans at least its 30-byte local header plus its data, so
    // records that touch end to start do not overlap.
    const records = [at(0, 10), at(40, 0), at(70, 5)];
    expect(overlappingRecords(records).size).toBe(0);
  });

  it('finds both records at one offset', () => {
    const records = [at(0, 10), at(100, 10), at(100, 10)];
    expect(overlappingRecords(records)).toEqual(
      new Set([records[1], records[2]])
    );
  });

  it('finds a record inside the header or data of another, in any order', () => {
    const outer = at(0, 1000);
    const inner = at(500, 10);
    const after = at(1030, 1);
    expect(overlappingRecords([inner, after, outer])).toEqual(
      new Set([outer, inner])
    );
  });

  it('counts the 30-byte local header even for an empty record', () => {
    const records = [at(0, 0), at(29, 0)];
    expect(overlappingRecords(records).size).toBe(2);
  });

  it('flags a record whose offset or size is unusable', () => {
    // A NaN compares false with everything, so it would never overlap;
    // such a record is refused instead of read unchecked.
    const bad = [at(Number.NaN, 1), at(0, -1), at(1.5, 1), at(10, Infinity)];
    const good = at(1_000_000, 1);
    expect(overlappingRecords([...bad, good])).toEqual(new Set(bad));
  });
});
