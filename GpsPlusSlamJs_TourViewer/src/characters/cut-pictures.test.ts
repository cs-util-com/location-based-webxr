// @vitest-environment jsdom
/**
 * Why these tests matter: both pages that save a sheet write these pictures. A
 * drawing in another cell, or one that was left out and comes along, is a
 * character with a wrong drawing for good.
 */
import { describe, expect, it } from "vitest";

import { picturesToSave } from "./cut-pictures.js";
import { canvasOf } from "./maker-preview.js";
import type { RgbaImage } from "./rgba-image.js";
import {
  installPixelCanvas,
  pixelsOfPng,
} from "./test-support/pixel-canvas.js";

installPixelCanvas();

const plain = (red: number, h = 2): RgbaImage => ({
  ...{ width: 1, height: h },
  data: new Uint8ClampedArray(
    Array.from({ length: h }, () => [red, 0, 0, 255]).flat(),
  ),
});
const redsOf = async (png: Blob) => {
  const { width, data } = pixelsOfPng(new Uint8Array(await png.arrayBuffer()));
  return Array.from({ length: width }, (_, x) => data[4 * x]);
};
const upper = [10, 20, 30, 40].map((red) => plain(red));
const bottom = {
  frames: [50, 60, 70, 80].map((red) => plain(red)),
  sizes: [1, 0.9, 0.8, 0.7],
};
const actions = {
  pictures: [90, 100, 110, 120, 130, 140, 150, 160].map((red) =>
    canvasOf(plain(red, 1)),
  ),
  sizes: [1, 1, 1, 1, 1, 1, 1, 0.5],
};

describe("the pictures of a cut", () => {
  it("are one row, the first drawing, the lower row and the eight", async () => {
    const all = await picturesToSave({ upper, bottom, actions });
    expect(await redsOf(all.frames)).toEqual([10, 20, 30, 40]);
    expect(await redsOf(all.image)).toEqual([10]);
    expect(await redsOf(all.bottom!.picture)).toEqual([50, 60, 70, 80]);
    expect(all.bottom!.sizes).toEqual(bottom.sizes);
    const drawn = await Promise.all(
      all.actions!.map(async (one) => [
        one!.size,
        ...(await redsOf(one!.picture)),
      ]),
    );
    expect(drawn[0]).toEqual([1, 90]);
    expect(drawn[7]).toEqual([0.5, 160]);
  });

  it("have nothing of what was left out, and nothing that is not there", async () => {
    const all = await picturesToSave({
      ...{ upper, bottom, actions },
      leftOut: [1, 4],
    });
    expect(all.bottom!.sizes).toEqual([1, null, 0.8, 0.7]);
    expect(all.actions!.map((one) => one === null).indexOf(true)).toBe(0);
    expect(all.actions!.filter((one) => one === null)).toHaveLength(1);
    expect(Object.keys(await picturesToSave({ upper }))).toEqual([
      "frames",
      "image",
    ]);
  });
});
