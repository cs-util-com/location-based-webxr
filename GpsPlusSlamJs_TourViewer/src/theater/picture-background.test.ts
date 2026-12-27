/**
 * Why these tests matter: a photo with its wall behind it becomes a rectangle
 * that walks through the room. The page has to notice that by itself, and
 * what it takes away must be the wall and not the figure's white coat.
 */
import { describe, expect, it } from "vitest";
import { person } from "../test-support/figure-pixels";
import type { Pixels } from "./figure-picture";
import { behindOf, withoutBehind } from "./picture-background";

type Colour = readonly [number, number, number];
const { picture: CUT } = person({ headPart: 0.25, wide: 1 });
const at = ({ width }: Pixels, x: number, y: number) => (y * width + x) * 4;

/** The figure before what `colourAt` says of each point. */
function before(colourAt: (x: number, y: number) => Colour): Pixels {
  const data = new Uint8ClampedArray(CUT.data);
  for (let y = 0; y < CUT.height; y++) {
    for (let x = 0; x < CUT.width; x++) {
      const o = at(CUT, x, y);
      if (data[o + 3]! < 128) data.set([...colourAt(x, y), 255], o);
    }
  }
  return { ...CUT, data };
}
const alphas = ({ data }: Pixels) =>
  Array.from({ length: data.length / 4 }, (_, i) => data[i * 4 + 3]! > 127);

describe("what is behind a figure", () => {
  it("is nothing in a cut-out picture, also when it touches the edge", () => {
    expect(behindOf(CUT)).toBe("none");
    const data = new Uint8ClampedArray(CUT.data);
    // A wide hat.
    for (let x = 0; x < CUT.width; x++) data[at(CUT, x, 0) + 3] = 255;
    expect(behindOf({ ...CUT, data })).toBe("none");
  });

  it.each<[string, Colour]>([
    ["white", [255, 255, 255]],
    ["green", [20, 180, 70]],
    ["dark", [12, 12, 20]],
  ])("is one %s colour, which is taken away", (_, colour) => {
    // A camera sees no colour that is quite even.
    const wall = before((x, y) => {
      const less = (x * 7 + y * 3) % 9;
      return [colour[0] - less, colour[1] - less, colour[2] - less];
    });
    expect(behindOf(wall)).toBe("plain");
    const cut = withoutBehind(wall);
    expect(behindOf(cut)).toBe("none");
    const [is, was] = [alphas(cut), alphas(CUT)];
    const other = is.filter((one, i) => one !== was[i]).length;
    expect(other / is.length).toBeLessThan(0.01);
  });

  it("is a photo with a garden, of which nothing is taken away", () => {
    const garden = before((x, y) => [(x * 2) % 256, y % 256, (x * y) % 256]);
    expect(behindOf(garden)).toBe("busy");
    expect(() => withoutBehind(garden)).toThrow(/no even colour/);
  });

  it("leaves a white coat before a green wall", () => {
    // Why this test matters: the character maker counts light grey as the
    // shadow under a figure. Here that would eat the figure from its edge.
    const green = before(() => [20, 180, 70]);
    const data = new Uint8ClampedArray(green.data);
    alphas(CUT).forEach((isIn, i) => {
      if (isIn) data.set([235, 235, 232, 255], i * 4);
    });
    const cut = withoutBehind({ ...green, data });
    const middle = at(CUT, CUT.width / 2, CUT.height - 30);
    expect(cut.data[middle + 3]).toBe(255);
  });
});
