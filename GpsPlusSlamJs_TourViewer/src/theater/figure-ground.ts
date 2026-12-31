/**
 * A figure's picture as a coarse grid, and ways measured INSIDE of its
 * outline: from the hand to the hip the way goes through the arm, never across
 * the gap beside it.
 *
 * Sidecar: `figure-ground.ts.md`.
 */

import type { Pixels } from "./figure-picture";
import type { Spot } from "./skeleton";

export interface Ground {
  readonly w: number;
  readonly h: number;
  /** 1 where the figure is. */
  readonly solid: Uint8Array;
}

/** Rows of the grid. A gap narrower than one of them is closed. */
const GROUND_ROWS = 240;
const SOLID = 127;

/** A cell is solid when the pixel in its middle is. */
export function groundOf(
  { data, width, height }: Pixels,
  rows = GROUND_ROWS,
): Ground {
  const h = Math.min(rows, height);
  const w = Math.max(1, Math.round((width * h) / height));
  const solid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(((y + 0.5) * height) / h) * width;
    for (let x = 0; x < w; x++) {
      const at = row + Math.floor(((x + 0.5) * width) / w);
      solid[y * w + x] = data[at * 4 + 3]! > SOLID ? 1 : 0;
    }
  }
  return { w, h, solid };
}

/** A stretch of a row, in cells; `to` is the first one after it. */
export type Run = readonly [from: number, to: number];

/** All that is solid in row `y`, from left to right. */
export function runsIn({ w, solid }: Ground, y: number): Run[] {
  const runs: Run[] = [];
  for (let x = 0, from = -1; x <= w; x++) {
    const isOn = x < w && solid[y * w + x] === 1;
    if (isOn && from < 0) from = x;
    if (!isOn && from >= 0) {
      runs.push([from, x]);
      from = -1;
    }
  }
  return runs;
}

const ASIDE = [1, -1, 0, 0, 1, -1, 1, -1];
const DOWN = [0, 0, 1, -1, 1, 1, -1, -1];

/** From the cells `seeds` to every cell that `isOpen`, in cells; `Infinity`
 *  where no way leads. `from[i]` is the seed its way began at, or -1. */
export function spread(
  { w, h }: Pick<Ground, "w" | "h">,
  seeds: readonly number[],
  isOpen: (cell: number) => boolean,
): { readonly far: Float32Array; readonly from: Int32Array } {
  const far = new Float32Array(w * h).fill(Infinity);
  const from = new Int32Array(w * h).fill(-1);
  // Cells by their whole distance. No step is shorter than 1, so the cells of
  // one ring never shorten each other's way.
  const rings: number[][] = [[...seeds]];
  const done = new Float32Array(w * h).fill(-1);
  for (const i of seeds) {
    far[i] = 0;
    from[i] = i;
  }
  for (let ring = 0; ring < rings.length; ring++) {
    for (const i of rings[ring] ?? []) {
      const d = far[i]!;
      if (Math.floor(d) !== ring || done[i] === d) continue;
      done[i] = d;
      const x = i % w;
      const y = (i - x) / w;
      for (let k = 0; k < 8; k++) {
        const nx = x + ASIDE[k]!;
        const ny = y + DOWN[k]!;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        const next = Math.fround(d + (k < 4 ? 1 : Math.SQRT2));
        if (next >= far[n]! || !isOpen(n)) continue;
        far[n] = next;
        from[n] = from[i]!;
        (rings[Math.floor(next)] ??= []).push(n);
      }
    }
  }
  return { far, from };
}

/** How deep each cell lies inside of the outline, in cells. */
export function depthOf(ground: Ground): Float32Array {
  const { w, h, solid } = ground;
  const seeds: number[] = [];
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    const isRim = x === 0 || x === w - 1 || i < w || i >= w * (h - 1);
    if (isRim || solid[i] === 0) seeds.push(i);
  }
  return spread(ground, seeds, (i) => solid[i] === 1).far;
}

/** A spot of a skeleton in cells, and back. */
export const toCell = ({ w, h }: Ground, [x, y]: Spot): Spot => [
  x * h + w / 2,
  y * h,
];
export const toSpot = ({ w, h }: Ground, x: number, y: number): Spot => [
  (x - w / 2) / h,
  y / h,
];

/** The number of the cell at a spot; the nearest one from outside. */
export function cellAt(ground: Ground, spot: Spot): number {
  const [x, y] = toCell(ground, spot);
  const clip = (v: number, n: number): number =>
    Math.max(0, Math.min(n - 1, Math.floor(v)));
  return clip(y, ground.h) * ground.w + clip(x, ground.w);
}

/** How far a place is from the line between two others. */
export function toLine([px, py]: Spot, [ax, ay]: Spot, [bx, by]: Spot): number {
  const [dx, dy] = [bx - ax, by - ay];
  const along = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1);
  const k = Math.max(0, Math.min(1, along));
  // No `hypot`: this is asked for each cell and each bone.
  return Math.sqrt((px - ax - k * dx) ** 2 + (py - ay - k * dy) ** 2);
}
