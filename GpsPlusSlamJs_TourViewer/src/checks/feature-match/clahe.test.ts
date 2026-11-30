import { describe, expect, it } from "vitest";

import { CLAHE_T8C2, claheGrey, claheName } from "./clahe";

const sd = (a: ArrayLike<number>): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m += a[i]!;
  m /= a.length;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i]! - m) ** 2;
  return Math.sqrt(s / a.length);
};

describe("claheGrey", () => {
  // Why: a flat histogram is already equalised; a map that moved it would
  // distort every well-lit frame the engine arms see.
  it("leaves an image with a flat histogram unchanged (one tile)", () => {
    const w = 256;
    const h = 4;
    const grey = Uint8Array.from({ length: w * h }, (_, i) => i % w);
    const out = claheGrey(grey, w, h, { tiles: 1, clipLimit: Infinity });
    expect(Array.from(out)).toEqual(Array.from(grey));
  });

  // Why: with one tile and no clip CLAHE is plain histogram equalisation;
  // pins the map's formula (cumulative count from the first used bin).
  it("is global equalisation with one tile and no clip", () => {
    const grey = Uint8Array.from([10, 10, 20, 30]);
    const out = claheGrey(grey, 2, 2, { tiles: 1, clipLimit: Infinity });
    // cdf: 10 -> 2, 20 -> 3, 30 -> 4; cdfMin 2; (cdf - 2) / 2 * 255.
    expect(Array.from(out)).toEqual([0, 0, 128, 255]);
  });

  // Why: the purpose of the front end: a dim, flat frame gains contrast.
  it("spreads a dark low-contrast frame", () => {
    const w = 64;
    const h = 48;
    const grey = Uint8Array.from(
      { length: w * h },
      (_, i) => 8 + ((i * 7) % 11),
    );
    const out = claheGrey(grey, w, h, CLAHE_T8C2);
    expect(sd(out)).toBeGreaterThan(2 * sd(grey));
  });

  // Why: the clip limits the gain; a clipped map must stretch less than an
  // unclipped one on the same frame.
  it("stretches less with a tighter clip", () => {
    const w = 32;
    const h = 32;
    const grey = Uint8Array.from({ length: w * h }, (_, i) => 100 + (i % 5));
    const loose = claheGrey(grey, w, h, { tiles: 2, clipLimit: Infinity });
    const tight = claheGrey(grey, w, h, { tiles: 2, clipLimit: 2 });
    expect(sd(tight)).toBeLessThan(sd(loose));
  });

  // Why: the blend between tile maps is what keeps seams out of the
  // frame. Tiles 2 on 8x2: tiles of 4x1, centres at x 1.5 and 5.5. The
  // left tile holds 10, 20, 30, 40 (map 0, 85, 170, 255), the right one
  // only 30 (one used level: the identity map). Pixels up to x 1 and from
  // x 6 take their own tile's map; x 2..5 mix both by distance.
  it("blends the two nearest tile maps by distance", () => {
    const rowPx = [10, 20, 30, 40, 30, 30, 30, 30];
    const grey = Uint8Array.from([...rowPx, ...rowPx]);
    const out = claheGrey(grey, 8, 2, { tiles: 2, clipLimit: Infinity });
    const mix = (left: number, right: number, f: number) =>
      Math.round(left * (1 - f) + right * f);
    const expected = [
      0, // own (left) map of 10
      85, // own (left) map of 20
      mix(170, 30, 0.125),
      mix(255, 40, 0.375),
      mix(170, 30, 0.625),
      mix(170, 30, 0.875),
      30, // own (right) map: identity
      30,
    ];
    expect(Array.from(out.subarray(0, 8))).toEqual(expected);
    expect(Array.from(out.subarray(8))).toEqual(expected);
    expect(expected.slice(2, 6)).toEqual([153, 174, 83, 48]);
  });

  // Why: the input is the caller's frame; changing it would corrupt the
  // plain front end that shares it.
  it("does not change its input", () => {
    const grey = Uint8Array.from({ length: 16 * 16 }, (_, i) => i % 200);
    const copy = grey.slice();
    claheGrey(grey, 16, 16, CLAHE_T8C2);
    expect(grey).toEqual(copy);
  });

  // Why: more tiles than pixels would leave empty tiles whose identity map
  // puts a tile pattern into a flat frame; the grid shrinks to the axis.
  it("copes with more tiles than pixels", () => {
    const flat = claheGrey(new Uint8Array(6).fill(90), 3, 2, CLAHE_T8C2);
    expect(new Set(flat).size).toBe(1);
    const grey = Uint8Array.from([0, 50, 100, 150, 200, 250]);
    const out = claheGrey(grey, 3, 2, CLAHE_T8C2);
    expect(out.length).toBe(6);
    for (const v of out) expect(Number.isInteger(v)).toBe(true);
  });

  // Why: the boundary checks name the bad input instead of reading out of range.
  it("refuses bad sizes, buffers and settings", () => {
    const g = new Uint8Array(4);
    expect(() => claheGrey(g, 0, 4, CLAHE_T8C2)).toThrow(RangeError);
    expect(() => claheGrey(g, 1.5, 2, CLAHE_T8C2)).toThrow(RangeError);
    expect(() => claheGrey(g, 3, 2, CLAHE_T8C2)).toThrow(/4 pixels for 3x2/);
    expect(() => claheGrey(g, 2, 2, { tiles: 0, clipLimit: 2 })).toThrow(
      RangeError,
    );
    expect(() => claheGrey(g, 2, 2, { tiles: 2, clipLimit: 0.5 })).toThrow(
      RangeError,
    );
    expect(() => claheGrey(g, 2, 2, { tiles: 2, clipLimit: NaN })).toThrow(
      RangeError,
    );
  });

  // Why: the arms' labels and log lines name the setting by this key.
  it("names a setting", () => {
    expect(claheName(CLAHE_T8C2)).toBe("t8c2");
  });
});
