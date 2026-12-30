/**
 * Why these tests matter: an editor shows all of a file at once. Two pieces of
 * a walk both hold what lies between them, one of them from far away and badly;
 * laid over each other it is a blur, and what neither kept is a hole.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { readPly } from "../splat-trainer/ply-crop.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { joinSplats } from "./joined-splat.js";
import { gaussiansToPly } from "./splat-js/ply.js";

/** A splat file with a splat at each place, its number as its colour. */
const plyOf = (
  places: readonly (readonly number[])[],
  mark: number,
): Promise<ArrayBuffer> => {
  const data = Float32Array.from(
    places.flatMap((p) => [...p, -3, -3, -3, 1, 0, 0, 0, mark, 0, 0, 2, 0, 0]),
  );
  return gaussiansToPly(data, places.length, null, 0).arrayBuffer();
};
/** Straight ahead along -z, a point per metre. */
const line = (metres: number): WalkedLine => [
  Array.from({ length: metres + 1 }, (_, atM) => ({
    ...{ atM, position: [0, 0, -atM] as const, look: [0, 0, -1] as const },
  })),
];
/** Twenty metres of a walk at height `y`, a point per metre. */
const floorAt = (
  y: number,
  fromM: number,
  z = 0,
  look: readonly [number, number, number] = [0, 0, -1],
) =>
  Array.from({ length: 21 }, (_, i) => ({
    ...{ atM: fromM + i, look },
    position: [0, y, z + (look[2] < 0 ? -i : i - 20)] as const,
  }));
const TWO = [
  { fromM: 0, toM: 20 },
  { fromM: 20, toM: 40 },
];
const placesIn = (file: ArrayBuffer): number[][] =>
  readPly(file).positions.map((p) => p.map((x) => Math.round(x * 100) / 100));

describe("the pieces of a walk as one splat", () => {
  it("has each thing from the piece that saw it best, once", async () => {
    const things = [
      [1, 0, -10],
      [1, 0, -30],
    ];
    const plys = [await plyOf(things, 0.1), await plyOf(things, 0.9)];
    const joined = joinSplats(
      TWO.map((s, i) => ({ ...s, ply: plys[i] ?? new ArrayBuffer() })),
      line(40),
    );
    expect(placesIn(joined)).toEqual(things);
    const { headerBytes, stride, header } = readPly(joined);
    const at = header
      .split("\n")
      .filter((l) => l.startsWith("property"))
      .findIndex((l) => l.endsWith("f_dc_0"));
    const colour = (i: number) =>
      new DataView(joined).getFloat32(headerBytes + i * stride + at * 4, true);
    expect(colour(1)).toBeGreaterThan(colour(0));
  });

  // Why these tests matter: the line knows no walls. Given to whoever came near
  // first, another floor, or what follows a jump of the tracking, would be of a
  // piece that never had it in a photo: a hole in the file.
  it.each<[string, WalkedLine, number[]]>([
    [
      "another floor",
      [[0, 3].flatMap((y, floor) => floorAt(y, floor * 100))],
      [0, 3, -23],
    ],
    [
      "a jump of the tracking",
      [floorAt(0, 0), floorAt(0, 100, -20)],
      [0, 0, -25],
    ],
    [
      "the way back",
      [[...floorAt(0, 0), ...floorAt(1, 100, 0, [0, 0, 1])]],
      [1, 1, -8],
    ],
  ])("leaves %s to the piece that stood there", async (_, walked, thing) => {
    const parts = [
      { fromM: 0, toM: 100, ply: await plyOf([[0, 0, -3]], 0.1) },
      { fromM: 100, toM: 200, ply: await plyOf([thing], 0.9) },
    ];
    expect(placesIn(joinSplats(parts, walked))).toContainEqual(thing);
  });

  // Why this test matters: a splat behind everybody's back has no owner by
  // sight. Dropped by all it is a hole, kept by all it is doubled.
  it("keeps what no place on the line looked at, once", async () => {
    const behind = [[0, 0, 9]];
    const ply = await plyOf(behind, 0.5);
    const joined = joinSplats(
      TWO.map((s) => ({ ...s, ply })),
      line(40),
    );
    expect(placesIn(joined)).toEqual(behind);
  });

  // Why this test matters: an old or damaged recording has no line. All of
  // both is then better than nothing of one.
  it("takes all of each where the line does not tell them apart", async () => {
    const ply = await plyOf([[0, 0, -1]], 0.5);
    for (const none of [[], line(5)])
      expect(
        placesIn(
          joinSplats(
            TWO.map((s) => ({ ...s, ply })),
            none,
          ),
        ),
      ).toHaveLength(2);
  });

  it("refuses files that do not hold the same numbers for a splat", async () => {
    const more = await gaussiansToPly(
      new Float32Array(16).fill(1),
      1,
      new Float32Array(9),
      3,
    ).arrayBuffer();
    const ply = await plyOf([[0, 0, -1]], 0.5);
    expect(() =>
      joinSplats(
        [
          { fromM: 0, toM: 20, ply },
          { fromM: 20, toM: 40, ply: more },
        ],
        line(40),
      ),
    ).toThrow(/same numbers/);
  });

  // Why this property matters: wherever a thing is, it must be there exactly
  // once when every piece has it, and never be lost or doubled.
  it("has everything exactly once, wherever it is", async () => {
    const metre = fc.double({ min: -60, max: 60, noNaN: true });
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(metre, metre, metre), {
          minLength: 1,
          maxLength: 20,
        }),
        async (places) => {
          const ply = await plyOf(places, 0.5);
          const joined = joinSplats(
            TWO.map((s) => ({ ...s, ply })),
            line(40),
          );
          const sorted = (all: number[][]) => all.map(String).sort();
          expect(sorted(placesIn(joined))).toEqual(sorted(placesIn(ply)));
        },
      ),
      { numRuns: 60 },
    );
  });
});
