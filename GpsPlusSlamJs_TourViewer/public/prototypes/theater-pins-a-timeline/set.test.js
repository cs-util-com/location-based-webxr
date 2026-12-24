// Tests for the ground plan: where a dragged figure lands.
import { describe, expect, it } from "vitest";

import { TOPS, groundAt, landingOf } from "./set.js";

const eye = { x: 0.2, y: 5, z: 5 };
const towards = (x, y, z) => ({ x: x - eye.x, y: y - eye.y, z: z - eye.z });

describe("where a dragged figure lands", () => {
  it("is the top of the furniture under the finger, its side included", () => {
    // Why this test matters: a finger on a table's edge means the table, and
    // a figure inside the table would be lost to the eye.
    for (const { x, y, z, d } of TOPS) {
      for (const way of [towards(x, y, z), towards(x, y / 2, z + d / 2)]) {
        const at = landingOf(eye, way);
        expect(at.y).toBe(y);
        expect(groundAt(at.x, at.z)).toBe(y);
      }
    }
  });

  it("is the floor beside it, and never outside the room", () => {
    // Why this test matters: a figure dropped behind a wall cannot be
    // grabbed again.
    expect(landingOf(eye, towards(-0.9, 0, 1))).toMatchObject({ y: 0 });
    expect(landingOf(eye, towards(-40, 0, -3)).x).toBeGreaterThan(-3);
    expect(landingOf(eye, { x: 0, y: 0.3, z: -1 })).toBeNull();
  });
});
