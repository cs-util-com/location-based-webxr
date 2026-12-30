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

/** An outline with a circle around it, to pass over what is too far away. */
interface Bounded {
  readonly outline: EdgePart;
  readonly centre: PlanePoint;
  readonly radiusM: number;
}

function bounded(outline: EdgePart): Bounded {
  const centre = { x: 0, z: 0 };
  for (const { x, z } of outline) {
    centre.x += x / outline.length;
    centre.z += z / outline.length;
  }
  let radiusM = 0;
  for (const { x, z } of outline) {
    radiusM = Math.max(radiusM, Math.hypot(x - centre.x, z - centre.z));
  }
  return { outline, centre, radiusM };
}

/** The square of the way from a place to an outline; 0 inside it. */
function beyondOutline2(outline: EdgePart, x: number, z: number): number {
  let best2 = Infinity;
  let inside = false;
  let a = outline[outline.length - 1]!;
  for (const b of outline) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) / dz) * dx) {
      inside = !inside;
    }
    const length2 = dx * dx + dz * dz;
    const t = length2 === 0 ? 0 : ((x - a.x) * dx + (z - a.z) * dz) / length2;
    const on = Math.min(1, Math.max(0, t));
    const awayX = a.x + dx * on - x;
    const awayZ = a.z + dz * on - z;
    best2 = Math.min(best2, awayX * awayX + awayZ * awayZ);
    a = b;
  }
  return inside ? 0 : best2;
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
  const cells = parts.filter((part) => part.length > 0).map(bounded);
  // A place's nearest cell is mostly its neighbour's: asked first, it lets
  // nearly all the others be passed over.
  let nearest = cells[0]!;
  for (let i = 0; i < n * n; i++) {
    const x = centre.x + (((i % n) + 0.5) / n - 0.5) * 2 * halfM;
    const z = centre.z + ((Math.floor(i / n) + 0.5) / n - 0.5) * 2 * halfM;
    const first = nearest;
    let best2 = beyondOutline2(first.outline, x, z);
    for (const cell of cells) {
      if (best2 === 0) break;
      if (cell === first) continue;
      const awayX = cell.centre.x - x;
      const awayZ = cell.centre.z - z;
      const reachM = cell.radiusM + Math.sqrt(best2);
      if (awayX * awayX + awayZ * awayZ >= reachM * reachM) continue;
      const beyond2 = beyondOutline2(cell.outline, x, z);
      if (beyond2 >= best2) continue;
      best2 = beyond2;
      nearest = cell;
    }
    data[i] = Math.sqrt(best2);
  }
  return { centre, halfM, data };
}
