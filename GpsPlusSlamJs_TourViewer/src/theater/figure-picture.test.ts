/**
 * Why these tests matter: the figure is one flat picture. Where it is bent,
 * and whether it still has a face when it looks away, comes from these
 * pixels alone.
 */
import { describe, expect, it } from "vitest";
import {
  mirror,
  outlineOf,
  paintBackOver,
  type Pixels,
} from "./figure-picture";

const WIDTH = 100;
const HEIGHT = 200;
type Colour = readonly [number, number, number];
const ROBE: Colour = [120, 20, 40];
const FACE: Colour = [230, 180, 140];

/** A figure that is `half` wide on both sides of the middle in every row,
 *  with a face in the middle of the upper half. */
function figure(half: (y: number) => number): Pixels {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      if (Math.abs(x + 0.5 - WIDTH / 2) > half(y)) continue;
      const isFace = y > 40 && y < 70 && Math.abs(x - 50) < 12;
      data.set([...(isFace ? FACE : ROBE), 255], (y * WIDTH + x) * 4);
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}
const colourAt = ({ data }: Pixels, x: number, y: number): number[] => [
  ...data.slice((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 4),
];

describe("a picture the other way round", () => {
  it("has every pixel at the same height on the other side", () => {
    const picture = figure((y) => (y < 100 ? 20 : 30));
    picture.data.set([1, 2, 3, 4], (150 * WIDTH + 7) * 4);
    const before = { ...picture, data: picture.data.slice() };
    mirror(picture);
    expect(colourAt(picture, WIDTH - 1 - 7, 150)).toEqual([1, 2, 3, 4]);
    expect(picture.data).not.toEqual(before.data);
    mirror(picture);
    expect(picture.data).toEqual(before.data);
  });
});

describe("the outline of a picture", () => {
  it("is as wide as the widest row nearby", () => {
    // Why this test matters: the points of a crown have gaps. A warp that
    // followed each row would tear them apart.
    const crown = figure((y) => (y % 10 < 5 ? 30 : 10));
    const [onPoint, inGap] = [102, 107];
    for (const y of [onPoint, inGap]) {
      expect(outlineOf(crown)(y)).toEqual({ mid: 0, half: 30 });
    }
  });

  it("says where nothing is drawn", () => {
    const low = figure((y) => (y < 100 ? 0 : 30));
    expect(outlineOf(low)(10)).toEqual({ mid: 0, half: 0 });
    // Beyond both edges too: the picture has a rim around it.
    expect(outlineOf(low)(-20).half).toBe(0);
    expect(outlineOf(low)(HEIGHT + 20).half).toBe(0);
  });

  it("knows a figure that does not stand in the middle", () => {
    const shifted = figure(() => 20);
    const { data } = shifted;
    for (let y = 0; y < HEIGHT; y++) data[(y * WIDTH + 90) * 4 + 3] = 255;
    expect(outlineOf(shifted)(100)).toEqual({ mid: 10.5, half: 30.5 });
  });
});

describe("the back of a figure", () => {
  it("has no face, and the colours of its outline", () => {
    const picture = figure(() => 30);
    paintBackOver(picture);
    expect(colourAt(picture, 50, 55)).toEqual([...ROBE, 255]);
  });

  it("has the outline of the front", () => {
    const picture = figure((y) => 10 + y / 10);
    const before = figure((y) => 10 + y / 10);
    paintBackOver(picture);
    const alphas = (p: Pixels) => p.data.filter((_, i) => i % 4 === 3);
    expect(alphas(picture)).toEqual(alphas(before));
  });

  it("has no stripe where a few rows have another colour", () => {
    // Why this test matters: a white cuff at the outline is seen in front.
    const picture = figure(() => 30);
    for (let y = 100; y < 106; y++) {
      for (let x = 20; x < 40; x++) {
        picture.data.set([255, 255, 255, 255], (y * WIDTH + x) * 4);
      }
    }
    paintBackOver(picture);
    expect(colourAt(picture, 50, 103)).toEqual([...ROBE, 255]);
  });

  it("keeps the colour of a torch out of the hair beside it", () => {
    // Why this test matters: both are in the same rows. The head of a figure
    // with a raised torch was orange from behind.
    const picture = figure((y) => (y < 100 ? 20 : 45));
    for (let y = 0; y < 90; y++) {
      for (let x = 80; x < 95; x++) {
        picture.data.set([255, 160, 40, 255], (y * WIDTH + x) * 4);
      }
    }
    paintBackOver(picture);
    expect(colourAt(picture, 50, 55)).toEqual([...ROBE, 255]);
    expect(colourAt(picture, 87, 55)).toEqual([255, 160, 40, 255]);
  });
});
