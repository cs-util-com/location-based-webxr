import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { crc32, inflateSync } from 'node:zlib';
import { imageInfo } from 'gps-plus-slam-app-framework/utils/image-header';
import { encodeRgbaPng } from './burst-lab-export';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Parse PNG chunks, verify every chunk CRC independently, and concatenate IDAT payloads. */
function verifyAndExtractIdat(png: Uint8Array): Uint8Array {
  expect(Array.from(png.subarray(0, 8))).toEqual(PNG_SIG);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let offset = 8;
  const idatParts: Uint8Array[] = [];
  const types: string[] = [];

  while (offset < png.length) {
    expect(offset + 12).toBeLessThanOrEqual(png.length);
    const len = view.getUint32(offset);
    expect(offset + 12 + len).toBeLessThanOrEqual(png.length);
    const typeAndData = png.subarray(offset + 4, offset + 8 + len);
    const storedCrc = view.getUint32(offset + 8 + len);
    const expectedCrc = crc32(typeAndData) >>> 0;
    expect(storedCrc).toBe(expectedCrc);

    const type = String.fromCharCode(
      png[offset + 4]!,
      png[offset + 5]!,
      png[offset + 6]!,
      png[offset + 7]!
    );
    types.push(type);
    if (type === 'IDAT') {
      idatParts.push(png.subarray(offset + 8, offset + 8 + len));
    }
    offset += 12 + len;
  }

  expect(offset).toBe(png.length);
  expect(types[0]).toBe('IHDR');
  expect(types[types.length - 1]).toBe('IEND');

  const total = idatParts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of idatParts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

describe('encodeRgbaPng properties', () => {
  // Why this test matters: the hand-rolled PNG encoder must produce valid
  // chunk CRCs and lossless RGB pixels for arbitrary dimensions and pixel
  // values, not only the fixed sizes in the unit tests.
  it('round-trips arbitrary RGB images with independently valid chunk CRCs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 32 }),
        fc.integer({ min: 1, max: 32 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 1, max: 251 }),
        (width, height, seed, step) => {
          const data = new Uint8ClampedArray(width * height * 4);
          for (let i = 0; i < width * height; i++) {
            data[i * 4] = (seed + i * step) & 255;
            data[i * 4 + 1] = (seed + i * (step + 13)) & 255;
            data[i * 4 + 2] = (seed + i * (step + 29)) & 255;
            data[i * 4 + 3] = 255;
          }
          const png = encodeRgbaPng({ data, width, height });
          expect(imageInfo(png)).toEqual({ type: 'png', width, height });

          const raw = inflateSync(verifyAndExtractIdat(png));
          const stride = 1 + width * 3;
          expect(raw.length).toBe(height * stride);
          for (let y = 0; y < height; y++) {
            expect(raw[y * stride]).toBe(0);
            for (let x = 0; x < width; x++) {
              const p = (y * width + x) * 4;
              const r = y * stride + 1 + x * 3;
              expect(raw[r]).toBe(data[p]);
              expect(raw[r + 1]).toBe(data[p + 1]);
              expect(raw[r + 2]).toBe(data[p + 2]);
            }
          }
        }
      ),
      { seed: 20261208, numRuns: 50 }
    );
  });

  // Why this test matters: uncompressed DEFLATE splits payloads into 65535-byte
  // blocks; dimensions whose raw scanline length lands just below, on, and
  // above that boundary must still produce valid CRCs, Adler-32, and pixels.
  it('handles dimensions across the 65535-byte DEFLATE block boundary', () => {
    // Each row is (1 + width * 3) bytes; at width = 109, stride = 328 bytes,
    // so height = 199..201 spans 65272, 65600, 65928 bytes.
    // Also test exact boundary: width = 1456 -> stride = 4369, height = 15 -> 65535.
    const cases = fc.constantFrom(
      { width: 109, height: 199 },
      { width: 109, height: 200 },
      { width: 109, height: 201 },
      { width: 1456, height: 15 },
      { width: 1456, height: 16 }
    );
    fc.assert(
      fc.property(
        cases,
        fc.integer({ min: 0, max: 255 }),
        ({ width, height }, seed) => {
          const data = new Uint8ClampedArray(width * height * 4);
          for (let i = 0; i < width * height; i++) {
            data[i * 4] = (seed + i) & 255;
            data[i * 4 + 1] = (seed + (i >> 3)) & 255;
            data[i * 4 + 2] = (seed ^ i) & 255;
            data[i * 4 + 3] = 255;
          }
          const png = encodeRgbaPng({ data, width, height });
          expect(imageInfo(png)).toEqual({ type: 'png', width, height });
          const raw = inflateSync(verifyAndExtractIdat(png));
          const stride = 1 + width * 3;
          expect(raw.length).toBe(height * stride);
          // Spot-check first and last pixel to confirm full decode integrity.
          expect([raw[1], raw[2], raw[3]]).toEqual([
            data[0],
            data[1],
            data[2],
          ]);
          const lastRow = (height - 1) * stride;
          const lastPx = (width * height - 1) * 4;
          const lastCol = lastRow + 1 + (width - 1) * 3;
          expect([raw[lastCol], raw[lastCol + 1], raw[lastCol + 2]]).toEqual([
            data[lastPx],
            data[lastPx + 1],
            data[lastPx + 2],
          ]);
        }
      ),
      { seed: 20261209, numRuns: 10 }
    );
  });
});
