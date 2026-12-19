/**
 * The tile cells a regional extract can answer completely: those whose
 * whole bounding box (the query's area) lies inside the extract's polygon.
 *
 * @see region-cells.ts.md
 */

import {
  cellToBoundingBox,
  type BoundingBox,
} from "osm-h3/source/overpass-query";
import { POLYGON_TO_CELLS_FLAGS, polygonToCellsExperimental } from "h3-js";
import { TILE_RESOLUTION } from "../src/tile-cell";

/** One closed ring as `[lng, lat]` pairs; a `hole` is cut out of the area. */
export interface RegionRing {
  readonly hole: boolean;
  readonly points: readonly (readonly [number, number])[];
}

export interface RegionCells {
  /** Cells the extract answers completely, sorted. */
  readonly inside: readonly string[];
  /** Cells that touch the region but reach over its border, sorted. */
  readonly border: readonly string[];
}

/**
 * Reads an Osmosis `.poly` file (the format Geofabrik publishes).
 *
 * @throws on a section that does not end, a line that is not two numbers, a
 *   ring of fewer than three points, or a file without its own END or
 *   without an outer ring.
 */
export function parsePoly(text: string): RegionRing[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const rings: RegionRing[] = [];
  // Line 0 is the region's name.
  let at = 1;
  while (at < lines.length && lines[at] !== "END") {
    const name = lines[at++] as string;
    if (name === "") continue;
    const points: [number, number][] = [];
    for (; lines[at] !== "END"; at++) {
      const line = lines[at];
      if (line === undefined) throw new Error(`ring ${name} has no END`);
      const [lng = NaN, lat = NaN, ...rest] = line.split(/\s+/).map(Number);
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || rest.length > 0) {
        throw new Error(`ring ${name}: not a point: ${line}`);
      }
      points.push([lng, lat]);
    }
    at++;
    if (points.length < 3) throw new Error(`ring ${name} is no area`);
    rings.push({ hole: name.startsWith("!"), points });
  }
  // Cut after a ring, the file lacks the others, and one may be a hole.
  if (lines[at] !== "END") throw new Error("the file's END is missing");
  if (!rings.some((ring) => !ring.hole)) throw new Error("no outer ring");
  return rings;
}

type Edge = readonly [x0: number, y0: number, x1: number, y1: number];

function edgesOf(ring: RegionRing): Edge[] {
  return ring.points.map(([x0, y0], i) => {
    const [x1, y1] = ring.points[(i + 1) % ring.points.length] as readonly [
      number,
      number,
    ];
    return [x0, y0, x1, y1];
  });
}

/** Whether a segment touches the box (its part inside all four bounds). */
function edgeTouchesBox([x0, y0, x1, y1]: Edge, box: BoundingBox): boolean {
  let from = 0;
  let to = 1;
  for (const [start, delta, low, high] of [
    [x0, x1 - x0, box.west, box.east],
    [y0, y1 - y0, box.south, box.north],
  ] as const) {
    if (delta === 0) {
      if (start < low || start > high) return false;
      continue;
    }
    const a = (low - start) / delta;
    const b = (high - start) / delta;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
    if (from > to) return false;
  }
  return true;
}

/** Even-odd test of one point against the edges of one ring. */
function ringContains(edges: readonly Edge[], x: number, y: number): boolean {
  let inside = false;
  for (const [x0, y0, x1, y1] of edges) {
    if (y0 > y !== y1 > y && x < ((x1 - x0) * (y - y0)) / (y1 - y0) + x0) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * A test whether a whole box lies inside the region. A box no border line
 * touches is all inside or all outside, so one corner then decides. A box on
 * the shared border of two outer rings counts as not inside: at worst a cell
 * is left to the Worker's own fill.
 */
export function regionContains(
  rings: readonly RegionRing[],
): (box: BoundingBox) => boolean {
  const all = rings.map((ring) => ({ hole: ring.hole, edges: edgesOf(ring) }));
  return (box) => {
    if (all.some((r) => r.edges.some((edge) => edgeTouchesBox(edge, box)))) {
      return false;
    }
    const around = all.filter((r) =>
      ringContains(r.edges, box.west, box.south),
    );
    return around.length > 0 && !around.some((ring) => ring.hole);
  };
}

/** Every tile cell of the region, split by {@link regionContains}. */
export function regionCells(rings: readonly RegionRing[]): RegionCells {
  const touching = new Set<string>();
  for (const ring of rings) {
    if (ring.hole) continue;
    const loop = ring.points.map(([lng, lat]) => [lat, lng]);
    for (const cell of polygonToCellsExperimental(
      loop,
      TILE_RESOLUTION,
      POLYGON_TO_CELLS_FLAGS.containmentOverlapping,
    )) {
      touching.add(cell);
    }
  }
  const contains = regionContains(rings);
  const inside: string[] = [];
  const border: string[] = [];
  for (const cell of [...touching].sort()) {
    (contains(cellToBoundingBox(cell)) ? inside : border).push(cell);
  }
  return { inside, border };
}
