import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  areaOf,
  cornersOnEdges,
  totalAreaOf,
  triplesOf,
} from "../test-utils/flat-triangles.js";
import { closeSeams } from "./water-seams.js";

const LENGTH = 60;
const cuts = fc.uniqueArray(fc.integer({ min: 1, max: LENGTH - 1 }), {
  maxLength: 8,
});
/** Bands one above the other, each cut at places of its own, turned by an angle. */
const bands = fc.record({
  all: fc.array(cuts, { minLength: 2, maxLength: 4 }),
  angle: fc.double({ min: 0, max: 6.3, noNaN: true }),
});

/** Each band is a row of boxes; bands share the corners at the same place. */
function meshOf({ all, angle }: { all: number[][]; angle: number }) {
  const positions: number[] = [];
  const known = new Map<string, number>();
  const corner = (x: number, z: number): number => {
    const key = `${x},${z}`;
    let index = known.get(key);
    if (index === undefined) {
      known.set(key, (index = positions.length / 3));
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      positions.push(x * cos - z * sin, 0, x * sin + z * cos);
    }
    return index;
  };
  const indices = all.flatMap((places, row) => {
    const xs = [0, ...[...places].sort((p, q) => p - q), LENGTH];
    const [low, high] = [row * 9, row * 9 + 9];
    return xs.slice(1).flatMap((east, i) => {
      const [sw, se] = [corner(xs[i], low), corner(east, low)];
      const [nw, ne] = [corner(xs[i], high), corner(east, high)];
      return [sw, se, ne, sw, ne, nw];
    });
  });
  return { positions, indices };
}

describe("closeSeams (properties)", () => {
  // Why this test matters: a corner left on an edge is a dotted line of open
  // pixels across the water; a triangle lost or turned over is a hole.
  it("lets all meet corner to corner and keeps the area", () => {
    fc.assert(
      fc.property(bands, (input) => {
        const { positions, indices } = meshOf(input);
        const before = [...positions];
        const out = closeSeams(positions, indices);
        expect(positions).toEqual(before);
        expect(cornersOnEdges(positions, out)).toEqual([]);
        for (const t of triplesOf(out)) {
          expect(areaOf(positions, t)).toBeGreaterThan(1e-6);
        }
        expect(totalAreaOf(positions, out)).toBeCloseTo(
          LENGTH * 9 * input.all.length,
          6,
        );
      }),
    );
  });

  // Why this test matters: run on what it made itself there is nothing left to
  // split; triangles that grow with each pass would mean that it cuts for nothing.
  it("changes nothing where all meet", () => {
    fc.assert(
      fc.property(bands, (input) => {
        const { positions, indices } = meshOf(input);
        const once = closeSeams(positions, indices);
        expect(closeSeams(positions, once)).toEqual(once);
      }),
    );
  });
});
