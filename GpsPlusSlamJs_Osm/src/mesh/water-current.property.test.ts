import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { currentOf } from "./water-current.js";

const place = fc.record({
  x: fc.double({ min: -300, max: 300, noNaN: true }),
  y: fc.double({ min: -300, max: 300, noNaN: true }),
});

describe("currentOf (properties)", () => {
  // Why this test matters: where two rivers meet the waves on both sides of a
  // jump would run apart, a line through the water.
  it("never jumps and is never faster than its rivers", () => {
    fc.assert(
      fc.property(
        fc.array(fc.array(place, { minLength: 2, maxLength: 6 }), {
          minLength: 1,
          maxLength: 4,
        }),
        place,
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        (rivers, p, angle) => {
          const current = currentOf(
            rivers.map((points) => ({ points, speed: 1 })),
          );
          const [a, b] = [
            current(p.x, p.y),
            current(p.x + Math.cos(angle), p.y + Math.sin(angle)),
          ];
          expect(Math.hypot(...a)).toBeLessThan(1 + 1e-9);
          // Two opposite currents 30 m apart are the worst there can be.
          expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.15);
        },
      ),
    );
  });
});
