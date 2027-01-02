/**
 * WHY THESE TESTS MATTER. A pier is read from the shape of an outline alone. A
 * reader that takes a bay, a landing or a bend for one puts a block of stone
 * into a river where none is; one that misses a hand-drawn nose leaves it in
 * the air.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { piersOf } from "./bridge-piers.js";
import type { EnuPoint } from "./enu.js";

type Bump = readonly (readonly [number, number])[];

/** A pointed nose at `x`: 8 m long, standing out by `deep`. */
const nose = (x: number, deep = 5, long = 8): Bump => [
  [x - long / 2, 0],
  [x, deep],
  [x + long / 2, 0],
];

/** A bridge of 200 x 16 m; bumps given along their own side, outwards. */
function outline(south: readonly Bump[], north: readonly Bump[]): EnuPoint[] {
  return [
    { x: -100, y: -8 },
    ...south.flat().map(([x, out]) => ({ x, y: -8 - out })),
    { x: 100, y: -8 },
    { x: 100, y: 8 },
    ...[...north.flat()].reverse().map(([x, out]) => ({ x, y: 8 + out })),
    { x: -100, y: 8 },
  ];
}

const places = (ring: readonly EnuPoint[]) =>
  piersOf(ring)
    .map(({ middle }) => Math.round(middle.x))
    .sort((a, b) => a - b);

describe("the piers of a mapped outline", () => {
  it("are where two noses face each other", () => {
    const [pier, ...more] = piersOf(outline([nose(20)], [nose(20)]));
    expect(more).toEqual([]);
    expect(pier!.middle.x).toBeCloseTo(20);
    expect(pier!.middle.y).toBeCloseTo(0);
    expect(pier!.alongM).toBeCloseTo(8);
    expect(pier!.acrossM).toBeCloseTo(26);
    expect(Math.abs(pier!.along.x)).toBeCloseTo(1);
    expect(pier!.corners).toHaveLength(6);
  });

  it("are none under one nose alone, a stair or a bay", () => {
    expect(places(outline([nose(20)], []))).toEqual([]);
    expect(places(outline([nose(20)], [nose(40)]))).toEqual([]);
  });

  it("are found on a bridge that crosses at an angle", () => {
    expect(places(outline([nose(20)], [nose(24)]))).toEqual([22]);
  });

  it("are none where the bridge only widens, bends or is drawn unevenly", () => {
    const wide: Bump = [
      [0, 0],
      [0, 4],
      [30, 4],
      [30, 0],
    ];
    expect(places(outline([wide], [wide]))).toEqual([]);
    expect(places(outline([nose(20, 0.5)], [nose(20, 0.5)]))).toEqual([]);
    // WHAT GOES FAR OUT is another bridge or a pier to land at.
    expect(places(outline([nose(20, 40)], [nose(20, 40)]))).toEqual([]);
  });

  it("have noses with shoulders, and corners on the edge before them", () => {
    // AS DRAWN BY HAND: a ledge of half a metre on both sides of the point, and
    // a node in the middle of the straight edge right before it.
    const drawn: Bump = [
      [5, 0],
      [16, 0],
      [16, 0.5],
      [20, 6],
      [24, 0.6],
      [24, 0],
      [33, 0.1],
    ];
    const [pier, ...more] = piersOf(outline([drawn], [drawn]));
    expect(more).toEqual([]);
    expect(pier!.alongM).toBeCloseTo(8, 1);
  });

  it("are each found once, and both noses belong to one", () => {
    const row = [-60, -30, 0, 30, 60].map((x) => nose(x));
    expect(places(outline(row, row))).toEqual([-60, -30, 0, 30, 60]);
  });

  it("do not depend on where the ring begins or how it lies (property)", () => {
    const ring = outline([nose(-30), nose(20)], [nose(-30), nose(20)]);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: ring.length - 1 }),
        uniformIn(0, 2 * Math.PI),
        fc.boolean(),
        fc.boolean(),
        (from, turn, isBack, isClosed) => {
          const turned = [...ring.slice(from), ...ring.slice(0, from)].map(
            ({ x, y }) => ({
              x: x * Math.cos(turn) - y * Math.sin(turn),
              y: x * Math.sin(turn) + y * Math.cos(turn),
            }),
          );
          if (isBack) turned.reverse();
          if (isClosed) turned.push(turned[0]!);
          const far = piersOf(turned).map(({ middle }) =>
            Math.round(Math.hypot(middle.x, middle.y)),
          );
          expect(far.sort((a, b) => a - b)).toEqual([20, 30]);
        },
      ),
    );
  });

  it("are none in a ring of nothing", () => {
    expect(piersOf([])).toEqual([]);
    expect(piersOf(Array.from({ length: 9 }, () => ({ x: 1, y: 1 })))).toEqual(
      [],
    );
  });
});
