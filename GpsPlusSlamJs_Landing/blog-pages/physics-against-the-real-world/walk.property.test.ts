import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { knownAt, phoneAt, phoneRay } from "./walk";

// Why these tests matter: the slider can stand anywhere on the walk. A bent
// camera frame would draw the phone askew and read the wrong cubes, and cubes
// that vanish while the phone walks on would contradict the text.

const num = (min: number, max: number): fc.Arbitrary<number> =>
  fc.double({ min, max, noNaN: true });
const dot = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((sum, v, i) => sum + v * b[i]!, 0);

describe("phoneAt, anywhere on the walk and beyond it", () => {
  it("gives three directions of length 1 at right angles", () => {
    fc.assert(
      fc.property(num(-1, 2), (u) => {
        const { f, r, up } = phoneAt(u);
        for (const v of [f, r, up]) {
          expect(dot(v, v)).toBeCloseTo(1);
        }
        expect(dot(f, r)).toBeCloseTo(0);
        expect(dot(f, up)).toBeCloseTo(0);
        expect(dot(r, up)).toBeCloseTo(0);
        expect(up[1]).toBeGreaterThan(0);
      }),
    );
  });

  it("looks ahead through every point of its picture", () => {
    fc.assert(
      fc.property(num(0, 1), num(-1, 1), num(-1, 1), (u, a, b) => {
        const pose = phoneAt(u);
        const d = phoneRay(pose, a, b);
        expect(dot(d, d)).toBeCloseTo(1);
        expect(dot(d, pose.f)).toBeGreaterThan(0.7);
      }),
    );
  });
});

describe("knownAt, for any recording", () => {
  it("counts exactly the cubes seen so far, in the order they are shown", () => {
    fc.assert(
      fc.property(
        fc.array(num(0, 1), { maxLength: 60 }),
        num(0, 1),
        (moments, u) => {
          const birth = Float32Array.from(moments);
          const order = [...birth.keys()].sort((a, b) => birth[a]! - birth[b]!);
          const n = knownAt({ birth, order }, u);
          expect(n).toBe(birth.filter((t) => t <= u + 1e-6).length);
          expect(order.slice(0, n).every((i) => birth[i]! <= u + 1e-6)).toBe(
            true,
          );
        },
      ),
    );
  });
});
