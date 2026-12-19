/**
 * The cells a straight segment crosses.
 *
 * WHY NOT `gridPathCells`. That is a path through the GRID: the rounded steps
 * between two cell centres. It is contiguous, but it follows neither the
 * segment nor its ends inside their cells, so it leaves out cells the segment
 * crosses and takes neighbours it never touches. On a road, the first reads as
 * ground without a road.
 *
 * THE METHOD. A segment leaves a cell through one of its sides, so the cell on
 * the other side of that side is crossed next. Going on across those sides from
 * the first cell finds them all, and needs the shape of no cell beside the
 * segment.
 *
 * @see segment-cells.ts.md
 */

import { latLngToCell } from "h3-js";

import type { LatLng } from "../model/osm-feature.js";
import { shapeOf } from "./cell-overlap.js";
import type { PlanarPoint } from "./point-in-ring.js";
import { segmentsIntersect } from "./segment-crossing.js";

/**
 * How far beyond a side, as a share of the way from the cell's middle to it, a
 * point is taken to ask h3 for the cell there: far past rounding, and well
 * inside a cell of the same size.
 */
const BEYOND = 0.1;

/** A segment end and the cell it lies in. */
export interface SegmentEnd {
  readonly position: LatLng;
  readonly cell: string;
}

/**
 * Adds to `cells` every cell the segment crosses, the two end cells
 * included. Both ends must be finite and of resolution `res`.
 */
export function addSegmentCells(
  cells: Set<string>,
  from: SegmentEnd,
  to: SegmentEnd,
  res: number,
): void {
  // A cell is convex: both ends inside it, all of the segment inside it.
  if (from.cell === to.cell) {
    cells.add(from.cell);
    return;
  }

  const a = { x: from.position.lng, y: from.position.lat };
  const b = { x: nearLng(to.position.lng, a.x), y: to.position.lat };
  const middle = (a.x + b.x) / 2;

  const found = new Set([from.cell]);
  goOn(found, a, b, middle, res);
  // An end on a side can lie, by rounding, just outside the cell h3 names for
  // it. The walk then stops at its first cell, and goes from the other end.
  if (!found.has(to.cell)) {
    found.add(to.cell);
    goOn(found, b, a, middle, res);
  }
  for (const cell of found) cells.add(cell);
}

/**
 * Adds to `found` the cells the segment enters on its way from `a` to `b`,
 * beginning with the cells in it.
 */
function goOn(
  found: Set<string>,
  a: PlanarPoint,
  b: PlanarPoint,
  middle: number,
  res: number,
): void {
  // The set grows while it is walked: each cell hands on the ones beyond it.
  for (const cell of found) {
    const corners = cornersNear(cell, middle);
    for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
      const p = corners[j]!;
      const q = corners[i]!;
      // Only sides that face the way ahead: h3 lists corners anticlockwise, so
      // outside is to the right of `p` to `q`. The way back is known already.
      const ahead = (q.y - p.y) * (b.x - a.x) - (q.x - p.x) * (b.y - a.y);
      if (ahead < 0 || !segmentsIntersect(a, b, p, q)) continue;
      found.add(cellBeyond(corners, p, q, res));
    }
  }
}

/** The cell on the other side of the side `p`, `q` of a cell. */
function cellBeyond(
  corners: readonly PlanarPoint[],
  p: PlanarPoint,
  q: PlanarPoint,
  res: number,
): string {
  let x = 0;
  let y = 0;
  for (const corner of corners) {
    x += corner.x / corners.length;
    y += corner.y / corners.length;
  }
  const sideX = (p.x + q.x) / 2;
  const sideY = (p.y + q.y) / 2;
  return latLngToCell(
    sideY + BEYOND * (sideY - y),
    sideX + BEYOND * (sideX - x),
    res,
  );
}

/** The same longitude, written within half a turn of `reference`. */
function nearLng(lng: number, reference: number): number {
  return lng - 360 * Math.round((lng - reference) / 360);
}

/**
 * A cell's corners in the segment's longitudes. Only at the antimeridian are
 * they others than the cached ones: h3 writes such a cell with both signs.
 */
function cornersNear(cell: string, middle: number): readonly PlanarPoint[] {
  const { boundary, bounds } = shapeOf(cell);
  if (middle - bounds.west <= 180 && bounds.east - middle <= 180) {
    return boundary;
  }
  return boundary.map(({ x, y }) => ({ x: nearLng(x, middle), y }));
}
