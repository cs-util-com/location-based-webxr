// Tests for where a tap or the phone meets the fake room's ground; the
// picture itself is checked by eye.
import { Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { BENCH, groundHit, surfaceAt } from "./fake-room.js";

const look = (from, to) => {
  const origin = new Vector3(...from);
  return new Ray(origin, new Vector3(...to).sub(origin).normalize());
};

describe("the ground of the fake room", () => {
  it("gives the bench's top for a look at the bench, from above or in front", () => {
    // Why this test matters: a squirrel is placed by pointing at the bench; a
    // hit that went through it would put the figure on the floor behind.
    for (const y of [BENCH.y, BENCH.y / 2]) {
      const hit = groundHit(look([BENCH.x, 1.5, 1], [BENCH.x, y, BENCH.z + 0.2]));
      expect(hit.y).toBe(BENCH.y);
      expect(surfaceAt(hit.x, hit.z)).toBe(BENCH.y);
    }
  });

  it("gives the floor beside the bench, and nothing outside the room", () => {
    // Why this test matters: a stage placed behind a wall can never be seen.
    const hit = groundHit(look([0, 1.5, 1], [-1, 0, -1]));
    expect([hit.x, hit.y, hit.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([-1, 0, -1]);
    expect(surfaceAt(-1, -1)).toBe(0);
    expect(groundHit(look([0, 1.5, 1], [0, 1.4, -1]))).toBeNull();
    expect(groundHit(look([0, 1.5, 1], [0, 2, -1]))).toBeNull();
  });
});
