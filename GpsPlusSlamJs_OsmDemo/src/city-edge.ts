/**
 * Where the drawn city ends, as a small map around it: how far a place lies
 * beyond the loaded map cells, and whether the houses there reach the edge, so
 * that the land beyond would be a town too. Pure numbers in the scene's plane
 * (x east, z south, metres).
 *
 * @see city-edge.ts.md
 */
import { smoothstep } from "./easing.js";

/** The map's cells along each side. */
export const EDGE_MAP_CELLS = 96;
/** The map goes on this far around the loaded cells, metres. */
const MARGIN_M = 1500;
/** A square of this width is built on when a house corner lies in it, metres. */
const HOUSE_SQUARE_M = 50;
/** One corner in so many is read: a house has at least eight. */
const CORNER_STEP = 8;
/** The land inside the edge is judged this far around its nearest point, metres. */
const LOOK_M = 400;
/** The share of built-on squares: none of a town, and all of one. */
const TOWN_SHARE = Object.freeze({ none: 0.15, all: 0.5 });

export interface PlanePoint {
  readonly x: number;
  readonly z: number;
}

/** A drawn map cell. */
export interface EdgePart {
  /** Its outline in the scene, in order, closed by itself. */
  readonly outline: readonly PlanePoint[];
  /** The corners of its houses as x, y, z, before the shift. */
  readonly houses: readonly Float32Array[];
  readonly shift: PlanePoint;
}

export interface CityEdgeMap {
  readonly centre: PlanePoint;
  readonly halfM: number;
  /** Per cell, the smallest z first: metres beyond the edge, town 0 to 1. */
  readonly data: Float32Array;
}

/** The point of the segment a-b nearest to `p`. */
function nearestOn(p: PlanePoint, a: PlanePoint, b: PlanePoint): PlanePoint {
  const x = b.x - a.x;
  const z = b.z - a.z;
  const length2 = x * x + z * z;
  const t = length2 === 0 ? 0 : ((p.x - a.x) * x + (p.z - a.z) * z) / length2;
  const on = Math.min(1, Math.max(0, t));
  return { x: a.x + x * on, z: a.z + z * on };
}

function contains(outline: readonly PlanePoint[], p: PlanePoint): boolean {
  let inside = false;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    if (a.z > p.z === b.z > p.z) return;
    if (p.x < a.x + ((p.z - a.z) / (b.z - a.z)) * (b.x - a.x)) inside = !inside;
  });
  return inside;
}

/** The edge's point nearest to `p`; undefined for a `p` in a cell. */
function nearestEdge(
  parts: readonly EdgePart[],
  p: PlanePoint,
): (PlanePoint & { readonly awayM: number }) | undefined {
  let best: (PlanePoint & { awayM: number }) | undefined;
  for (const { outline } of parts) {
    if (contains(outline, p)) return undefined;
    outline.forEach((a, i) => {
      const on = nearestOn(p, a, outline[(i + 1) % outline.length]!);
      const awayM = Math.hypot(on.x - p.x, on.z - p.z);
      if (best === undefined || awayM < best.awayM) best = { ...on, awayM };
    });
  }
  return best;
}

/** Which squares of a grid over the map have a house, and are in a cell. */
function builtGrid(
  parts: readonly EdgePart[],
  centre: PlanePoint,
  halfM: number,
) {
  const side = Math.ceil((2 * halfM) / HOUSE_SQUARE_M);
  const column = (x: number) =>
    Math.floor((x - centre.x + halfM) / HOUSE_SQUARE_M);
  const row = (z: number) =>
    Math.floor((z - centre.z + halfM) / HOUSE_SQUARE_M);
  const built = new Uint8Array(side * side);
  for (const { houses, shift } of parts) {
    for (const corners of houses) {
      for (let i = 0; i + 2 < corners.length; i += 3 * CORNER_STEP) {
        const c = column(corners[i]! + shift.x);
        const r = row(corners[i + 2]! + shift.z);
        if (c >= 0 && c < side && r >= 0 && r < side) built[r * side + c] = 1;
      }
    }
  }
  const loaded = new Uint8Array(side * side);
  for (let i = 0; i < loaded.length; i++) {
    const p = {
      x: centre.x - halfM + ((i % side) + 0.5) * HOUSE_SQUARE_M,
      z: centre.z - halfM + (Math.floor(i / side) + 0.5) * HOUSE_SQUARE_M,
    };
    if (parts.some(({ outline }) => contains(outline, p))) loaded[i] = 1;
  }
  const reach = Math.ceil(LOOK_M / HOUSE_SQUARE_M);
  /** The built-on share of the loaded land around a point. */
  return (p: PlanePoint): number => {
    let land = 0;
    let houses = 0;
    for (let r = row(p.z) - reach; r <= row(p.z) + reach; r++) {
      if (r < 0 || r >= side) continue;
      for (let c = column(p.x) - reach; c <= column(p.x) + reach; c++) {
        if (c < 0 || c >= side || loaded[r * side + c] === 0) continue;
        land += 1;
        houses += built[r * side + c]!;
      }
    }
    return land === 0 ? 0 : houses / land;
  };
}

/** The map for the drawn cells; undefined without one. */
export function cityEdgeMap(
  parts: readonly EdgePart[],
): CityEdgeMap | undefined {
  const points = parts.flatMap(({ outline }) => outline);
  if (points.length === 0) return undefined;
  const min = { x: Infinity, z: Infinity };
  const max = { x: -Infinity, z: -Infinity };
  for (const { x, z } of points) {
    min.x = Math.min(min.x, x);
    min.z = Math.min(min.z, z);
    max.x = Math.max(max.x, x);
    max.z = Math.max(max.z, z);
  }
  const centre = { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 };
  const halfM = Math.max(max.x - min.x, max.z - min.z) / 2 + MARGIN_M;
  const shareAt = builtGrid(parts, centre, halfM);
  const n = EDGE_MAP_CELLS;
  const data = new Float32Array(n * n * 2);
  for (let i = 0; i < n * n; i++) {
    const p = {
      x: centre.x + (((i % n) + 0.5) / n - 0.5) * 2 * halfM,
      z: centre.z + ((Math.floor(i / n) + 0.5) / n - 0.5) * 2 * halfM,
    };
    const edge = nearestEdge(parts, p);
    data[i * 2] = edge?.awayM ?? 0;
    const { none, all } = TOWN_SHARE;
    const share = (shareAt(edge ?? p) - none) / (all - none);
    data[i * 2 + 1] = smoothstep(Math.min(1, Math.max(0, share)));
  }
  return { centre, halfM, data };
}
