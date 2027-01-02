import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FRAME, groundOf, rectOf, wayOf } from "../test-utils/enu-features.js";
import { buildGrassCover, grassAt, grassHeightAt } from "./grass-cover.js";
import { roadWidthM } from "./roads.js";

const box = { minX: -150, minY: -150, maxX: 150, maxY: 150 };
const metre = fc.integer({ min: -120, max: 120 });
const spot = fc.tuple(metre, metre);

describe("buildGrassCover, for any layout", () => {
  // Why this test matters: blades are planted anywhere in a metre that says
  // grass, so a metre that reaches into a house or a path puts some there.
  it("keeps every metre of grass off paths and houses, and on its lawn", () => {
    fc.assert(
      fc.property(
        spot,
        spot,
        fc.integer({ min: 4, max: 60 }),
        fc.integer({ min: 0, max: 89 }),
        (a, b, houseM, turn) => {
          fc.pre(Math.hypot(a[0] - b[0], a[1] - b[1]) > 1);
          const tags = { highway: "footway" };
          const features = [
            // Bare ground all round, so that the lawn has an edge to keep.
            rectOf(4, { landuse: "industrial" }, [900, 900]),
            rectOf(1, { landuse: "grass" }, [200, 200]),
            rectOf(2, { building: "yes" }, [houseM, houseM], turn),
            wayOf(3, tags, [a, b]),
          ];
          const cover = buildGrassCover(features, { frame: FRAME, box });
          const halfM = roadWidthM(tags) / 2;
          const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
          const length = Math.hypot(dx, dy);
          const angle = (turn * Math.PI) / 180;
          const [c, s] = [Math.cos(angle), Math.sin(angle)];
          for (let i = 0; i < 2000; i += 1) {
            // Places of an even spread, none of them on a metre's middle.
            const x = ((i * 0.7548776662) % 1) * 290 - 145;
            const y = ((i * 0.569840291) % 1) * 290 - 145;
            if (grassAt(cover, x, y) === 0) continue;
            expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(101);
            const [u, v] = [x * c + y * s, y * c - x * s];
            expect(Math.max(Math.abs(u), Math.abs(v))).toBeGreaterThan(
              houseM / 2 - 0.01,
            );
            const t = ((x - a[0]) * dx + (y - a[1]) * dy) / length ** 2;
            if (t < 0 || t > 1) continue;
            const off = Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / length;
            expect(off).toBeGreaterThan(halfM - 0.01);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it("gives the same answer twice, and heights that are numbers", () => {
    fc.assert(
      fc.property(spot, fc.float({ min: -1, max: 1, noNaN: true }), (p, k) => {
        const build = () =>
          buildGrassCover([rectOf(1, { landuse: "meadow" }, [180, 90], p[0])], {
            frame: FRAME,
            box,
            groundHeightM: groundOf((x, y) => x * k - y * 0.2),
          });
        const cover = build();
        expect(build()).toEqual(cover);
        if (grassAt(cover, p[0], p[1]) === 0) return;
        const height = grassHeightAt(cover, p[0], p[1]);
        expect(height).toBeCloseTo(p[0] * k - p[1] * 0.2, 1);
      }),
      { numRuns: 40 },
    );
  });
});
