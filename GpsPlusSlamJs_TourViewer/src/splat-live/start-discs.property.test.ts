import fc from "fast-check";
import { Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";

import { turnTo } from "./start-discs.js";

// Whole thousandths: `fc.double` gives mostly numbers next to 0.
const part = fc.integer({ min: -1000, max: 1000 }).map((n) => n / 1000);

// Why this test matters: near the direction that faces exactly away the turn
// divides by almost nothing. A turn that is none lays the disc across its
// surface, where it is a streak.
it("turns the z axis to any direction, by a turn of length 1", () => {
  const nearlyAway = fc
    .tuple(
      part,
      part,
      fc.integer({ min: 0, max: 50 }).map((n) => n / 1000),
    )
    .map(([x, y, off]) => [x * off, y * off, -1] as const);
  fc.assert(
    fc.property(
      fc.oneof(fc.tuple(part, part, part), nearlyAway),
      ([x, y, z]) => {
        const long = Math.hypot(x, y, z);
        fc.pre(long > 1e-3);
        const n = new Vector3(x / long, y / long, z / long);
        const [w, qx, qy, qz] = turnTo([n.x, n.y, n.z]);
        expect(Math.hypot(w, qx, qy, qz)).toBeCloseTo(1, 6);
        const got = new Vector3(0, 0, 1).applyQuaternion(
          new Quaternion(qx, qy, qz, w),
        );
        // Closer to straight away than 0.0142 it takes exactly that.
        expect(got.distanceTo(n)).toBeLessThan(0.0142);
      },
    ),
  );
});
