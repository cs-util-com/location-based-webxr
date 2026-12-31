import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { CUT_SETTINGS } from "./cut-settings.js";
import type { RgbaImage } from "./rgba-image.js";
import { analyzeSheet } from "./sheet-analyze.js";
import { extents } from "./sheet-check.js";
import { cutBackground } from "gps-plus-slam-app-framework/utils/cut-background";
import { sheetGrid } from "./sheet-grid.js";
import {
  gridSheet,
  redOf,
  type GridSheetSpec,
} from "./test-support/grid-sheet.js";
import { rowSheet, type RowSheetSpec } from "./test-support/row-sheet.js";

const S = CUT_SETTINGS;
const ALL = Array.from({ length: 16 }, (_, i) => i + 1);
const cut = (spec: GridSheetSpec = {}) =>
  analyzeSheet(gridSheet(spec).image, S);
const gridIn = (image: RgbaImage) =>
  sheetGrid(cutBackground(image, S).alpha, image.width, image.height, S);

/** The drawings of which `frame` has clearly solid pixels. */
function drawingsIn({ data }: RgbaImage): number[] {
  const seen = new Set<number>();
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3]! < 250) continue;
    const n = ALL.find((k) => Math.abs(data[p]! - redOf(k)) <= 3);
    if (n !== undefined) seen.add(n);
  }
  return [...seen];
}

// Why these tests matter: by its shapes a sheet of 16 is one of eight figures,
// each made of two that stand one above the other, and nobody is told.
describe("a sheet of 4 x 4 drawings", () => {
  it.each([
    ["transparent", {}],
    ["on one colour", { background: [250, 250, 250] }],
    ["thin", { broad: 0.6 }],
    ["small and broad", { tall: 0.6, broad: 1.6 }],
  ] as const)("gives all 16 in their order: %s", (_, spec) => {
    const { frames, bottom, actions } = cut(spec);
    const all = [...frames, ...bottom!.frames, ...actions!.frames];
    expect(all.map(drawingsIn)).toEqual(ALL.map((n) => [n]));
    expect(actions!.sizes.every((n) => n > 0.9 && n <= 1)).toBe(true);
  });

  // Why this test matters: an image AI drifts from what it is asked for. Taken
  // for eight figures, such a sheet gives two drawings that stand one above the
  // other as one, with green ticks.
  const low = (by: number) =>
    Object.fromEntries(ALL.map((n) => [n, [0, by] as const]));
  const CURLED = { isCurled: true };
  it.each<[string, GridSheetSpec]>([
    ["2.1 % off the square", { height: 501 }],
    ["25 % off the square", { height: 384 }],
    ["3:2", { side: 768, height: 512 }],
    ["2:3", { height: 768 }],
    ["4:3", { side: 640, height: 480 }],
    ["all 10 % of a cell too low", { moved: low(0.1) }],
    ["all 15 % too low", { moved: low(0.15) }],
    ["all 20 % too low", { moved: low(0.2) }],
    ["uneven rows", { rowHeights: [1.1, 1.1, 1, 0.8] }],
    ["very uneven rows", { rowHeights: [1.15, 1.15, 1.1, 0.6] }],
    ["15 curled up, 14 a knee up", { last: { ...CURLED, hasKneeUp: true } }],
    ["15 curled up, 16 an arm up", { last: { ...CURLED, hasArmUp: true } }],
    ["seen from above", { last: { thick: 0.65, long: 0.9 } }],
    [
      "seen from high above, 15 curled up",
      { last: { ...CURLED, thick: 0.8, long: 0.9 } },
    ],
    [
      "3:2, too low and curled up",
      { side: 768, height: 512, moved: low(0.15), last: CURLED },
    ],
  ])("gives all 16 of a sheet that drifted: %s", (_, spec) => {
    const { frames, bottom, actions } = cut({ side: 512, ...spec });
    const all = [...frames, ...(bottom?.frames ?? [])];
    all.push(...(actions?.frames ?? []));
    expect(all.map(drawingsIn)).toEqual(ALL.map((n) => [n]));
  });

  // Why this test matters: a figure that lies is as large as it stood before,
  // and lies on the ground with all that is beside it.
  it("stands the eight below on one line, at half the scale of the first", () => {
    const { image, owner } = gridSheet();
    const { frames, actions } = analyzeSheet(image, S);
    const boxOf = (n: number) => {
      const all = [...owner.keys()].filter((i) => owner[i] === n);
      const xs = all.map((i) => i % 1024);
      const wide = xs.reduce((m, x) => Math.max(m, x)) + 1;
      const high = Math.floor(all.at(-1)! / 1024) + 1;
      return {
        w: wide - xs.reduce((m, x) => Math.min(m, x)),
        h: high - Math.floor(all[0]! / 1024),
      };
    };
    const first = extents(frames[0]!);
    const scale = (first.bottom - first.top + 1) / boxOf(1).h / 2;
    for (const [k, frame] of actions!.frames.entries()) {
      expect([frame.width, frame.height]).toEqual([512, 512]);
      const { left, right, top, bottom } = extents(frame);
      expect(Math.abs(bottom - 491)).toBeLessThanOrEqual(1);
      // The whole drawing, the loose knife too.
      const { w, h } = boxOf(k + 9);
      expect(Math.abs(right - left + 1 - w * scale)).toBeLessThan(3);
      expect(Math.abs(bottom - top + 1 - h * scale)).toBeLessThan(3);
      // Who does not stand has the middle in the middle.
      const isMiddle = Math.abs((left + right + 1) / 2 - 256) < 2;
      expect(isMiddle || k < 3).toBe(true);
    }
    // Who lunges stands in the middle, however far the knife reaches.
    const lunge = extents(actions!.frames[0]!);
    expect(lunge.right - 256).toBeGreaterThan(1.5 * (256 - lunge.left));
  });

  // Why this test matters: a long weapon must not make the others small.
  it("makes a drawing that does not fit smaller alone, and says so", () => {
    const { sizes, frames } = cut({ tall: 0.6, reach: 0.8 }).actions!;
    expect(sizes[0]).toBeLessThan(0.9);
    expect(sizes.slice(1).every((n) => n === 1)).toBe(true);
    expect(extents(frames[0]!).right).toBeLessThan(512 - 8);
  });

  // Why this test matters: the author asks the image AI again, and has to know
  // which drawing was wrong.
  it.each([
    [{ reach: 0.7 }, "Drawing 9 (strike) reaches out of its cell"],
    [{ moved: { 7: [0, -0.1] } }, "Drawing 7 (raised) reaches out of its cell"],
    [{ without: [5] }, "Drawing 5 (back) is missing"],
    [
      { without: [9, 14] },
      "Drawings 9 (strike), 14 (defeated on the back) are missing",
    ],
    [
      { moved: { 14: [0.12, 0], 15: [-0.12, 0] } },
      "Drawings 14 (defeated on the back), 15 (defeated on the side) reach out",
    ],
    [
      { without: [5, 6, 7, 8] },
      "Drawings 5 (back), 6 (step), 7 (raised), 8 (hurt) are missing",
    ],
    // Row 3 stands beside row 4: what is wrong is not one drawing.
    [{ rowHeights: [1.3, 1.3, 0.8, 0.6] }, "not in four equal rows"],
  ] as const)("names the drawing that is wrong: %j", (spec, words) => {
    expect(() => cut(spec)).toThrow(words);
  });

  it.each([
    [3, 3],
    [4, 3],
    [3, 4],
    [5, 5],
  ] as const)("refuses a grid of %i x %i", (columns, rows) => {
    expect(() => cut({ grid: [columns, rows] })).toThrow("instead of 4");
  });
});

describe("a picture of four or eight drawings", () => {
  const BUILDS: readonly RowSheetSpec[] = [
    {},
    { headPart: 0.55, headWide: 1.1 },
    { isRobed: true, headPart: 0.5, headWide: 0.6, hasStaff: false },
  ];

  // Why this test matters: figures that lost their belts are two pieces each,
  // and eight of them lie in all 16 cells.
  it.each(BUILDS)("is none of 16, with and without belts: %j", (build) => {
    for (const [rows, height, rowGap] of [
      [1, 384, 0.2],
      ...[384, 256].flatMap((high) =>
        [0.05, 0.2, 0.35].map((gap) => [2, high, gap] as const),
      ),
    ] as const) {
      const shape = { width: 384, height, raisedBy: 0.03, rows, rowGap };
      for (const [belt, beltAt] of [
        [0, 0.4],
        [0.02, 0.4],
        [0.02, 0.65],
        [0.08, 0.4],
        [0.08, 0.65],
      ] as const) {
        const spec = { ...build, ...shape, belt, beltAt };
        expect(gridIn(rowSheet(spec).image)).toBeNull();
      }
    }
  });

  // Why this test matters: below lost belts and lost white shorts lie hips that
  // are as wide as somebody who lies.
  it.each<RowSheetSpec>([
    { height: 256, rowGap: 0.12, belt: 0.12, beltAt: 0.42, shorts: 0.12 },
    { height: 288, rowGap: 0.14, belt: 0.06, beltAt: 0.39, shorts: 0.05 },
    { height: 288, rowGap: 0.29, belt: 0.1, beltAt: 0.43, shorts: 0.21 },
  ])("is none of 16 without belts and shorts: %j", (spec) => {
    for (const build of [{}, { headPart: 0.15, hasStaff: false }]) {
      const { image } = rowSheet({ width: 384, ...build, ...spec });
      expect(gridIn(image)).toBeNull();
    }
  });

  // Why this test matters: characters that people made must come out of the
  // same picture as they did before there were sheets of 16.
  it.each([
    ["one row, square", { height: 1024, rows: 1 }, "a74a45201b535e0f"],
    ["two rows", { width: 960, height: 640 }, "2816359ccc57eae0"],
    [
      "two rows, 3:2, without belts",
      { width: 960, height: 640, belt: 0.05 },
      "85829951d9698a72",
    ],
    ["two rows, square", { height: 1024 }, "7894ad5d37a1c866"],
    [
      "two rows, square, without belts",
      { height: 1024, belt: 0.05 },
      "1511c5119ed698f0",
    ],
  ] as const)("is cut byte for byte as before: %s", (_, spec, hash) => {
    const { image } = rowSheet({ width: 1024, raisedBy: 0.05, ...spec });
    const cut = analyzeSheet(image, S);
    // `first` is no picture: it says where the first drawing was found.
    const { frames, steadyFrames, bottom, first: _first, ...rest } = cut;
    const all = createHash("sha256");
    for (const f of [...frames, ...steadyFrames, ...(bottom?.frames ?? [])]) {
      all.update(f.data);
    }
    const { sizes, isBackTheWrongWay } = bottom ?? {};
    all.update(JSON.stringify([rest, sizes, isBackTheWrongWay]));
    expect(all.digest("hex").slice(0, 16)).toBe(hash);
  });
});
