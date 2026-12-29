import { describe, expect, it } from "vitest";

import {
  BUILT_UP_CELL_M,
  BUILT_UP_MIN_SHARE,
  BUILT_UP_REACH_M,
  coveredShares,
  builtShares,
  paintBuiltGround,
} from "./built-up-ground.js";

/** The indices within `reach` of `at`, inside 0..count-1. */
const range = (at: number, reach: number, count: number): number[] =>
  Array.from({ length: 2 * reach + 1 }, (_, i) => at - reach + i).filter(
    (i) => i >= 0 && i < count,
  );

describe("coveredShares", () => {
  // Why this test matters: the shares come from running sums, where an index
  // off by one shifts the town by a cell and still looks plausible. Each
  // share must equal the plain count over its square, at the edges too, where
  // the square is cut to the raster and not filled with open ground.
  it("equals the plain count over each square", () => {
    const [width, height, reach] = [13, 9, 2];
    const covered = Uint8Array.from({ length: width * height }, (_, i) =>
      (i * 7) % 5 < 2 ? 1 : 0,
    );
    const shares = coveredShares(covered, width, height, reach);
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const rows = range(r, reach, height);
        const square = rows.flatMap((y) =>
          range(c, reach, width).map((x) => covered[y * width + x] ?? 0),
        );
        const sum = square.reduce((total, v) => total + v, 0);
        const n = square.length;
        expect(shares[r * width + c]).toBeCloseTo(sum / n, 6);
      }
    }
  });
});

describe("paintBuiltGround", () => {
  const cells = { width: 100, height: 100, texelM: BUILT_UP_CELL_M };
  const plan = { width: 400, height: 400, texelM: BUILT_UP_CELL_M / 4 };
  const paint = (covered: Uint8Array): Uint8Array => {
    const classes = new Uint8Array(plan.width * plan.height);
    classes[0] = 9;
    paintBuiltGround(classes, plan, builtShares(covered, cells), {
      value: 1,
      minShare: BUILT_UP_MIN_SHARE,
      over: Uint8Array.of(1),
    });
    return classes;
  };

  // Why this test matters: the town's edge must lie where the covered share
  // falls to the threshold, and follow it texel by texel; a staircase of
  // whole cells would show as 8 m notches on the ground.
  it("ends the town at the threshold, finer than a cell", () => {
    const covered = new Uint8Array(cells.width * cells.height);
    // West half covered: the share falls from 1 to 0 across the reach.
    for (let r = 0; r < cells.height; r++) {
      covered.fill(1, r * cells.width, r * cells.width + 50);
    }
    const classes = paint(covered);
    const row = 200 * plan.width;
    const edge = classes.subarray(row, row + plan.width).indexOf(0);
    const edgeM = edge * plan.texelM - 50 * BUILT_UP_CELL_M;
    // Linear from 1 at -reach to 0 at +reach around the half's border.
    const expectedM = BUILT_UP_REACH_M * (1 - 2 * BUILT_UP_MIN_SHARE);
    expect(Math.abs(edgeM - expectedM)).toBeLessThan(BUILT_UP_CELL_M);
    expect(edge % 4).not.toBe(0);
    expect(classes[0]).toBe(9);
  });

  // Why this test matters: no building, no town, and all building, all town,
  // whatever the rounding at the raster's edges.
  it("paints nothing without buildings and everything under them", () => {
    const none = paint(new Uint8Array(cells.width * cells.height));
    expect(none.subarray(1).every((v) => v === 0)).toBe(true);
    const all = paint(new Uint8Array(cells.width * cells.height).fill(1));
    expect(all.subarray(1).every((v) => v === 1)).toBe(true);
  });
});
