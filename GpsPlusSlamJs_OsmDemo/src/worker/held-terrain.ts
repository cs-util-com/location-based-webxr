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
  /** The store holds new heights; `grid` is as it was. */
  heightsChanged(): void;
  /** A grid sampled from the store as it is now replaces the held one. */
  hold(grid: HeightfieldData | undefined): void;
  /** The page now draws a mesh built on `grid`, for this position. */
  meshBuilt(centre: MeshBuildRecord["centre"]): void;
  /** Whether the held grid arrived too late for the drawn mesh. */
  meshOutdated(arrival: Omit<TerrainArrival, "terrainStamp">): boolean;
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
      grid = next;
      gridStamp = heightsStamp;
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
