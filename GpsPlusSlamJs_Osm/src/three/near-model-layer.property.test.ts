import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { at, city, copiesOf, shown } from "../test-utils/near-model-layers.js";
import { NEAR_MODEL_STEP_M } from "./near-model-layer.js";

describe("createNearModelLayer, for any crowd", () => {
  // Why this test matters: a market square may hold ten times what a phone can
  // draw. Cutting the list would take things away in the middle of the view;
  // drawing the reach in takes the far ones, already shrunk to nothing.
  it("sees a crowd less far, and nothing of it beyond its limit", () => {
    const kind = fc.record({
      triangles: fc.integer({ min: 1, max: 80 }),
      east: fc.array(fc.double({ min: -200, max: 200, noNaN: true }), {
        minLength: 1,
        maxLength: 60,
      }),
      options: fc.record({
        most: fc.integer({ min: 1, max: 40 }),
        reachM: fc.integer({ min: 10, max: 150 }),
      }),
    });
    fc.assert(
      fc.property(fc.array(kind, { minLength: 1, maxLength: 3 }), (kinds) => {
        const layer = shown(city(kinds));
        layer.follow(at(0));
        const copies = copiesOf(layer);
        expect(copies).toHaveLength(layer.drawn.copies);
        kinds.forEach(({ east, options }, i) => {
          const mine = copies.filter((copy) => copy.kind === i);
          const wanted = east
            .map((x) => Math.abs(x))
            .filter((away) => away - NEAR_MODEL_STEP_M <= options.reachM)
            .sort((p, q) => p - q);
          expect(mine).toHaveLength(Math.min(options.most, wanted.length));
          // THE FIRST ONE LEFT OUT must not be seen before the next choice,
          // or it would stand there at once. A crowd within a few steps is
          // the exception: cut, it is still better than gone.
          const reachM = mine[0]?.reachM ?? 0;
          expect(reachM).toBeLessThanOrEqual(options.reachM);
          const out = wanted[options.most];
          if (out === undefined || out < 2 * NEAR_MODEL_STEP_M) return;
          expect(reachM).toBeCloseTo(out - NEAR_MODEL_STEP_M, 2);
        });
      }),
    );
  });
});
