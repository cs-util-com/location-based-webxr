import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FRAME, rectOf, wayOf } from "../test-utils/enu-features.js";
import { buildGrassCover, grassAt } from "./grass-cover.js";

/** A small box: the time of a build goes with its area. */
const SMALL_BOX = { minX: -110, minY: -110, maxX: 110, maxY: 110 };
const metre = fc.double({ min: -90, max: 90, noNaN: true });
const place = fc.tuple(metre, metre);

describe("buildGrassCover, for any street and house on a lawn", () => {
  const scene = fc.record({
    a: place,
    b: place,
    width: fc.double({ min: 1, max: 20, noNaN: true }),
    house: fc.tuple(
      fc.double({ min: 4, max: 40, noNaN: true }),
      fc.double({ min: 4, max: 40, noNaN: true }),
    ),
    turn: fc.double({ min: 0, max: 180, noNaN: true }),
  });
  const build = ({
    a,
    b,
    width,
    house,
    turn,
  }: typeof scene extends fc.Arbitrary<infer T> ? T : never) =>
    buildGrassCover(
      [
        rectOf(1, { landuse: "grass" }, [200, 200]),
        wayOf(2, { highway: "service", width: width.toFixed(2) }, [a, b]),
        rectOf(3, { building: "yes" }, house, turn),
      ],
      { frame: FRAME, box: SMALL_BOX, openCountry: false },
    );

  // Why this test matters: the page trusts the room a texel names; where that
  // reaches over the kerb or a wall, blades stand in the street or the house.
  it("no tuft reaches the street or stands in the house", () => {
    fc.assert(
      fc.property(scene, (s) => {
        const cover = build(s);
        const [ax, ay] = s.a;
        const [dx, dy] = [s.b[0] - ax, s.b[1] - ay];
        const long = Math.hypot(dx, dy);
        const [cos, sin] = [
          Math.cos((s.turn * Math.PI) / 180),
          Math.sin((s.turn * Math.PI) / 180),
        ];
        for (let y = -98.5; y < 99; y += 3) {
          for (let x = -98.5; x < 99; x += 3) {
            const at = grassAt(cover, { x, y });
            if (at === undefined) continue;
            // The frame rounds the corners by a hair.
            const slack = 0.02;
            if (long > 0.1) {
              const t = Math.min(
                1,
                Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long ** 2),
              );
              const away = Math.hypot(x - ax - t * dx, y - ay - t * dy);
              expect(away - Number(s.width.toFixed(2)) / 2).toBeGreaterThan(
                at.roomM - slack,
              );
            }
            const [u, v] = [x * cos + y * sin, y * cos - x * sin];
            const inHouse =
              Math.abs(u) < s.house[0] / 2 - slack &&
              Math.abs(v) < s.house[1] / 2 - slack;
            expect(inHouse).toBe(false);
          }
        }
      }),
      { numRuns: 25 },
    );
  });

  // Why this test matters: a second visit has to find the same meadow.
  it("gives the same bytes twice", () => {
    fc.assert(
      fc.property(scene, (s) => {
        expect(build(s)).toEqual(build(s));
      }),
      { numRuns: 5 },
    );
  });
});
