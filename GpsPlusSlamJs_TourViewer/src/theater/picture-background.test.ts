/**
 * Why these tests matter: a photo with its wall behind it becomes a rectangle
 * that walks through the room. The page has to notice that by itself, and
 * what it takes away must be the wall and not the figure's white coat.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { drawn, oval, person, rect } from "../test-support/figure-pixels";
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
/** `picture` with another alpha, from the one it has. */
function seenThrough(
  picture: Pixels,
  alphaAt: (x: number, y: number, was: number) => number,
): Pixels {
  const data = new Uint8ClampedArray(picture.data);
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      const o = at(picture, x, y) + 3;
      data[o] = alphaAt(x, y, data[o]!);
    }
  }
  return { ...picture, data };
}
const WHITE: Colour = [255, 255, 255];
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

describe("a plain wall in a picture that is partly see-through", () => {
  // Why these tests matter: what is called plain has a button that takes it
  // away. Where the cut goes by another rule, that button fails each time, or
  // leaves the wall and makes one more picture with each tap.
  const wall = before(() => WHITE);
  const figure = alphas(CUT);
  const expectCut = (picture: Pixels): Pixels => {
    expect(behindOf(picture)).toBe("plain");
    const cut = withoutBehind(picture);
    expect(behindOf(cut)).toBe("none");
    expect(alphas(cut)).toEqual(figure);
    return cut;
  };

  it("goes when the picture has round corners", () => {
    const { width, height } = wall;
    const r = 20;
    const cut = expectCut(
      seenThrough(wall, (x, y) => {
        const dx = Math.max(r - x, x - (width - 1 - r), 0);
        const dy = Math.max(r - y, y - (height - 1 - r), 0);
        return dx * dx + dy * dy > r * r ? 0 : 255;
      }),
    );
    expect(cut.data[at(cut, 0, 0) + 3]).toBe(0);
  });

  it("goes when a side of it is gone already", () => {
    const cut = expectCut(
      seenThrough(wall, (x, y, was) => (x < 10 && y > 60 ? 0 : was)),
    );
    expect(cut.data[at(cut, 5, 100) + 3]).toBe(0);
  });

  it("goes when all of it lets some light through, and the figure still does", () => {
    const cut = expectCut(seenThrough(wall, () => 200));
    const middle = at(CUT, CUT.width / 2, CUT.height - 30);
    expect([...cut.data.slice(middle, middle + 4)]).toEqual([
      200, 120, 60, 200,
    ]);
  });

  it("keeps a hole in the figure, which no wall is seen through", () => {
    const [cx, cy] = [CUT.width / 2, CUT.height - 60];
    const isHole = oval(cx, cy, 6, 6);
    const cut = withoutBehind(
      seenThrough(wall, (x, y, was) => (isHole(x, y) ? 0 : was)),
    );
    expect(cut.data[at(CUT, cx, cy) + 3]).toBe(0);
    expect(cut.data[at(CUT, cx, cy + 20) + 3]).toBe(255);
  });

  it("goes when most of the figure is a hole", () => {
    // A ring, or a drawing that is only an outline.
    const [width, height] = [100, 100];
    const ring = drawn(width, height, [rect(2, 2, 96, 96)]);
    const isHole = rect(3, 3, 94, 94);
    const data = new Uint8ClampedArray(ring.data);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = at(ring, x, y);
        if (isHole(x, y)) data[o + 3] = 0;
        else if (data[o + 3]! < 128) data.set([...WHITE, 255], o);
      }
    }
    const picture = { width, height, data };
    expect(behindOf(picture)).toBe("plain");
    const cut = withoutBehind(picture);
    expect(behindOf(cut)).toBe("none");
    const alphaAt = (x: number, y: number) => cut.data[at(cut, x, y) + 3];
    expect([alphaAt(0, 0), alphaAt(50, 50)]).toEqual([0, 0]);
    expect(alphaAt(50, 2)).toBeGreaterThan(127);
  });

  it("goes when the figure stands on all of the lower edge", () => {
    const [width, height] = [256, 64];
    const hill = drawn(width, height, [
      (x, y) => y >= 8 && Math.abs(x - 127.5) <= ((y - 8) / 55) * 128,
    ]);
    const data = new Uint8ClampedArray(hill.data);
    alphas(hill).forEach((isIn, i) => {
      if (!isIn) data.set([...WHITE, 255], i * 4);
    });
    const picture = { width, height, data };
    expect(behindOf(picture)).toBe("plain");
    const cut = withoutBehind(picture);
    expect(behindOf(cut)).toBe("none");
    expect(cut.data[at(cut, 128, 60) + 3]).toBe(255);
    expect(cut.data[at(cut, 5, 5) + 3]).toBe(0);
  });

  it("goes at the first tap, and nothing gets denser", () => {
    const [width, height] = [48, 64];
    const part = fc.double({ min: 0, max: 1, noNaN: true });
    fc.assert(
      fc.property(
        fc.record({ x: part, y: part, w: part, h: part }),
        fc.record({ x: part, y: part, w: part, h: part }),
        // Of a wall that nobody sees nothing is said.
        fc.integer({ min: 128, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        (body, gone, wallAlpha, goneAlpha) => {
          const inside = rect(
            Math.round(body.x * width * 0.8),
            Math.round(body.y * height * 0.8),
            10 + body.w * width * 0.6,
            12 + body.h * height,
          );
          const isGone = rect(
            Math.round(gone.x * width),
            Math.round(gone.y * height),
            gone.w * width,
            gone.h * height,
          );
          const shape = drawn(width, height, [inside]);
          const data = new Uint8ClampedArray(shape.data);
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              const o = at(shape, x, y);
              if (inside(x, y)) continue;
              data.set([...WHITE, isGone(x, y) ? goneAlpha : wallAlpha], o);
            }
          }
          const picture = { width, height, data };
          if (behindOf(picture) !== "plain") return;
          const cut = withoutBehind(picture);
          const isDenser = cut.data.some(
            (value, i) => i % 4 === 3 && value > data[i]!,
          );
          expect(behindOf(cut)).toBe("none");
          expect(isDenser).toBe(false);
        },
      ),
    );
  });

  it("is not taken for the white edge that is printed round a photo", () => {
    // Without that edge the rest would still be a card, and nothing would say
    // so any more.
    const [width, height] = [60, 100];
    const photo = drawn(width, height, [rect(1, 1, width - 2, height - 2)]);
    const data = new Uint8ClampedArray(photo.data);
    alphas(photo).forEach((isIn, i) => {
      if (!isIn) data.set([...WHITE, 255], i * 4);
    });
    expect(() => withoutBehind({ width, height, data })).toThrow(
      /could not be separated/,
    );
  });
});
