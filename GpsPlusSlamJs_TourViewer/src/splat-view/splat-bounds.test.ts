import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { BOUNDS_PERCENTILES, splatBounds } from "./splat-bounds.js";

type P = [number, number, number];

describe("splatBounds", () => {
  // Why: a trained splat always has a few strays far outside the scene. A
  // camera framed on a box that holds them shows the scene as a dot.
  it("is not stretched by a few splats far away", () => {
    const scene: P[] = Array.from({ length: 1000 }, (_, i) => [
      i / 1000,
      2 + i / 1000,
      -i / 1000,
    ]);
    const strays: P[] = [
      [900, 900, 900],
      [-900, -900, -900],
      [800, -700, 600],
    ];
    const b = splatBounds([...scene, ...strays])!;
    for (const [axis, low] of [0, 2, -1].entries()) {
      expect(b.min[axis]).toBeGreaterThanOrEqual(low);
      expect(b.min[axis]).toBeLessThan(low + 0.02);
      expect(b.max[axis]).toBeLessThanOrEqual(low + 1);
      expect(b.max[axis]).toBeGreaterThan(low + 0.98);
    }
  });

  // Why: a run that diverged leaves NaN or infinite positions; one of them
  // must not make the whole box NaN, which no camera can frame.
  it("leaves out positions that are no numbers, and is null without any", () => {
    expect(
      splatBounds([
        [Number.NaN, 1, 1],
        [1, Number.POSITIVE_INFINITY, 1],
        [3, 4, 5],
      ]),
    ).toEqual({ min: [3, 4, 5], max: [3, 4, 5] });
    expect(splatBounds([[Number.NaN, 0, 0]])).toBeNull();
    expect(splatBounds([])).toBeNull();
  });

  // Why: the box is what a page frames whatever the splats are: it must lie
  // inside the splats' full extent, never be inside out, and hold at least
  // the share of splats between the two percentiles on each axis.
  it("holds the middle share of any splats, on every axis", () => {
    const coordinate = fc.double({ min: -500, max: 500, noNaN: true });
    fc.assert(
      fc.property(
        fc.array(fc.tuple(coordinate, coordinate, coordinate), {
          minLength: 1,
          maxLength: 300,
        }),
        (positions) => {
          const b = splatBounds(positions)!;
          const share = BOUNDS_PERCENTILES.high - BOUNDS_PERCENTILES.low;
          for (const axis of [0, 1, 2] as const) {
            const all = positions.map((p) => p[axis]);
            const inside = all.filter(
              (v) => v >= b.min[axis] && v <= b.max[axis],
            );
            expect(b.min[axis]).toBeLessThanOrEqual(b.max[axis]);
            expect(all).toContain(b.min[axis]);
            expect(all).toContain(b.max[axis]);
            expect(inside.length).toBeGreaterThanOrEqual(
              Math.floor(share * all.length),
            );
          }
        },
      ),
    );
  });
});
