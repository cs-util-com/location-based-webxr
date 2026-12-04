import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  decodeDictionaryDeflatePayload,
  decodeDictionaryPayload,
  encodeDictionaryDeflatePayload,
  encodeDictionaryPayload,
} from './codec-dictionary';

/**
 * P3 property tests (benchmark plan §6 P3): every codec must round-trip its
 * domain and decode totally — a printed QR code delivers whatever it
 * delivers, forever, so `decode` may never throw.
 */

const TEXT_CODECS = [
  {
    name: 'dictionary (A4)',
    encode: encodeDictionaryPayload,
    decode: decodeDictionaryPayload,
  },
  {
    name: 'dictionary+deflate (A4+A2)',
    encode: encodeDictionaryDeflatePayload,
    decode: decodeDictionaryDeflatePayload,
  },
] as const;

describe.each(TEXT_CODECS)('$name — properties', ({ encode, decode }) => {
  it('round-trips arbitrary unicode strings', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 300 }), async (payload) => {
        expect(await decode(await encode(payload))).toBe(payload);
      }),
      { numRuns: 50 }
    );
  });

  it('decodes arbitrary strings totally (string or null, never a throw)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: 'binary', maxLength: 96 }),
        async (text) => {
          const decoded = await decode(text);
          expect(decoded === null || typeof decoded === 'string').toBe(true);
        }
      ),
      { numRuns: 50 }
    );
  });
});
