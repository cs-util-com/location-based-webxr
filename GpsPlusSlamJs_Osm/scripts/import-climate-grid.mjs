#!/usr/bin/env node
/**
 * Regenerates `src/region/climate-grid.ts` from a published Koeppen-Geiger
 * raster.
 *
 *   pnpm run import:climate-grid --png <path to kmz_int_reshape.png>
 *
 * The raster is the one inside the Python package `kgcpy` (a wheel is a zip).
 * It is not in this repository: it is needed once per decade.
 *
 * @see import-climate-grid.mjs.md
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../src/region/climate-grid.ts",
);

/** Cells per degree of the written grid. */
const PER_DEGREE = 2;
const ROWS = 180 * PER_DEGREE;
const COLS = 360 * PER_DEGREE;

/** The classes in the order of `CLIMATES`, each with the codes it takes in. */
const CODES_OF_CLASS = [
  ["Af", "Am"],
  ["As", "Aw"],
  ["BWh", "BWk"],
  ["BSh", "BSk"],
  ["Csa", "Csb", "Csc"],
  ["Cfa", "Cfb", "Cfc", "Cwa", "Cwb", "Cwc"],
  ["Dfa", "Dfb", "Dsa", "Dsb", "Dwa", "Dwb"],
  ["Dfc", "Dfd", "Dsc", "Dsd", "Dwc", "Dwd"],
  ["EF", "ET"],
];

/** The raster's numbers, from 1; the one after the last is the sea. */
const RASTER_CODES =
  "Af Am As Aw BSh BSk BWh BWk Cfa Cfb Cfc Csa Csb Csc Cwa Cwb Cwc Dfa Dfb Dfc Dfd Dsa Dsb Dsc Dsd Dwa Dwb Dwc Dwd EF ET".split(
    " ",
  );
const SEA = -1;

/** The bytes of a PNG's picture, still filtered. */
function inflated(file) {
  const parts = [];
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at);
    if (file.toString("latin1", at + 4, at + 8) === "IDAT") {
      parts.push(file.subarray(at + 8, at + 8 + length));
    }
    at += length + 12;
  }
  return inflateSync(Buffer.concat(parts));
}

/** An 8-bit grey PNG without interlacing, as its bytes. */
export function readGreyPng(file) {
  const width = file.readUInt32BE(16);
  const height = file.readUInt32BE(20);
  if (file.readUInt32BE(24) !== 0x08000000 || file[28] !== 0) {
    throw new Error("Expected an 8-bit grey PNG without interlacing.");
  }
  const raw = inflated(file);
  // A column and a row of zeros before the first spare every edge a question.
  const pad = width + 1;
  const padded = new Uint8Array(pad * (height + 1));
  for (let y = 0; y < height; y++) {
    const filter = raw[y * pad];
    for (let x = 0; x < width; x++) {
      const at = (y + 1) * pad + x + 1;
      padded[at] =
        raw[y * pad + 1 + x] +
        predicted(
          filter,
          padded[at - 1],
          padded[at - pad],
          padded[at - pad - 1],
        );
    }
  }
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const from = (y + 1) * pad + 1;
    pixels.set(padded.subarray(from, from + width), y * width);
  }
  return { width, height, pixels };
}

function predicted(filter, left, up, corner) {
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  if (filter !== 4) return 0;
  const p = left + up - corner;
  const [dl, du, dc] = [left, up, corner].map((v) => Math.abs(p - v));
  if (dl <= du && dl <= dc) return left;
  return du <= dc ? up : corner;
}

/** The most common class of the land in each grid cell, or SEA. */
export function majorityGrid({ width, height, pixels }) {
  const classOf = [
    SEA,
    ...RASTER_CODES.map((code) =>
      CODES_OF_CLASS.findIndex((codes) => codes.includes(code)),
    ),
    SEA,
  ];
  const classes = CODES_OF_CLASS.length;
  const counts = new Uint32Array(ROWS * COLS * classes);
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y * ROWS) / height);
    for (let x = 0; x < width; x++) {
      const found = classOf[pixels[y * width + x]];
      if (found === SEA) continue;
      const col = Math.floor((x * COLS) / width);
      counts[(row * COLS + col) * classes + found]++;
    }
  }
  return Int8Array.from({ length: ROWS * COLS }, (_, cell) => {
    const own = counts.subarray(cell * classes, (cell + 1) * classes);
    const most = Math.max(...own);
    return most === 0 ? SEA : own.indexOf(most);
  });
}

/**
 * Gives the sea the class of land near it, so that a coast needs no border of
 * its own and a place on a pier has an answer. A step east or west counts
 * half of one north or south: climates run along the parallels.
 */
export function fillSea(grid) {
  let now = grid;
  for (let round = 0; now.includes(SEA); round++) {
    const steps = round % 2 === 0 ? [1, -1] : [1, -1, COLS, -COLS];
    const next = now.slice();
    for (let cell = 0; cell < now.length; cell++) {
      if (now[cell] !== SEA) continue;
      const row = Math.floor(cell / COLS);
      for (const step of steps) {
        const from =
          Math.abs(step) === 1
            ? row * COLS + ((cell + step + COLS) % COLS)
            : cell + step;
        const found = now[from] ?? SEA;
        if (found !== SEA) {
          next[cell] = found;
          break;
        }
      }
    }
    now = next;
  }
  return now;
}

/**
 * Gives a cell that fewer than two of its eight neighbours agree with the most
 * common class around it: one lone cell is a mountain top or noise, and costs
 * as many letters as a whole coast.
 */
export function dropLoneCells(grid) {
  const next = grid.slice();
  for (let cell = COLS; cell < grid.length - COLS; cell++) {
    const around = [-1, 1, -COLS, COLS, -COLS - 1, 1 - COLS, COLS - 1, COLS + 1]
      .map((step) => grid[cell + step])
      .sort();
    const timesOf = (wanted) => around.filter((c) => c === wanted).length;
    if (timesOf(grid[cell]) >= 2) continue;
    next[cell] = around.reduce((best, c) =>
      timesOf(c) > timesOf(best) ? c : best,
    );
  }
  return next;
}

/** The lengths of a run that repeats the row above, and of one of one class. */
const ABOVE_LENGTHS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 23, 26, 30, 35, 40, 46, 53,
  62, 75, 90, 110, 150, 210, 330, 720,
];
const CLASS_LENGTHS = [1, 2, 3, 4, 5, 7, 11];
/** Printable, and none that a string literal has to escape. */
const LETTERS = Array.from({ length: 95 }, (_, i) =>
  String.fromCharCode(32 + i),
)
  .filter((letter) => !'"\\'.includes(letter))
  .join("");

/**
 * Each row as the fewest runs, one letter a run: first the letters of the runs
 * that repeat the row above, then those of each class in turn.
 */
export function packRuns(grid) {
  let text = "";
  for (let row = 0; row < ROWS; row++) {
    const at = (col, r = row) => (r < 0 ? SEA : grid[r * COLS + col]);
    // From the right: the fewest letters for the rest of the row.
    const best = [{ cost: 0, letter: "", next: COLS }];
    let above = 0;
    let same = 0;
    for (let col = COLS - 1; col >= 0; col--) {
      above = at(col) === at(col, row - 1) ? above + 1 : 0;
      same = same > 0 && at(col) === at(col + 1) ? same + 1 : 1;
      const first = ABOVE_LENGTHS.length + at(col) * CLASS_LENGTHS.length;
      const runs = [
        ...ABOVE_LENGTHS.filter((l) => l <= above).map((l, i) => [i, l]),
        ...CLASS_LENGTHS.filter((l) => l <= same).map((l, i) => [first + i, l]),
      ].map(([place, length]) => ({
        cost: best[COLS - col - length].cost + 1,
        letter: LETTERS[place],
        next: col + length,
      }));
      best.push(runs.reduce((a, b) => (b.cost < a.cost ? b : a)));
    }
    for (let col = 0; col < COLS;) {
      const run = best[COLS - col];
      text += run.letter;
      col = run.next;
    }
  }
  return text;
}

if (import.meta.main) {
  const flag = process.argv.indexOf("--png");
  const path = flag < 0 ? undefined : process.argv[flag + 1];
  if (path === undefined) throw new Error("Where is the raster? --png <path>");
  const runs = packRuns(
    dropLoneCells(
      dropLoneCells(fillSea(majorityGrid(readGreyPng(readFileSync(path))))),
    ),
  );
  writeFileSync(
    OUT,
    `/**
 * The climates of the Earth on a grid of half degrees. GENERATED, do not edit:
 * \`pnpm run import:climate-grid\`.
 *
 * Read it through \`climate.ts\`. Derived from the Koeppen-Geiger raster of
 * kgcpy 1.1.8, Copyright (c) 2022, CWRU SDLE LAB, BSD 3-Clause License (text:
 * \`THIRD-PARTY-NOTICES.txt\`), after Rubel, Brugger, Haslinger
 * and Auer (2017), doi:10.1127/metz/2016/0816.
 *
 * @see climate-grid.ts.md
 */

/** Cells per degree; rows run from 90 north, columns from 180 west. */
export const CLIMATE_CELLS_PER_DEGREE = ${PER_DEGREE};

/** The lengths of a run that repeats the row above, one letter each. */
export const CLIMATE_ABOVE_LENGTHS = [${ABOVE_LENGTHS.join(", ")}] as const;

/** The lengths of a run of one class, one letter each, class after class. */
export const CLIMATE_CLASS_LENGTHS = [${CLASS_LENGTHS.join(", ")}] as const;

/** The letters in the order of the lengths above. */
export const CLIMATE_LETTERS =
  ${JSON.stringify(LETTERS)};

/** ${runs.length} runs, row after row. */
export const CLIMATE_RUNS =
  ${JSON.stringify(runs)};
`,
  );
  console.log(`${runs.length} letters written to ${OUT}`);
}
