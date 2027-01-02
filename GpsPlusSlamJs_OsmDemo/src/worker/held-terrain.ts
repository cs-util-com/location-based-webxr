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
 * TWO GRIDS, ONE FOR THE BUILDERS. The raw one is as it was sampled. The other
 * is level under the water of the map cells held so far, and is made again from
 * the raw one when more of them come. The stamp is the raw one's: a cell knows
 * by itself what water changed in it (`ground-level.ts`).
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
  /** The same grid as it was sampled, its water not levelled. */
  readonly raw: HeightfieldData | undefined;
  /** The stamp of the heights in `raw`: part of the mesh's build key. */
  readonly gridStamp: number;
  /** Moves with every other height in `grid`: tells which one a page draws. */
  readonly version: number;
  /** The store may hold new heights; `grid` is as it was. */
  heightsChanged(): void;
  /** A grid sampled from the store as it is now replaces the held one. */
  hold(grid: HeightfieldData | undefined): void;
  /** More of the map is held: its water is levelled in `grid` too. */
  relevel(): void;
  /** The mesh of this pass is built on `grid`, for this position. */
  meshBuilt(centre: MeshBuildRecord["centre"]): void;
  /** Whether the held grid arrived too late for the drawn mesh. */
  meshOutdated(arrival: Omit<TerrainArrival, "terrainStamp">): boolean;
}

/** Where each post of a grid lies. */
const layoutOf = (grid: HeightfieldData): readonly (number | undefined)[] => [
  grid.side,
  grid.extentM,
  grid.fine?.side,
  grid.fine?.extentM,
  grid.centreEnu.x,
  grid.centreEnu.y,
  grid.heights.length,
];

/**
 * Whether a build reads the same height from both grids at every place.
 *
 * EXACT, NOT WITHIN A TOLERANCE: a build reads these very numbers, and a grid
 * sampled again from an unchanged store is the same to the last bit. A grid
 * that lies or reaches elsewhere differs even where the two overlap. Of the
 * posts filled for want of a height only the height counts, not how many.
 *
 * THE ZERO DOES NOT COUNT: it follows the user, each part names the one it was
 * built above, and the page moves the part by the difference.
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

/** `level` gives the grid with the ground under the known water levelled. */
export function createHeldTerrain(
  level: (raw: HeightfieldData) => HeightfieldData = (raw) => raw,
): HeldTerrain {
  let raw: HeightfieldData | undefined;
  let grid: HeightfieldData | undefined;
  let version = 0;
  let heightsStamp = 0;
  let gridStamp = 0;
  let lastMesh: MeshBuildRecord | undefined;
  const relevel = (): void => {
    const next = raw && level(raw);
    if (next === grid) return;
    // THE ZERO COUNTS HERE: the page measures from this very grid.
    if (grid?.datum !== next?.datum || !sameHeights(grid, next)) version += 1;
    grid = next;
  };
  return {
    get grid() {
      return grid;
    },
    get raw() {
      return raw;
    },
    get version() {
      return version;
    },
    get gridStamp() {
      return gridStamp;
    },
    heightsChanged() {
      heightsStamp += 1;
    },
    hold(next) {
      if (gridStamp !== heightsStamp && !sameHeights(raw, next)) {
        gridStamp = heightsStamp;
      }
      raw = next;
      relevel();
    },
    relevel,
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
