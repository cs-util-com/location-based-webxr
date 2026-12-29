import { describe, expect, it } from "vitest";

import { closeSeams } from "./water-seams.js";

const flat = (...points: (readonly [number, number])[]): number[] =>
  points.flatMap(([x, z]) => [x, 0, z]);

const areaOf = (positions: number[], [a, b, c]: number[]): number => {
  const [ax, az] = [positions[a! * 3]!, positions[a! * 3 + 2]!];
  const [bx, bz] = [positions[b! * 3]!, positions[b! * 3 + 2]!];
  const [cx, cz] = [positions[c! * 3]!, positions[c! * 3 + 2]!];
  return ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
};
const triplesOf = (indices: number[]): number[][] =>
  Array.from({ length: indices.length / 3 }, (_, i) =>
    indices.slice(i * 3, i * 3 + 3),
  );

describe("closeSeams", () => {
  // Why this test matters: a corner on the middle of an edge leaves a dotted
  // line of open pixels across the water.
  it("splits a triangle at the corners on its edges", () => {
    // One large triangle, two small ones along its first side, one along the
    // second.
    const positions = flat(
      [0, 0],
      [20, 0],
      [0, 20],
      [7, 0],
      [13, 0],
      [10, -9],
      [10, 10],
      [15, 15],
    );
    const large = [0, 1, 2];
    const small = [3, 0, 5, 4, 3, 5, 1, 4, 5, 6, 1, 7];
    const out = closeSeams(positions, [...large, ...small]);
    const whole = triplesOf(out);
    // Three corners more on it: three triangles more.
    expect(whole).toHaveLength(5 + 3);
    const inLarge = whole.filter((t) => t.every((i) => i !== 5 && i !== 7));
    expect(inLarge.every((t) => areaOf(positions, t) > 1e-6)).toBe(true);
    const sum = inLarge.reduce((all, t) => all + areaOf(positions, t), 0);
    expect(sum).toBeCloseTo(200, 6);
  });

  it("leaves whole what meets corner to corner", () => {
    const positions = flat([0, 0], [20, 0], [20, 20], [0, 20]);
    const indices = [0, 1, 2, 0, 2, 3];
    expect(closeSeams(positions, indices)).toEqual(indices);
  });
});
