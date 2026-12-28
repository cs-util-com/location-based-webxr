/**
 * Why these tests matter: the soft edge of hair is mixed with its clear
 * neighbours by the graphics chip. A canvas leaves those black, so without
 * their colour every figure would stand in a thin dark line again.
 */
import { SRGBColorSpace } from "three";
import { describe, expect, it } from "vitest";
import { bleedColours, figureTexture, type Pixels } from "./figure-texture";

const RED = [200, 20, 10];
const BLUE = [10, 20, 200];
const pixelsOf = (width: number, list: readonly number[][]): Pixels => ({
  width,
  height: list.length / width,
  data: new Uint8ClampedArray(list.flat()),
});
const CLEAR = [0, 0, 0, 0];
const colours = ({ data }: Pixels) =>
  Array.from({ length: data.length / 4 }, (_, i) => [
    ...data.slice(i * 4, i * 4 + 3),
  ]);
const alphas = ({ data }: Pixels) => [...data].filter((_, i) => i % 4 === 3);

describe("the colours under a soft edge", () => {
  it("gives clear pixels the colour of the nearest one in the row", () => {
    const row = pixelsOf(6, [
      CLEAR,
      [...RED, 255],
      CLEAR,
      CLEAR,
      [...BLUE, 255],
      CLEAR,
    ]);
    bleedColours(row);
    expect(colours(row)).toEqual([RED, RED, RED, BLUE, BLUE, BLUE]);
    expect(alphas(row)).toEqual([0, 255, 0, 0, 255, 0]);
  });

  it("does not trust the rounded colour of a nearly clear pixel", () => {
    const row = pixelsOf(3, [
      [255, 0, 0, 2],
      [...BLUE, 90],
      [...RED, 255],
    ]);
    bleedColours(row);
    expect(colours(row)).toEqual([BLUE, BLUE, RED]);
    expect(alphas(row)).toEqual([2, 90, 255]);
  });

  it("fills empty rows from the nearest row, and leaves an empty picture", () => {
    const column = pixelsOf(1, [
      CLEAR,
      [...RED, 255],
      CLEAR,
      CLEAR,
      [...BLUE, 255],
      CLEAR,
    ]);
    bleedColours(column);
    expect(colours(column)).toEqual([RED, RED, RED, BLUE, BLUE, BLUE]);
    const empty = pixelsOf(2, [CLEAR, CLEAR]);
    bleedColours(empty);
    expect(colours(empty)).toEqual([
      [0, 0, 0],
      [0, 0, 0],
    ]);
  });
});

describe("the texture of a figure", () => {
  // A texture of the canvas itself would bring the black pixels back, with
  // every test of the colours above still green.
  it("is made from the pixels with their colours filled in", () => {
    const pixels = pixelsOf(2, [[...RED, 255], CLEAR]);
    const canvas = {
      width: 2,
      height: 1,
      getContext: () => ({ getImageData: () => pixels }),
    } as unknown as HTMLCanvasElement;

    const texture = figureTexture(canvas, { anisotropy: 4 });

    expect(texture.image).toBe(pixels);
    expect(colours(pixels)).toEqual([RED, RED]);
    expect(alphas(pixels)).toEqual([255, 0]);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(texture.anisotropy).toBe(4);
  });
});
