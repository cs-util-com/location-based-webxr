import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { CUT_SETTINGS } from "./cut-settings.js";
import { CutError } from "./sheet-cut.js";
import { sheetGrid } from "./sheet-grid.js";

const S = CUT_SETTINGS;
const CELL = 64;
const SIDE = 4 * CELL;

type Box = readonly [x: number, y: number, wide: number, high: number];

const pictureOf = (boxes: readonly Box[]): Uint8Array => {
  const alpha = new Uint8Array(SIDE * SIDE);
  for (const [x, y, wide, high] of boxes) {
    for (let l = Math.max(y, 0); l < Math.min(y + high, SIDE); l++) {
      alpha.fill(
        255,
        l * SIDE + Math.max(x, 0),
        l * SIDE + Math.max(Math.min(x + wide, SIDE), 0),
      );
    }
  }
  return alpha;
};

/** 12 drawings that stand and 4 that lie, each inside its cell. */
const drawings = fc
  .array(
    fc.tuple(
      fc.integer({ min: 14, max: 20 }),
      fc.integer({ min: 44, max: 50 }),
      fc.integer({ min: -5, max: 5 }),
      fc.integer({ min: -5, max: 5 }),
    ),
    { minLength: 16, maxLength: 16 },
  )
  .map((all) =>
    all.map(([thin, long, dx, dy], i): Box => {
      const [wide, high] = i < 12 ? [thin, long] : [long, thin];
      const [column, row] = [i % 4, Math.floor(i / 4)];
      return [
        Math.floor((column + 0.5) * CELL - wide / 2) + dx,
        Math.floor((row + 0.5) * CELL - high / 2) + dy,
        wide,
        high,
      ];
    }),
  );

const far = fc.integer({ min: -CELL, max: CELL });

const cut = (alpha: Uint8Array) => {
  try {
    return sheetGrid(alpha, SIDE, SIDE, S);
  } catch (e) {
    if (e instanceof CutError) return e;
    throw e;
  }
};

describe("sheetGrid", () => {
  // Why this test matters: a drawing that is given to its neighbour, or whose
  // box is too small, shows up in a play with a part of it missing.
  it("gives each drawing that is in its cell all of its pixels", () => {
    fc.assert(
      fc.property(drawings, (boxes) => {
        const grid = cut(pictureOf(boxes));
        if (grid === null || grid instanceof CutError) {
          throw new Error("is no sheet of 16", { cause: grid });
        }
        expect(grid.runs).toEqual(
          boxes.map(([x, y, wide, high]) => ({
            x0: x,
            x1: x + wide - 1,
            y0: y,
            y1: y + high - 1,
            mass: wide * high,
          })),
        );
        boxes.forEach(([x, y, wide, high], i) => {
          const corners = [
            y * SIDE + x,
            (y + high - 1) * SIDE + x + wide - 1,
          ].map((at) => grid.owner[at]);
          expect(corners).toEqual([i + 1, i + 1]);
        });
      }),
      { numRuns: 60 },
    );
  });

  // Why this test matters: whatever an image AI sends, a drawing is cut whole
  // or the picture is refused in words, never cut through on the quiet.
  it("gives whole drawings, or none, or a refusal, wherever one of them is", () => {
    fc.assert(
      fc.property(drawings, fc.nat(15), far, far, (boxes, moved, dx, dy) => {
        const alpha = pictureOf(
          boxes.map(([x, y, wide, high], i) =>
            i === moved ? [x + dx, y + dy, wide, high] : [x, y, wide, high],
          ),
        );
        const grid = cut(alpha);
        if (grid === null || grid instanceof CutError) return;
        expect(grid.runs).toHaveLength(16);
        for (let i = 0; i < alpha.length; i++) {
          if (alpha[i] === 0) continue;
          const run = grid.runs[grid.owner[i]! - 1]!;
          const [x, y] = [i % SIDE, Math.floor(i / SIDE)];
          const isInside =
            x >= run.x0 && x <= run.x1 && y >= run.y0 && y <= run.y1;
          if (!isInside) throw new Error(`${x},${y} is in no drawing`);
        }
      }),
      { numRuns: 60 },
    );
  });
});
