import { describe, expect, it } from 'vitest';
import { decodeBase32Up, encodeBase32Up } from './base32up';

/**
 * Uppercase RFC 4648 base32 is the URL-SAFE alphanumeric-mode candidate:
 * unlike base45, its alphabet (A–Z, 2–7) needs no percent-escaping in a query
 * string while still qualifying for the 5.5-bit QR alphanumeric mode. Its
 * string is longer than base64url's (5 bits per character against 6), but
 * alphanumeric mode packs it into fewer bits than byte mode packs base64url,
 * so the hypothesis is that it needs a lower QR version than base64url once
 * the whole URL stays in alphanumeric mode. It is measured in the table of
 * `qr-payload-benchmark.test.ts` as `A6-32/d+d` (the uppercase `/S/<BASE32>`
 * path form) against `A4+A2`, both with dictionary and deflate. Vectors are
 * RFC 4648 §10 with padding stripped.
 */
describe('base32up', () => {
  const VECTORS: readonly [string, string][] = [
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ];

  it('matches the RFC 4648 test vectors (unpadded)', () => {
    for (const [plain, encoded] of VECTORS) {
      const bytes = new TextEncoder().encode(plain);
      expect(encodeBase32Up(bytes)).toBe(encoded);
      expect(decodeBase32Up(encoded)).toEqual(bytes);
    }
  });

  it('rejects padding, impossible lengths, foreign chars and non-canonical bits', () => {
    expect(decodeBase32Up('MY======')).toBeNull(); // padding is not part of the format
    expect(decodeBase32Up('M')).toBeNull(); // length % 8 === 1 is impossible
    expect(decodeBase32Up('MZX')).toBeNull(); // length % 8 === 3 is impossible
    expect(decodeBase32Up('my')).toBeNull(); // strict uppercase only
    expect(decodeBase32Up('M1')).toBeNull(); // '1' is not in the RFC 4648 alphabet
    expect(decodeBase32Up('MZ')).toBeNull(); // non-zero trailing bits
  });
});
