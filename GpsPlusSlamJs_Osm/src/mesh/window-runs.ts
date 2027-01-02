/**
 * The windows of a city as three small buffers a renderer draws from.
 *
 * WHY NOT ON THE WALLS' VERTICES. A dense cell has a million building
 * vertices, and a few bytes on each are more than all windows together need.
 * A grid of windows is one rectangle and {@link RUN_BYTES} bytes, however many
 * windows it has.
 *
 * IN BLOCKS. The grids are sorted into squares of {@link WINDOW_BLOCK_M}, with
 * their places counted from the square's corner: 16 bits hold a centimetre
 * there, and a renderer picks the squares near the camera without reading a
 * single grid.
 *
 * @see window-runs.ts.md
 */

import { FRAME_COLOURS, GLAZING } from "./front-rules.js";
import {
  wallFronts,
  type WallFront,
  type WallFrontsInput,
} from "./wall-fronts.js";
import { layoutFront, type WindowRun } from "./window-layout.js";

/** The side of a block of grids, metres. */
export const WINDOW_BLOCK_M = 64;
/** Int16 values per grid in `places`. */
export const RUN_PLACES = 6;
/** Bytes per grid in `looks`. */
export const RUN_LOOKS = 12;
/** All bytes of one grid. */
export const RUN_BYTES = RUN_PLACES * 2 + RUN_LOOKS;
/** Float32 values per block in `blocks`. */
export const BLOCK_VALUES = 9;
/** Units of `places` per metre. */
export const PLACES_PER_M = 100;
/** How far a grid's origin lies in front of its wall, metres. */
const IN_FRONT_M = 0.03;
/** The longest grid and the deepest reveal the bytes hold, metres. */
const MAX_PLACE_M = 320;
const MAX_DEEP_CM = 63;

/** The windows of a city, packed. Every buffer can be transferred. */
export interface CityWindows {
  /**
   * Per grid, in centimetres: its lower left corner from the block's origin
   * (x, y up, z), its width as a vector over the ground (x, z), its height.
   */
  readonly places: Int16Array<ArrayBuffer>;
  /**
   * Per grid: columns, rows, the window's width, height and sill as 255ths
   * of the cell, glazing with the frame's colour over it (4 bits each), the
   * seed (low, high), the small window's width, a byte of parts - 1 (2 bits),
   * alternation (2 bits) and gaps in 16ths (4 bits), the shift (128 is none),
   * a byte of light (2 bits) and the reveal in centimetres (6 bits).
   */
  readonly looks: Uint8Array<ArrayBuffer>;
  /**
   * Per block: its origin (x, y, z), the middle of its grids (x, y, z) and the
   * radius around that, the first grid and how many.
   */
  readonly blocks: Float32Array<ArrayBuffer>;
}

interface Placed {
  readonly run: WindowRun;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dx: number;
  readonly dz: number;
  readonly heightM: number;
}

/** Where a grid lies, in mesh metres, a little in front of its wall. */
function place(front: WallFront, run: WindowRun): Placed {
  const { a, b, startM, lengthM } = front.pieces[run.piece]!;
  const ux = (b.x - a.x) / lengthM;
  const uy = (b.y - a.y) / lengthM;
  const along = run.alongM - startM;
  const widthM = run.cols * run.bayM;
  return {
    run,
    // Outward is the way along, turned right: (uy, -ux) over east and north.
    x: a.x + ux * along + uy * IN_FRONT_M,
    y: run.lowM,
    z: -(a.y + uy * along - ux * IN_FRONT_M),
    dx: ux * widthM,
    dz: -uy * widthM,
    heightM: run.rows * run.rowM,
  };
}

const byte = (share: number): number =>
  Math.max(0, Math.min(255, Math.round(share * 255)));

function writeLooks(out: Uint8Array, at: number, run: WindowRun): void {
  out.set(
    [
      run.cols,
      run.rows,
      byte(run.width),
      byte(run.height),
      byte(run.sill),
      GLAZING[run.glazing] | (FRAME_COLOURS.indexOf(run.frame) << 4),
      run.seed & 255,
      run.seed >> 8,
      byte(run.altWidth),
      (run.parts - 1) |
        (run.altEvery << 2) |
        (Math.min(15, Math.round(run.gaps * 16)) << 4),
      128 + Math.round(run.shift * 127),
      run.light | (Math.min(MAX_DEEP_CM, Math.round(run.deepM * 100)) << 2),
    ],
    at,
  );
}

/** Packs the grids of `fronts`. */
export function packWindows(fronts: readonly WallFront[]): CityWindows {
  const cells = new Map<string, Placed[]>();
  for (const front of fronts) {
    for (const run of layoutFront(front).runs) {
      const placed = place(front, run);
      const isHeld =
        Math.hypot(placed.dx, placed.dz) < MAX_PLACE_M &&
        placed.heightM < MAX_PLACE_M;
      if (!isHeld) continue;
      const key = [placed.x, placed.y / 4, placed.z]
        .map((v) => Math.floor(v / WINDOW_BLOCK_M))
        .join();
      const cell = cells.get(key);
      if (cell === undefined) cells.set(key, [placed]);
      else cell.push(placed);
    }
  }
  const count = [...cells.values()].reduce((sum, c) => sum + c.length, 0);
  const places = new Int16Array(count * RUN_PLACES);
  const looks = new Uint8Array(count * RUN_LOOKS);
  const blocks = new Float32Array(cells.size * BLOCK_VALUES);
  let at = 0;
  let block = 0;
  for (const cell of cells.values()) {
    const origin = {
      x: Math.floor(cell[0]!.x / WINDOW_BLOCK_M) * WINDOW_BLOCK_M,
      y: Math.floor(cell[0]!.y),
      z: Math.floor(cell[0]!.z / WINDOW_BLOCK_M) * WINDOW_BLOCK_M,
    };
    const low = { x: Infinity, y: Infinity, z: Infinity };
    const high = { x: -Infinity, y: -Infinity, z: -Infinity };
    const first = at;
    for (const { run, x, y, z, dx, dz, heightM } of cell) {
      places.set(
        [x - origin.x, y - origin.y, z - origin.z, dx, dz, heightM].map((m) =>
          Math.round(m * PLACES_PER_M),
        ),
        at * RUN_PLACES,
      );
      writeLooks(looks, at * RUN_LOOKS, run);
      low.x = Math.min(low.x, x, x + dx);
      low.y = Math.min(low.y, y);
      low.z = Math.min(low.z, z, z + dz);
      high.x = Math.max(high.x, x, x + dx);
      high.y = Math.max(high.y, y + heightM);
      high.z = Math.max(high.z, z, z + dz);
      at += 1;
    }
    blocks.set(
      [
        origin.x,
        origin.y,
        origin.z,
        (low.x + high.x) / 2,
        (low.y + high.y) / 2,
        (low.z + high.z) / 2,
        Math.hypot(high.x - low.x, high.y - low.y, high.z - low.z) / 2,
        first,
        at - first,
      ],
      block * BLOCK_VALUES,
    );
    block += 1;
  }
  return { places, looks, blocks };
}

/** The windows of the drawn volumes: {@link wallFronts}, laid out and packed. */
export const buildWindows = (input: WallFrontsInput): CityWindows =>
  packWindows(wallFronts(input));
