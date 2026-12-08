import { describe, expect, it } from 'vitest';
import { crc32 as zlibCrc32 } from 'node:zlib';
import fc from 'fast-check';
import { crc32 } from './crc32';

describe('crc32', () => {
  // Why this test matters: ZIP entries and PNG chunks both carry this
  // checksum, and a reader rejects a file whose stored value is wrong. The
  // check value of the standard ("123456789" gives 0xCBF43926) and the empty
  // input pin the polynomial, the initial value and the final inversion.
  it('matches the standard check value and the empty input', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  // Why this test matters: the result is compared with a value read as an
  // unsigned 32-bit field, so it must never come back negative, and a view
  // into a larger buffer must checksum only its own bytes.
  it('returns an unsigned value and reads only the view it is given', () => {
    const bytes = new Uint8Array([0xff, 0xff, 0xff, 0xff, 1, 2, 3]);
    const all = crc32(bytes);
    expect(all).toBeGreaterThanOrEqual(0);
    expect(all).toBe(zlibCrc32(bytes) >>> 0);
    expect(crc32(bytes.subarray(4))).toBe(zlibCrc32(bytes.subarray(4)) >>> 0);
  });

  // Why this test matters: an independent implementation (Node's zlib)
  // agrees on arbitrary bytes, not only on the few fixed inputs above.
  it('agrees with zlib on arbitrary bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), (bytes) => {
        expect(crc32(bytes)).toBe(zlibCrc32(bytes) >>> 0);
      }),
      { seed: 20261208, numRuns: 200 }
    );
  });
});
