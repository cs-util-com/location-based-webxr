import { describe, expect, it } from "vitest";

import {
  FOREST_MAX_HEIGHT_M,
  FOREST_MAX_OFFSET_M,
  FOREST_MAX_WIDTH_M,
  FOREST_TREE_BYTES,
  FOREST_TREE_WORDS,
  decodeForestTree,
  forestTreeCount,
  packForestTrees,
  writeForestTree,
  type ForestTreeFields,
} from "./forest-tile-pack.js";

/**
 * WHY THESE TESTS MATTER. The 16-byte record is the one encoding a forest
 * tree has between the worker and the GPU: the vertex shader unpacks the same
 * bits these tests pin. A field written into the wrong bits, a sign lost on a
 * negative offset or a clamp that wraps instead of saturating draws a tree in
 * the wrong place or at the wrong size, and nothing else would notice.
 */
const tree = (overrides: Partial<ForestTreeFields> = {}): ForestTreeFields => ({
  x: 12.34,
  y: -56.78,
  groundM: 412.5,
  heightM: 17.3,
  widthM: 5.65,
  leaf: "needle",
  source: "wood",
  colourSeed: 200,
  yawRad: Math.PI / 2,
  rank: 7,
  dither: 129,
  slot: 0,
  ...overrides,
});

describe("the forest tree record", () => {
  it("is 16 bytes, four 32-bit words", () => {
    expect(FOREST_TREE_BYTES).toBe(16);
    expect(FOREST_TREE_WORDS).toBe(4);
    const { words } = packForestTrees([tree(), tree()]);
    expect(words).toBeInstanceOf(Uint32Array);
    expect(words.byteLength).toBe(32);
    expect(forestTreeCount(words)).toBe(2);
  });

  it("round-trips every field within its quantisation", () => {
    const { words, clamped } = packForestTrees([tree()]);
    expect(clamped).toBe(0);
    const t = decodeForestTree(words, 0);
    expect(t.x).toBeCloseTo(12.34, 6);
    expect(t.y).toBeCloseTo(-56.78, 6);
    expect(t.groundM).toBe(Math.fround(412.5));
    expect(t.heightM).toBeCloseTo(17.3, 6);
    expect(t.widthM).toBeCloseTo(5.65, 6);
    expect(t.leaf).toBe("needle");
    expect(t.source).toBe("wood");
    expect(t.colourSeed).toBe(200);
    expect(t.yawRad).toBeCloseTo(Math.PI / 2, 6);
    expect(t.rank).toBe(7);
    expect(t.dither).toBe(129);
    expect(t.slot).toBe(0);
  });

  it("keeps the sign of negative offsets at the extremes", () => {
    const { words } = packForestTrees([
      tree({ x: -FOREST_MAX_OFFSET_M, y: FOREST_MAX_OFFSET_M }),
      tree({ x: FOREST_MAX_OFFSET_M, y: -FOREST_MAX_OFFSET_M }),
    ]);
    expect(decodeForestTree(words, 0).x).toBeCloseTo(-FOREST_MAX_OFFSET_M, 6);
    expect(decodeForestTree(words, 0).y).toBeCloseTo(FOREST_MAX_OFFSET_M, 6);
    expect(decodeForestTree(words, 1).x).toBeCloseTo(FOREST_MAX_OFFSET_M, 6);
    expect(decodeForestTree(words, 1).y).toBeCloseTo(-FOREST_MAX_OFFSET_M, 6);
  });

  it("puts each field in the bits the shader reads", () => {
    const { words } = packForestTrees([
      tree({
        x: -0.01,
        y: 0.02,
        groundM: 1,
        heightM: 0.1,
        widthM: 0.1,
        leaf: "needle",
        source: "row",
        colourSeed: 3,
        yawRad: 0,
        rank: 4,
        dither: 5,
        slot: 6,
      }),
    ]);
    // x = -1 cm in the low half, y = 2 cm in the high half.
    expect(words[0]).toBe(((2 << 16) | 0xffff) >>> 0);
    // The ground height as raw float bits.
    expect(words[1]).toBe(0x3f800000);
    // height 1 dm, width 2 x 5 cm, kind (needle bit 0, source 2 in bits 1-2), colour.
    expect(words[2]).toBe(
      (1 | (2 << 8) | ((1 | (2 << 1)) << 16) | (3 << 24)) >>> 0,
    );
    // yaw, rank, dither, slot.
    expect(words[3]).toBe((0 | (4 << 8) | (5 << 16) | (6 << 24)) >>> 0);
  });

  it("clamps a tree too tall or too wide, and counts it once", () => {
    const { words, clamped } = packForestTrees([
      tree({ heightM: 40, widthM: 20 }),
      tree({ heightM: 30 }),
      tree({ widthM: 13 }),
      tree({ heightM: FOREST_MAX_HEIGHT_M, widthM: FOREST_MAX_WIDTH_M }),
    ]);
    expect(clamped).toBe(3);
    expect(decodeForestTree(words, 0).heightM).toBeCloseTo(25.5, 6);
    expect(decodeForestTree(words, 0).widthM).toBeCloseTo(12.75, 6);
    expect(decodeForestTree(words, 3).heightM).toBeCloseTo(25.5, 6);
  });

  it("refuses a tree outside its tile's offset range or with a bad field", () => {
    const bad: Partial<ForestTreeFields>[] = [
      { x: FOREST_MAX_OFFSET_M + 0.01 },
      { y: -FOREST_MAX_OFFSET_M - 0.01 },
      { x: Number.NaN },
      { groundM: Number.POSITIVE_INFINITY },
      { heightM: -1 },
      { widthM: Number.NaN },
      { colourSeed: 256 },
      { rank: -1 },
      { dither: 1.5 },
      { slot: 300 },
      { yawRad: Number.NaN },
      { leaf: "palm" as never },
      { source: "park" as never },
    ];
    for (const fields of bad) {
      expect(
        () => packForestTrees([tree(fields)]),
        JSON.stringify(fields),
      ).toThrow(RangeError);
    }
  });

  it("refuses an index past the end and a buffer that is not whole records", () => {
    const { words } = packForestTrees([tree()]);
    expect(() => decodeForestTree(words, 1)).toThrow(RangeError);
    expect(() => decodeForestTree(words, -1)).toThrow(RangeError);
    expect(() => forestTreeCount(new Uint32Array(5))).toThrow(RangeError);
  });

  it("packs nothing into an empty buffer", () => {
    const { words, clamped } = packForestTrees([]);
    expect(words.length).toBe(0);
    expect(clamped).toBe(0);
  });
});

describe("writeForestTree", () => {
  it("leaves the record untouched when a field is rejected", () => {
    // Why: reheighting rewrites records in place; a rejected write that
    // stored half the words would leave a tree with a new position and an
    // old rank, which no later check would notice.
    const { words } = packForestTrees([tree()]);
    const before = Array.from(words);
    for (const bad of [{ rank: -1 }, { slot: 256 }, { dither: 1.5 }]) {
      expect(() =>
        writeForestTree(words, 0, tree({ x: -3, heightM: 9, ...bad })),
      ).toThrow(RangeError);
      expect(Array.from(words)).toEqual(before);
    }
  });
});
