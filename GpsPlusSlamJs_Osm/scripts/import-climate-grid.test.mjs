import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  dropLoneCells,
  fillSea,
  majorityGrid,
  packRuns,
  readGreyPng,
} from "./import-climate-grid.mjs";

const ROWS = 360;
const COLS = 720;
const SEA = -1;

/** A grey PNG whose rows are given as they lie in the file: filter, bytes. */
function pngOf(width, rows) {
  const chunk = (name, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(name, 4, "latin1");
    return Buffer.concat([head, body, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.alloc(8),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(rows.flat()))),
  ]);
}

describe("import-climate-grid", () => {
  // Why this test matters: each row of a PNG may use another of five filters,
  // and one read wrongly smears climates over whole continents.
  it("reads rows with every filter", () => {
    const { pixels, width, height } = readGreyPng(
      pngOf(3, [
        [0, 5, 6, 7],
        [1, 1, 1, 1],
        [2, 1, 1, 1],
        [3, 1, 1, 1],
        [4, 1, 1, 1],
      ]),
    );
    expect([width, height]).toEqual([3, 5]);
    expect([...pixels]).toEqual([5, 6, 7, 1, 2, 3, 2, 3, 4, 2, 3, 4, 3, 4, 5]);
  });

  // Why this test matters: another bit depth would be read as noise.
  it("refuses a picture of another kind", () => {
    const png = pngOf(1, [[0, 1]]);
    png[24] = 16;
    expect(() => readGreyPng(png)).toThrow("8-bit grey");
  });

  // Why this test matters: a coastal cell is mostly sea, and its strip of
  // land is where the town stands.
  it("takes the most common climate of a cell's land, not the sea", () => {
    const pixels = new Uint8Array(COLS * 2 * ROWS * 2).fill(32);
    pixels[0] = 7; // a desert code in the first cell, three parts sea
    const grid = majorityGrid({ width: COLS * 2, height: ROWS * 2, pixels });
    expect(grid[0]).toBe(2);
    expect(grid[1]).toBe(SEA);
  });

  // Why this test matters: a pier, an island too small for the raster and
  // both sides of the date line ask for a climate too.
  it("gives the sea the land's climate, across the date line", () => {
    const grid = new Int8Array(ROWS * COLS).fill(SEA);
    grid[180 * COLS] = 3;
    grid[180 * COLS + 360] = 5;
    const filled = fillSea(grid);
    expect(filled).not.toContain(SEA);
    expect(filled[180 * COLS + COLS - 1]).toBe(3);
    expect(filled[180 * COLS + 359]).toBe(5);
  });

  // Why this test matters: lone cells cost letters, but a narrow coast with
  // its own climate has to stay.
  it("drops a lone cell and keeps a strip", () => {
    const grid = new Int8Array(ROWS * COLS).fill(1);
    const lone = 100 * COLS + 100;
    grid[lone] = 4;
    const strip = [0, 1, 2, 3].map((i) => 200 * COLS + 200 + i * COLS);
    for (const cell of strip) grid[cell] = 4;
    const kept = dropLoneCells(grid);
    expect(kept[lone]).toBe(1);
    expect(strip.slice(1, 3).map((cell) => kept[cell])).toEqual([4, 4]);
  });

  // Why this test matters: a row that repeats the one above has to cost one
  // letter, or the grid does not fit its size.
  it("writes a world of two climates in a letter or two per row", () => {
    const grid = new Int8Array(ROWS * COLS).fill(1);
    grid.fill(2, 180 * COLS);
    expect(packRuns(grid).length).toBeLessThan(ROWS + 2 * (COLS / 11 + 2));
  });
});
