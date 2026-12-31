/**
 * The land under the ground fog as a small map: its height, the floor of the
 * valley it lies in, and how high the country around stands. Read from the
 * heights the land is drawn with, a few rows a frame, and only again when they
 * changed. Other heights come in slowly, so the fog never jumps.
 *
 * @see ground-fog-land.ts.md
 */
import { clamp01 } from '../../utils/clamp01.js';
import { smoothstep } from '../../utils/smoothstep.js';
import { FOG_LAND_CELLS } from './ground-fog-maps.js';

const CELLS = FOG_LAND_CELLS;
/** Half the map's width, metres: a cell is about 210 m. */
export const FOG_LAND_HALF_M = 20_000;
const CELL_M = (2 * FOG_LAND_HALF_M) / CELLS;
/** So many rows are read in a frame. */
const ROWS = 8;
/** A valley's floor is the lowest land this many cells around, about 850 m. */
const FLOOR_CELLS = 4;
/** The country around a place reaches this many cells, about 2 km. */
const AROUND_CELLS = 10;
/** The first map, and any other after it, comes in over this long, ms. */
const COMES_IN_MS = 1500;
/** The map follows its centre once that is this far away, metres. */
export const FOG_LAND_FOLLOWS_FROM_M = 2000;
/** While other heights come in, the map is written this often, ms. */
const WRITE_EVERY_MS = 125;
/** Changed heights are read once no more came for this long, ms. */
const QUIET_MS = 250;
/** But this long after the first of them at the latest, ms. */
const WAITS_AT_MOST_MS = 3000;

/** Runs `line` over every row, then over every column of what that gave. */
function twoWays(
  from: Float32Array,
  n: number,
  line: (src: Float32Array, dst: Float32Array) => void
): Float32Array {
  const out = new Float32Array(n * n);
  const src = new Float32Array(n);
  const dst = new Float32Array(n);
  for (let row = 0; row < n; row++) {
    line(from.subarray(row * n, (row + 1) * n), dst);
    out.set(dst, row * n);
  }
  for (let column = 0; column < n; column++) {
    for (let row = 0; row < n; row++) src[row] = out[row * n + column]!;
    line(src, dst);
    for (let row = 0; row < n; row++) out[row * n + column] = dst[row]!;
  }
  return out;
}

/** The mean within `reach` cells; beyond the rim its last value goes on. */
function mean(from: Float32Array, n: number, reach: number): Float32Array {
  return twoWays(from, n, (src, dst) => {
    // A running sum: each cell takes one value in and gives one back.
    let sum = src[0]! * reach;
    for (let k = 0; k <= reach; k++) sum += src[Math.min(n - 1, k)]!;
    for (let i = 0; i < n; i++) {
      dst[i] = sum / (2 * reach + 1);
      sum +=
        src[Math.min(n - 1, i + reach + 1)]! - src[Math.max(0, i - reach)]!;
    }
  });
}

/** The floor of the valleys of an `n` by `n` map of heights, smoothed. */
export function valleyFloor(
  heights: Float32Array,
  n: number,
  reach: number
): Float32Array {
  const lowest = twoWays(heights, n, (src, dst) => {
    for (let i = 0; i < n; i++) {
      const end = Math.min(n - 1, i + reach);
      let low = Infinity;
      for (let k = Math.max(0, i - reach); k <= end; k++) {
        if (src[k]! < low) low = src[k]!;
      }
      dst[i] = low;
    }
  });
  return mean(lowest, n, reach);
}

/** Fills what is missing (NaN) with the value before it in its row, else the mean. */
function fillGaps(heights: Float32Array): boolean {
  let sum = 0;
  let known = 0;
  for (const h of heights) {
    if (Number.isNaN(h)) continue;
    sum += h;
    known += 1;
  }
  if (known === 0) return false;
  let last = sum / known;
  for (let i = 0; i < heights.length; i++) {
    if (i % CELLS === 0) last = sum / known;
    if (Number.isNaN(heights[i])) heights[i] = last;
    else last = heights[i]!;
  }
  return true;
}

/** The land's height at a place in the fog's frame, metres; undefined: not there. */
export type LandHeight = (x: number, z: number) => number | undefined;

interface Place {
  readonly x: number;
  readonly z: number;
}

export interface FogLand {
  /**
   * Once a frame: goes on reading or working out, if there is something to do,
   * and hands `write` the map (height, floor, mean per cell) and its centre when they
   * are to be drawn anew.
   */
  follow(centre: Place, height: LandHeight, atMs: number): void;
  /** Other heights may be there now: they are read after a short quiet. */
  changed(): void;
  /** The frame stands at another place on the Earth: nothing is known there. */
  forget(): void;
  /** How far the fog may show, 0 until heights are known, then up to 1. */
  share(atMs: number): number;
}

export function createFogLand(
  write: (land: Float32Array, centre: Place) => void
): FogLand {
  const reading = new Float32Array(CELLS * CELLS);
  /** What is drawn, where it comes from and where it goes. */
  const drawn = new Float32Array(CELLS * CELLS * 3);
  const from = new Float32Array(CELLS * CELLS * 3);
  const to = new Float32Array(CELLS * CELLS * 3);
  let centre: Place | undefined;
  let row = 0;
  let stale = true;
  /** Told of other heights since the last frame. */
  let news = false;
  /** When the first and the last change came that were not read yet. */
  let changes: { readonly first: number; readonly last: number } | undefined;
  let knownSince: number | undefined;
  let movesSince: number | undefined;
  let writtenAt = 0;

  /** Moves the drawn map by whole cells, so that every place keeps its land. */
  const moveDrawn = (columns: number, rows: number) => {
    const before = drawn.slice();
    for (let i = 0; i < CELLS * CELLS; i++) {
      const x = (i % CELLS) + columns;
      const z = Math.floor(i / CELLS) + rows;
      const inside = x >= 0 && x < CELLS && z >= 0 && z < CELLS;
      for (let c = 0; c < 3; c++) {
        // Land that was not on the map is there at once: nothing to go from.
        drawn[i * 3 + c] = inside
          ? before[(z * CELLS + x) * 3 + c]!
          : to[i * 3 + c]!;
      }
    }
  };

  let drawnCentre: Place | undefined;
  /** Whether the map that was just read is the one worked out before. */
  const isKnown = (at: Place) =>
    drawnCentre?.x === at.x &&
    drawnCentre.z === at.z &&
    reading.every((h, i) => h === to[i * 3]);

  /** Brings in what `to` holds now: at once the first time, else slowly. */
  const show = (at: Place, atMs: number) => {
    if (drawnCentre === undefined) {
      drawn.set(to);
      knownSince = atMs;
    } else {
      moveDrawn(
        Math.round((at.x - drawnCentre.x) / CELL_M),
        Math.round((at.z - drawnCentre.z) / CELL_M)
      );
      from.set(drawn);
      movesSince = atMs;
    }
    drawnCentre = at;
    writtenAt = atMs;
    write(drawn, at);
  };

  /** What is left to do for the map that was read, a step a frame. */
  let steps: ((atMs: number) => void)[] = [];
  const workOut = (at: Place): typeof steps => {
    if (!fillGaps(reading) || isKnown(at)) return [];
    let floor: Float32Array;
    let around: Float32Array;
    return [
      () => {
        floor = valleyFloor(reading, CELLS, FLOOR_CELLS);
      },
      () => {
        around = mean(reading, CELLS, AROUND_CELLS);
      },
      (atMs) => {
        for (let i = 0; i < reading.length; i++) {
          to[i * 3] = reading[i]!;
          to[i * 3 + 1] = floor[i]!;
          to[i * 3 + 2] = around[i]!;
        }
        show(at, atMs);
      },
    ];
  };

  const ease = (atMs: number) => {
    if (movesSince === undefined || drawnCentre === undefined) return;
    if (atMs - writtenAt < WRITE_EVERY_MS) return;
    const way = smoothstep(0, 1, clamp01((atMs - movesSince) / COMES_IN_MS));
    for (let i = 0; i < drawn.length; i++) {
      drawn[i] = from[i]! + (to[i]! - from[i]!) * way;
    }
    if (way === 1) movesSince = undefined;
    writtenAt = atMs;
    write(drawn, drawnCentre);
  };

  /** Whether the land is to be read from its first row on now. */
  const isDue = (atMs: number) => {
    if (stale) return true;
    if (changes === undefined) return false;
    return (
      // Without any heights there is no fog, so the first are not waited for.
      knownSince === undefined ||
      atMs - changes.last >= QUIET_MS ||
      atMs - changes.first >= WAITS_AT_MOST_MS
    );
  };

  /** The map's centre; it moves after `place` once that is far away. */
  const keepCentre = (place: Place) => {
    if (
      centre !== undefined &&
      Math.hypot(place.x - centre.x, place.z - centre.z) <=
        FOG_LAND_FOLLOWS_FROM_M
    ) {
      return centre;
    }
    // On whole cells, so that a map can take over the one before.
    centre = {
      x: Math.round(place.x / CELL_M) * CELL_M,
      z: Math.round(place.z / CELL_M) * CELL_M,
    };
    stale = true;
    row = 0;
    steps = [];
    return centre;
  };

  const readRows = (at: Place, height: LandHeight) => {
    for (const end = row + ROWS; row < end; row++) {
      for (let i = 0; i < CELLS; i++) {
        reading[row * CELLS + i] =
          height(
            at.x - FOG_LAND_HALF_M + (i + 0.5) * CELL_M,
            at.z - FOG_LAND_HALF_M + (row + 0.5) * CELL_M
          ) ?? Number.NaN;
      }
    }
  };

  return {
    follow(place, height, atMs) {
      ease(atMs);
      if (news) changes = { first: changes?.first ?? atMs, last: atMs };
      news = false;
      const at = keepCentre(place);
      const step = steps.shift();
      if (step !== undefined) {
        step(atMs);
        return;
      }
      if (row === 0) {
        if (!isDue(atMs)) return;
        stale = false;
        changes = undefined;
      }
      readRows(at, height);
      if (row < CELLS) return;
      row = 0;
      steps = workOut(at);
    },
    changed() {
      news = true;
    },
    forget() {
      centre = drawnCentre = undefined;
      knownSince = movesSince = undefined;
      row = 0;
      steps = [];
      stale = true;
      news = false;
      changes = undefined;
    },
    share(atMs) {
      if (knownSince === undefined) return 0;
      return smoothstep(0, 1, (atMs - knownSince) / COMES_IN_MS);
    },
  };
}
