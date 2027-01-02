import { describe, expect, it } from "vitest";

import { GROUND_NOISE_SIZE, groundNoisePixels } from "./noise.js";

const SIZE = GROUND_NOISE_SIZE;

describe("groundNoisePixels", () => {
  const pixels = groundNoisePixels();
  const at = (x: number, y: number, c: number) =>
    pixels[((y % SIZE) * SIZE + (x % SIZE)) * 4 + c]!;

  // Why this test matters: the kinds cut the noise at fixed values ("the
  // upper fifth is clover"), which holds only while each value is as common.
  it("has every value as often in each channel", () => {
    for (let c = 0; c < 4; c++) {
      const count = new Uint32Array(256);
      for (let i = c; i < pixels.length; i += 4) count[pixels[i]!]!++;
      expect(Math.min(...count)).toBe((SIZE * SIZE) / 256);
      expect(Math.max(...count)).toBe((SIZE * SIZE) / 256);
    }
  });

  // Why this test matters: a step over the picture's edge is a straight line
  // on the meadow every few metres.
  it("closes at its edges", () => {
    for (let c = 0; c < 3; c++) {
      let [edge, inside] = [0, 0];
      for (let i = 0; i < SIZE; i++) {
        edge += Math.abs(at(SIZE - 1, i, c) - at(0, i, c));
        inside += Math.abs(at(100, i, c) - at(101, i, c));
      }
      expect(edge / SIZE).toBeLessThan((inside / SIZE) * 1.6 + 2);
    }
  });

  it("is the same picture every time", () => {
    expect(groundNoisePixels()).toEqual(pixels);
  });
});
