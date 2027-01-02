/**
 * Which recordings cross which H3 tile, free of Leaflet and DOM: the size a
 * tile has at a map zoom, the recordings of each tile, and where the covered
 * places are.
 *
 * @see map-tile-index.ts.md
 */

import { cellToLatLng, isValidCell } from 'h3-js';
import {
  H3_RESOLUTION,
  clusterCellsByZoom,
} from 'gps-plus-slam-app-framework/geo';

/** What the index needs of a recording: the finest H3 cells it crossed. */
export interface Covered {
  readonly cells: readonly string[];
}

/**
 * Leaflet zoom at which the stored res-11 cells are drawn unclustered. Below
 * this, each step down in zoom coarsens the H3 resolution by one. Picked so the
 * finest tiles (~25 m) appear at the building-level zoom where they read well on
 * an OSM basemap; the exact alignment is approximate and intentionally simple.
 */
const FINEST_TILE_ZOOM = 16;

/**
 * Map a Leaflet zoom level to an H3 resolution for tile clustering.
 *
 * Higher zoom → finer resolution. The result is floored to an integer and
 * clamped to `[0, H3_RESOLUTION]`: `clusterCellsByZoom` throws for a finer
 * resolution than the stored data, and a non-finite zoom would otherwise
 * produce `NaN`, so a bad/missing zoom degrades to the coarsest resolution (0).
 */
export function leafletZoomToH3Res(zoom: number): number {
  if (!Number.isFinite(zoom)) {
    return 0;
  }
  const res = Math.floor(zoom) - (FINEST_TILE_ZOOM - H3_RESOLUTION);
  return Math.max(0, Math.min(H3_RESOLUTION, res));
}

/** The H3 tiles at one resolution, mapped to the recordings that cross them. */
export interface TileIndex<R extends Covered = Covered> {
  /** The (clamped) H3 resolution all tile keys are at. */
  readonly res: number;
  /** Tile cell → recordings whose coverage includes that tile, in input order. */
  readonly tilesToRecordings: ReadonlyMap<string, R[]>;
}

/**
 * Build the tile→recordings index for a set of recordings at a target H3
 * resolution (typically derived from the current Leaflet zoom via
 * `leafletZoomToH3Res`).
 *
 * Each recording's res-11 coverage cells are clustered to `targetRes` via
 * `clusterCellsByZoom` (which clamps and dedups), then the recording is added to
 * each resulting tile's list. A recording appears at most once per tile, and the
 * index's `res` is the clamped resolution actually used.
 */
export function buildTileIndex<R extends Covered>(
  recordings: readonly R[],
  targetRes: number
): TileIndex<R> {
  const tilesToRecordings = new Map<string, R[]>();
  let res = Math.max(0, Math.min(H3_RESOLUTION, Math.floor(targetRes)));
  for (const recording of recordings) {
    const tiles = clusterCellsByZoom(recording.cells, targetRes);
    for (const tile of tiles) {
      const existing = tilesToRecordings.get(tile);
      if (existing) {
        existing.push(recording); // clusterCellsByZoom dedups, so no dup per rec
      } else {
        tilesToRecordings.set(tile, [recording]);
      }
    }
  }
  // Keep `res` consistent with clusterCellsByZoom's own clamping of NaN→max.
  if (!Number.isFinite(targetRes)) {
    res = H3_RESOLUTION;
  }
  return { res, tilesToRecordings };
}

/**
 * Collect the `[lat, lng]` coordinates of every coverage cell across the given
 * recordings, for framing the map to coverage (`fitToCoverage`).
 *
 * `cells` are read verbatim from each recording's
 * `session.json` `h3Cells` field and are never validated upstream, so a
 * corrupt/tampered file can carry an invalid H3 index. `cellToLatLng` throws on
 * some such indices (e.g. an all-`f` hex string) and silently maps others to
 * bogus coordinates — both fail `isValidCell`. We therefore skip invalid cells,
 * mirroring `clusterCellsByZoom`'s own `isValidCell` guard, so one bad cell
 * neither crashes the fit nor drags the bounds to a bogus location.
 */
export function coverageCellLatLngs(
  recordings: readonly Covered[]
): [number, number][] {
  const coords: [number, number][] = [];
  for (const recording of recordings) {
    for (const cell of recording.cells) {
      if (!isValidCell(cell)) {
        continue;
      }
      const [lat, lng] = cellToLatLng(cell);
      coords.push([lat, lng]);
    }
  }
  return coords;
}
