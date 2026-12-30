/**
 * A scored area as its single H3 tiles, draped on the ground: every point
 * knows how far it is from the area's edge and from its tile's edge, so one
 * draw call can show both the outline and the tiles (`three/area-object.ts`).
 *
 * WHY TILES AND NOT THE OUTLINE'S TRIANGLES. Those have points on the edge
 * only, so nothing inside knows its distance to it, and a long triangle cuts
 * through a hill. The tiles follow the ground every few metres.
 *
 * @see area-tiles.ts.md
 */

import { cellToBoundary } from "h3-js";

import type { LatLng } from "../model/osm-feature.js";
import type { CityGround } from "./city.js";
import type { EnuPoint } from "./enu.js";
import { dropClosingPoint } from "./triangulate.js";

/** Farther inside than this, a point only knows that it is far, metres. */
export const AREA_RIM_REACH_M = 14;
/** Nearer to the edge than this counts as on it, metres. */
const ON_RIM_M = 0.05;
/** Points of two tiles closer than this are one point, metres. */
const SAME_POINT_M = 0.01;

/** What the builder reads of a region (`regions/region-builder.ts`). */
export interface TiledArea {
  /** The H3 cells the area is made of. */
  readonly cells: readonly string[];
  /** Polygons of rings around exactly those cells, the outer ring first. */
  readonly outline: readonly (readonly (readonly LatLng[])[])[];
}

/** The tiles in the frame of `MeshData`: +x east, +y up, -z north, metres. */
export interface AreaTiles {
  readonly positions: Float32Array;
  /**
   * Two numbers per point: metres to the area's edge (at most
   * `AREA_RIM_REACH_M`) and metres to the edge of its own tile.
   */
  readonly edges: Float32Array;
  readonly indices: Uint32Array;
  readonly triangleCount: number;
}

type Segment = readonly [EnuPoint, EnuPoint];

/** Squared, because a root per segment was most of the search's time. */
function distanceSqTo(p: EnuPoint, a: EnuPoint, b: EnuPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const along =
    lengthSq === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq;
  const t = Math.max(0, Math.min(1, along));
  const offX = a.x + t * dx - p.x;
  const offY = a.y + t * dy - p.y;
  return offX * offX + offY * offY;
}

/** One number for a square of `size` metres; unique within 2^25 squares. */
const squareKey = (x: number, y: number): number => x * 0x4000000 + y;

/** The distance to the nearest of `segments`, at most the reach. */
function rimDistance(segments: readonly Segment[]): (p: EnuPoint) => number {
  const square = (metres: number) => Math.floor(metres / AREA_RIM_REACH_M);
  const grid = new Map<number, Segment[]>();
  const put = (x: number, y: number, segment: Segment): void => {
    const key = squareKey(x, y);
    const held = grid.get(key);
    if (held === undefined) grid.set(key, [segment]);
    else held.push(segment);
  };
  for (const segment of segments) {
    const [a, b] = segment;
    // INTO EVERY SQUARE IT CAN BE NEAREST IN, so a point asks one square.
    const toX = square(Math.max(a.x, b.x)) + 1;
    const toY = square(Math.max(a.y, b.y)) + 1;
    for (let x = square(Math.min(a.x, b.x)) - 1; x <= toX; x++) {
      for (let y = square(Math.min(a.y, b.y)) - 1; y <= toY; y++) {
        put(x, y, segment);
      }
    }
  }
  return (p) => {
    const near = grid.get(squareKey(square(p.x), square(p.y)));
    if (near === undefined) return AREA_RIM_REACH_M;
    let nearestSq = AREA_RIM_REACH_M * AREA_RIM_REACH_M;
    for (const [a, b] of near) {
      nearestSq = Math.min(nearestSq, distanceSqTo(p, a, b));
    }
    return Math.sqrt(nearestSq);
  };
}

/** The outline's rings as segments on the ground. */
function segmentsOf(area: TiledArea, ground: CityGround): Segment[] {
  return area.outline.flat().flatMap((ring) => {
    const points = dropClosingPoint(ring.map((at) => ground.frame.toEnu(at)));
    return points.map((a, i): Segment => [a, points[(i + 1) % points.length]!]);
  });
}

function middleOf(corners: readonly EnuPoint[]): EnuPoint {
  let [x, y] = [0, 0];
  for (const corner of corners) {
    x += corner.x;
    y += corner.y;
  }
  return { x: x / corners.length, y: y / corners.length };
}

/** The points of the tiles, each shared by all the tiles it belongs to. */
class TilePoints {
  readonly positions: number[] = [];
  readonly edges: number[] = [];
  private readonly shared = new Map<number, number>();

  private readonly ground: CityGround;
  private readonly rimAt: (p: EnuPoint) => number;

  constructor(ground: CityGround, rimAt: (p: EnuPoint) => number) {
    this.ground = ground;
    this.rimAt = rimAt;
  }

  add(p: EnuPoint, tileEdgeM: number): number {
    const index = this.positions.length / 3;
    const { frame, groundHeightM } = this.ground;
    const height = groundHeightM?.(frame.toLatLng(p)) ?? 0;
    // ENU north is -z in the scene, as in every mesh of this package.
    this.positions.push(p.x, Number.isFinite(height) ? height : 0, -p.y);
    this.edges.push(this.rimAt(p), tileEdgeM);
    return index;
  }

  /** A point on a tile's edge, which its neighbours have too. */
  onEdge(p: EnuPoint): number {
    const key = squareKey(
      Math.round(p.x / SAME_POINT_M),
      Math.round(p.y / SAME_POINT_M),
    );
    const held = this.shared.get(key);
    if (held !== undefined) return held;
    const index = this.add(p, 0);
    this.shared.set(key, index);
    return index;
  }

  onRim(index: number): boolean {
    return this.edges[index * 2]! < ON_RIM_M;
  }
}

/**
 * The tiles of `area` on `ground`: six triangles per hexagon around its
 * middle. Never throws for the cells of a region; an area without cells is
 * empty, and a height that is not finite counts as 0.
 */
export function buildAreaTiles(area: TiledArea, ground: CityGround): AreaTiles {
  const rimAt = rimDistance(segmentsOf(area, ground));
  const points = new TilePoints(ground, rimAt);
  const indices: number[] = [];

  for (const cell of area.cells) {
    const corners = cellToBoundary(cell).map(([lat, lng]) =>
      ground.frame.toEnu({ lat, lng }),
    );
    const next = (i: number) => (i + 1) % corners.length;
    const middle = middleOf(corners);
    let tileSq = Number.POSITIVE_INFINITY;
    corners.forEach((a, i) => {
      tileSq = Math.min(tileSq, distanceSqTo(middle, a, corners[next(i)]!));
    });
    const centre = points.add(middle, Math.sqrt(tileSq));
    const around = corners.map((corner) => points.onEdge(corner));
    around.forEach((from, i) => {
      const to = around[next(i)]!;
      if (points.onRim(from) && points.onRim(to)) {
        const [a, b] = [corners[i]!, corners[next(i)]!];
        const half = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        // AN INNER EDGE between two points of the rim: its middle is not on
        // the rim, and without it the whole edge would be drawn as outline.
        if (rimAt(half) >= ON_RIM_M) {
          const split = points.onEdge(half);
          indices.push(centre, from, split, centre, split, to);
          return;
        }
      }
      indices.push(centre, from, to);
    });
  }

  return {
    positions: new Float32Array(points.positions),
    edges: new Float32Array(points.edges),
    indices: new Uint32Array(indices),
    triangleCount: indices.length / 3,
  };
}
