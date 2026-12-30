/**
 * Where the drawn city ends, as a small map around it: how far a place lies
 * beyond the loaded map cells. Pure numbers in the scene's plane (x east,
 * z south, metres).
 *
 * @see city-edge.ts.md
 */
import { FOG_EDGE_CELLS } from "gps-plus-slam-app-framework/visualization/atmosphere/ground-fog-maps";

/** The map goes on this far around the loaded cells, metres. */
const MARGIN_M = 1500;

interface PlanePoint {
  readonly x: number;
  readonly z: number;
}

/** A drawn map cell's outline in the scene, in order, closed by itself. */
export type EdgePart = readonly PlanePoint[];

export interface CityEdgeMap {
  readonly centre: PlanePoint;
  readonly halfM: number;
  /** Per cell, the smallest z first: metres beyond the edge. */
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

/** The way from `p` to the edge; 0 for a `p` in a cell. */
function beyondEdge(parts: readonly EdgePart[], p: PlanePoint): number {
  let best = Infinity;
  for (const outline of parts) {
    if (contains(outline, p)) return 0;
    outline.forEach((a, i) => {
      const on = nearestOn(p, a, outline[(i + 1) % outline.length]!);
      best = Math.min(best, Math.hypot(on.x - p.x, on.z - p.z));
    });
  }
  return best;
}

/** The map for the drawn cells; undefined without one. */
export function cityEdgeMap(
  parts: readonly EdgePart[],
): CityEdgeMap | undefined {
  const points = parts.flat();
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
  const n = FOG_EDGE_CELLS;
  const data = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const p = {
      x: centre.x + (((i % n) + 0.5) / n - 0.5) * 2 * halfM,
      z: centre.z + ((Math.floor(i / n) + 0.5) / n - 0.5) * 2 * halfM,
    };
    data[i] = beyondEdge(parts, p);
  }
  return { centre, halfM, data };
}
