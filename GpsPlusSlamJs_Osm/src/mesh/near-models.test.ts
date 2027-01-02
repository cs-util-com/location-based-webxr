import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  COPY_TINT,
  NEAR_COPY_FIELDS,
  NEAR_CORNER_FIELDS,
  NearModelBuilder,
  type NearModels,
} from "./near-models.js";

const KIND = { reachM: 100, most: 50 };
const NORTH = { x: 0, y: 1 };
const FOOT = { x: 0, y: 0, h: 0 };

/** A builder with one box of 1 by 2 by 3 m. */
function boxes() {
  const all = new NearModelBuilder();
  const box = all.kind(
    "box",
    KIND,
  )((b) => b.box(FOOT, NORTH, [2, 1, 3], 0x102030));
  return { all, box };
}

describe("NearModelBuilder", () => {
  // Why this test matters: the page reads a model as a run of triangles. A run
  // that starts in its neighbour draws half a table with half a car.
  it("keeps each model's triangles in a run of its own", () => {
    const { all, box } = boxes();
    const sign = all.kind("sign", { ...KIND, castsShadow: true })((b) =>
      b.face(
        [
          { x: 0, y: 0, h: 0 },
          { x: 1, y: 0, h: 0 },
          { x: 0, y: 0, h: 1 },
        ],
        COPY_TINT,
      ),
    );
    all.put(sign, { x: 5, y: 6, h: 7 });
    all.put(box, FOOT);
    const { kinds, models, corners, modelOf } = all.build()!;
    expect(kinds.map(({ name }) => name)).toEqual(["box", "sign"]);
    // A box without its underside: five sides of two triangles.
    expect(models).toEqual([
      { kind: 0, first: 0, count: 30 },
      { kind: 1, first: 30, count: 3 },
    ]);
    expect(corners).toHaveLength(33 * NEAR_CORNER_FIELDS);
    expect([...corners.subarray(31 * 4, 32 * 4)]).toEqual([
      1,
      0,
      -0,
      COPY_TINT,
    ]);
    expect(corners[3]).toBe(0x102030);
    expect([...modelOf]).toEqual([1, 0]);
  });

  // Why this test matters: a parked car has to point along its street. The
  // turn is the one the page applies, so a wrong sign mirrors every street.
  it("turns the front of a copy to where it faces", () => {
    const { all, box } = boxes();
    all.put(
      box,
      { x: 5, y: 6, h: 7 },
      { facing: { x: 3, y: 0 }, tint: 0x0a0b0c },
    );
    const { places, tints } = all.build()!;
    const [x, up, z, turn] = places;
    expect([x, up, z]).toEqual([5, 7, -6]);
    // The front is minus z; about the vertical it goes to (-sin, -cos).
    expect(-Math.sin(turn!)).toBeCloseTo(1);
    expect(-Math.cos(turn!)).toBeCloseTo(0);
    expect([...tints]).toEqual([10, 11, 12]);
  });

  // Why this test matters: one broken number in a buffer hides every copy in
  // the draw, with no error.
  it("leaves a copy with a broken number out", () => {
    const { all, box } = boxes();
    all.put(box, { ...FOOT, h: NaN });
    all.put(box, FOOT, { facing: { x: NaN, y: 1 } });
    all.put(box, FOOT, { size: [1, Infinity, 1] });
    all.put(box, FOOT, { size: [1, 0, 1] });
    expect(all.build()).toBeUndefined();
  });

  // Why this test matters: a reach of 0 divides by zero in the shader, and a
  // limit of 0 would look like a detail that does not work.
  it("refuses a kind that could never be seen", () => {
    const all = new NearModelBuilder();
    for (const wrong of [
      { reachM: 0, most: 5 },
      { reachM: Infinity, most: 5 },
      { reachM: 10, most: 0 },
      { reachM: NaN, most: 5 },
    ]) {
      expect(() => all.kind("x", wrong)).toThrow(RangeError);
    }
  });

  // Why this test matters: the page reads the buffers side by side; one that is
  // a copy short gives every later copy its neighbour's place or colour.
  it("keeps all buffers in step for any copies", () => {
    const number = fc.double({ min: -3000, max: 3000 });
    const copy = fc.record({
      p: fc.record({ x: number, y: number, h: number }),
      size: fc.tuple(number, number, number),
      tint: fc.integer({ min: 0, max: 0xffffff }),
    });
    fc.assert(
      fc.property(fc.array(copy), (copies) => {
        const build = (): NearModels | undefined => {
          const { all, box } = boxes();
          for (const { p, size, tint } of copies)
            all.put(box, p, { size, tint });
          return all.build();
        };
        const built = build();
        const kept = copies.filter(({ size }) => size.every((v) => v > 0));
        expect(built?.modelOf.length ?? 0).toBe(kept.length);
        if (built === undefined) return;
        expect(built.places).toHaveLength(kept.length * NEAR_COPY_FIELDS);
        expect(built.tints).toHaveLength(kept.length * 3);
        expect(built.places.every(Number.isFinite)).toBe(true);
        expect(build()).toEqual(built);
      }),
    );
  });
});
