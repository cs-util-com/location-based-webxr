import { describe, expect, it } from 'vitest';

import {
  WATER_NOISE_SIZE,
  waterPlacePixels,
  waterSlopePixels,
} from './water-noise.js';

const SIZE = WATER_NOISE_SIZE;

/**
 * The mean step between two neighbouring columns: the largest of all inside,
 * and the one over the edge.
 */
function stepsOf(pixels: Uint8Array, channel: number) {
  const step = (from: number, to: number): number => {
    let sum = 0;
    for (let j = 0; j < SIZE; j++) {
      const at = (i: number) => pixels[(j * SIZE + i) * 4 + channel]!;
      sum += Math.abs(at(from) - at(to));
    }
    return sum / SIZE;
  };
  const inside = Array.from({ length: SIZE - 1 }, (_, i) => step(i, i + 1));
  return { inside: Math.max(...inside), over: step(SIZE - 1, 0) };
}

describe('the noise pictures of the water', () => {
  // WHY: the pictures repeat over the whole city. An edge that does not close
  // is a straight line through the water every 46 m.
  it.each([
    ['slopes', waterSlopePixels, [0, 1, 2, 3]],
    ['places', waterPlacePixels, [0, 1]],
  ] as const)('%s close at their edges', (_name, make, channels) => {
    const pixels = make();
    for (const channel of channels) {
      const { inside, over } = stepsOf(pixels, channel);
      expect(over).toBeLessThan(inside * 1.1);
    }
  });

  // WHY: a mean that is not level tilts the whole water, and with it the sky
  // in its mirror.
  it('is level on the whole and uses the range', () => {
    const pixels = waterSlopePixels();
    for (let channel = 0; channel < 4; channel++) {
      let sum = 0;
      let square = 0;
      for (let k = channel; k < pixels.length; k += 4) {
        sum += pixels[k]! - 127.5;
        square += (pixels[k]! - 127.5) ** 2;
      }
      const count = SIZE * SIZE;
      expect(Math.abs(sum / count)).toBeLessThan(0.5);
      expect(Math.sqrt(square / count)).toBeGreaterThan(20);
    }
  });

  // WHY: a patch changes from one surface to the other while it lives. Two
  // alike surfaces would make it stand still.
  it('holds two surfaces that have nothing in common', () => {
    const pixels = waterSlopePixels();
    let [both, one, two] = [0, 0, 0];
    for (let k = 0; k < pixels.length; k += 4) {
      const [a, b] = [pixels[k]! - 127.5, pixels[k + 2]! - 127.5];
      both += a * b;
      one += a * a;
      two += b * b;
    }
    expect(Math.abs(both / Math.sqrt(one * two))).toBeLessThan(0.1);
  });

  // WHY: the noise is made anew on every device and at every start. If it
  // differed, a fault seen in one picture could not be drawn again.
  it('is the same every time', () => {
    expect(waterSlopePixels()).toEqual(waterSlopePixels());
    expect(waterPlacePixels()).toEqual(waterPlacePixels());
  });
});
