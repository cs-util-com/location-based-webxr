/**
 * An area as its single tiles: one hexagon fan per tile, each point knowing
 * how far it is from the area's edge and from its own tile's edge, so a
 * shader can draw outlines, webs and patterns from one draw call.
 *
 * WHY TILES AND NOT THE OUTLINE'S TRIANGLES. Those have points on the edge
 * only, so nothing inside knows its distance to it, and a long triangle cuts
 * through a hill. The tiles follow the ground every few metres.
 *
 * @see area-tiles.ts.md
 */

import { cellToBoundary, cellToLatLng } from "h3-js";
import {
  dropClosingPoint,
  MeshBuilder,
  type CityGround,
  type EnuPoint,
  type LatLng,
  type MeshData,
} from "osm-h3";

import type { AreaShape } from "./area-walls.js";

/** Farther inside than this, a point only knows that it is far, metres. */
export const RIM_REACH_M = 14;
/** Nearer to the edge than this counts as on it, metres. */
const ON_RIM_M = 0.05;
/** How far a plate stays inside its tile, metres: half the gap between two. */
const PLATE_GAP_M = 0.45;
/** How far a plate's sides go into the ground, metres, so none hovers. */
const PLATE_ROOT_M = 0.35;

/** What the builder reads of a region. */
export interface TiledArea {
  readonly cells: readonly string[];
  readonly outline: readonly (readonly (readonly LatLng[])[])[];
}

export interface AreaTiles {
  readonly mesh: MeshData;
  /**
   * Four numbers per vertex: metres to the area's edge (at most
   * `RIM_REACH_M`), metres to the tile's own edge, the height in the wall
   * (0 on the ground, 1 at its top) and metres from the tile's middle.
   */
  readonly field: Float32Array;
  /**
   * Three numbers per vertex: 1 and -1 by turns at the tile's corners and 0 at
   * its middle, so that along an edge the value tells how near a corner is;
   * how good the tile itself is, 0 to 1; and a number of its own, 0 to 1.
   */
  readonly own: Float32Array;
}

type Segment = readonly [EnuPoint, EnuPoint];

function distanceTo(p: EnuPoint, [a, b]: Segment): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** The distance to the nearest of `edges`, looked up in a coarse grid. */
function rimDistance(edges: readonly Segment[]): (p: EnuPoint) => number {
  const square = (metres: number) => Math.floor(metres / RIM_REACH_M);
  const grid = new Map<string, Segment[]>();
  for (const edge of edges) {
    // BY ITS START ALONE: a tile's edge is far shorter than a square, and the
    // squares around are searched too.
    const key = `${square(edge[0].x)},${square(edge[0].y)}`;
    const held = grid.get(key);
    if (held === undefined) grid.set(key, [edge]);
    else held.push(edge);
  }
  return (p) => {
    let nearest = RIM_REACH_M;
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        const near = grid.get(`${square(p.x) + x},${square(p.y) + y}`);
        for (const edge of near ?? []) {
          nearest = Math.min(nearest, distanceTo(p, edge));
        }
      }
    }
    return nearest;
  };
}

const between = (a: EnuPoint, b: EnuPoint): EnuPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/** A number from 0 to 1 that is the tile's own and the same at every visit. */
function lotOf(cell: string): number {
  let hash = 0;
  for (const letter of cell) {
    hash = Math.imul(hash ^ letter.charCodeAt(0), 0x5bd1e995);
    hash ^= hash >>> 15;
  }
  return (hash >>> 0) / 2 ** 32;
}

/**
 * The tiles of `area` on `ground`, with what `shape` adds. `goodOf` tells how
 * good a tile is, 0 to 1. Never throws; an area without tiles is an empty mesh.
 */
export function buildAreaTiles(
  area: TiledArea,
  ground: CityGround,
  { wallM = 0, plateM = 0 }: AreaShape = {},
  goodOf: (cell: string) => number = () => 1,
): AreaTiles {
  const { frame, groundHeightM } = ground;
  const builder = new MeshBuilder();
  const field: number[] = [];
  const own: number[] = [];
  let [good, lot] = [0, 0];
  const heightAt = (p: EnuPoint): number => {
    const height = groundHeightM?.(frame.toLatLng(p)) ?? 0;
    return Number.isFinite(height) ? height : 0;
  };
  const put = (
    p: EnuPoint,
    rimM: number,
    edgeM: number,
    middleM: number,
    side = 0,
    up = 0,
    riseM = up * wallM,
  ): number => {
    field.push(rimM, edgeM, up, middleM);
    own.push(side, good, lot);
    return builder.vertex(p.x, heightAt(p) + riseM, p.y, 0, 1, 0);
  };
  const edges = area.outline
    .flat()
    .map((ring) => dropClosingPoint(ring.map((at) => frame.toEnu(at))))
    .flatMap((ring) =>
      ring.map((a, i): Segment => [a, ring[(i + 1) % ring.length]!]),
    );
  const rimAt = rimDistance(edges);

  for (const cell of area.cells) {
    const [lat, lng] = cellToLatLng(cell);
    const middle = frame.toEnu({ lat, lng });
    const corners = cellToBoundary(cell).map(([cLat, cLng]) =>
      frame.toEnu({ lat: cLat, lng: cLng }),
    );
    const tileM = Math.min(
      ...corners.map((a, i) =>
        distanceTo(middle, [a, corners[(i + 1) % corners.length]!]),
      ),
    );
    [good, lot] = [goodOf(cell), lotOf(cell)];
    const rims = corners.map(rimAt);
    if (plateM > 0) {
      const part = 1 - PLATE_GAP_M / tileM;
      const inset = corners.map(({ x, y }) => ({
        x: middle.x + (x - middle.x) * part,
        y: middle.y + (y - middle.y) * part,
      }));
      const top = inset.map((p, i) => put(p, rims[i]!, 0, tileM, 0, 1, plateM));
      const foot = inset.map((p, i) =>
        put(p, rims[i]!, 0, tileM, 0, 0, -PLATE_ROOT_M),
      );
      top.forEach((to, i) => {
        const next = (i + 1) % top.length;
        if (i > 0 && next > 0) builder.triangle(top[0]!, top[next]!, to);
        builder.triangle(foot[i]!, top[next]!, foot[next]!);
        builder.triangle(foot[i]!, to, top[next]!);
      });
      continue;
    }
    const centre = put(middle, rimAt(middle), tileM, 0);
    const around = corners.map((p, i) =>
      put(p, rims[i]!, 0, tileM, i % 2 === 0 ? 1 : -1),
    );
    corners.forEach((a, i) => {
      const next = (i + 1) % corners.length;
      const [from, to] = [around[i]!, around[next]!];
      const half = between(a, corners[next]!);
      const bothOnRim = rims[i]! < ON_RIM_M && rims[next]! < ON_RIM_M;
      const halfRimM = bothOnRim ? rimAt(half) : 0;
      // AN INNER EDGE between two points of the rim gets a point of its own.
      if (halfRimM > ON_RIM_M) {
        const split = put(half, halfRimM, 0, tileM);
        builder.triangle(centre, split, from);
        builder.triangle(centre, to, split);
      } else builder.triangle(centre, to, from);
    });
  }

  if (wallM > 0) {
    for (const [a, b] of edges) {
      const [a0, b0] = [put(a, 0, 0, 0), put(b, 0, 0, 0)];
      const [a1, b1] = [put(a, 0, 0, 0, 0, 1), put(b, 0, 0, 0, 0, 1)];
      builder.triangle(a0, b0, b1);
      builder.triangle(a0, b1, a1);
    }
  }
  return {
    mesh: builder.build(),
    field: new Float32Array(field),
    own: new Float32Array(own),
  };
}
