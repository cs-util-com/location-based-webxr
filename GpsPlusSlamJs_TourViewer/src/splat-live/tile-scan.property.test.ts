import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SCAN_SRC, SHARED_SORT } from "./splat-js/shaders.js";

type Memory = Record<
  "tileCnt" | "tileStart" | "tileCursor" | "stats",
  Uint32Array
>;
type Thread = (li: number) => Generator<void, void>;

/**
 * The scan program's own text as JavaScript, because no graphics card is there
 * to run it: one generator a thread that stops at each barrier. Only what this
 * program uses is translated; anything new in it fails to parse.
 */
const compile = (() => {
  const text = SCAN_SRC.slice(SCAN_SRC.indexOf("const CHUNK"));
  const js = text
    .replace(/\/\/.*$/gm, "")
    .replace(
      /^var<workgroup> (\w+): array<u32, (\d+)>;/gm,
      "const $1 = new Uint32Array($2);",
    )
    .replace(
      /^var<workgroup> (\w+): atomic<u32>;/gm,
      "const $1 = new Uint32Array(1);",
    )
    .replace(/@compute.*$/gm, "")
    .replace(/fn main\(.*\) \{/, "function* main(li) {")
    .replace(/fn paddedSize\(c: u32\) -> u32/, "function paddedSize(c)")
    .replace(/workgroupBarrier\(\)/g, "yield")
    .replace(/atomicAdd\(&([^,]+), ([^)]+)\)/g, "$1 += $2")
    .replace(/atomicMax\(&(\w+), ([^)]+)\)/g, "$1[0] = Math.max($1[0], $2)")
    .replace(/atomicLoad\(&(\w+)\)/g, "$1[0]")
    .replace(/countLeadingZeros/g, "Math.clz32")
    .replace(/\bmin\(/g, "Math.min(")
    .replace(/\bvar\b/g, "let")
    .replace(/\b(\d+)u\b/g, "$1")
    .replace(/\bu32\(/g, "Math.trunc(")
    .replace(/\bceil\(/g, "Math.ceil(");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- our own file's text
  return new Function(
    ...["cam", "TILEF", "SHSORT", "ENTCAP"],
    ...["tileCnt", "tileStart", "tileCursor", "stats"],
    `${js}\nreturn main;`,
  ) as (...values: unknown[]) => Thread;
})();

const TILE = 16;

/** Runs the scan over `counts` (`across` tiles a row) with room for `budget`
 *  entries. */
function scan(counts: readonly number[], across: number, budget: number) {
  const m: Memory = {
    tileCnt: Uint32Array.from(counts),
    tileStart: new Uint32Array(counts.length + 1).fill(0xdead),
    tileCursor: new Uint32Array(counts.length),
    stats: new Uint32Array(4),
  };
  const size = {
    ...{ x: across * TILE, z: across },
    y: (counts.length / across) * TILE,
  };
  const main = compile(
    ...[{ size }, TILE, SHARED_SORT, budget],
    ...[m.tileCnt, m.tileStart, m.tileCursor, m.stats],
  );
  let threads = Array.from({ length: 256 }, (_, li) => main(li));
  while (threads.length > 0) threads = threads.filter((t) => !t.next().done);
  return { ...m, dropped: m.stats[3] };
}

/** Places a tile with `count` entries takes: large ones are sorted in place,
 *  which needs a power of two. */
const places = (count: number): number =>
  count <= SHARED_SORT ? count : 2 ** Math.ceil(Math.log2(count));

/** Every tile's range, checked against the budget and its count. */
function expectSound(
  counts: readonly number[],
  across: number,
  budget: number,
) {
  const { tileStart, tileCursor, dropped } = scan(counts, across, budget);
  let lost = 0;
  let before = 0;
  counts.forEach((count, t) => {
    const [from, to] = [tileStart[t] ?? NaN, tileStart[t + 1] ?? NaN];
    // The ranges follow each other, within the buffer.
    if (from !== before || to > budget) {
      throw new Error(`tile ${String(t)} has ${String(from)} to ${String(to)}`);
    }
    before = to;
    expect(tileCursor[t]).toBe(from);
    if (to === from) lost += count > 0 ? 1 : 0;
    else expect(to - from).toBe(places(count));
  });
  expect(dropped).toBe(lost);
  return lost;
}

describe("the ranges the tiles get of the entry buffer", () => {
  // Why this test matters: a tile dropped in one group of 64 left the starts
  // of the next groups as they were, so a later tile got a range that ends
  // beyond the buffer and drew what an earlier picture had left there.
  it("keeps every tile within the budget when one before it is dropped", () => {
    const counts = Array<number>(128).fill(10);
    counts[63] = 1000;
    expect(expectSound(counts, 16, 700)).toBe(65);
  });

  // Why this test matters: with room for all of them nothing may be dropped,
  // or the picture has holes for no reason.
  it("drops nothing within the budget", () => {
    const counts = Array<number>(128).fill(10);
    expect(expectSound(counts, 16, 1280)).toBe(0);
    counts[5] = SHARED_SORT + 1;
    expect(expectSound(counts, 16, 1270 + 2 * SHARED_SORT)).toBe(0);
  });

  // Why this test matters: which tiles are too many depends on the walk; no
  // mix of full, empty and very full ones may reach beyond the buffer.
  it("holds for any counts and any budget", () => {
    const count = fc.oneof(
      ...[fc.constant(0), fc.integer({ min: 0, max: 200 })],
      fc.integer({ min: 0, max: 9000 }),
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 16 }),
        fc.array(count, { minLength: 1, maxLength: 400, size: "max" }),
        fc.double({ min: 0, max: 1.2, noNaN: true }),
        (across, some, part) => {
          const rows = Math.ceil(some.length / across);
          const counts = Array.from(
            { length: rows * across },
            (_, i) => some[i] ?? 0,
          );
          const need = counts.reduce((sum, c) => sum + places(c), 0);
          const lost = expectSound(counts, across, Math.floor(need * part));
          expect(lost > 0 && part >= 1).toBe(false);
        },
      ),
      { numRuns: 60 },
    );
  });
});
