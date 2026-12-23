/**
 * The terrain grid the worker holds, with the stamp of the heights in it, and
 * the record of which grid the drawn mesh was built on.
 *
 * WHY TWO STAMPS. Better heights reach the DEM store first; the grid every
 * builder samples is replaced later, when the page asks for it. A mesh built
 * in between stands on the OLD grid. Recorded and keyed under the stamp of
 * the store, it looked current when the new grid landed, so nothing rebuilt
 * it and the buildings kept the old heights. The mesh is therefore recorded
 * and keyed under the stamp of the grid it was built on.
 *
 * THE STAMP MOVES FOR OTHER HEIGHTS ONLY. Every load says that the store may
 * hold new ones; whether they differ is seen when the grid is there. A stamp
 * that moved for the same heights rebuilt the whole city for the same picture.
 *
 * Outside `demo-worker.ts` because a test cannot import that file.
 *
 * @see held-terrain.ts.md
 */

import type { HeightfieldData } from "osm-h3";
import {
  meshOutdatedByTerrain,
  type MeshBuildRecord,
  type TerrainArrival,
} from "./terrain-arrival.js";

export interface HeldTerrain {
  /** The grid every builder samples; `undefined` draws flat ground. */
  readonly grid: HeightfieldData | undefined;
  /** The stamp of the heights in `grid`: part of the mesh's build key. */
  readonly gridStamp: number;
  /** The store may hold new heights; `grid` is as it was. */
  heightsChanged(): void;
  /** A grid sampled from the store as it is now replaces the held one. */
  hold(grid: HeightfieldData | undefined): void;
  /** The page now draws a mesh built on `grid`, for this position. */
  meshBuilt(centre: MeshBuildRecord["centre"]): void;
  /** Whether the held grid arrived too late for the drawn mesh. */
  meshOutdated(arrival: Omit<TerrainArrival, "terrainStamp">): boolean;
}

/** What a grid's heights mean: where each post lies, and above which zero. */
const layoutOf = (grid: HeightfieldData): readonly (number | undefined)[] => [
  grid.side,
  grid.extentM,
  grid.fine?.side,
  grid.fine?.extentM,
  grid.centreEnu.x,
  grid.centreEnu.y,
  grid.datum,
  grid.heights.length,
];

/**
 * Whether a build reads the same height from both grids at every place.
 *
 * EXACT, NOT WITHIN A TOLERANCE: a build reads these very numbers, and a grid
 * sampled again from an unchanged store is the same to the last bit. A grid
 * that lies or reaches elsewhere differs even where the two overlap. Of the
 * posts filled for want of a height only the height counts, not how many.
 */
function sameHeights(
  a: HeightfieldData | undefined,
  b: HeightfieldData | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  const layout = layoutOf(b);
  if (!layoutOf(a).every((value, i) => value === layout[i])) return false;
  // A plain loop: ten times as fast as `every` on the largest grid.
  for (let i = 0; i < a.heights.length; i += 1) {
    if (a.heights[i] !== b.heights[i]) return false;
  }
  return true;
}

export function createHeldTerrain(): HeldTerrain {
  let grid: HeightfieldData | undefined;
  let heightsStamp = 0;
  let gridStamp = 0;
  let lastMesh: MeshBuildRecord | undefined;
  return {
    get grid() {
      return grid;
    },
    get gridStamp() {
      return gridStamp;
    },
    heightsChanged() {
      heightsStamp += 1;
    },
    hold(next) {
      if (gridStamp !== heightsStamp && !sameHeights(grid, next)) {
        gridStamp = heightsStamp;
      }
      grid = next;
    },
    meshBuilt(centre) {
      lastMesh = { centre, terrainStamp: gridStamp };
    },
    meshOutdated(arrival) {
      return meshOutdatedByTerrain(lastMesh, {
        ...arrival,
        terrainStamp: gridStamp,
      });
    },
  };
}
