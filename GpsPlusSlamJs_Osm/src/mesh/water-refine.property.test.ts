import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  areaOf,
  cornersOnEdges,
  placeOf,
  totalAreaOf,
  triplesOf,
} from "../test-utils/flat-triangles.js";
import { refineWater } from "./water-refine.js";

const SIDE = 4;
const inside = fc.double({ min: 0, max: 1, noNaN: true });
const water = fc.record({
  stepM: fc.double({ min: 2, max: 40, noNaN: true }),
  /** How far each corner is moved, in shares of a third of a step. */
  moved: fc.array(fc.tuple(inside, inside), {
    minLength: SIDE ** 2,
    maxLength: SIDE ** 2,
  }),
  /** A straight bank: its place and direction. */
  bank: fc.record({ x: inside, y: inside, angle: inside }),
  wake: fc.record({ x: inside, y: inside, radius: inside }),
});
type Water = typeof water extends fc.Arbitrary<infer T> ? T : never;

/** Squares of four corners each, all moved a little: whole edges are shared. */
function run({ stepM, moved, bank, wake }: Water) {
  const size = stepM * (SIDE - 1);
  const positions = moved.flatMap(([u, v], i) => [
    ((i % SIDE) + u / 3) * stepM,
    0,
    (Math.floor(i / SIDE) + v / 3) * stepM,
  ]);
  const indices = Array.from({ length: (SIDE - 1) ** 2 }, (_, i) => {
    const sw = i + Math.floor(i / (SIDE - 1));
    const nw = sw + SIDE;
    return [sw, sw + 1, nw + 1, sw, nw + 1, nw];
  }).flat();
  const shoreAt = (x: number, y: number): number => {
    const turn = bank.angle * Math.PI;
    const away =
      (x - bank.x * size) * Math.cos(turn) +
      (y + bank.y * size) * Math.sin(turn);
    return Math.min(24, Math.abs(away));
  };
  const isWake = (x: number, y: number): boolean =>
    Math.hypot(x - wake.x * size, y + wake.y * size) < wake.radius * 8;
  const shoreM = moved.map((_, i) => {
    const [x, z] = placeOf(positions, i);
    return shoreAt(x, -z);
  });
  const area = totalAreaOf(positions, indices);
  const middle = (a: number, b: number): number => {
    for (let k = 0; k < 3; k += 1) {
      positions.push((positions[a * 3 + k]! + positions[b * 3 + k]!) / 2);
    }
    return shoreM.push(NaN) - 1;
  };
  const corners = { positions, shoreM, middle };
  const out = refineWater(corners, indices, { shoreAt, isWake });
  return { positions, shoreM, shoreAt, out, area };
}

describe("refineWater (properties)", () => {
  // Why this test matters: an edge cut on one side only is a line of open pixels
  // across the water, and no example shows every way two triangles can differ.
  it("lets all meet corner to corner, and keeps the area", () => {
    fc.assert(
      fc.property(water, (input) => {
        const { positions, shoreM, shoreAt, out, area } = run(input);
        expect(cornersOnEdges(positions, out)).toEqual([]);
        expect(totalAreaOf(positions, out)).toBeCloseTo(area, 6);
        for (const t of triplesOf(out)) {
          expect(areaOf(positions, t)).toBeGreaterThan(0);
        }
        // A corner made and never told its bank would be drawn as none.
        shoreM.forEach((said, i) => {
          const [x, z] = placeOf(positions, i);
          expect(said).toBeCloseTo(shoreAt(x, -z), 9);
        });
      }),
      { numRuns: 60 },
    );
  });
});
