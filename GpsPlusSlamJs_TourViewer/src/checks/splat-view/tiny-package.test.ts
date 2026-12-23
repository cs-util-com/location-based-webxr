/**
 * Why these tests matter: the browser test of the splat renderer rests on
 * these files. If a turn were written in another order than trained splats
 * have it, that test would hold the renderer to the wrong picture.
 */
import { describe, expect, it } from "vitest";

import { plyOf, SPLAT_PROPERTIES, type TinySplat } from "./tiny-package.js";

/** The one splat's fields, by name. */
function fieldsOf(splat: TinySplat): Record<string, number> {
  const bytes = plyOf([splat]);
  const row = new DataView(
    bytes,
    bytes.byteLength - SPLAT_PROPERTIES.length * 4,
  );
  return Object.fromEntries(
    SPLAT_PROPERTIES.map((name, i) => [name, row.getFloat32(i * 4, true)]),
  );
}
const ROUND: TinySplat = {
  position: [1, 2, 3],
  colour: [1, 0, 0],
  radiusM: 0.5,
};

describe("a made-up splat's PLY", () => {
  it("holds the scale per axis as logarithms, and the turn w first", () => {
    const fields = fieldsOf({
      ...ROUND,
      scale: [4, 2, 1],
      turn: [0.1, 0.3, 0.5, 0.8],
    });
    expect(Math.exp(fields.scale_0!)).toBeCloseTo(2);
    expect(Math.exp(fields.scale_1!)).toBeCloseTo(1);
    expect(Math.exp(fields.scale_2!)).toBeCloseTo(0.5);
    expect(fields.rot_0).toBeCloseTo(0.1);
    expect(fields.rot_1).toBeCloseTo(0.3);
    expect(fields.rot_2).toBeCloseTo(0.5);
    expect(fields.rot_3).toBeCloseTo(0.8);
  });

  it("is round and not turned unless it says so", () => {
    const { scale_0, scale_1, scale_2, rot_0, rot_1, rot_2, rot_3 } =
      fieldsOf(ROUND);
    for (const scale of [scale_0, scale_1, scale_2]) {
      expect(Math.exp(scale!)).toBeCloseTo(0.5);
    }
    expect([rot_0, rot_1, rot_2, rot_3]).toEqual([1, 0, 0, 0]);
  });
});
