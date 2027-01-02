import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  NEAR_COPY_FIELDS,
  NearModelBuilder,
  type NearModels,
} from "./near-models.js";

describe("NearModelBuilder, for any copies", () => {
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
          const all = new NearModelBuilder();
          const box = all.kind("box", { reachM: 100, most: 50 })((b) =>
            b.box({ x: 0, y: 0, h: 0 }, { x: 0, y: 1 }, [2, 1, 3], 0x102030),
          );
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
