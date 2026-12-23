import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { ease, finderSize, popIn, readingsBetween } from "./sweep";

// Why these tests matter: a quick finger reports few points. Readings with
// holes between them would leave stripes in the room, and a cube that does not
// end at its full size would stay visibly wrong.

const num = (min: number, max: number): fc.Arbitrary<number> =>
  fc.double({ min, max, noNaN: true });
const place = fc.tuple(num(0, 1), num(0, 1));

describe("readingsBetween, for any two points", () => {
  it("ends at the finger, in even steps", () => {
    fc.assert(
      fc.property(place, place, num(320, 1500), num(330, 620), (a, b, w, h) => {
        const readings = readingsBetween(a, b, w, h);
        const last = readings.at(-1)!;
        expect(last.u).toBeCloseTo(b[0]);
        expect(last.v).toBeCloseTo(b[1]);
        const step = Math.hypot((b[0] - a[0]) * w, (b[1] - a[1]) * h);
        const n = readings.length;
        for (const [k, { u, v }] of readings.entries()) {
          const before = readings[k - 1] ?? { u: a[0], v: a[1] };
          const way = Math.hypot((u - before.u) * w, (v - before.v) * h);
          expect(way).toBeCloseTo(step / n, 4);
        }
      }),
    );
  });

  it("leaves no gap: the scanned areas overlap as far as one move goes", () => {
    fc.assert(
      fc.property(num(330, 620), num(0, 300), (h, way) => {
        const w = 362;
        const readings = readingsBetween([0, 0.5], [way / w, 0.5], w, h);
        const step = way / readings.length;
        expect(step).toBeLessThan(finderSize(h).w);
      }),
    );
  });
});

describe("the easings", () => {
  it("start at 0, end at exactly 1 and stay there", () => {
    fc.assert(
      fc.property(num(1, 100), num(-100, 0), (after, before) => {
        for (const f of [ease, popIn]) {
          expect(f(before)).toBe(0);
          expect(f(after)).toBe(1);
        }
      }),
    );
  });

  it("never run backwards when they are slow at both ends", () => {
    fc.assert(
      fc.property(num(0, 1), num(0, 1), (a, b) => {
        expect(ease(Math.max(a, b))).toBeGreaterThanOrEqual(
          ease(Math.min(a, b)),
        );
      }),
    );
  });

  it("let a cube overshoot only a little", () => {
    fc.assert(
      fc.property(num(0, 1), (k) => {
        expect(popIn(k)).toBeGreaterThanOrEqual(0);
        expect(popIn(k)).toBeLessThan(1.15);
      }),
    );
  });
});
