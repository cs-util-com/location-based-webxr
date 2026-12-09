/**
 * Property tests for the per-pixel stack merge (EXPERIMENTAL).
 *
 * Why these tests matter: the trimmed mean ranks samples by corrected luma
 * and averages what it keeps. An off-by-one in the trim, a sample read from
 * the wrong frame or a gain applied the wrong way round puts a merged
 * value outside what any frame saw, a bright or dark speck the merge
 * invented. Whatever the samples, gains, offsets and gaps, each merged
 * value must lie between the smallest and largest corrected sample,
 * `(value - offset) / gain`, of the frames present at that pixel.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createFloatImage } from './burst-image.js';
import { mergeStack, type StackSample } from './burst-stack-merge.js';

const W = 3;
const H = 2;
const PX = W * H;

const sampleOf = (channels: number) =>
  fc.record({
    values: fc.array(fc.double({ min: 0, max: 255, noNaN: true }), {
      minLength: PX * channels,
      maxLength: PX * channels,
    }),
    valid: fc.array(fc.boolean(), { minLength: PX, maxLength: PX }),
    gain: fc.double({ min: 0.5, max: 2, noNaN: true }),
    offset: fc.double({ min: -20, max: 20, noNaN: true }),
  });

const stackOf = fc.integer({ min: 1, max: 3 }).chain((channels) =>
  fc.record({
    channels: fc.constant(channels),
    rule: fc.constantFrom('trimmed' as const, 'mean' as const),
    samples: fc.array(sampleOf(channels), { minLength: 1, maxLength: 9 }),
  })
);

describe('the stack merge', () => {
  it('keeps each merged value between the corrected samples present', () => {
    fc.assert(
      fc.property(stackOf, ({ channels, rule, samples }) => {
        const stack: StackSample[] = samples.map((s) => {
          const image = createFloatImage(W, H, channels);
          image.data.set(s.values);
          return {
            image,
            valid: Uint8Array.from(s.valid, (v) => (v ? 1 : 0)),
            gain: s.gain,
            offset: s.offset,
          };
        });
        const { image, count } = mergeStack(stack, { rule });
        for (let p = 0; p < PX; p++) {
          const present = stack.filter((s) => s.valid![p] === 1);
          expect(count[p]! > 0).toBe(present.length > 0);
          const measured = present.length > 0 ? channels : 0;
          for (let ch = 0; ch < measured; ch++) {
            const corrected = present.map(
              (s) => (s.image.data[p * channels + ch]! - s.offset!) / s.gain!
            );
            const v = image.data[p * channels + ch]!;
            expect(v).toBeGreaterThanOrEqual(Math.min(...corrected) - 1e-3);
            expect(v).toBeLessThanOrEqual(Math.max(...corrected) + 1e-3);
          }
        }
      })
    );
  });
});
